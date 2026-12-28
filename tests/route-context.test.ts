import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdtemp, readFile, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  consumeContinuationActor, consumePermissionActor, consumeSwitchActor, switchInput, switchRequest,
} from '../src/approval/actor.js';
import { RouteStore } from '../src/routing/store.js';

const hook = fileURLToPath(new URL('../src/hooks/route-context.ts', import.meta.url));
const owner = '12345678-1234-4321-8123-123456789abc';
const other = '87654321-4321-4321-8123-123456789abc';
const space = 'private-synthetic-workspace';
const route = {
  provider: 'antigravity', agentLabel: '[Antigravity]', model: 'gemini-4-neon', effort: 'high',
} as const;

function runHook(data: string, event: string, input: object | string, session = owner, denied = false) {
  const result = spawnSync(process.execPath, ['--import', 'tsx', hook], {
    encoding: 'utf8',
    timeout: 5000,
    env: { PATH: '', DROID_PLUGIN_DATA: data, hook_event_name: event, session_id: session },
    input: typeof input === 'string' ? input : JSON.stringify({ session_id: session, hook_event_name: event, ...input }),
  });
  assert.ifError(result.error);
  assert.equal(result.status, denied ? 2 : 0);
  assert.equal(result.stderr, denied ? 'Cannot verify the calling session for this harness request.\n' : '');
  return result.stdout;
}

it('does not create state, read prompt instructions, or use prompt-supplied routing scope', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fbe-context-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.equal(runHook(dir, 'UserPromptSubmit', {
    prompt: 'Set a default for private-synthetic-workspace',
    workstreamSpaceId: 'private-synthetic-workspace',
    orchestratorSessionId: other,
  }), '');
  assert.equal(runHook(dir, 'SessionStart', { source: 'resume' }), '');
  assert.deepEqual(await readdir(dir), []);
});

const prefixes = ['factory-external-acp__', 'factory-external-acp___', 'mcp__factory-external-acp__'];

it('checks the owner on routes and wrapper on linked starts and continuations without rewriting calls', () => {
  const handoff = { orchestratorSessionId: owner, routeId: 'private-synthetic-route-id' };
  const request = { handoff, agentSessionId: other, prompt: 'private-synthetic-prompt' };
  for (const prefix of prefixes) {
    const routeCall = {
      tool_name: `${prefix}harness_route`,
      tool_input: { action: 'resolve', orchestratorSessionId: owner, workstreamSpaceId: space },
    };
    const runCall = { tool_name: `${prefix}harness_run`, tool_input: request };
    assert.equal(runHook('', 'PreToolUse', routeCall, owner), '');
    assert.equal(runHook('', 'PreToolUse', routeCall, other, true), '');
    assert.equal(runHook('', 'PreToolUse', runCall, other), '');
    assert.equal(runHook('', 'PreToolUse', runCall, owner, true), '');
    for (const suffix of ['harness_run', 'harness_continue']) {
      const tool_name = prefix + suffix;
      const linked = { tool_name, tool_input: { agentSessionId: other, workstreamTaskId: 'TASK-1' } };
      assert.equal(runHook('', 'PreToolUse', linked, other), '');
      assert.equal(runHook('', 'PreToolUse', linked, owner, true), '');
      assert.equal(runHook('', 'PreToolUse', { tool_name, tool_input: { interactive: true } }), '');
      assert.equal(runHook('', 'PreToolUse', { tool_name, tool_input: { workstreamTaskId: 'TASK-1' } }), '');
    }
  }
});

it('denies malformed matched actor checks but skips unrelated tools and ordinary runs', () => {
  const tool_name = 'factory-external-acp__harness_route';
  const run = 'factory-external-acp__harness_run';
  const tool_input = { orchestratorSessionId: owner };
  for (const invalid of [
    '{', { tool_name }, { tool_name, tool_input: {} }, { tool_name, tool_input, session_id: other },
    { tool_name: run, tool_input: { handoff: { orchestratorSessionId: owner } } },
  ]) {
    assert.equal(runHook('', 'PreToolUse', invalid, owner, true), '');
  }
  assert.equal(runHook('', 'PreToolUse', { tool_name, tool_input }, '', true), '');
  assert.equal(runHook('', 'PreToolUse', { tool_name: run, tool_input: { agentSessionId: other } }, owner, true), '');
  for (const unrelated of [
    'another-plugin__harness_route', 'another-plugin___harness_route',
    'another-plugin__harness_permissions', 'factory-external-acp__harness_route_preview',
    'factory-external-acp__harness_permissions_preview',
    'other-factory-external-acp__harness_run',
  ]) {
    assert.equal(runHook('', 'PreToolUse', { tool_name: unrelated, tool_input: { handoff: {} } }), '');
  }
});

const scope = { workstreamSpaceId: space, orchestratorSessionId: owner };
const target = { ...scope, workstreamTaskId: 'TASK-1', agentSessionId: other };
const expectedRevision = 'b'.repeat(64);
const selection = { ...target, action: 'set', model: 'neon', effort: 'high', expectedRevision };
const continuation = {
  provider: 'antigravity', cwd: '/synthetic/workspace', conversationId: 'private-synthetic-conversation',
  workstreamSpaceId: space, workstreamTaskId: target.workstreamTaskId, agentSessionId: other,
};

it('advertises only switch fields and requires a revision exactly when changing a selection', () => {
  assert.deepEqual(Object.keys(switchInput.shape).sort(), [
    'action', 'agentSessionId', 'effort', 'expectedRevision', 'model', 'orchestratorSessionId',
    'workstreamSpaceId', 'workstreamTaskId',
  ]);
  for (const request of [
    { ...target, action: 'show' }, { ...target, action: 'clear', expectedRevision }, selection,
    { ...target, action: 'set', expectedRevision, model: 'Gemini 4 Neon · High' },
    { ...target, action: 'set', expectedRevision, effort: 'xhigh' },
  ]) assert.deepEqual(switchRequest.parse(request), request);
  for (const invalid of [
    { ...target, action: 'show', expectedRevision }, { ...target, action: 'show', model: 'neon' },
    { ...target, action: 'clear' }, { ...selection, action: 'clear' },
    { ...target, action: 'set', expectedRevision }, { ...selection, expectedRevision: undefined },
    { ...selection, expectedRevision: 'A'.repeat(64) }, { ...selection, expectedRevision: 'a'.repeat(63) },
    { ...selection, workstreamSpaceId: '' },
    { ...selection, workstreamTaskId: undefined }, { ...selection, effort: 'ultra' },
    { ...selection, model: ' x' }, { ...selection, provider: 'grok' }, { ...selection, cwd: '/tmp' },
    { ...selection, conversationId: 'private' }, { ...selection, runId: 'private' },
    { ...selection, handoff: {} }, { ...selection, prompt: 'private' },
  ]) assert.equal(switchRequest.safeParse(invalid).success, false);
});

it('registers and verifies the distinct owner on show, set, replacement and clear for every prefix', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fbe-switch-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const hooks = JSON.parse(await readFile(new URL('../plugin/hooks/hooks.json', import.meta.url), 'utf8'));
  const groups = hooks.PreToolUse.filter((entry: { hooks: { command: string }[] }) =>
    entry.hooks.some(h => h.command.includes('route-context.mjs')));
  assert.equal(groups.length, 1);
  assert.equal(groups[0].hooks[0].onFailure, 'block');
  const matcher = new RegExp(groups[0].matcher);
  const requests = [
    { ...target, action: 'show' }, selection, { ...target, action: 'clear', expectedRevision },
    { ...target, action: 'set', effort: 'low', expectedRevision: 'e'.repeat(64) },
  ];
  for (const [i, request] of requests.entries()) {
    const tool_name = `${prefixes[i % prefixes.length]}harness_switch`;
    assert.equal(matcher.test(tool_name), true);
    const call = { tool_name, tool_input: request };
    assert.equal(runHook(dir, 'PreToolUse', call, other, true), '');
    assert.equal(await consumeSwitchActor(request, dir), false);
    assert.equal(runHook(dir, 'PreToolUse', call), '');
    assert.equal(await consumeSwitchActor(Object.fromEntries(Object.entries(request).reverse()), dir), true);
    assert.equal(await consumeSwitchActor(request, dir), false);
  }
  for (const tool_name of ['other__harness_switch', 'factory-external-acp__harness_switch_preview']) {
    assert.equal(matcher.test(tool_name), false);
    assert.equal(runHook(dir, 'PreToolUse', { tool_name, tool_input: selection }), '');
    assert.equal(await consumeSwitchActor(selection, dir), false);
  }
});

it('binds exact switch arguments, rejects invalid input, and never accepts a permission receipt instead', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fbe-switch-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const tool_name = `${prefixes[0]}harness_switch`;
  const request = { ...scope, action: 'show' };
  assert.equal(runHook(dir, 'PreToolUse', permission(request)), '');
  const legacyKey = createHash('sha256').update('harness_permissions\0')
    .update(JSON.stringify({ action: 'show', ...scope })).digest('hex');
  assert.deepEqual(await readdir(join(dir, 'permission-actors')), [legacyKey]);
  assert.equal(await consumeSwitchActor({ ...target, action: 'show' }, dir), false);
  assert.equal(await consumePermissionActor(request, dir), true);
  assert.equal(runHook(dir, 'PreToolUse', { tool_name, tool_input: { ...selection, expectedRevision: '' } }, owner, true), '');
  assert.equal(runHook(dir, 'PreToolUse', { tool_name, tool_input: selection }), '');
  for (const change of [
    { model: 'other' }, { effort: 'xhigh' }, { expectedRevision: 'd'.repeat(64) },
    { agentSessionId: 'another-wrapper' }, { workstreamTaskId: 'TASK-2' },
    { workstreamSpaceId: 'another-space' }, { orchestratorSessionId: 'another-owner' },
  ]) assert.equal(await consumeSwitchActor({ ...selection, ...change }, dir), false);
  assert.equal(await consumeSwitchActor({ ...target, action: 'clear', expectedRevision }, dir), false);
  const results = await Promise.all([consumeSwitchActor(selection, dir), consumeSwitchActor(selection, dir)]);
  assert.equal(results.filter(Boolean).length, 1);
});

it('binds only the explicit linked wrapper target and never includes prompt or defaulted settings', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fbe-continue-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const wire = { ...continuation, prompt: 'private-prompt-canary', waitSeconds: 4, interactive: true };
  for (const prefix of prefixes) {
    const call = { tool_name: `${prefix}harness_continue`, tool_input: wire };
    assert.equal(runHook(dir, 'PreToolUse', call, owner, true), '');
    assert.equal(await consumeContinuationActor(wire, dir), false);
    assert.equal(runHook(dir, 'PreToolUse', call, other), '');
    const proofs = join(dir, 'permission-actors');
    const key = createHash('sha256').update('harness_continue\0').update(JSON.stringify(continuation)).digest('hex');
    assert.deepEqual(await readdir(proofs), [key]);
    assert.match(await readFile(join(proofs, key), 'utf8'), new RegExp(`^\\d+:${key}$`));
    for (const change of [
      { provider: 'grok' }, { cwd: '/synthetic/./workspace' }, { conversationId: 'another' },
      { workstreamSpaceId: 'space-2' }, { workstreamTaskId: 'TASK-2' }, { agentSessionId: owner },
    ]) assert.equal(await consumeContinuationActor({ ...wire, ...change }, dir), false);
    assert.equal(await consumeContinuationActor(continuation, dir), true);
    assert.equal(await consumeContinuationActor(wire, dir), false);
  }
});

it('keeps partial or standalone continuations unproven and expires both new proof kinds', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fbe-continue-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const tool_name = `${prefixes[0]}harness_continue`;
  for (const key of Object.keys(continuation)) {
    const partial = { ...continuation, [key]: undefined };
    assert.equal(runHook(dir, 'PreToolUse', { tool_name, tool_input: partial }, other), '');
    assert.equal(await consumeContinuationActor(partial, dir), false);
  }
  assert.deepEqual(await readdir(dir), []);
  assert.equal(runHook(dir, 'PreToolUse', { tool_name, tool_input: continuation }, other), '');
  assert.equal(runHook(dir, 'PreToolUse', { tool_name: `${prefixes[0]}harness_switch`, tool_input: selection }), '');
  const now = Date.now();
  const validClock = t.mock.method(Date, 'now', () => now + 10_000);
  assert.equal(await consumeContinuationActor(continuation, dir), true);
  validClock.mock.restore();
  assert.equal(runHook(dir, 'PreToolUse', { tool_name, tool_input: continuation }, other), '');
  const now2 = Date.now();
  t.mock.method(Date, 'now', () => now2 + 30_001);
  assert.equal(await consumeContinuationActor(continuation, dir), false);
  assert.equal(await consumeSwitchActor(selection, dir), false);
});

const otherReviewId = '09f4a481-8cef-4511-8405-8a3ff2099cc9';
const review = {
  ...scope, workstreamTaskId: 'TASK-1', agentSessionId: other, reviewId: '09f4a481-8cef-4511-8405-8a3ff2099cc8',
};
const decision = { ...review, action: 'decide', decision: 'allow_once' };
const permission = (tool_input: object, prefix = prefixes[0]) => ({
  tool_name: `${prefix}harness_permissions`, tool_input,
});

it('requires a real matching hook invocation for each permission operation and accepts each name form', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fbe-actor-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const requests = [
    { ...scope, action: 'show' }, { ...scope, action: 'set', mode: 'human' },
    { ...scope, action: 'set', mode: 'orchestrator' },
    { ...review, action: 'inspect' }, decision, { ...decision, decision: 'deny' },
  ];
  assert.deepEqual(await readdir(dir), []);
  for (const [i, request] of requests.entries()) {
    const call = permission(request, prefixes[i % prefixes.length]);
    assert.equal(runHook(dir, 'PreToolUse', call, other, true), '');
    assert.equal(await consumePermissionActor(request, dir), false);
    assert.equal(runHook(dir, 'PreToolUse', call), '');
    assert.equal(await consumePermissionActor(Object.fromEntries(Object.entries(request).reverse()), dir), true);
    assert.equal(await consumePermissionActor(request, dir), false);
  }
  assert.deepEqual(await readdir(dir), ['permission-actors']);
});

it('binds every operation field and permits exactly one consumer, even under concurrent claims', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fbe-actor-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const call = permission(decision);
  assert.equal(runHook(dir, 'PreToolUse', call), '');
  assert.equal(runHook(dir, 'PreToolUse', call, owner, true), '');
  for (const mismatched of [
    { ...review, action: 'inspect' }, { ...decision, workstreamSpaceId: 'other-space' },
    { ...decision, orchestratorSessionId: 'other-owner' }, { ...decision, workstreamTaskId: 'TASK-2' },
    { ...decision, agentSessionId: 'other-agent' }, { ...decision, decision: 'deny' },
    { ...decision, reviewId: otherReviewId }, { ...decision, extra: true },
  ]) {
    assert.equal(await consumePermissionActor(mismatched, dir), false);
  }
  const proofs = join(dir, 'permission-actors');
  const entries = await readdir(proofs);
  assert.equal(entries.length, 1);
  const file = join(proofs, entries[0]!);
  assert.equal((await lstat(proofs)).mode & 0o777, 0o700);
  assert.equal((await lstat(file)).mode & 0o777, 0o600);
  const stored = `${entries[0]} ${await readFile(file, 'utf8')}`;
  for (const field of Object.values(decision)) assert.equal(stored.includes(field), false);
  const results = await Promise.all(Array.from({ length: 12 }, () => consumePermissionActor(decision, dir)));
  assert.equal(results.filter(Boolean).length, 1);
  assert.deepEqual(await readdir(proofs), []);
});

it('denies malformed permission proofs, untrusted stores and missing actor context', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fbe-actor-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const invalid of [
    { ...decision, prompt: 'private-marker' },
    { ...scope, action: 'set' }, { ...scope, action: 'show', decision: 'deny' },
    { ...decision, reviewId: 'not-a-review' }, { ...decision, decision: 'always' },
  ]) {
    assert.equal(runHook(dir, 'PreToolUse', permission(invalid), owner, true), '');
  }
  const call = permission(decision);
  assert.equal(runHook(dir, 'PreToolUse', { ...call, session_id: other }, owner, true), '');
  assert.equal(runHook(dir, 'PreToolUse', call, '', true), '');
  assert.equal(runHook('', 'PreToolUse', call, owner, true), '');
  assert.equal(runHook('relative', 'PreToolUse', call, owner, true), '');
  assert.equal(runHook(join(dir, 'missing'), 'PreToolUse', call, owner, true), '');
  assert.deepEqual(await readdir(dir), []);
  await symlink(dir, join(dir, 'permission-actors'));
  assert.equal(runHook(dir, 'PreToolUse', call, owner, true), '');
  assert.equal(await consumePermissionActor(decision, dir), false);
  assert.deepEqual(await readdir(dir), ['permission-actors']);
});

it('expires unconsumed proofs, removes stale files and keeps independent reviews separate', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fbe-actor-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const proofs = join(dir, 'permission-actors');
  const call = permission(decision);
  assert.equal(runHook(dir, 'PreToolUse', call), '');
  const now = Date.now();
  const clock = t.mock.method(Date, 'now', () => now + 30_001);
  assert.equal(await consumePermissionActor(decision, dir), false);
  clock.mock.restore();
  assert.deepEqual(await readdir(proofs), []);
  assert.equal(runHook(dir, 'PreToolUse', call), '');
  await utimes(join(proofs, (await readdir(proofs))[0]!), 1, 1);
  const second = { ...decision, reviewId: otherReviewId };
  assert.equal(runHook(dir, 'PreToolUse', permission(second)), '');
  assert.equal(await consumePermissionActor(decision, dir), false);
  assert.equal(runHook(dir, 'PreToolUse', call), '');
  assert.equal(await consumePermissionActor(second, dir), true);
  assert.equal(await consumePermissionActor(decision, dir), true);
  assert.deepEqual(await readdir(proofs), []);
});

it('does not transfer a proof across modes or trust a corrupted receipt', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fbe-actor-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const request = { ...scope, action: 'set', mode: 'human' };
  const proofs = join(dir, 'permission-actors');
  assert.equal(runHook(dir, 'PreToolUse', permission(request)), '');
  assert.equal(await consumePermissionActor({ ...request, mode: 'orchestrator' }, dir), false);
  await writeFile(join(proofs, (await readdir(proofs))[0]!), 'invalid');
  assert.equal(await consumePermissionActor(request, dir), false);
  assert.deepEqual(await readdir(proofs), []);
});

it('returns only a private, static reminder on start, resume, compact and later prompts', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fbe-context-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new RouteStore(dir, owner, space);
  await store.set(route);
  const before = await store.current();
  assert.ok(before);
  let reminder: string | undefined;
  for (const [event, input] of [
    ['SessionStart', { source: 'startup' }],
    ['SessionStart', { source: 'resume' }],
    ['SessionStart', { source: 'compact' }],
    ['UserPromptSubmit', { prompt: 'private-synthetic-prompt', transcript_path: '/private-transcript' }],
    ['UserPromptSubmit', 'not-json'],
  ] as const) {
    const raw = runHook(dir, event, input);
    const output = JSON.parse(raw);
    reminder ??= output.hookSpecificOutput.additionalContext;
    assert.deepEqual(output, {
      suppressOutput: true,
      hookSpecificOutput: { hookEventName: event, additionalContext: reminder },
    });
    assert.match(reminder!, /external-harness/);
    assert.match(reminder!, /harness_route.*current Workstream/);
    assert.ok(reminder!.length < 512);
    for (const hidden of [owner, space, before.routeId, route.model, route.effort, dir, 'private-synthetic-prompt', 'private-transcript']) {
      assert.equal(raw.includes(hidden), false);
    }
  }
  assert.deepEqual(await store.current(), before);
  await store.clear();
  assert.equal(runHook(dir, 'UserPromptSubmit', { prompt: 'next' }), '');
});

it('ignores untrusted scope, unrelated sessions, excluded events and invalid input', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fbe-context-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await new RouteStore(dir, owner, space).set(route);
  assert.equal(runHook(dir, 'UserPromptSubmit', { session_id: owner, workstreamSpaceId: space }, other), '');
  assert.equal(runHook(dir, 'SessionStart', { source: 'resume', session_id: other }), '');
  assert.equal(runHook(dir, 'SessionStart', { source: 'startup', calling_session_id: other }), '');
  assert.equal(runHook(dir, 'SessionStart', { source: 'clear' }), '');
  assert.equal(runHook(dir, 'SessionStart', '{'), '');
  assert.equal(runHook(dir, 'SessionStart', { source: 'resume', padding: 'x'.repeat(17_000) }), '');
  assert.equal(runHook(dir, 'PreToolUse', { tool_name: 'Task' }), '');
  assert.equal(runHook(dir, 'UserPromptSubmit', {}, ''), '');
  assert.equal(runHook('', 'UserPromptSubmit', {}), '');
  assert.equal(runHook('relative', 'UserPromptSubmit', {}), '');
  assert.equal(runHook(`${dir}/../${dir.split('/').at(-1)}`, 'UserPromptSubmit', {}), '');
});

it('stays silent for ambiguous and corrupt defaults', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fbe-context-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await new RouteStore(dir, owner, space).set(route);
  const second = new RouteStore(dir, owner, 'other-space');
  await second.set(route);
  assert.equal(runHook(dir, 'UserPromptSubmit', {}), '');
  await second.clear();
  const files = await readdir(dir, { recursive: true });
  const file = files.find(path => path.endsWith('default.json'));
  assert.ok(file);
  await writeFile(join(dir, file), 'private-synthetic-corrupt-data');
  assert.equal(runHook(dir, 'SessionStart', { source: 'compact' }), '');
});
