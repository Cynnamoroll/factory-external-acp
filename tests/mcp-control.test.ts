import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { HarnessPermissionRequest } from '../src/adapters/types.js';
import { Turn } from '../src/mcp/turn.js';

const options = {
  provider: 'antigravity', cwd: '/tmp', conversationId: 'session', interactive: true,
};
const action: HarnessPermissionRequest = {
  conversationId: 'session', cwd: '/tmp', title: 'Run project tests', kind: 'execute',
  toolCallId: 'single', command: 'pnpm test', paths: [],
};
const signal = new AbortController().signal;

describe('One-turn Factory permissions', () => {
  it('never offers or accepts unregistered-provider decisions, even for eligible actions on an interactive turn', async (t) => {
    const turn = new Turn({ ...options, provider: 'unregistered-provider' });
    t.after(() => turn.cancel());
    for (const request of [action, { ...action, kind: 'edit', paths: ['/tmp/test.txt'], command: undefined }]) {
      const answer = turn.onPermission(request, signal);
      const snapshot = turn.snapshot();
      assert.equal(snapshot.permission, undefined);
      assert.equal(snapshot.status, 'running');
      assert.doesNotMatch(snapshot.nextStep, /ask|approve|harness_decide/i);
      assert.equal(await answer, 'deny');
      for (const decision of ['allow_once', 'deny'] as const) {
        assert.equal(turn.decide({ ...request, requestId: 'fake', decision }), false);
      }
    }
  });

  it('retains one-shot Grok decisions for eligible requests', async () => {
    const turn = new Turn({ ...options, provider: 'grok' });
    const answer = turn.onPermission(action, signal);
    const request = turn.snapshot().permission!;
    assert.equal(turn.decide({ ...request, decision: 'allow_once' }), true);
    assert.equal(await answer, 'allow_once');
    assert.equal(turn.decide({ ...request, decision: 'allow_once' }), false);
    turn.cancel();
  });

  it('never exposes Git, unknown, noninteractive, mismatched or overlapping requests', async () => {
    const turn = new Turn(options);
    for (const mismatch of [
      { command: 'git commit' }, { command: '/usr/bin/git push' }, { command: 'pnpm test && git push' },
      { command: undefined }, { kind: 'unknown' }, { title: '' }, { toolCallId: '' },
      { conversationId: 'another' }, { cwd: '/' },
    ]) {
      assert.equal(await turn.onPermission({ ...action, ...mismatch }, signal), 'deny');
      assert.equal(turn.snapshot().permission, undefined);
    }
    const unattended = new Turn({ ...options, interactive: false });
    assert.equal(await unattended.onPermission(action, signal), 'deny');
    unattended.cancel();
    const first = turn.onPermission(action, signal);
    const pending = turn.snapshot().permission!;
    assert.equal(await turn.onPermission({ ...action, toolCallId: 'second' }, signal), 'deny');
    assert.equal(turn.snapshot().permission?.requestId, pending.requestId);
    turn.cancel();
    assert.equal(await first, 'deny');
    assert.equal(turn.decide({ ...pending, decision: 'allow_once' }), false);
  });

  it('rejects stale decisions even if a conversation and tool ID are reused', async () => {
    const turn = new Turn(options);
    const next = new Turn(options);
    const controller = new AbortController();
    const permission = turn.onPermission(action, controller.signal);
    const old = turn.snapshot().permission!;
    controller.abort();
    assert.equal(await permission, 'deny');
    const renewed = next.onPermission(action, signal);
    assert.equal(next.decide({ ...old, decision: 'allow_once' }), false);
    next.cancel();
    turn.cancel();
    assert.equal(await renewed, 'deny');
  });

  it('expires an unanswered decision and stops an abandoned worker', async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
    const turn = new Turn(options);
    const permission = turn.onPermission(action, signal);
    const request = turn.snapshot().permission!;
    t.mock.timers.tick(120_000);
    assert.equal(await permission, 'deny');
    assert.equal(turn.snapshot().permission, undefined);
    assert.equal(turn.decide({ ...request, decision: 'allow_once' }), false);
    assert.equal(turn.controller.signal.aborted, false);
    t.mock.timers.tick(30_000);
    assert.equal(turn.controller.signal.aborted, true);
  });

  it('summarizes only observed progress without arguments, outputs or reasoning', () => {
    const turn = new Turn(options);
    const metadata = { timestamp: new Date().toISOString(), provider: options.provider };
    turn.onEvent({
      ...metadata, type: 'tool_start', toolName: 'execute', parameters: { command: 'pnpm test' },
    });
    assert.match(turn.snapshot().progress, /pnpm test/);
    turn.onEvent({ ...metadata, type: 'text_delta', text: 'PRIVATE' });
    turn.onEvent({
      ...metadata, type: 'tool_end', toolName: 'execute', output: 'PRIVATE',
      parameters: { command: 'pnpm test PRIVATE' }, error: { message: 'PRIVATE' },
    });
    assert.match(turn.snapshot().progress, /failed/);
    assert.doesNotMatch(JSON.stringify(turn.snapshot()), /PRIVATE/);
    turn.cancel();
  });

  it('renews the idle timer on live progress events and still cancels after 150s of silence', (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
    const turn = new Turn(options);
    const metadata = { timestamp: new Date().toISOString(), provider: options.provider };
    for (let i = 0; i < 4; i++) {
      t.mock.timers.tick(60_000);
      turn.onEvent({ ...metadata, type: 'text_delta', text: 'working' });
      assert.equal(turn.controller.signal.aborted, false);
    }
    t.mock.timers.tick(149_000);
    assert.equal(turn.controller.signal.aborted, false);
    t.mock.timers.tick(1_000);
    assert.equal(turn.controller.signal.aborted, true);
  });
});
