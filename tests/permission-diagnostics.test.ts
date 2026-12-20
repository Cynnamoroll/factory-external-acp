import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Turn, type ReviewHandler } from '../src/mcp/turn.js';
import { decidePermission } from '../src/acp/permissions.js';
import { publishReview, inspectReview, decideReview } from '../src/approval/broker.js';

const canonicalTmp = realpathSync(tmpdir());
const settings = { provider: 'antigravity', cwd: canonicalTmp, conversationId: 'fixture-session', interactive: true };
const action = { cwd: canonicalTmp, conversationId: 'fixture-session', toolCallId: 'fixture-tool',
  title: 'Fixture action', kind: 'execute', command: 'pwd', paths: [] };
const signal = new AbortController().signal;

test('eligible synthetic linked action reaches one private review and consumes one decision', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'fbe-local-review-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const scope = { workstreamSpaceId: 'fixture-space', orchestratorSessionId: 'fixture-owner',
    workstreamTaskId: 'TASK-fixture', agentSessionId: 'fixture-wrapper' };
  let published!: () => void;
  const listening = new Promise<void>(done => { published = done; });
  let binding: typeof scope & { reviewId: string };
  let reviews = 0;
  const turn = new Turn({ ...settings, review: (request, lifetime, ready) => {
    reviews++;
    binding = { ...scope, reviewId: request.reviewId };
    return publishReview(root, binding, { provider: 'antigravity', cwd: request.cwd,
      kind: request.kind, command: request.command, paths: request.paths, expiresAt: request.expiresAt },
    lifetime, () => { ready(); published(); });
  } });
  t.after(turn.cancel);
  const decision = decidePermission({
    sessionId: action.conversationId,
    toolCall: { toolCallId: action.toolCallId, title: action.title, kind: 'execute', rawInput: { command: action.command } },
    options: [{ kind: 'allow_once', optionId: 'fixture-allow', name: 'Once' },
      { kind: 'reject_once', optionId: 'fixture-deny', name: 'Deny' }],
  }, { cwd: action.cwd, prompt: 'synthetic', onPermission: turn.onPermission }, signal, new Set());
  await listening;
  const notice = turn.snapshot();
  assert.equal(notice.status, 'permission_required');
  assert.equal(notice.approvalMode, 'orchestrator');
  assert.ok(notice.expiresAt);
  assert.doesNotMatch(JSON.stringify(notice), /fixture-tool|pwd|Fixture action/);
  assert.equal(turn.snapshot().reviewId, notice.reviewId);
  assert.equal(reviews, 1);
  await inspectReview(root, binding!);
  await decideReview(root, binding!, 'allow_once');
  assert.deepEqual((await decision).outcome, { outcome: 'selected', optionId: 'fixture-allow' });
  assert.deepEqual(turn.permissionSummary(), {});
  await assert.rejects(decideReview(root, binding!, 'allow_once'));
});

test('pre-ready failure survives final serialization without exception or action contents', async t => {
  const reviews: ReviewHandler[] = [
    () => { throw new Error('SYNTHETIC_PRIVATE_DETAIL'); },
    async () => { throw new Error('SYNTHETIC_PRIVATE_DETAIL'); },
    async () => 'deny',
    async () => 'allow_once',
  ];
  for (const review of reviews) {
    const turn = new Turn({ ...settings, review });
    t.after(turn.cancel);
    assert.equal(await turn.onPermission(action, signal), 'deny');
    turn.finish({ status: 'denied' });
    const summary = JSON.parse(JSON.stringify(turn.permissionSummary()));
    assert.deepEqual(summary, { permissionDiagnostics: ['review_unavailable'] });
    assert.deepEqual(turn.snapshot().permissionDiagnostics, summary.permissionDiagnostics);
    assert.doesNotMatch(JSON.stringify(summary), /SYNTHETIC_PRIVATE_DETAIL|fixture|pwd|\/tmp/);
    assert.equal(turn.snapshot().reviewId, undefined);
  }
});

test('ineligible requests still fail closed before any review and diagnostics stay bounded', async t => {
  let reviews = 0;
  const turn = new Turn({ ...settings, review: async (_r, _s, ready) => {
    reviews++; ready(); return 'allow_once';
  } });
  t.after(turn.cancel);
  for (let i = 0; i < 10; i++) {
    for (const override of [{ command: 'git commit' }, { cwd: '/' }, { conversationId: 'other' }]) {
      assert.equal(await turn.onPermission({ ...action, ...override }, signal), 'deny');
    }
  }
  assert.equal(reviews, 0);
  assert.deepEqual(turn.permissionDiagnostics, ['request_not_reviewable']);
  turn.permissionDiagnostics.push('permission_expired');
  assert.deepEqual(turn.permissionDiagnostics, ['request_not_reviewable']);
});

test('ready denial is not reported as unavailable and remains redacted', async t => {
  const turn = new Turn({ ...settings, review: async (_r, _s, ready) => {
    ready(); return 'deny';
  } });
  t.after(turn.cancel);
  assert.equal(await turn.onPermission(action, signal), 'deny');
  assert.deepEqual(turn.permissionSummary(), { permissionDiagnostics: ['review_not_allowed'] });
});

test('permission expiry and cancellation keep distinct fixed codes', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  for (const expired of [true, false]) {
    const turn = new Turn({ ...settings, review: (_r, _s, ready) => {
      ready(); return new Promise(() => {});
    } });
    t.after(turn.cancel);
    const result = turn.onPermission(action, signal);
    if (expired) t.mock.timers.tick(120_000);
    else turn.cancel();
    assert.equal(await result, 'deny');
    assert.deepEqual(turn.permissionDiagnostics, [expired ? 'permission_expired' : 'permission_cancelled']);
    assert.equal(turn.permissionSummary().permissionExpired, expired ? true : undefined);
  }
});
