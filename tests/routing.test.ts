import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { it, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ClaudeAdapter, createDefaultRegistry } from '../src/adapters/registry.js';
import type { HarnessModelInfo, HarnessRunOptions } from '../src/adapters/types.js';
import { runCli } from '../src/cli/main.js';
import { createHarnessMcpServer } from '../src/mcp/server.js';
import { Turn } from '../src/mcp/turn.js';
import { publicRecord } from '../src/mcp/delegation.js';
import { Router } from '../src/routing/index.js';
import { matchModels } from '../src/routing/models.js';
import { readSwitchPending, writeSwitch } from '../src/routing/switch-store.js';
import { readSessionRoute, RouteStore } from '../src/routing/store.js';
import { RunStore } from '../src/runner/index.js';
import { wrapEditOnlyPrompt } from '../src/runner/execute.js';
import type { SpaceClientOptions } from '../src/workstream/index.js';
import { ready } from './discovery-fixture.js';
import { canonicalTempDir } from './temp-dir.js';

const owner = 'owner-session';
const space = 'private-space';
const wrapper = 'wrapper-session';
const task = 'TASK-1';
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const scope = { orchestratorSessionId: owner, workstreamSpaceId: space };
const neon = { provider: 'antigravity', agentLabel: '[Antigravity]', model: 'gemini-4-neon', effort: 'high' } as const;
const grok = { provider: 'grok', agentLabel: '[Grok]', model: 'grok-4.7' } as const;
const claude = { provider: 'claude', agentLabel: '[Claude]', model: 'claude-example-mini' } as const;

function catalogs() {
  const rows = (provider: string, ids: string[]): HarnessModelInfo[] =>
    ids.map(id => ({ provider, id, displayName: id, raw: 'PRIVATE CATALOG' }));
  const agy = rows('antigravity', [
    'gemini-4-neon-high', 'gemini-4-neon-xhigh', 'gemini-pro-orchestrator-neon', 'gemini-4-neon-high',
  ]);
  agy[0]!.displayName = 'Gemini 4 Neon · High';
  agy[2]!.displayName = 'Orchestrator Neon';
  const sdk = rows('claude', [claude.model, 'claude-example']);
  sdk[0]!.supportedEfforts = ['low', 'high'];
  return [
    { provider: 'antigravity', agentLabel: neon.agentLabel, models: agy },
    { provider: 'grok', agentLabel: grok.agentLabel, models: rows('grok', ['grok-4.7', 'grok-4.6', 'grok-4.5']) },
    { provider: 'claude', agentLabel: claude.agentLabel, models: sdk },
  ];
}

it('resolves advertised aliases without partial, family, effort or version guessing', () => {
  const rows = catalogs();
  const match = (model: string, effort?: string) => JSON.parse(JSON.stringify(matchModels(rows, model, effort)));
  for (const model of ['Neon High', 'gemini-4-neon-high', 'Gemini 4 Neon · High', 'neon-high']) {
    assert.deepEqual(match(model), [neon]);
  }
  assert.deepEqual(match('neon', 'high'), [neon]);
  assert.deepEqual(match('gemini-4-neon', 'xhigh'), [{ ...neon, effort: 'xhigh' }]);
  assert.deepEqual(match('neon'), [{ provider: neon.provider, agentLabel: neon.agentLabel, model: neon.model }]);
  assert.deepEqual(match('Orchestrator Neon'), [
    { provider: neon.provider, agentLabel: neon.agentLabel, model: 'gemini-pro-orchestrator-neon' },
  ]);
  assert.deepEqual(match('Grok 4.7'), [grok]);
  assert.deepEqual(match('Claude Example Mini'), [claude]);
  assert.deepEqual(match(claude.model, 'high'), [{ ...claude, effort: 'high' }]);
  for (const name of ['neo', 'grok 4', '4.7', 'Neon ultra', 'Orchestrator Neon High', 'Gemini 4 Neon Extra']) {
    assert.throws(() => match(name));
  }
  for (const [name, effort] of [['neon high', 'xhigh'], ['gemini-4-neon-xhigh', 'high'],
    [grok.model, 'high'], [claude.model, 'medium'], ['claude-example', 'high']] as const) {
    assert.throws(() => match(name, effort), /effort/);
  }
  rows[1]!.models[0]!.displayName = 'Shared Display';
  rows[2]!.models[0]!.displayName = 'Shared Display';
  assert.deepEqual(match('Shared Display'), [grok, claude]);
  rows[1]!.models[0]!.displayName = claude.model;
  assert.deepEqual(match(claude.model), [claude]);
});

async function temp(t: TestContext) {
  const root = await canonicalTempDir('fbe-routing-');
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

it('ignores and clears stale codex routes while preserving run and switch history', async t => {
  const root = await temp(t);
  const store = new RouteStore(root, owner, space);
  await store.set(neon);
  const paths = await readdir(root, { recursive: true });
  const file = join(root, paths.find(path => path.endsWith('default.json'))!);
  const stale = { provider: 'codex', agentLabel: '[Codex]', model: 'retired-model' };
  const saved = JSON.parse(await readFile(file, 'utf8'));
  await writeFile(file, JSON.stringify({ ...saved, route: stale }), { mode: 0o600 });
  assert.equal(await store.current(), null);
  assert.equal(await readSessionRoute(owner, root), null);
  for (const invalid of [
    { ...saved, route: { provider: stale.provider, agentLabel: stale.agentLabel } },
    { ...saved, route: stale, defaultId: randomUUID() },
    { ...saved, route: { ...stale, agentLabel: '[Other]' } },
  ]) {
    await writeFile(file, JSON.stringify(invalid), { mode: 0o600 });
    await assert.rejects(store.current(), /storage/);
  }
  await writeFile(file, JSON.stringify({ ...saved, route: stale }), { mode: 0o600 });
  const handoff = await store.issue(task, neon);
  const assignmentFile = join(root, (await readdir(root, { recursive: true }))
    .find(path => path.endsWith('.json') && !path.endsWith('default.json'))!);
  await writeFile(assignmentFile, JSON.stringify({ routeId: handoff, route: stale }), { mode: 0o600 });
  assert.equal(await store.hasAssignment(task), true);
  await assert.rejects(store.claim(task, handoff, stale), /stale or mismatched/);
  await writeFile(assignmentFile, JSON.stringify({ routeId: handoff, defaultId: randomUUID(),
    route: { provider: stale.provider, agentLabel: stale.agentLabel } }), { mode: 0o600 });
  await assert.rejects(store.hasAssignment(task), /storage/);
  await store.clear();
  assert.equal(await store.current(), null);
  await store.set(grok);
  assert.deepEqual((await store.current())?.route, grok);

  const runStore = new RunStore({ baseDir: join(root, 'history') });
  await runStore.saveRun({
    runId: 'retired', provider: stale.provider, protocol: 'acp', cwd: root,
    conversationId: 'retired-session', model: stale.model, initialSettings: { model: stale.model },
    status: 'denied', startedAt: '2026-01-01T00:00:00.000Z', toolCalls: [],
    deniedActions: [{ action: 'execute', reason: 'no_escalation' }], permissionDiagnostics: ['no_escalation'],
    logPath: runStore.getLogPath('retired'),
  });
  assert.equal((await runStore.getRun('retired'))?.provider, stale.provider);
  assert.equal((await runStore.listRuns()).length, 1);
  assert.equal((await runStore.getRun('retired'))?.deniedActions?.[0]?.reason, 'no_escalation');
  assert.deepEqual((await runStore.getRun('retired'))?.permissionDiagnostics, ['no_escalation']);
  const target = {
    provider: stale.provider, cwd: root, conversationId: 'retired-session',
    busy: false, uncertain: false, epoch: 'retired',
  };
  const binding = { ...scope, workstreamTaskId: task, agentSessionId: owner };
  await writeSwitch(root, target, binding, { model: stale.model });
  assert.equal((await readSwitchPending(root, target, binding))?.model, stale.model);
  await writeSwitch(root, target, binding, null);
  assert.equal(await readSwitchPending(root, target, binding), undefined);
  const registry = createDefaultRegistry();
  assert.throws(() => registry.get(stale.provider), /Requested ACP harness is unavailable/);
  await assert.rejects(registry.run(stale.provider, { cwd: root, prompt: 'Never sent' }),
    /Requested ACP harness is unavailable/);

  const current = await fixture(t);
  current.available.add(stale.provider);
  const unavailable = 'Available ACP harnesses: [Antigravity], [Grok], [Claude].';
  for (const [tool, args] of [
    ['harness_models', {}], ['harness_run', { cwd: root, prompt: 'Never sent' }],
    ['harness_continue', { cwd: root, prompt: 'Never sent', conversationId: 'retired-session' }],
  ] as const) {
    assert.equal((await current.call(tool, { ...args, provider: stale.provider })).error, unavailable);
  }
  assert.equal((await current.route('set', { provider: stale.provider, model: stale.model })).status, 'invalid');
  let stderr = '';
  const code = await runCli(['run', '--cwd', root, '--provider', stale.provider, 'Never sent'], {
    stdout: () => {}, stderr: text => { stderr += text; },
  }, { registry: current.registry, runStore: current.runStore,
    probe: async binary => ({ installed: current.available.has(binary), source: 'path' }) });
  assert.equal(code, 1);
  assert.ok(stderr.includes(unavailable));
  assert.deepEqual(current.calls, []);

  current.link(owner);
  const parent = await current.connect(owner);
  const issued = await new RouteStore(current.env.FBE_ROUTE_DATA!, owner, space).issue(task, neon);
  const assigned = join(current.env.FBE_ROUTE_DATA!, 'routes', sha256(owner), sha256(space), `${sha256(task)}.json`);
  await writeFile(assigned, JSON.stringify({ routeId: issued, route: stale }), { mode: 0o600 });
  const implicit = { cwd: root, prompt: 'Never sent', workstreamSpaceId: space, workstreamTaskId: task,
    agentSessionId: owner };
  for (const args of [implicit, { ...implicit, provider: 'antigravity' }]) {
    assert.match((await parent.call('harness_run', args)).error, /fresh task handoff/);
  }
  assert.deepEqual(current.calls, []);
  const bound = await current.route('resolve', { model: 'neon high', workstreamTaskId: task });
  const rerouted = await parent.call('harness_run', { ...current.request, agentSessionId: owner, handoff: bound.handoff });
  assert.equal(rerouted.error, undefined);
  assert.deepEqual((current.calls as HarnessRunOptions[]).map(call => call.model), [neon.model]);
});

it('fails closed on unrelated invalid providers in saved routes', async t => {
  const root = await temp(t);
  const store = new RouteStore(root, owner, space);
  await store.set(neon);
  const handoff = await store.issue(task, neon);
  const scoped = join(root, 'routes', sha256(owner), sha256(space));
  const unknown = { provider: 'grko', agentLabel: '[Grko]', model: 'grok-4.7' };
  await writeFile(join(scoped, 'default.json'), JSON.stringify({ routeId: randomUUID(), route: unknown }), { mode: 0o600 });
  await assert.rejects(store.current(), /storage/);
  await assert.rejects(readSessionRoute(owner, root), /storage/);
  await writeFile(join(scoped, `${sha256(task)}.json`), JSON.stringify({ routeId: handoff, route: unknown }), { mode: 0o600 });
  await assert.rejects(store.hasAssignment(task), /storage/);
  await assert.rejects(store.claim(task, handoff, unknown), /storage/);
});

it('keeps preferences private, isolated, atomic and persistent across processes', async t => {
  const root = await temp(t);
  const store = new RouteStore(root, owner, space);
  assert.equal(await readSessionRoute(owner, root), null);
  assert.deepEqual(await readdir(root), []);
  await store.set(neon);
  assert.deepEqual(await readSessionRoute(owner, root), neon);
  assert.equal(await readSessionRoute(wrapper, root), null);
  const paths = await readdir(root, { recursive: true });
  assert.equal(paths.some(path => path.includes(owner) || path.includes(space)), false);
  for (const path of paths) assert.equal((await stat(join(root, path))).mode & 0o077, 0);
  const files = paths.filter(path => path.endsWith('.json'));
  assert.equal(files.length, 1);
  const stored = JSON.parse(await readFile(join(root, files[0]!), 'utf8'));
  assert.deepEqual(stored, { route: neon, routeId: stored.routeId });
  const module = new URL('../src/routing/store.ts', import.meta.url);
  const child = (code: string) => promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
    `import {RouteStore} from '${module}'; const store = new RouteStore(process.argv[1], '${owner}', '${space}');${code}`,
    root], { timeout: 5000 });
  const result = await child('console.log(JSON.stringify(await store.current()))');
  assert.deepEqual(JSON.parse(result.stdout), stored);
  const second = new RouteStore(root, owner, 'other-space');
  assert.equal(await second.current(), null);
  await second.set(grok);
  assert.equal(await readSessionRoute(owner, root), null);
  await second.clear();
  const [one, two] = await Promise.all([
    store.issue('A', neon, stored.routeId), store.issue('B', grok),
  ]);
  const claim = `await store.claim('A', '${one}', ${JSON.stringify(neon)})`;
  const attempts = await Promise.allSettled([child(claim), child(claim)]);
  assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
  await store.set(claude);
  assert.deepEqual(await store.claim('B', two, grok), grok);
  assert.deepEqual(await readSessionRoute(owner, root), claude);
  const stale = await store.issue('C', claude, (await store.current())!.routeId);
  await store.clear();
  await assert.rejects(store.claim('C', stale, claude), /changed/);
  assert.equal(await readSessionRoute(owner, root), null);
});

it('rejects malformed roots, links and corrupt private state', async t => {
  const root = await temp(t);
  const alias = join(root, 'alias');
  await symlink(root, alias);
  for (const path of ['', 'relative', '/', `${root}/../outside`, alias]) {
    await assert.rejects(new RouteStore(path, owner, space).set(neon), /storage/);
  }
  const store = new RouteStore(root, owner, space);
  await store.set(neon);
  const file = (await readdir(root, { recursive: true })).find(path => path.endsWith('default.json'))!;
  await writeFile(join(root, file), '{"prompt":"PRIVATE"}');
  await assert.rejects(store.current(), /storage/);
  await store.clear();
  await symlink(join(root, 'missing'), join(root, file));
  await assert.rejects(store.current(), /storage/);
});

type Args = Record<string, unknown>;

function attest(root: string, args: Args, actor = owner, tool = 'harness_permissions') {
  const hook = fileURLToPath(new URL('../src/hooks/route-context.ts', import.meta.url));
  const event = { hook_event_name: 'PreToolUse', session_id: actor };
  const proof = spawnSync(process.execPath, ['--import', 'tsx', hook], {
    env: { PATH: '', DROID_PLUGIN_DATA: root, ...event },
    input: JSON.stringify({ ...event, tool_name: `factory-external-acp__${tool}`, tool_input: args }),
    encoding: 'utf8', timeout: 5000,
  });
  assert.ifError(proof.error);
  assert.equal(proof.status, 0);
  assert.equal(proof.stderr + proof.stdout, '');
}

async function fixture(t: TestContext, requestPermission = false) {
  const root = await temp(t);
  const env: NodeJS.ProcessEnv = { FBE_ROUTE_DATA: join(root, 'plugin') };
  await mkdir(env.FBE_ROUTE_DATA!, { mode: 0o700 });
  const runStore = new RunStore({ baseDir: join(root, 'runs') });
  const registry = createDefaultRegistry(undefined, undefined, undefined, {});
  const available = new Set(['agy', 'grok', 'claude']);
  const queries: string[] = [];
  const models = catalogs();
  for (const catalog of models) {
    const adapter = registry.get(catalog.provider);
    ready(adapter);
    adapter.listModels = async info => {
      assert.equal(info?.provider, catalog.provider);
      queries.push(catalog.provider);
      return catalog.models;
    };
  }
  const calls: HarnessRunOptions[] = [];
  const decisions: string[] = [];
  let confirm = true;
  registry.run = async (provider, options, onEvent) => {
    calls.push(options);
    const conversationId = options.conversationId ?? (provider === 'claude' ? randomUUID() : `conversation-${calls.length}`);
    if (confirm) await options.beforePrompt?.({ provider, conversationId, model: options.model, effort: options.effort });
    let denied = false;
    if (requestPermission) {
      onEvent?.({ type: 'init', provider, conversationId, timestamp: new Date().toISOString() });
      const answer = await options.onPermission?.({
        conversationId, cwd: options.cwd, kind: 'execute', command: 'pnpm test', paths: [],
        toolCallId: 'fixture-wire-id', title: 'Untrusted title',
      }, options.signal!) ?? 'deny';
      decisions.push(answer);
      denied = answer !== 'allow_once';
    }
    return {
      provider, status: denied ? 'denied' : 'success', exitCode: 0, durationSeconds: 1, conversationId,
      ...(confirm ? { model: options.model, effort: options.effort } : {}),
      toolCalls: [], warnings: [], deniedActions: denied ? [{ action: 'execute' }] : [],
      rawEventsCount: 1, response: 'done', stderr: '',
    };
  };
  const membership = { spaceId: space, mission: { ownerSessionId: owner } };
  const docs = new Map<string, string>();
  const versions = new Map<string, number>();
  const sync: { beforeTerminal?: () => Promise<void> } = {};
  const path = `tasks/${task}/task.json`;
  const link = (id: string) => docs.set(path, JSON.stringify({
    id: task, status: 'todo', title: '[Antigravity] Fixture', links: [{ session_id: id }],
  }));
  link(wrapper);
  const options: SpaceClientOptions = {
    env,
    execCommand: async (_, args) => {
      const ok = (result: object) => ({ exitCode: 0, stdout: JSON.stringify(result), stderr: '' });
      if (args[1] === 'status') return ok({ sessionId: args[3], spaces: [membership] });
      const path = args[2] === 'get' ? args[5]! : args[4]!;
      if (args[2] === 'get') {
        if (docs.has(path)) return ok({ id: 'id', version: String(versions.get(path) ?? 1), body: docs.get(path) });
        return { exitCode: 1, stdout: '{"metadata":{"reason":"document_not_found"}}', stderr: '' };
      }
      docs.set(path, await readFile(args[args.indexOf('--file') + 1]!, 'utf8'));
      const version = (versions.get(path) ?? 1) + 1;
      versions.set(path, version);
      if (path.endsWith('task.json') && JSON.parse(docs.get(path)!).fields.last_run_status !== 'running') {
        await sync.beforeTerminal?.();
      }
      return ok({ documentId: 'id', version: String(version) });
    },
  };
  async function connect(sessionId?: string) {
    const server = createHarnessMcpServer({
      registry, runStore,
      factoryHome: join(root, 'factory'),
      spaceOptions: sessionId ? { ...options, env: { ...env, FACTORY_SESSION_ID: sessionId } } : options,
      probe: async binary => ({ installed: available.has(binary), source: 'path' }),
    });
    const [local, remote] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'routing-test', version: '1' });
    await server.connect(remote);
    await client.connect(local);
    t.after(async () => { await client.close(); await server.close(); });
    assert.equal(client.getServerVersion()?.version, '0.5.5');
    const { tools } = await client.listTools();
    assert.equal(tools.length, 13);
    const schema = tools.find(tool => tool.name === 'harness_switch')!.inputSchema;
    assert.deepEqual(Object.keys(schema.properties!).sort(), [
      'action', 'agentSessionId', 'effort', 'expectedRevision', 'model',
      'orchestratorSessionId', 'workstreamSpaceId', 'workstreamTaskId',
    ]);
    const call = async (name: string, args: Args) => {
      const response = await client.callTool({ name, arguments: args });
      const raw = (response.content as { text: string }[])[0]!.text;
      if (!raw.startsWith('{')) {
        assert.equal(response.isError, true);
        return { status: 'invalid' };
      }
      return JSON.parse(raw);
    };
    const route = (action: string, args: Args = {}) => call('harness_route', { action, ...scope, ...args });
    const permissions = (action: string, fields: Args = {}) => {
      const input = { action, ...scope, ...fields };
      attest(env.FBE_ROUTE_DATA!, input);
      return call('harness_permissions', input);
    };
    const selection = (action = 'show', fields: Args = {}) => {
      const input = { action, ...scope, workstreamTaskId: task, agentSessionId: wrapper, ...fields };
      attest(env.FBE_ROUTE_DATA!, input, owner, 'harness_switch');
      return call('harness_switch', input);
    };
    const follow = (input: Args) => {
      attest(env.FBE_ROUTE_DATA!, input, wrapper, 'harness_continue');
      return call('harness_continue', input);
    };
    const finish = async (runId: string) => {
      const result = await call('harness_wait', { runId, waitSeconds: 2 });
      if (result.status === 'running') return call('harness_wait', { runId, waitSeconds: 2 });
      return result;
    };
    return { call, route, permissions, selection, follow, finish, close: () => client.close() };
  }
  const request = {
    provider: neon.provider, model: neon.model, effort: neon.effort, agentSessionId: wrapper,
    workstreamSpaceId: space, workstreamTaskId: task, prompt: 'Private work', cwd: root,
  };
  return {
    ...(await connect()), calls, queries, models, env, available, membership, link, connect, request, decisions,
    runStore, registry, docs, sync, failConfirmation: (fail = true) => { confirm = !fail; },
  };
}

it('automatically offers only the native owner one offline check for a corroborated terminal issue', async t => {
  const { request, registry, connect, docs } = await fixture(t);
  const agent = await connect(wrapper);
  const parent = await connect(owner);
  const cwd = join(request.cwd, 'work');
  await promisify(execFile)('git', ['init', '-q', '-b', 'main', cwd]);
  let conflicting = true;
  let calls = 0;
  registry.run = async (provider, options) => {
    const conversationId = `terminal-${++calls}`;
    await options.beforePrompt?.({ provider, conversationId, model: options.model, effort: options.effort });
    return { provider, conversationId, model: options.model, effort: options.effort, status: 'partial',
      fileContent: { gate: 'file_content', location: conflicting ? 'conflicting' : 'absent', target: 'single',
        preview: 'same_target_diff', metadata: false, output: false, directory: false },
      deniedActions: [{ action: 'edit', reason: 'request_unrecognized' }], rawEventsCount: 1,
      response: 'PRIVATE_INSTRUCTIONS', stderr: 'PRIVATE_ERROR', durationSeconds: 0, exitCode: 0,
      warnings: [], toolCalls: [] };
  };
  const start = () => agent.call('harness_run', { ...request, interactive: true, cwd });
  const blocked = await start();
  assert.equal(blocked.diagnosis.file.location, 'conflicting');
  assert.equal(blocked.nativeHandoff, undefined);
  conflicting = false;
  const first = await start();
  const diagnosisRef = first.nativeHandoff?.diagnosisRef;
  assert.match(diagnosisRef, /^[\da-f-]{36}$/);
  assert.deepEqual(first.nativeHandoff, { action: 'verify_offline', diagnosisRef, publicationAuthorized: false });
  assert.doesNotMatch(JSON.stringify([first.nativeHandoff, first.diagnosis]), /PRIVATE|terminal-|session|TASK-|\/|prompt/i);
  const lookup = { runId: first.runId, diagnosisKey: first.diagnosisKey };
  assert.deepEqual(await parent.call('harness_diagnose', lookup), { error: 'diagnosis_unavailable' });
  assert.deepEqual(await agent.call('harness_diagnose', lookup), { diagnosis: first.diagnosis });
  const ref = { workstreamTaskId: task, agentSessionId: wrapper, diagnosisRef };
  assert.equal((await parent.call('harness_permissions', { ...scope, ...ref, action: 'diagnose' })).status, 'error');
  assert.equal((await parent.permissions('inspect', { workstreamTaskId: task, agentSessionId: wrapper, reviewId: diagnosisRef })).status, 'error');
  assert.equal((await parent.permissions('diagnose', { ...ref, workstreamTaskId: 'wrong' })).status, 'error');
  assert.deepEqual(await parent.permissions('diagnose', ref), {
    status: 'diagnosed', publicationAuthorized: false,
    proof: { issue: 'file_content', provider: 'antigravity', input: 'explicit', audit: 'checked' },
  });
  assert.equal((await parent.permissions('diagnose', ref)).status, 'error');
  assert.deepEqual(await parent.permissions('show'), { status: 'selected', mode: 'orchestrator' });
  assert.equal(JSON.stringify([...docs.values()]).includes(diagnosisRef), false);
  assert.deepEqual(await agent.call('harness_diagnose', { ...lookup, runId: blocked.runId }), { error: 'diagnosis_unavailable' });
  const duplicate = await start();
  assert.deepEqual(duplicate.diagnosis, first.diagnosis);
  assert.equal(duplicate.nativeHandoff, undefined);
  assert.equal(calls, 3);
  assert.equal(JSON.stringify([...docs.values()]).includes(first.diagnosisKey), false);
});

it('rechecks cancellation, actor, task generation and policy at handoff and redemption', async t => {
  const { request, registry, connect, sync, link, docs } = await fixture(t);
  const parent = await connect(owner);
  const cwd = join(request.cwd, 'work');
  await promisify(execFile)('git', ['init', '-q', '-b', 'main', cwd]);
  let unlink = false;
  registry.run = async provider => {
    if (unlink) link('withdrawn');
    return { provider, status: 'error', deniedActions: [], rawEventsCount: 1, adapterIssue: 'protocol_version',
      response: '', stderr: '', durationSeconds: 0, exitCode: 0, warnings: [], toolCalls: [] };
  };
  const start = async () => {
    const client = await connect(wrapper);
    return { client, result: await client.call('harness_run', { ...request, interactive: true, cwd }) };
  };
  const redeem = (result: Args) => parent.permissions('diagnose', {
    workstreamTaskId: task, agentSessionId: wrapper, diagnosisRef: (result.nativeHandoff as Args).diagnosisRef,
  });
  const mode = async (mode: string) => { assert.equal((await parent.permissions('set', { mode })).status, 'selected'); };
  const valid = await start();
  assert.equal((await redeem(valid.result)).proof.issue, 'protocol_version');
  const stale = await start();
  const newer = await start();
  assert.equal((await redeem(stale.result)).status, 'error');
  await mode('human');
  await mode('orchestrator');
  assert.equal((await redeem(newer.result)).status, 'error');
  const gone = await start();
  await gone.client.close();
  assert.equal((await redeem(gone.result)).status, 'error');
  sync.beforeTerminal = () => mode('human');
  assert.equal((await start()).result.nativeHandoff, undefined);
  await mode('orchestrator');
  let release!: () => void;
  let reached!: () => void;
  const waiting = new Promise<void>(resolve => { reached = resolve; });
  sync.beforeTerminal = () => new Promise<void>(resolve => { release = resolve; reached(); });
  const agent = await connect(wrapper);
  const run = await agent.call('harness_run', { ...request, interactive: true, cwd, waitSeconds: 0 });
  await waiting;
  const stopped = await agent.call('harness_cancel', { runId: run.runId });
  assert.equal(stopped.status, 'cancelling');
  release();
  const terminal = await agent.finish(run.runId);
  assert.equal(terminal.diagnosis.issue, 'protocol_version');
  assert.equal(terminal.nativeHandoff, undefined);
  sync.beforeTerminal = undefined;
  const unlinked = await start();
  link('withdrawn');
  assert.equal((await redeem(unlinked.result)).status, 'error');
  link(wrapper);
  unlink = true;
  const lost = await start();
  assert.equal(lost.result.nativeHandoff, undefined);
  assert.ok(lost.result.runSignals.includes('sync_failed'));
  assert.deepEqual(JSON.parse(docs.get(`tasks/${task}/task.json`)!).links, [{ session_id: 'withdrawn' }]);
});

it('binds switch controls to an exact one-use owner receipt and a unique active linked thread', async t => {
  const { request, call, selection, membership, env, link, queries, docs } = await fixture(t);
  const show = { ...scope, workstreamTaskId: task, agentSessionId: wrapper, action: 'show' };
  const raw = (args: Args) => call('harness_switch', args);
  assert.equal((await selection()).status, 'error');
  assert.equal((await call('harness_run', request)).status, 'success');
  assert.equal((await raw(show)).status, 'error');
  attest(env.FBE_ROUTE_DATA!, show, owner, 'harness_switch');
  assert.equal((await raw({ ...show, agentSessionId: 'someone-else' })).status, 'error');
  const current = await raw(show);
  assert.match(current.revision, /^[0-9a-f]{64}$/);
  assert.deepEqual(current, {
    status: 'current', provider: neon.provider, busy: false, uncertain: false, revision: current.revision,
    confirmed: { model: neon.model, effort: 'high' }, pending: null, applying: null,
  });
  assert.equal((await raw(show)).status, 'error');
  for (const field of ['provider', 'conversationId', 'runId', 'handoff', 'prompt']) {
    assert.equal((await raw({ ...show, [field]: 'extra' })).status, 'invalid');
  }
  env.FACTORY_SESSION_ID = wrapper;
  assert.equal((await selection()).status, 'error');
  delete env.FACTORY_SESSION_ID;
  membership.mission.ownerSessionId = 'other-owner';
  assert.equal((await selection()).status, 'error');
  membership.mission.ownerSessionId = owner;
  docs.set(`tasks/${task}/task.json`, JSON.stringify({ id: task, status: 'done', links: [{ session_id: wrapper }] }));
  assert.equal((await selection()).status, 'error');
  link('replacement');
  assert.equal((await selection()).status, 'error');
  link(wrapper);
  assert.equal((await call('harness_run', request)).status, 'success');
  assert.equal((await selection()).status, 'error');
  assert.deepEqual(queries, []);
});

it('queues, replaces and clears only an unclaimed choice; stale revisions and bad catalogs never overwrite it', async t => {
  const { request, call, selection, connect, models, available, calls, queries, runStore, route, permissions, registry } =
    await fixture(t);
  const first = await call('harness_run', { ...request, model: 'gemini-pro-orchestrator-neon', effort: undefined });
  const { revision } = await selection();
  const set = (expectedRevision: string, fields: Args) => selection('set', { expectedRevision, ...fields });
  const queued = await set(revision, { model: 'neon high' });
  assert.equal(queued.status, 'queued', queued.error);
  assert.deepEqual(queued.pending, { model: neon.model, effort: 'high' });
  assert.equal((await set(revision, { effort: 'xhigh' })).status, 'error');
  const replacement = await set(queued.revision, { effort: 'xhigh' });
  assert.deepEqual(replacement.pending, { model: neon.model, effort: 'xhigh' });
  assert.deepEqual(replacement.confirmed, { model: 'gemini-pro-orchestrator-neon' });
  const parent = await connect(owner);
  assert.deepEqual(await parent.selection(), { ...replacement, status: 'current' });
  for (const fields of [{ model: grok.model }, { effort: 'low' }, { model: 'neon high', effort: 'xhigh' }]) {
    assert.equal((await set(replacement.revision, fields)).status, 'error');
  }
  for (const id of ['a', 'b']) {
    models[0]!.models.push({ id, displayName: 'Shared', provider: 'antigravity', raw: 'PRIVATE' });
  }
  assert.deepEqual(await set(replacement.revision, { model: 'shared' }), {
    status: 'ambiguous', choices: [{ model: 'a' }, { model: 'b' }],
  });
  available.delete('agy');
  assert.equal((await set(replacement.revision, { model: 'neon' })).error, 'Available ACP harnesses: [Grok], [Claude].');
  assert.equal((await selection()).revision, replacement.revision);
  const dir = join(runStore.baseDir, 'switches');
  const [file] = await readdir(dir);
  assert.match(file!, /^[0-9a-f]{64}\.json$/);
  assert.equal((await stat(dir)).mode & 0o777, 0o700);
  assert.equal((await stat(join(dir, file!))).mode & 0o777, 0o600);
  const saved = await readFile(join(dir, file!), 'utf8');
  for (const value of [request.cwd, request.prompt, owner, wrapper, space, task, first.conversationId, 'PRIVATE']) {
    assert.equal(saved.includes(value), false);
  }
  assert.equal((await selection('clear', { expectedRevision: queued.revision })).status, 'error');
  const clear = await selection('clear', { expectedRevision: replacement.revision });
  assert.equal(clear.status, 'cleared');
  assert.equal(clear.pending, null);
  assert.notEqual(clear.revision, revision);
  assert.equal((await selection('clear', { expectedRevision: revision })).status, 'error');
  available.add('agy');
  const adapter = registry.get(neon.provider);
  const list = adapter.listModels.bind(adapter);
  t.mock.method(adapter, 'listModels', async (...args: Parameters<typeof list>) => {
    await parent.selection('clear', { expectedRevision: clear.revision });
    return list(...args);
  }, { times: 1 });
  assert.match((await set(clear.revision, { model: 'neon' })).error, /changed/);
  assert.equal((await selection()).pending, null);
  await writeFile(join(dir, file!), '{"pending":"PRIVATE"}');
  const broken = await selection();
  assert.equal(broken.status, 'error');
  assert.doesNotMatch(broken.error, /PRIVATE|\.json/);
  assert.equal((await route('show')).status, 'unset');
  assert.equal((await permissions('show')).mode, 'orchestrator');
  assert.deepEqual([...new Set(queries)], ['antigravity']);
  assert.equal(calls.length, 1);
});

it('requires fresh linked proof, explicit original fields and a current exact catalog before applying', async t => {
  const { request, calls, connect, models, docs, env, runStore } = await fixture(t);
  const agent = await connect(wrapper);
  const parent = await connect(owner);
  const first = await agent.call('harness_run', request);
  const { model, effort, ...base } = request;
  const next = { ...base, conversationId: first.conversationId, prompt: 'New work only' };
  assert.equal((await agent.follow(next)).status, 'success');
  const queued = await parent.selection('set', { expectedRevision: (await parent.selection()).revision, effort: 'xhigh' });
  assert.deepEqual(queued.pending, { model, effort: 'xhigh' });
  for (const omit of [{}, { provider: undefined }, { agentSessionId: undefined }, { cwd: undefined }]) {
    assert.equal((await agent.call('harness_continue', { ...next, ...omit })).status, 'error');
  }
  assert.equal((await agent.follow({ ...next, effort })).status, 'error');
  assert.equal((await agent.call('harness_continue', next)).status, 'error');
  const catalog = models[0]!.models;
  models[0]!.models = catalog.filter(row => !row.id.endsWith('-xhigh'));
  assert.equal((await agent.follow(next)).status, 'error');
  assert.equal(calls.length, 2);
  assert.equal((await parent.selection()).revision, queued.revision);
  models[0]!.models = catalog;
  const alias = join(request.cwd, 'alias');
  await symlink(request.cwd, alias);
  attest(env.FBE_ROUTE_DATA!, { ...next, cwd: alias }, wrapper, 'harness_continue');
  assert.equal((await agent.call('harness_continue', next)).status, 'error');
  const result = await agent.call('harness_continue', { ...next, cwd: alias });
  assert.equal(result.status, 'success', result.error);
  assert.equal(result.conversationId, first.conversationId);
  assert.equal(result.model, model);
  assert.equal(result.requestedEffort, 'xhigh');
  assert.equal(result.effort, 'xhigh');
  assert.equal(calls[2]!.prompt, wrapEditOnlyPrompt(next.prompt));
  const stored = await runStore.getRun(result.runId);
  assert.ok(stored?.selection?.revision);
  const status = await agent.call('harness_status', { runId: result.runId });
  const history = await agent.call('harness_status', {});
  const logs = await runStore.readEventLog(result.runId);
  const visible = JSON.stringify([result, status, history, logs, ...docs.values()]);
  for (const internal of ['"selection"', queued.revision, stored.selection.revision, stored.selection.previous]) {
    assert.equal(visible.includes(internal), false);
  }
  const resumed = await connect(wrapper);
  assert.equal((await resumed.call('harness_continue', next)).effort, 'xhigh');
  const current = await parent.selection();
  assert.deepEqual(current.confirmed, queued.pending);
  assert.equal(current.pending, null);
  const replacement = await parent.selection('set', { expectedRevision: current.revision, model: 'Orchestrator Neon' });
  assert.deepEqual(replacement.pending, { model: 'gemini-pro-orchestrator-neon' });
  const switched = await resumed.follow(next);
  assert.equal(switched.model, replacement.pending.model);
  assert.equal(switched.requestedEffort, null);
  assert.equal(calls.at(-1)!.effort, undefined);
});

it('preserves live approval while queuing for the next explicit follow-up', async t => {
  const { request, connect, decisions, calls } = await fixture(t, true);
  const agent = await connect(wrapper);
  const parent = await connect(owner);
  const pending = await agent.call('harness_run', { ...request, interactive: true });
  const ref = review(pending.reviewId);
  assert.equal((await parent.permissions('inspect', ref)).status, 'pending');
  const current = await parent.selection();
  assert.equal(current.busy, true, current.error);
  const queued = await parent.selection('set', { expectedRevision: current.revision, effort: 'xhigh' });
  assert.equal(queued.busy, true);
  assert.equal(queued.confirmed.effort, 'high');
  assert.equal(queued.pending.effort, 'xhigh');
  assert.deepEqual(decisions, []);
  assert.equal(calls.length, 1);
  const { model, effort, ...base } = request;
  const next = { ...base, interactive: true, conversationId: pending.conversationId };
  assert.equal((await agent.follow(next)).status, 'error');
  assert.equal((await parent.permissions('decide', { ...ref, decision: 'allow_once' })).status, 'submitted');
  assert.equal((await agent.finish(pending.runId)).effort, 'high');
  const waiting = await agent.follow(next);
  assert.equal(waiting.status, 'permission_required', waiting.error);
  assert.notEqual(waiting.reviewId, pending.reviewId);
  assert.equal(calls[1]!.effort, 'xhigh');
  const latest = await parent.selection();
  assert.equal(latest.busy, true);
  assert.equal(latest.pending, null);
  assert.deepEqual(latest.confirmed, queued.pending);
  const nextRef = review(waiting.reviewId);
  assert.equal((await parent.permissions('inspect', nextRef)).status, 'pending');
  assert.equal((await parent.permissions('decide', { ...nextRef, decision: 'deny' })).status, 'submitted');
  assert.equal((await agent.finish(waiting.runId)).status, 'denied');
  assert.deepEqual(decisions, ['allow_once', 'deny']);
});

it('does not consume a late queue, a cleared generation or a concurrently spent switch', async t => {
  const { request, selection, follow, call, calls, registry, runStore } = await fixture(t);
  const first = await call('harness_run', request);
  const { model, effort, ...base } = request;
  const next = { ...base, conversationId: first.conversationId };
  const queue = async () => selection('set', { expectedRevision: (await selection()).revision, effort: 'xhigh' });
  const lookup = runStore.resolveConversation.bind(runStore);
  t.mock.method(runStore, 'resolveConversation', async (args: Parameters<typeof lookup>[0]) => {
    assert.equal((await queue()).status, 'queued');
    return lookup(args);
  }, { times: 1 });
  assert.match((await follow(next)).error, /changed/);
  const adapter = registry.get(neon.provider);
  const list = adapter.listModels.bind(adapter);
  t.mock.method(adapter, 'listModels', async (...args: Parameters<typeof list>) => {
    assert.equal((await selection('clear', { expectedRevision: (await selection()).revision })).status, 'cleared');
    return list(...args);
  }, { times: 1 });
  assert.match((await follow(next)).error, /changed/);
  assert.equal((await selection()).pending, null);
  assert.equal(calls.length, 1);
  assert.equal((await queue()).status, 'queued');
  t.mock.method(runStore, 'resolveConversation', async (args: Parameters<typeof lookup>[0]) => {
    assert.equal((await follow(next)).status, 'success');
    return lookup(args);
  }, { times: 1 });
  assert.match((await follow(next)).error, /already claimed/);
  assert.equal(calls.length, 2);
  assert.equal(calls[1]!.effort, 'xhigh');
});

it('keeps a later queue separate from a failed application and requires explicit revalidation', async t => {
  const { request, call, follow, selection, failConfirmation, registry, calls } = await fixture(t);
  const first = await call('harness_run', request);
  const { model, effort, ...base } = request;
  const next = { ...base, conversationId: first.conversationId };
  const queued = await selection('set', { expectedRevision: (await selection()).revision, effort: 'xhigh' });
  const run = registry.run.bind(registry);
  const checks: unknown[] = [];
  t.mock.method(registry, 'run', async (...args: Parameters<typeof run>) => {
    const state = await selection();
    checks.push(state.applying, state.pending, state.busy);
    const invalid = await selection('set', { expectedRevision: state.revision, effort: 'high' });
    const later = await selection('set', { expectedRevision: state.revision, model: 'Orchestrator Neon' });
    checks.push(invalid.status, later.status);
    return run(...args);
  }, { times: 1 });
  failConfirmation();
  const result = await follow(next);
  assert.deepEqual(checks, [queued.pending, null, true, 'error', 'queued']);
  assert.equal(result.status, 'error');
  assert.equal(result.model, null);
  const failed = await selection();
  assert.deepEqual(failed.confirmed, { model, effort });
  assert.deepEqual(failed.pending, { model: 'gemini-pro-orchestrator-neon' });
  assert.equal(failed.uncertain, true);
  failConfirmation(false);
  assert.equal((await follow(next)).status, 'error');
  assert.equal(calls.length, 2);
  const recovery = await selection('clear', { expectedRevision: failed.revision });
  assert.equal(recovery.status, 'queued');
  assert.equal(recovery.recovery, true);
  assert.deepEqual(recovery.pending, failed.confirmed);
  assert.equal(calls.length, 2);
  assert.equal((await follow(next)).effort, effort);
  assert.equal((await selection()).uncertain, false);
});

it('resolves only the linked Grok or Claude model and never invents effort', async t => {
  for (const { provider, model } of [grok, claude]) {
    const { request, call, selection, follow, calls, queries } = await fixture(t);
    const args = { ...request, provider, model, effort: undefined };
    const first = await call('harness_run', args);
    const { revision } = await selection();
    const set = (fields: Args) => selection('set', { expectedRevision: revision, ...fields });
    assert.equal((await set({ effort: 'medium' })).status, 'error');
    const choice = provider === 'grok' ? { model: '4.6' } : { effort: 'high' };
    const expected = provider === 'grok' ? { model: 'grok-4.6' } : { model, effort: 'high' };
    const queued = await set(choice);
    assert.deepEqual(queued.pending, expected);
    const result = await follow({ ...args, model: undefined, conversationId: first.conversationId });
    assert.equal(result.status, 'success', result.error);
    assert.equal(result.model, expected.model);
    assert.equal(result.effort, expected.effort ?? null);
    assert.equal(calls[1]!.onPermission, undefined);
    assert.deepEqual([...new Set(queries)], [provider]);
  }
});

it('switches only effort on a conversation confirmed with a wire model ID', async t => {
  const model = 'claude-test-1';
  const row: HarnessModelInfo = {
    provider: 'claude', id: 'test', displayName: 'Test 1', resolvedModel: model, supportedEfforts: ['low', 'high'],
  };
  const claude = { provider: 'claude', agentLabel: '[Claude]' } as const;
  const { request, selection, follow, call, registry, available } = await fixture(t);
  const adapter = new ClaudeAdapter();
  ready(adapter);
  adapter.listModels = async () => [row];
  registry.register(adapter);
  available.add('claude');
  // Claude conversations require a UUID.
  const conversationId = randomUUID();
  const run = registry.run.bind(registry);
  registry.run = (provider, options, onEvent) =>
    run(provider, { ...options, conversationId: options.conversationId ?? conversationId }, onEvent);
  const args = { ...request, provider: 'claude', model, effort: 'low' };
  const first = await call('harness_run', args);
  assert.equal(first.status, 'success', first.error);
  const queued = await selection('set', { expectedRevision: (await selection()).revision, effort: 'high' });
  assert.deepEqual(queued.pending, { model, effort: 'high' });
  const result = await follow({ ...args, model: undefined, effort: undefined, conversationId });
  assert.equal(result.status, 'success', result.error);
  assert.deepEqual([result.model, result.effort], [model, 'high']);

  const match = (models: HarnessModelInfo[], query: string) => matchModels([{ ...claude, models }], query).map(r => r.model);
  assert.deepEqual(match([row], 'test'), ['test']);
  assert.deepEqual(match([row, { ...row, id: model, resolvedModel: undefined }], model), [model]);
  assert.throws(() => match([row, { ...row, id: 'other' }], model), /conflicting/);
});

it('prefers an advertised model ID and its efforts over another alias that resolves to it', () => {
  const row = (id: string, resolvedModel: string, effort: string): HarnessModelInfo =>
    ({ provider: 'claude', id, displayName: id, resolvedModel, supportedEfforts: [effort] });
  const claude = { provider: 'claude', agentLabel: '[Claude]' } as const;
  const rows = [row('model-x', 'model-y', 'low'), row('another-alias', 'model-x', 'high')];
  for (const models of [rows, rows.toReversed()]) {
    const match = (model: string, effort?: string) => matchModels([{ ...claude, models }], model, effort);
    assert.throws(() => match('model-x', 'high'), /effort/);
    assert.deepEqual(match('model-x', 'low'), [{ ...claude, model: 'model-x', effort: 'low' }]);
    assert.deepEqual(match('model-y', 'low'), [{ ...claude, model: 'model-y', effort: 'low' }]);
    assert.deepEqual(match('another-alias', 'high'), [{ ...claude, model: 'another-alias', effort: 'high' }]);
  }
});

it('keeps the saved preference when a set or clear is cancelled during catalog or owner checks', async t => {
  const { registry, route, env, membership } = await fixture(t);
  assert.deepEqual((await route('set', { model: grok.model })).route, grok);
  let onStatus = () => {};
  const router = new Router(registry, async () => ({ installed: true, source: 'path' }), {
    env,
    execCommand: async () => {
      onStatus();
      return { exitCode: 0, stdout: JSON.stringify({ sessionId: owner, spaces: [membership] }), stderr: '' };
    },
  });
  const setting = new AbortController();
  const adapter = registry.get(neon.provider);
  const list = adapter.listModels.bind(adapter);
  t.mock.method(adapter, 'listModels', async (...args: Parameters<typeof list>) => {
    const models = await list(...args);
    setting.abort();
    return models;
  }, { times: 1 });
  await assert.rejects(router.route({ action: 'set', ...scope, model: 'neon high' }, setting.signal), { name: 'AbortError' });
  assert.equal(setting.signal.aborted, true);
  assert.deepEqual((await route('show')).route, grok);
  const clearing = new AbortController();
  onStatus = () => clearing.abort();
  await assert.rejects(router.route({ action: 'clear', ...scope }, clearing.signal), { name: 'AbortError' });
  assert.deepEqual((await route('show')).route, grok);
});

it('authenticates each exact owner operation once and scopes permission mode independently from the model', async t => {
  const { env, route, permissions, call, membership, queries } = await fixture(t);
  const show = { action: 'show', ...scope };
  const root = env.FBE_ROUTE_DATA!;
  assert.equal((await call('harness_permissions', show)).status, 'error');
  attest(root, show);
  assert.equal((await call('harness_permissions', { ...show, action: 'set', mode: 'human' })).status, 'error');
  assert.deepEqual(await call('harness_permissions', show), { status: 'selected', mode: 'orchestrator' });
  assert.equal((await call('harness_permissions', show)).status, 'error');
  const wrong = { ...show, orchestratorSessionId: wrapper };
  attest(root, wrong, wrapper);
  assert.equal((await call('harness_permissions', wrong)).status, 'error');
  env.FACTORY_SESSION_ID = wrapper;
  assert.equal((await permissions('set', { mode: 'human' })).status, 'error');
  delete env.FACTORY_SESSION_ID;
  assert.deepEqual(queries, []);
  await route('set', { model: 'neon high' });
  assert.deepEqual(await permissions('set', { mode: 'human' }), { status: 'selected', mode: 'human' });
  assert.deepEqual((await route('show')).route, neon);
  await route('clear');
  assert.equal((await permissions('show')).mode, 'human');
  membership.spaceId = 'other-space';
  assert.equal((await permissions('show', { workstreamSpaceId: 'other-space' })).mode, 'orchestrator');
  membership.spaceId = space;
  assert.equal((await permissions('show')).mode, 'human');
});

const review = (reviewId: string) => ({ agentSessionId: wrapper, workstreamTaskId: task, reviewId });

it('restricts a live linked decision to its inspecting owner and revalidates the wrapper on continuation', async t => {
  const { request, connect, docs, runStore, decisions, calls, link } = await fixture(t, true);
  const agent = await connect(wrapper);
  const parent = await connect(owner);
  const args = { ...request, interactive: true };
  const pending = await agent.call('harness_run', args);
  assert.equal(pending.status, 'permission_required', pending.error);
  assert.equal(pending.approvalMode, 'orchestrator');
  assert.equal(pending.permission, undefined);
  assert.ok(Date.parse(pending.expiresAt) > Date.now());
  const ref = review(pending.reviewId);
  const approve = { ...ref, decision: 'allow_once' };
  const snapshots = t.mock.method(Turn.prototype, 'snapshot');
  const live = await agent.call('harness_status', { runId: pending.runId });
  assert.equal(live.progress, 'Waiting for approval');
  assert.equal(snapshots.mock.calls.at(-1)?.arguments[0], false);
  assert.equal(JSON.stringify(live).includes(pending.reviewId), false);
  assert.match((await agent.call('harness_decide', {
    runId: pending.runId, conversationId: pending.conversationId, toolCallId: 'fixture-wire-id',
    requestId: pending.reviewId, decision: 'allow_once',
  })).error, /No action approved/);
  assert.equal((await agent.permissions('inspect', ref)).status, 'error');
  assert.equal((await parent.permissions('decide', approve)).status, 'error');
  assert.equal((await parent.permissions('inspect', { ...ref, workstreamTaskId: 'TASK-2' })).status, 'error');
  const inspected = await parent.permissions('inspect', ref);
  assert.deepEqual(inspected, {
    status: 'pending', mode: 'orchestrator', reviewId: pending.reviewId, provider: neon.provider,
    cwd: request.cwd, kind: 'execute', command: 'pnpm test', paths: [], expiresAt: pending.expiresAt,
  });
  const other = await connect(owner);
  assert.equal((await other.permissions('decide', approve)).status, 'error');
  assert.equal((await parent.permissions('decide', approve)).status, 'submitted');
  const first = await agent.finish(pending.runId);
  assert.equal(first.status, 'success', first.error);
  assert.equal((await parent.permissions('decide', approve)).status, 'error');
  const status = await agent.call('harness_status', { runId: pending.runId });
  const logs = await runStore.readEventLog(pending.runId);
  assert.doesNotMatch(JSON.stringify([pending, first, status, ...docs.values(), logs]), /fixture-wire-id|Untrusted title|pnpm test/);
  assert.equal(JSON.stringify([first, status, ...docs.values(), logs]).includes(pending.reviewId), false);
  const follow = { ...args, conversationId: first.conversationId };
  for (const omitted of [
    { agentSessionId: undefined, workstreamTaskId: undefined, workstreamSpaceId: undefined },
    { agentSessionId: undefined }, { workstreamTaskId: undefined }, { workstreamSpaceId: undefined },
  ]) assert.equal((await agent.call('harness_continue', { ...follow, ...omitted })).status, 'error');
  link('replacement');
  assert.equal((await agent.call('harness_continue', follow)).status, 'error');
  assert.equal(calls.length, 1);
  link(wrapper);
  const next = await agent.call('harness_continue', follow);
  assert.equal(next.approvalMode, 'orchestrator');
  assert.notEqual(next.reviewId, pending.reviewId);
  const nextRef = review(next.reviewId);
  assert.equal((await parent.permissions('inspect', nextRef)).status, 'pending');
  assert.equal((await parent.permissions('decide', { ...nextRef, decision: 'deny' })).status, 'submitted');
  assert.equal((await agent.finish(next.runId)).status, 'denied');
  assert.deepEqual(decisions, ['allow_once', 'deny']);
});

it('denies an inspected operation after permission revocation, even if the mode is restored', async t => {
  const { connect, request, decisions, route } = await fixture(t, true);
  const parent = await connect(owner);
  const agent = await connect(wrapper);
  await route('set', { model: 'neon high' });
  const { handoff } = await route('resolve', { workstreamTaskId: task });
  const pending = await agent.call('harness_run', { ...request, handoff, interactive: true });
  assert.equal(pending.approvalMode, 'orchestrator');
  const ref = review(pending.reviewId);
  assert.equal((await parent.permissions('inspect', ref)).status, 'pending');
  assert.equal((await parent.permissions('set', { mode: 'human' })).mode, 'human');
  const approval = { ...ref, decision: 'allow_once' };
  assert.equal((await parent.permissions('decide', approval)).status, 'error');
  assert.equal((await parent.permissions('set', { mode: 'orchestrator' })).mode, 'orchestrator');
  await parent.permissions('decide', approval);
  assert.equal((await agent.finish(pending.runId)).status, 'denied');
  assert.deepEqual(decisions, ['deny']);
});

it('rejects changed wrapper links and denies on loss of the inspecting owner connection', async t => {
  const { connect, request, decisions, link } = await fixture(t, true);
  const parent = await connect(owner);
  const agent = await connect(wrapper);
  const pending = await agent.call('harness_run', {
    ...request, provider: 'grok', model: grok.model, effort: undefined, interactive: true,
  });
  const ref = review(pending.reviewId);
  const inspected = await parent.permissions('inspect', ref);
  assert.equal(inspected.provider, 'grok');
  link('other-wrapper');
  assert.equal((await parent.permissions('decide', { ...ref, decision: 'allow_once' })).status, 'error');
  await parent.close();
  assert.equal((await agent.finish(pending.runId)).status, 'denied');
  assert.deepEqual(decisions, ['deny']);
});

it('uses human review only by opt-out on linked turns and rechecks it before granting', async t => {
  const { connect, request, decisions } = await fixture(t, true);
  const parent = await connect(owner);
  const agent = await connect(wrapper);
  await parent.permissions('set', { mode: 'human' });
  const args = { ...request, interactive: true };
  const first = await agent.call('harness_run', args);
  assert.equal(first.permission.command, 'pnpm test');
  assert.equal(first.reviewId, undefined);
  const answer = async (runId: string, permission: Args) => {
    const step = await agent.call('harness_decide', {
      runId, conversationId: permission.conversationId, requestId: permission.requestId,
      toolCallId: permission.toolCallId, decision: 'allow_once',
    });
    return step.status === 'running' ? agent.finish(runId) : step;
  };
  assert.equal((await answer(first.runId, first.permission)).status, 'success');
  const next = await agent.call('harness_continue', { ...args, conversationId: first.conversationId });
  assert.ok(next.permission);
  await parent.permissions('set', { mode: 'orchestrator' });
  assert.equal((await answer(next.runId, next.permission)).status, 'denied');
  assert.deepEqual(decisions, ['allow_once', 'deny']);
});

it('rejects known wrapper omissions and never exposes approval controls to workers', async t => {
  const { connect, request, decisions, calls } = await fixture(t, true);
  const agent = await connect(wrapper);
  const standalone = { provider: 'antigravity', prompt: request.prompt, cwd: request.cwd, interactive: true };
  assert.equal((await agent.call('harness_run', standalone)).status, 'error');
  assert.equal((await agent.call('harness_run', { ...standalone, workstreamSpaceId: space })).status, 'error');
  assert.equal(calls.length, 0);
  for (const args of [
    { ...request, interactive: false },
  ]) {
    const result = await agent.call('harness_run', args);
    assert.equal(result.status, 'denied', result.error);
    assert.equal(result.reviewId, undefined);
    assert.equal(result.permission, undefined);
  }
  assert.deepEqual(decisions, ['deny']);
  assert.ok(calls.every(call => !call.onPermission));
});

it('never gives an unidentified standalone caller an orchestrator review or owner authority', async t => {
  const { call, request } = await fixture(t, true);
  const pending = await call('harness_run', {
    cwd: request.cwd, prompt: request.prompt, provider: request.provider, interactive: true,
  });
  assert.equal(pending.status, 'permission_required');
  assert.ok(pending.permission);
  assert.equal(pending.reviewId, undefined);
  assert.equal(pending.approvalMode, undefined);
  assert.equal((await call('harness_permissions', { ...scope, action: 'show' })).status, 'error');
  await call('harness_cancel', { runId: pending.runId });
});

it('retains the unassigned human start but requires full direct-owner binding on follow-up', async t => {
  const { request, connect, docs, decisions, calls, env } = await fixture(t, true);
  const parent = await connect(owner);
  docs.set(`tasks/${task}/task.json`, JSON.stringify({ id: task, title: 'Direct', status: 'todo', links: [] }));
  const args = { provider: request.provider, cwd: request.cwd, prompt: request.prompt, interactive: true };
  const first = await parent.call('harness_run', { ...args, workstreamTaskId: task, workstreamSpaceId: space });
  assert.equal(first.status, 'permission_required', first.error);
  assert.equal(first.reviewId, undefined);
  const { requestId, toolCallId, conversationId } = first.permission;
  const human = await parent.call('harness_decide', {
    runId: first.runId, requestId, toolCallId, conversationId, decision: 'allow_once',
  });
  assert.equal((human.status === 'running' ? await parent.finish(first.runId) : human).status, 'success');
  assert.equal(calls.length, 1);

  const follow = {
    ...args, conversationId: first.conversationId, agentSessionId: owner,
    workstreamTaskId: task, workstreamSpaceId: space,
  };
  for (const omitted of ['agentSessionId', 'workstreamTaskId', 'workstreamSpaceId']) {
    const rejected = await parent.call('harness_continue', { ...follow, [omitted]: undefined });
    assert.equal(rejected.status, 'error', omitted);
  }
  assert.equal(calls.length, 1);

  attest(env.FBE_ROUTE_DATA!, follow, owner, 'harness_continue');
  const pending = await parent.call('harness_continue', follow);
  assert.equal(pending.status, 'permission_required', pending.error);
  assert.ok(pending.reviewId);
  const review = { workstreamTaskId: task, agentSessionId: owner, reviewId: pending.reviewId };
  assert.equal((await parent.permissions('inspect', review)).status, 'pending');
  assert.equal((await parent.permissions('decide', { ...review, decision: 'allow_once' })).status, 'submitted');
  assert.equal((await parent.finish(pending.runId)).status, 'success');
  assert.equal(calls.length, 2);
  assert.deepEqual(decisions, ['allow_once', 'allow_once']);
});

it('lets the direct orchestrator own routing, review, continuation and switching', async t => {
  const { request, connect, route, link, docs, calls, decisions, env } = await fixture(t, true);
  const parent = await connect(owner);
  const bound = await route('resolve', { model: 'neon high', workstreamTaskId: task });
  const args = {
    ...request, agentSessionId: owner, handoff: bound.handoff, interactive: true,
  };
  assert.equal((await parent.call('harness_run', args)).status, 'error');
  assert.equal(calls.length, 0);
  link(owner);
  const first = await parent.call('harness_run', args);
  assert.equal(first.status, 'permission_required', first.error);
  assert.equal(first.approvalMode, 'orchestrator');
  assert.ok(first.reviewId);
  assert.match(first.nextStep, /harness_permissions.*own agentSessionId/);
  const review = { workstreamTaskId: task, agentSessionId: owner, reviewId: first.reviewId };
  assert.equal((await parent.permissions('inspect', review)).status, 'pending');
  assert.equal((await parent.permissions('decide', { ...review, decision: 'allow_once' })).status, 'submitted');
  const initial = await parent.finish(first.runId);
  assert.equal(initial.status, 'success', initial.error);
  assert.equal((await parent.call('harness_status', { runId: first.runId })).run.agentSessionId, owner);
  assert.equal((await parent.call('harness_run', args)).status, 'error');
  assert.equal(calls.length, 1);
  assert.deepEqual(decisions, ['allow_once']);
  assert.ok(JSON.parse(docs.get(`tasks/${task}/task.json`)!).links.some((link: Args) => link.session_id === owner));

  const showInput = { action: 'show', ...scope, workstreamTaskId: task, agentSessionId: owner };
  docs.set(`tasks/${task}/task.json`, JSON.stringify({
    id: task, status: 'in_review', title: '[Antigravity] Fixture', links: [{ session_id: owner }, { session_id: wrapper }],
  }));
  attest(env.FBE_ROUTE_DATA!, showInput, owner, 'harness_switch');
  assert.equal((await parent.call('harness_switch', showInput)).status, 'error');
  link(owner);
  attest(env.FBE_ROUTE_DATA!, showInput, owner, 'harness_switch');
  const shown = await parent.call('harness_switch', showInput);
  assert.equal(shown.status, 'current', shown.error);
  const setInput = {
    ...showInput, action: 'set', model: neon.model, effort: 'xhigh', expectedRevision: shown.revision,
  };
  attest(env.FBE_ROUTE_DATA!, setInput, owner, 'harness_switch');
  assert.equal((await parent.call('harness_switch', setInput)).status, 'queued');

  const nextInput = {
    provider: request.provider, cwd: request.cwd, prompt: 'Direct follow-up', conversationId: first.conversationId,
    workstreamSpaceId: space, workstreamTaskId: task, agentSessionId: owner, interactive: true,
  };
  attest(env.FBE_ROUTE_DATA!, nextInput, owner, 'harness_continue');
  const pending = await parent.call('harness_continue', nextInput);
  assert.equal(pending.status, 'permission_required', pending.error);
  const nextReview = { workstreamTaskId: task, agentSessionId: owner, reviewId: pending.reviewId };
  assert.equal((await parent.permissions('inspect', nextReview)).status, 'pending');
  assert.equal((await parent.permissions('decide', { ...nextReview, decision: 'allow_once' })).status, 'submitted');
  const next = await parent.finish(pending.runId);
  assert.equal(next.status, 'success', next.error);
  assert.equal(next.conversationId, first.conversationId);
  assert.equal((await parent.call('harness_status', { runId: pending.runId })).run.agentSessionId, owner);
  assert.equal(next.model, neon.model);
  assert.equal(next.effort, 'xhigh');
  assert.equal(calls[1]?.model, neon.model);
  assert.equal(calls[1]?.effort, 'xhigh');
  assert.deepEqual(decisions, ['allow_once', 'allow_once']);
});

it('transfers a legacy wrapper conversation once without losing its history', async t => {
  const { request, connect, docs, calls, env, runStore } = await fixture(t);
  const agent = await connect(wrapper);
  // Factory launches MCP without FACTORY_SESSION_ID; the hook receipt verifies the direct owner.
  const parent = await connect();
  const first = await agent.call('harness_run', request);
  assert.equal(first.status, 'success', first.error);
  await assert.rejects(runStore.resolveConversation({
    provider: request.provider, cwd: request.cwd, conversationId: first.conversationId,
    spaceId: space, taskId: task, agentSessionId: owner, allowOwnershipTransfer: false,
  }), /original link/);
  docs.set(`tasks/${task}/task.json`, JSON.stringify({
    id: task, status: 'in_review', title: '[Antigravity] Fixture', links: [{ session_id: owner }],
  }));
  const follow = {
    provider: request.provider, cwd: request.cwd, prompt: 'Owned follow-up', conversationId: first.conversationId,
    workstreamSpaceId: space, workstreamTaskId: task, agentSessionId: owner,
  };
  for (let turn = 0; turn < 2; turn++) {
    attest(env.FBE_ROUTE_DATA!, follow, owner, 'harness_continue');
    const next = await parent.call('harness_continue', follow);
    assert.equal(next.status, 'success', `turn ${turn}: ${next.error}`);
    assert.equal(next.conversationId, first.conversationId);
    assert.equal((await parent.call('harness_status', { runId: next.runId })).run.agentSessionId, owner);
  }
  attest(env.FBE_ROUTE_DATA!, { ...follow, agentSessionId: wrapper }, wrapper, 'harness_continue');
  const old = await agent.call('harness_continue', { ...follow, agentSessionId: wrapper });
  assert.equal(old.status, 'error');
  await assert.rejects(runStore.resolveConversation({ ...follow, agentSessionId: 'third-party' }), /original link/);
  const latest = (await runStore.listRuns(1))[0]!;
  await runStore.saveRun({
    ...latest, runId: 'ambiguous-transfer', agentSessionId: 'third-party', startedAt: '2099-01-01T00:00:00Z',
  });
  await assert.rejects(runStore.resolveConversation(follow), /ambiguous ownership history/);
  assert.equal(calls.length, 3);
});

it('preserves exact switching before and after a legacy ownership transfer', async t => {
  const { request, connect, docs, calls, env } = await fixture(t);
  const agent = await connect(wrapper);
  const parent = await connect();
  const first = await agent.call('harness_run', request);
  assert.equal(first.status, 'success', first.error);
  const follow = {
    provider: request.provider, cwd: request.cwd, prompt: 'Switched follow-up', conversationId: first.conversationId,
    workstreamSpaceId: space, workstreamTaskId: task, agentSessionId: wrapper,
  };
  const shown = await parent.selection('show');
  assert.equal((await parent.selection('set', {
    model: neon.model, effort: 'xhigh', expectedRevision: shown.revision,
  })).status, 'queued');
  attest(env.FBE_ROUTE_DATA!, follow, wrapper, 'harness_continue');
  const legacySwitch = await agent.call('harness_continue', follow);
  assert.equal(legacySwitch.status, 'success', legacySwitch.error);
  assert.equal(legacySwitch.effort, 'xhigh');

  docs.set(`tasks/${task}/task.json`, JSON.stringify({
    id: task, status: 'in_review', title: '[Antigravity] Fixture', links: [{ session_id: owner }],
  }));
  const owned = { ...follow, agentSessionId: owner };
  attest(env.FBE_ROUTE_DATA!, owned, owner, 'harness_continue');
  const transferred = await parent.call('harness_continue', owned);
  assert.equal(transferred.status, 'success', transferred.error);
  assert.equal(transferred.effort, 'xhigh');

  const showInput = { action: 'show', ...scope, workstreamTaskId: task, agentSessionId: owner };
  attest(env.FBE_ROUTE_DATA!, showInput, owner, 'harness_switch');
  const current = await parent.call('harness_switch', showInput);
  assert.equal(current.status, 'current', current.error);
  const setInput = {
    ...showInput, action: 'set', model: neon.model, effort: 'high', expectedRevision: current.revision,
  };
  attest(env.FBE_ROUTE_DATA!, setInput, owner, 'harness_switch');
  assert.equal((await parent.call('harness_switch', setInput)).status, 'queued');
  attest(env.FBE_ROUTE_DATA!, owned, owner, 'harness_continue');
  const switched = await parent.call('harness_continue', owned);
  assert.equal(switched.status, 'success', switched.error);
  assert.equal(switched.conversationId, first.conversationId);
  assert.equal(switched.effort, 'high');
  assert.deepEqual(calls.map(call => call.effort), ['high', 'xhigh', 'xhigh', 'high']);
});

it('rejects sessionless and partially attributed histories instead of fabricating an owner', async t => {
  const { request, runStore } = await fixture(t);
  const conversationId = 'sessionless-conversation';
  const base = {
    ...request, protocol: 'acp' as const, runId: 'sessionless', conversationId,
    agentSessionId: undefined, sandbox: false, status: 'success' as const, startedAt: '2026-01-01T00:00:00.000Z',
    toolCalls: [], logPath: runStore.getLogPath('sessionless'),
  };
  await runStore.saveRun(base);
  const target = {
    provider: request.provider, cwd: request.cwd, conversationId, spaceId: space, taskId: task,
    agentSessionId: owner, allowOwnershipTransfer: true,
  };
  await assert.rejects(runStore.resolveConversation(target), /original link/);
  await runStore.saveRun({
    ...base, runId: 'attributed', agentSessionId: wrapper, startedAt: '2025-12-31T00:00:00.000Z',
    logPath: runStore.getLogPath('attributed'),
  });
  await assert.rejects(runStore.resolveConversation(target), /original link/);
});

it('reserves only Neon High for a verified Antigravity catalog through handoff', async t => {
  const { registry, route, queries, call, request, calls } = await fixture(t);
  for (const provider of ['grok', 'claude']) {
    registry.get(provider).listModels = async () => {
      queries.push(provider);
      throw new Error('PRIVATE CATALOG');
    };
  }
  for (const selection of [
    { model: 'Neon High' }, { model: 'neon-high' }, { model: 'Gemini 4 Neon · High' },
    { model: 'gemini-4-neon-high' }, { model: 'neon', effort: 'high' },
    { model: 'gemini-4-neon', effort: 'high' }, { model: 'NEON_(HIGH)', effort: 'high' },
  ]) {
    assert.deepEqual(await route('set', selection), { status: 'selected', route: neon });
    assert.deepEqual(queries.splice(0), ['antigravity']);
  }
  const bound = await route('resolve', { workstreamTaskId: task });
  assert.deepEqual(bound.route, neon);
  assert.deepEqual(queries.splice(0), ['antigravity']);
  const run = () => call('harness_run', { ...request, handoff: bound.handoff });
  assert.equal((await run()).status, 'success');
  assert.deepEqual(queries.splice(0), ['antigravity']);
  assert.equal((await run()).status, 'error');
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.model, neon.model);
  assert.equal(calls[0]?.effort, 'high');
  for (const model of ['Neon High', 'gemini-4-neon-high']) {
    assert.match((await route('set', { model, effort: 'xhigh' })).error, /disagree/);
  }
  assert.deepEqual(queries, []);
  assert.deepEqual((await route('show')).route, neon);
  for (const model of ['neon', 'Neon XHigh', 'Orchestrator Neon', 'Gemini 4 Neon Extra']) {
    assert.match((await route('resolve', { model })).error, /Could not verify the model catalog/);
    assert.deepEqual(queries.splice(0).sort(), ['antigravity', 'grok']);
  }
});

it('revalidates the exact High ID even when the saved base name is advertised by an impostor', async t => {
  const { route, models, queries } = await fixture(t);
  assert.deepEqual((await route('set', { model: 'neon high' })).route, neon);
  for (const row of [
    { provider: 'antigravity', id: 'gemini-4-neon-high', displayName: ' ' },
    { provider: 'claude', id: 'gemini-4-neon-high', displayName: 'Neon High' },
    { provider: 'antigravity', id: 'other-high', displayName: 'gemini-4-neon' },
  ]) {
    models[0]!.models = [row];
    const failed = await route('resolve', { workstreamTaskId: task });
    assert.equal(failed.status, 'error');
    assert.equal(failed.handoff, undefined);
    assert.deepEqual((await route('show')).route, neon);
  }
  assert.deepEqual(queries, Array(4).fill('antigravity'));
});

it('does not save or hand off conflicting entries for the same advertised model ID', async t => {
  const { route, models } = await fixture(t);
  assert.deepEqual((await route('set', { model: 'neon high' })).route, neon);
  models[0]!.models.push({ provider: 'antigravity', id: 'gemini-4-neon-high', displayName: 'Carbon Low' });
  const bound = await route('resolve', { workstreamTaskId: task });
  assert.equal(bound.status, 'error');
  assert.equal(bound.handoff, undefined);
  const catalog = models.find(row => row.provider === 'claude')!;
  const first = catalog.models[0]!;
  catalog.models.push({ ...first, displayName: 'Conflicting choice' });
  assert.equal((await route('set', { provider: 'claude', model: first.id })).status, 'error');
  assert.deepEqual((await route('show')).route, neon);
});

it('never substitutes another advertised High model or overwrites a preference on failure', async t => {
  const { registry, models, available, route, queries, request, call, calls } = await fixture(t);
  models[1]!.models.push({ provider: 'grok', id: 'neon-high', displayName: 'Neon High' });
  const selection = { model: 'neon-high' };
  assert.deepEqual((await route('resolve', selection)).route, neon);
  assert.deepEqual(queries.splice(0), ['antigravity']);
  const explicit = await route('set', { ...selection, provider: 'grok' });
  assert.equal(explicit.route.provider, 'grok');
  assert.deepEqual(queries.splice(0), ['grok']);
  const bound = await route('resolve', { ...selection, workstreamTaskId: task });
  assert.deepEqual(bound.route, neon);
  models[0]!.models = [
    ...models[0]!.models.filter(row => row.id !== 'gemini-4-neon-high'),
    { provider: 'antigravity', id: 'gemini-5-neon-high', displayName: 'Gemini 4 Neon · High' },
  ];
  for (const model of ['Neon High', 'Gemini 4 Neon · High', 'gemini-4-neon-high']) {
    assert.equal((await route('set', { model })).status, 'error');
  }
  assert.equal((await call('harness_run', { ...request, handoff: bound.handoff })).status, 'error');
  assert.deepEqual(calls, []);
  available.delete('agy');
  assert.equal((await route('set', selection)).error, 'Available ACP harnesses: [Grok], [Claude].');
  available.add('agy');
  registry.get('antigravity').listModels = async () => { throw new Error('PRIVATE CATALOG'); };
  for (const provider of [undefined, 'antigravity']) {
    const failure = await route('set', { ...selection, provider });
    assert.equal(failure.status, 'error');
    assert.match(failure.error, /antigravity/i);
    assert.doesNotMatch(JSON.stringify(failure), /PRIVATE/);
  }
  assert.deepEqual((await route('show')).route, explicit.route);
});

it('resolves on demand only; one-off, ambiguity, provider failure and stale catalogs never replace the default', async t => {
  const { route, call, models, queries, available, calls, connect } = await fixture(t);
  await call('harness_list', {});
  assert.equal((await route('show')).status, 'unset');
  assert.equal((await route('resolve')).status, 'unset');
  assert.deepEqual(queries, []);
  assert.deepEqual(await route('set', { model: 'Neon high' }), { status: 'selected', route: neon });
  assert.deepEqual(queries.splice(0), ['antigravity']);
  const fresh = await connect();
  assert.deepEqual((await fresh.route('show')).route, neon);
  assert.deepEqual(queries, []);
  assert.deepEqual((await route('resolve', { provider: 'grok', model: 'grok 4.7' })).route, grok);
  assert.deepEqual(queries.splice(0), ['grok']);
  assert.deepEqual((await route('resolve', { provider: 'claude' })).route, { provider: 'claude', agentLabel: '[Claude]' });
  assert.deepEqual(queries, []);
  const { models: visible } = await call('harness_models', { provider: 'claude' });
  assert.deepEqual(visible[0].supportedEfforts, ['low', 'high']);
  assert.equal(visible[0].raw, undefined);
  assert.deepEqual(queries.splice(0), ['claude']);
  models[1]!.models[0]!.displayName = 'Shared Display';
  models[0]!.models[2]!.displayName = 'Shared Display';
  const ambiguous = await route('set', { model: 'shared display' });
  assert.deepEqual(queries.splice(0).sort(), ['antigravity', 'grok']);
  assert.equal(ambiguous.status, 'ambiguous');
  assert.deepEqual(ambiguous.choices, [
    { provider: 'antigravity', agentLabel: '[Antigravity]', model: 'gemini-pro-orchestrator-neon' }, grok,
  ]);
  assert.equal((await route('set', { model: 'grok-4.7', effort: 'high' })).status, 'error');
  assert.equal((await route('set', { model: claude.model, effort: 'ultra' })).status, 'invalid');
  assert.deepEqual((await route('resolve')).route, neon);
  models[0]!.models = models[0]!.models.filter(row => !row.id.endsWith('-high'));
  assert.equal((await route('resolve')).status, 'error');
  available.delete('agy');
  assert.equal((await route('resolve')).error, 'Available ACP harnesses: [Grok], [Claude].');
  available.clear();
  assert.equal((await route('resolve')).error, 'No supported ACP harnesses are available.');
  assert.equal((await route('clear')).status, 'cleared');
  assert.equal((await route('show')).status, 'unset');
  assert.deepEqual(calls, []);
});

it('refuses provider-only standing defaults at both read and write but allows a provider-only one-off', async t => {
  const { env, route, queries } = await fixture(t);
  const root = env.FBE_ROUTE_DATA!;
  const store = new RouteStore(root, owner, space);
  const onlyProvider = { provider: 'grok', agentLabel: '[Grok]' } as const;
  const one = await route('resolve', { provider: 'grok', workstreamTaskId: task });
  assert.deepEqual(await store.claim(task, one.handoff.routeId, onlyProvider), onlyProvider);
  await store.set(grok);
  const current = await store.current();
  const file = (await readdir(root, { recursive: true })).find(path => path.endsWith('default.json'))!;
  await writeFile(join(root, file), JSON.stringify({ ...current, route: onlyProvider }));
  const resolved = await route('resolve', { workstreamTaskId: task });
  assert.equal(resolved.status, 'error');
  assert.equal(resolved.handoff, undefined);
  assert.equal(resolved.route, null);
  await assert.rejects(store.current(), /storage/);
  await assert.rejects(store.set(onlyProvider));
  assert.deepEqual(queries, []);
});

it('requires a trusted root, exact declared owner, matching actor, attached space and existing task', async t => {
  const { route, env, membership, queries } = await fixture(t);
  const set = (extra?: Args) => route('set', { model: neon.model, ...extra });
  assert.equal((await set({ orchestratorSessionId: wrapper })).status, 'error');
  assert.equal((await set({ workstreamSpaceId: 'wrong' })).status, 'error');
  env.FACTORY_SESSION_ID = wrapper;
  assert.equal((await set()).status, 'error');
  env.FACTORY_SESSION_ID = owner;
  membership.mission.ownerSessionId = wrapper;
  assert.equal((await set()).status, 'error');
  membership.mission.ownerSessionId = owner;
  assert.equal((await route('resolve', { model: 'neon', workstreamTaskId: 'TASK-999' })).status, 'error');
  assert.equal((await route('set', { model: 'neon', prompt: 'PRIVATE' })).status, 'invalid');
  assert.equal((await route('clear', { model: 'new' })).status, 'error');
  delete env.FBE_ROUTE_DATA;
  assert.equal((await set()).status, 'error');
  env.FBE_ROUTE_DATA = 'relative';
  assert.equal((await set()).status, 'error');
  assert.deepEqual(queries, []);
});

it('requires an active task linked to the explicit wrapper even without a preference or assignment', async t => {
  const { env, call, request, calls, docs, link } = await fixture(t);
  env.FACTORY_SESSION_ID = wrapper;
  const path = `tasks/${task}/task.json`;
  const rejected = [];
  for (const [status, links] of [
    ['todo', [{ session_id: 'other' }]], ['todo', []],
    ['canceled', [{ session_id: wrapper }]], ['done', [{ session_id: wrapper }]],
  ] as const) {
    const body = JSON.stringify({ id: task, status, links });
    docs.set(path, body);
    const result = await call('harness_run', request);
    rejected.push([result.status, docs.get(path) === body]);
  }
  assert.deepEqual(rejected, Array(4).fill(['error', true]));
  assert.equal(calls.length, 0);
  assert.equal(docs.size, 1);
  link(wrapper);
  const result = await call('harness_run', request);
  assert.equal(result.status, 'success', result.error);
  assert.equal(calls.length, 1);
});

it('never treats an omitted wrapper and handoff as a direct run on an assigned task', async t => {
  const { env, call, route, request, calls, docs } = await fixture(t);
  const binding = await route('resolve', { model: 'neon high', workstreamTaskId: task });
  assert.ok(binding.handoff);
  const original = [...docs.entries()];
  const omitted = { ...request, agentSessionId: undefined, model: undefined, effort: undefined };
  env.FACTORY_SESSION_ID = wrapper;
  assert.equal((await call('harness_run', omitted)).status, 'error');
  delete env.FACTORY_SESSION_ID;
  assert.equal((await call('harness_run', omitted)).status, 'error');
  assert.deepEqual([...docs.entries()], original);
  // The assignment exists before SpawnAgent links the new wrapper.
  docs.set(`tasks/${task}/task.json`, JSON.stringify({ id: task, status: 'todo', links: [] }));
  env.FACTORY_SESSION_ID = owner;
  assert.equal((await call('harness_run', omitted)).status, 'error');
  delete env.FBE_ROUTE_DATA;
  env.FACTORY_SESSION_ID = wrapper;
  assert.equal((await call('harness_run', omitted)).status, 'error');
  assert.equal((await call('harness_run', request)).status, 'error');
  assert.equal(calls.length, 0);
  assert.equal(docs.size, 1);
});

it('permits only the verified direct owner to start an unassigned task without an explicit wrapper', async t => {
  const { env, call, route, request, calls, docs } = await fixture(t);
  await route('set', { model: 'neon high' });
  const direct = { ...request, agentSessionId: undefined };
  env.FACTORY_SESSION_ID = wrapper;
  assert.equal((await call('harness_run', direct)).status, 'error');
  env.FACTORY_SESSION_ID = owner;
  assert.equal((await call('harness_run', direct)).status, 'error');
  const path = `tasks/${task}/task.json`;
  docs.set(path, JSON.stringify({ id: task, status: 'todo', title: 'Direct', links: [{ document: { path: 'scope' } }] }));
  const result = await call('harness_run', direct);
  assert.equal(result.status, 'success', result.error);
  assert.equal(calls.length, 1);
  assert.ok(JSON.parse(docs.get(path)!).links.some((link: Args) => link.session_id === owner));
});

it('validates each task handoff once and keeps the original confirmed settings across a new MCP connection', async t => {
  const { env, call, route, calls, link, connect, request, runStore, docs } = await fixture(t);
  await route('set', { model: 'neon high' });
  const binding = { workstreamTaskId: task };
  const { handoff } = await route('resolve', binding);
  assert.equal(handoff.orchestratorSessionId, owner);
  const start = (extra: Args = {}) => call('harness_run', { ...request, handoff, ...extra });
  env.FACTORY_SESSION_ID = owner;
  assert.equal((await start()).status, 'error');
  env.FACTORY_SESSION_ID = wrapper;
  link('wrong');
  assert.equal((await start()).status, 'error');
  link(wrapper);
  for (const mismatch of [
    { handoff: undefined }, { provider: 'grok' }, { model: undefined }, { effort: 'xhigh' },
    { handoff: { ...handoff, orchestratorSessionId: wrapper } }, { workstreamTaskId: 'TASK-2' },
    { cwd: 'relative' }, { createWorkstreamTask: true },
  ]) assert.equal((await start(mismatch)).status, 'error');
  assert.equal(calls.length, 0);
  const first = await start();
  assert.equal(first.status, 'success', first.error);
  assert.equal((await start()).status, 'error');
  assert.equal(first.requestedModel, neon.model);
  assert.equal(first.requestedEffort, 'high');
  assert.equal(first.model, neon.model);
  assert.equal(first.effort, 'high');
  assert.equal(calls[0]?.prompt, wrapEditOnlyPrompt('Private work'));
  const record = await runStore.getRun(first.runId);
  assert.ok(record);
  assert.ok(!('initialSettings' in publicRecord({ ...record, initialSettings: { model: 'private' } })));
  const history = await call('harness_status', {});
  const status = await call('harness_status', { runId: first.runId });
  for (const entry of [history.runs[0], status.run]) {
    assert.equal(entry.model, neon.model);
    assert.equal(entry.effort, 'high');
    assert.equal(entry.requestedEffort, 'high');
    assert.equal(entry.initialSettings, undefined);
  }
  assert.equal(JSON.stringify([first, record, ...docs.values(), ...calls]).includes(handoff.routeId), false);
  env.FACTORY_SESSION_ID = owner;
  await route('set', { model: grok.model });
  const fresh = await connect();
  env.FACTORY_SESSION_ID = wrapper;
  const more = { ...request, conversationId: first.conversationId, model: undefined, effort: undefined };
  assert.equal((await fresh.call('harness_continue', { ...more, handoff })).status, 'invalid');
  assert.equal((await fresh.call('harness_continue', { ...more, effort: 'xhigh' })).status, 'error');
  const next = await fresh.call('harness_continue', more);
  assert.equal(next.status, 'success', next.error);
  assert.equal(next.conversationId, first.conversationId);
  assert.deepEqual(calls.map(c => [c.model, c.effort]), [[neon.model, 'high'], [neon.model, 'high']]);
});

it('rejects invalidated assignments, missing one-off handoffs and unconfirmed settings without silent fallback', async t => {
  const { request, call, route, calls, failConfirmation } = await fixture(t);
  await route('set', { model: 'neon high' });
  const binding = { workstreamTaskId: task };
  const { handoff } = await route('resolve', binding);
  await route('clear');
  assert.equal((await call('harness_run', { ...request, handoff })).status, 'error');
  const one = await route('resolve', { ...binding, model: 'neon high' });
  assert.equal((await call('harness_run', request)).status, 'error');
  assert.equal(calls.length, 0);
  failConfirmation();
  const result = await call('harness_run', { ...request, handoff: one.handoff });
  assert.equal(result.status, 'error');
  assert.equal(result.requestedModel, neon.model);
  assert.equal(result.requestedEffort, 'high');
  assert.equal(result.model, null);
  assert.equal(result.effort, null);
  assert.equal(calls.length, 1);
});
