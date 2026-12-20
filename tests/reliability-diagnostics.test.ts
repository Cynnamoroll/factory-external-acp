import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { TurnEvents } from '../src/acp/events.js';
import { ApprovalPolicy } from '../src/approval/index.js';
import { decideReview, inspectReview, publishReview } from '../src/approval/broker.js';
import { createDefaultRegistry } from '../src/adapters/registry.js';
import { AntigravityAdapter, HarnessRegistry } from '../src/adapters/index.js';
import { publicRecord } from '../src/mcp/delegation.js';
import { createHarnessMcpServer } from '../src/mcp/server.js';
import { Turn } from '../src/mcp/turn.js';
import { executeHarnessRun, RunStore } from '../src/runner/index.js';
import { ready } from './discovery-fixture.js';

const exec = promisify(execFile);
const provider = 'antigravity';
const conversationId = 'synthetic-session';
const success = { provider, conversationId, status: 'success' as const, exitCode: 0,
  durationSeconds: 0, response: '', stderr: '', toolCalls: [], deniedActions: [],
  warnings: [], rawEventsCount: 0 };

const canonicalTmp = realpathSync(tmpdir());
const tempRoot = async (prefix: string) => realpath(await mkdtemp(join(tmpdir(), prefix)));

test('runner rejection, controller rejection and safe reason survive saved status', async t => {
  const root = await tempRoot('fbe-diagnostics-');
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo');
  await exec('git', ['init', '-b', 'main', cwd]);
  const runStore = new RunStore({ baseDir: join(root, 'store') });
  const registry = createDefaultRegistry();
  const turn = new Turn({ provider, cwd, conversationId, interactive: true,
    review: () => { throw new Error('PRIVATE_REVIEW_ERROR'); } });
  t.after(turn.cancel);
  const stopped = new AbortController();
  const action = { cwd, conversationId, toolCallId: 'private-id', title: 'PRIVATE_ACTION',
    kind: 'execute', command: 'pwd', paths: [] };
  registry.run = async (_id, options, emit) => {
    emit?.({ provider, timestamp: '', type: 'init', conversationId });
    assert.equal(await options.onPermission!({ ...action, cwd: '/' }, stopped.signal), 'deny');
    assert.equal(await options.onPermission!(action, stopped.signal), 'deny');
    stopped.abort();
    assert.equal(await options.onPermission!(action, stopped.signal), 'deny');
    return { ...success, status: 'denied', deniedActions: [
      { action: 'PRIVATE_ACTION', displayName: 'PRIVATE_COMMAND', reason: 'review_not_approved' },
    ] };
  };
  const result = await executeHarnessRun({ provider, cwd, prompt: 'PRIVATE_PROMPT',
    onPermission: turn.onPermission, permissionDiagnostics: () => turn.permissionDiagnostics },
  { registry, runStore });
  assert.deepEqual(result.record.permissionDiagnostics,
    ['session_unverified', 'turn_stopping', 'review_unavailable', 'review_not_approved']);
  const saved = await runStore.getRun(result.runId);
  assert.deepEqual(saved?.permissionDiagnostics, result.record.permissionDiagnostics);
  assert.deepEqual(saved?.deniedActions, [{ action: 'Denied action', reason: 'review_not_approved' }]);
  const published = publicRecord(saved!);
  assert.ok('permissionDiagnostics' in published);
  assert.deepEqual(published.permissionDiagnostics, result.record.permissionDiagnostics);
  assert.doesNotMatch(JSON.stringify(saved), /PRIVATE_|private-id|pwd/);
});

test('local and swallowed completion sync failures persist without changing the provider outcome', async t => {
  const root = await tempRoot('fbe-signals-');
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo');
  await exec('git', ['init', '-b', 'main', cwd]);
  const runStore = new RunStore({ baseDir: join(root, 'store') });
  runStore.appendEventLog = async () => { throw new Error('PRIVATE_DISK_ERROR'); };
  const registry = createDefaultRegistry();
  registry.run = async (_id, _options, emit) => {
    emit?.({ provider, timestamp: '', type: 'init', conversationId });
    return { ...success, signals: ['provider_refused'] };
  };
  let syncFailed = false;
  const result = await executeHarnessRun({ provider, cwd, prompt: 'synthetic' }, {
    registry, runStore, taskSync: {
      onComplete() { syncFailed = true; },
      hasErrors: () => syncFailed,
    },
  });
  assert.equal(result.status, 'success');
  assert.deepEqual(result.record.runSignals, ['progress_not_saved', 'provider_refused', 'sync_failed']);
  const saved = await runStore.getRun(result.runId);
  assert.deepEqual(saved?.runSignals, result.record.runSignals);
  assert.doesNotMatch(JSON.stringify(saved), /PRIVATE_/);
  await writeFile(runStore.getRunPath(result.runId), JSON.stringify({ ...saved,
    permissionDiagnostics: ['review_disabled', 'PRIVATE_CODE', 'review_disabled'],
    runSignals: ['sync_failed', 'PRIVATE_CODE', 'sync_failed'],
    deniedActions: [{ action: 'Denied action', reason: 'PRIVATE_CODE' }],
  }));
  const filtered = await runStore.getRun(result.runId);
  assert.deepEqual(filtered?.permissionDiagnostics, ['review_disabled']);
  assert.deepEqual(filtered?.runSignals, ['sync_failed']);
  assert.equal(filtered?.deniedActions?.[0]?.reason, undefined);
});

test('provider refusal, cancellation, access and tool failures are not plugin denials', () => {
  for (const [stopReason, code] of [
    ['refusal', 'provider_refused'], ['cancelled', 'provider_cancelled'],
  ] as const) {
    const events = new TurnEvents(provider);
    events.complete({ stopReason });
    const result = events.finish(Date.now());
    assert.deepEqual(result.signals, [code]);
    assert.deepEqual(result.deniedActions, []);
  }
  const access = new TurnEvents(provider);
  access.result.status = 'auth_required';
  assert.deepEqual(access.finish(Date.now()).signals, ['access_required']);
  const tool = new TurnEvents(provider);
  tool.update({ sessionUpdate: 'tool_call', toolCallId: 'synthetic', kind: 'execute',
    title: 'Synthetic', status: 'failed' });
  assert.deepEqual(tool.finish(Date.now()).signals, ['tool_failed']);
  assert.deepEqual(tool.result.deniedActions, []);
});

test('Codex bridge denials retain no-escalation without offering review or tool-failure blame', () => {
  const events = new TurnEvents('codex');
  events.update({ sessionUpdate: 'tool_call', toolCallId: 'synthetic', kind: 'execute',
    title: 'Synthetic', status: 'failed', _meta: { 'factory/denied': true } });
  events.complete({ stopReason: 'cancelled' });
  const result = events.finish(Date.now());
  assert.equal(result.status, 'denied');
  assert.deepEqual(result.deniedActions, [{ action: 'execute', reason: 'no_escalation' }]);
  assert.equal(result.signals, undefined);
});

test('orchestrator verification distinguishes unavailable evidence from a mismatched owner', async t => {
  const root = await tempRoot('fbe-verify-');
  t.after(() => rm(root, { recursive: true, force: true }));
  const scope = { agentSessionId: randomUUID(), orchestratorSessionId: randomUUID(),
    workstreamSpaceId: randomUUID(), workstreamTaskId: 'TASK-1' };
  for (const unavailable of [true, false]) {
    const policy = new ApprovalPolicy({ env: { FBE_ROUTE_DATA: root }, execCommand: async () => {
      if (unavailable) throw new Error('PRIVATE');
      return { exitCode: 0, stderr: '', stdout: JSON.stringify({ sessionId: scope.agentSessionId,
        spaces: [{ spaceId: scope.workstreamSpaceId, mission: { ownerSessionId: randomUUID() } }] }) };
    } });
    const { review } = await policy.forTurn(scope, provider, true);
    const reports: string[] = [];
    const answer = await review!({ cwd: root, conversationId, kind: 'execute', command: 'pwd', paths: [],
      title: 'Synthetic', toolCallId: 'synthetic', reviewId: randomUUID(), expiresAt: new Date(Date.now() + 5000).toISOString() },
    new AbortController().signal, () => assert.fail('unexpected review'), code => reports.push(code));
    assert.equal(answer, 'deny');
    assert.deepEqual(reports, [unavailable ? 'review_unverified' : 'review_link_changed']);
  }
});

test('link changes and explicit review declines remain distinct from review startup failure', async t => {
  for (const code of ['review_link_changed', 'review_declined', 'review_lost'] as const) {
    const turn = new Turn({ provider, cwd: canonicalTmp, conversationId, interactive: true,
      review: async (_action, _signal, ready, report) => {
        ready(); report?.(code); return 'deny';
      } });
    t.after(turn.cancel);
    assert.equal(await turn.onPermission({ cwd: canonicalTmp, conversationId, toolCallId: 'synthetic',
      title: 'Synthetic', kind: 'execute', command: 'pwd', paths: [] }, new AbortController().signal), 'deny');
    assert.deepEqual(turn.permissionDiagnostics, [code, 'review_not_allowed']);
  }
});

test('real review broker reports explicit decline separately from an owner disconnect', async t => {
  const root = await tempRoot('fbe-review-diagnostics-');
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const disconnect of [false, true]) {
    const binding = { workstreamSpaceId: 'space', orchestratorSessionId: 'owner',
      workstreamTaskId: 'task', agentSessionId: 'wrapper', reviewId: randomUUID() };
    const lifetime = new AbortController();
    const owner = new AbortController();
    t.after(() => lifetime.abort());
    const reports: string[] = [];
    let listening!: () => void;
    const published = new Promise<void>(done => { listening = done; });
    const result = publishReview(root, binding, { provider, cwd: canonicalTmp, kind: 'execute',
      command: 'pwd', paths: [], expiresAt: new Date(Date.now() + 10_000).toISOString() },
    lifetime.signal, listening, code => reports.push(code));
    await published;
    await inspectReview(root, binding, owner.signal);
    if (disconnect) owner.abort();
    else await decideReview(root, binding, 'deny', owner.signal);
    assert.equal(await result, 'deny');
    assert.deepEqual(reports, [disconnect ? 'review_lost' : 'review_declined']);
  }
});

test('MCP polling, terminal reply and saved status expose only fixed diagnostic codes', async t => {
  const root = await tempRoot('fbe-mcp-diagnostics-');
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo');
  await exec('git', ['init', '-b', 'main', cwd]);
  const adapter = new AntigravityAdapter();
  ready(adapter);
  const registry = new HarnessRegistry([adapter]);
  let release!: () => void;
  const held = new Promise<void>(done => { release = done; });
  let published!: () => void;
  const diagnosticsReady = new Promise<void>(done => { published = done; });
  registry.run = async (_id, _options, emit) => {
    const events = new TurnEvents(provider, emit);
    emit?.({ provider, type: 'init', timestamp: '', conversationId });
    events.result.conversationId = conversationId;
    events.deny('PRIVATE_TOOL', 'execute', undefined, 'review_disabled');
    events.signal('tool_failed');
    published();
    await held;
    events.complete({ stopReason: 'end_turn' });
    return events.finish(Date.now());
  };
  const server = createHarnessMcpServer({ registry, runStore: new RunStore({ baseDir: join(root, 'store') }),
    probe: async () => ({ installed: true, source: 'path' }), spaceOptions: { env: {} } });
  const client = new Client({ name: 'reliability-test', version: '1' });
  const [local, remote] = InMemoryTransport.createLinkedPair();
  await server.connect(remote);
  await client.connect(local);
  t.after(async () => { release(); await client.close(); await server.close(); });
  const call = async (name: string, args: Record<string, unknown>) => {
    const reply = await client.callTool({ name, arguments: args });
    return JSON.parse((reply.content as Array<{ text: string }>)[0]!.text);
  };
  const running = await call('harness_run', { provider, cwd, prompt: 'synthetic', waitSeconds: 0 });
  await diagnosticsReady;
  const polling = await call('harness_wait', { runId: running.runId, waitSeconds: 0 });
  assert.deepEqual(polling.permissionDiagnostics, ['review_disabled']);
  assert.deepEqual(polling.runSignals, ['tool_failed']);
  const live = await call('harness_status', { runId: running.runId });
  assert.deepEqual(live.run.permissionDiagnostics, polling.permissionDiagnostics);
  assert.deepEqual(live.run.runSignals, polling.runSignals);
  release();
  const terminal = await call('harness_wait', { runId: running.runId, waitSeconds: 5 });
  const saved = await call('harness_status', { runId: running.runId });
  assert.equal(terminal.status, 'denied');
  assert.deepEqual(terminal.permissionDiagnostics, polling.permissionDiagnostics);
  assert.deepEqual(terminal.runSignals, polling.runSignals);
  assert.deepEqual(terminal.deniedActions, [{ action: 'execute', reason: 'review_disabled' }]);
  assert.deepEqual(saved.run.permissionDiagnostics, polling.permissionDiagnostics);
  assert.deepEqual(saved.run.runSignals, polling.runSignals);
  assert.deepEqual(saved.run.deniedActions, [{ action: 'Denied action', reason: 'review_disabled' }]);
  assert.doesNotMatch(JSON.stringify({ polling, terminal, saved }), /PRIVATE_TOOL/);
});
