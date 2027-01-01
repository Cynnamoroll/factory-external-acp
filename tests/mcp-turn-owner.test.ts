import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { decidePermission } from '../src/acp/permissions.js';
import type { HarnessPermissionDecision, HarnessPermissionRequest } from '../src/adapters/types.js';
import { Turn, type ReviewHandler } from '../src/mcp/turn.js';
import { canonicalTempDir } from './temp-dir.js';

const options = { provider: 'antigravity', cwd: realpathSync('/tmp'), conversationId: 'session', interactive: true };
const action: HarnessPermissionRequest = {
  cwd: options.cwd, conversationId: options.conversationId, toolCallId: 'private-tool-id',
  title: 'Private operation', command: 'pnpm test', kind: 'execute', paths: [],
};
const signal = new AbortController().signal;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function broker() {
  const calls: {
    request: Parameters<ReviewHandler>[0]; signal: AbortSignal; ready(): void; answer(d: HarnessPermissionDecision): void;
  }[] = [];
  const review: ReviewHandler = (request, signal, ready) => new Promise(answer => {
    calls.push({ request, signal, ready, answer });
  });
  return { review, calls };
}

describe('Orchestrator turn decisions', () => {
  it('publishes a reference only when ready and waits without spinning after notification', async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
    const { review, calls } = broker();
    const turn = new Turn({ ...options, review });
    t.after(turn.cancel);
    const decision = turn.onPermission(action, signal);
    const call = calls[0]!;
    const preparing = turn.snapshot();
    assert.equal(preparing.status, 'running');
    assert.equal(preparing.permission, undefined);
    assert.equal(preparing.reviewId, undefined);
    const first = turn.wait(25, signal);
    call.ready();
    await first;
    assert.equal(turn.snapshot(false).progress, 'Waiting for approval');
    let firstNotice = false;
    void turn.wait(25, signal).then(() => { firstNotice = true; });
    await Promise.resolve();
    assert.ok(firstNotice, 'A status-only read must not consume the first wrapper notice');
    const notice = turn.snapshot();
    assert.equal(notice.status, 'permission_required');
    assert.equal(notice.approvalMode, 'orchestrator');
    assert.equal(notice.reviewId, call.request.reviewId);
    assert.equal(Date.parse(notice.expiresAt!), Date.now() + 120_000);
    assert.equal('permission' in notice, false);
    assert.doesNotMatch(JSON.stringify(notice), /private|pnpm|requestId|toolCallId|harness_decide|\/tmp/i);
    assert.equal(turn.decide({ ...action, requestId: notice.reviewId!, decision: 'allow_once' }), false);
    assert.equal(await turn.onPermission({ ...action, toolCallId: 'overlap' }, signal), 'deny');
    assert.equal(calls.length, 1);
    let returned = false;
    const waiting = turn.wait(20, signal).then(() => { returned = true; });
    call.ready();
    t.mock.timers.tick(19_999);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(returned, false);
    t.mock.timers.tick(1);
    await waiting;
    const wake = turn.wait(25, signal);
    call.answer('allow_once');
    assert.equal(await decision, 'allow_once');
    await wake;
    assert.ok(call.signal.aborted);
    assert.equal(turn.snapshot().status, 'running');
  });

  it('keeps simultaneous turns separate and rejects an old review on a new request', async t => {
    const { review, calls } = broker();
    const first = new Turn({ ...options, review });
    const second = new Turn({ ...options, provider: 'grok', review });
    t.after(first.cancel);
    t.after(second.cancel);
    const cancelled = new AbortController();
    const old = first.onPermission(action, cancelled.signal);
    const parallel = second.onPermission(action, signal);
    cancelled.abort();
    assert.equal(await old, 'deny');
    assert.ok(calls[0]!.signal.aborted);
    const current = first.onPermission({ ...action, toolCallId: 'next' }, signal);
    calls[0]!.ready();
    calls[0]!.answer('allow_once');
    assert.equal(first.snapshot().status, 'running');
    calls[1]!.ready();
    calls[2]!.ready();
    assert.equal(new Set(calls.map(c => c.request.reviewId)).size, 3);
    calls[1]!.answer('allow_once');
    assert.equal(await parallel, 'allow_once');
    assert.equal(first.snapshot().reviewId, calls[2]!.request.reviewId);
    calls[2]!.answer('deny');
    assert.equal(await current, 'deny');
    assert.equal(first.permissionExpired, false);
    assert.equal(second.permissionExpired, false);
  });

  it('denies if a broker cannot publish, disconnects, or fails during setup', async t => {
    for (const review of [
      async () => 'allow_once',
      () => { throw new Error('unavailable'); },
      async (_request, _signal, ready) => { ready(); throw new Error('disconnected'); },
    ] satisfies ReviewHandler[]) {
      const turn = new Turn({ ...options, review });
      t.after(turn.cancel);
      assert.equal(await turn.onPermission(action, signal), 'deny');
      assert.equal(turn.snapshot().reviewId, undefined);
      assert.equal(turn.snapshot().permission, undefined);
    }
  });

  it('aborts the review on expiry, stop, finish, or disconnected wait and refuses late grants', async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
    for (const reason of ['expiry', 'stop', 'finish', 'disconnect']) {
      const { review, calls } = broker();
      const turn = new Turn({ ...options, review });
      t.after(turn.cancel);
      const pending = turn.onPermission(action, signal);
      const call = calls[0]!;
      call.ready();
      assert.equal(turn.snapshot().status, 'permission_required');
      const controller = new AbortController();
      const wait = turn.wait(25, controller.signal);
      if (reason === 'expiry') t.mock.timers.tick(120_000);
      if (reason === 'stop') turn.cancel();
      if (reason === 'finish') turn.finish({ status: 'error' });
      if (reason === 'disconnect') controller.abort();
      call.answer('allow_once');
      assert.equal(await pending, 'deny', reason);
      assert.equal(turn.permissionExpired, reason === 'expiry', reason);
      await wait;
      assert.ok(call.signal.aborted, reason);
      assert.equal(turn.snapshot().reviewId, undefined);
    }
  });

  it('distinguishes the earlier ACP permission deadline from an upstream turn timeout', async t => {
    const deadline = new AbortController();
    t.mock.method(AbortSignal, 'timeout', (ms: number) => {
      assert.equal(ms, 120_000);
      return deadline.signal;
    });
    for (const reason of ['turn', 'permission']) {
      const turn = new Turn(options);
      t.after(turn.cancel);
      const parent = new AbortController();
      const pending = decidePermission({
        sessionId: options.conversationId,
        toolCall: { toolCallId: action.toolCallId, title: action.title, kind: 'execute', rawInput: { command: 'pnpm test' } },
        options: [
          { kind: 'allow_once', optionId: 'allow', name: 'Once' },
          { kind: 'reject_once', optionId: 'deny', name: 'Deny' },
        ],
      }, { cwd: options.cwd, prompt: 'fixture', onPermission: turn.onPermission }, parent.signal, new Set());
      assert.equal(turn.snapshot().status, 'permission_required');
      const timeout = new DOMException('Timeout', 'TimeoutError');
      (reason === 'permission' ? deadline : parent).abort(timeout);
      const { outcome } = await pending;
      assert.deepEqual(outcome, reason === 'permission'
        ? { outcome: 'selected', optionId: 'deny' } : { outcome: 'cancelled' });
      assert.equal(turn.permissionExpired, reason === 'permission');
      assert.equal(turn.controller.signal.aborted, false);
    }
  });

  it('rejects changed actions and rechecks path eligibility after the owner decision', async t => {
    const cwd = await canonicalTempDir('fbe-owner-');
    t.after(() => rm(cwd, { recursive: true, force: true }));
    const { review, calls } = broker();
    const turn = new Turn({ ...options, cwd, review });
    t.after(turn.cancel);
    const request = { ...action, cwd };
    const changed = turn.onPermission(request, signal);
    calls[0]!.ready();
    request.command = 'pwd';
    calls[0]!.answer('allow_once');
    assert.equal(await changed, 'deny');
    const file = { ...action, cwd, toolCallId: 'edit-1', command: undefined, kind: 'edit', paths: ['file.txt'] };
    const edit = turn.onPermission(file, signal);
    calls[1]!.ready();
    await symlink('other.txt', join(cwd, 'file.txt'));
    calls[1]!.answer('allow_once');
    assert.equal(await edit, 'deny');
  });

  it('never sends ineligible actions, unknown providers, or noninteractive requests to the broker', async t => {
    let calls = 0;
    const review: ReviewHandler = async (_, __, ready) => { calls++; ready(); return 'allow_once'; };
    for (const overrides of [{ provider: 'unregistered-provider' }, { provider: 'other' }, { interactive: false }, { conversationId: undefined }]) {
      const turn = new Turn({ ...options, ...overrides, review });
      t.after(turn.cancel);
      assert.equal(await turn.onPermission(action, signal), 'deny');
    }
    const grok = new Turn({ ...options, provider: 'grok', review });
    t.after(grok.cancel);
    for (const kind of ['read', 'edit']) {
      assert.equal(await grok.onPermission({ ...action, kind, command: undefined, paths: ['file.txt'] }, signal), 'deny');
    }
    for (const invalid of [{ command: 'git commit' }, { cwd: '/' }, { conversationId: 'other' }]) {
      assert.equal(await grok.onPermission({ ...action, ...invalid }, signal), 'deny');
    }
    assert.equal(calls, 0);
  });

  it('consumes a human choice once and waits for a bounded positive opt-out check', async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
    for (const outcome of ['valid', 'changed', 'failed', 'expired', 'cancelled']) {
      const check = deferred<boolean>();
      const turn = new Turn({ ...options, verifyHuman: async () => {
        if (outcome === 'failed') throw new Error('unavailable');
        return check.promise;
      } });
      t.after(turn.cancel);
      const decision = turn.onPermission(action, signal);
      const reply = { ...turn.snapshot().permission!, decision: 'allow_once' as const };
      assert.ok(turn.decide(reply));
      assert.equal(turn.decide(reply), false);
      assert.equal(turn.snapshot().permission, undefined);
      await Promise.resolve();
      if (outcome === 'expired') t.mock.timers.tick(120_000);
      if (outcome === 'cancelled') turn.cancel();
      check.resolve(outcome !== 'changed');
      assert.equal(await decision, outcome === 'valid' ? 'allow_once' : 'deny', outcome);
      assert.equal(turn.permissionExpired, outcome === 'expired', outcome);
      assert.equal(turn.permissionDiagnostics.includes('review_link_changed'), outcome === 'changed', outcome);
      assert.equal(turn.permissionDiagnostics.includes('review_unverified'), outcome === 'failed', outcome);
    }
  });
});
