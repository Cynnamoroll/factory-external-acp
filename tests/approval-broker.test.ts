import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, mkdtemp, readdir, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { promisify } from 'node:util';
import {
  decideReview, inspectReview, publishReview, type ReviewAction, type ReviewBinding,
} from '../src/approval/broker.js';

const exec = promisify(execFile);
const binding = (): ReviewBinding => ({
  workstreamSpaceId: 'space', orchestratorSessionId: 'owner',
  workstreamTaskId: 'TASK-1', agentSessionId: 'wrapper', reviewId: randomUUID(),
});
const action = (ms = 10_000): ReviewAction => ({
  provider: 'antigravity', cwd: '/work', kind: 'edit', paths: ['draft.txt'],
  expiresAt: new Date(Date.now() + ms).toISOString(),
});

async function fixture(t: TestContext) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'fbe-review-')));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, 'private-data-'.repeat(10));
  async function publish(ref = binding(), request = action()) {
    const controller = new AbortController();
    t.after(() => controller.abort());
    let ready!: () => void;
    const listening = new Promise<void>(resolve => { ready = resolve; });
    const result = publishReview(root, ref, request, controller.signal, ready);
    await Promise.race([listening, result.then(() => assert.fail('Review ended before listening'))]);
    return { ref, result, controller, request };
  }
  return { dir, root, publish };
}

async function owner(root: string, ref: ReviewBinding, operation: 'allow_once' | 'disconnect' | 'uninspected') {
  const { stdout } = await exec(process.execPath, [
    '--import', 'tsx', '--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import { inspectReview, decideReview } from ${JSON.stringify(new URL('../src/approval/broker.ts', import.meta.url).href)};
      const [root, json, operation] = process.argv.slice(1);
      const ref = JSON.parse(json);
      if (operation === 'uninspected') {
        await assert.rejects(decideReview(root, ref, 'allow_once'));
      } else {
        const inspected = await inspectReview(root, ref);
        assert.deepEqual(inspected.paths, ['draft.txt']);
        assert.equal(inspected.kind, 'edit');
        if (operation === 'allow_once') await decideReview(root, ref, 'allow_once');
      }
      console.log('done');
    `, root, JSON.stringify(ref), operation,
  ], { timeout: 5000 });
  assert.equal(stdout.trim(), 'done');
}

describe('private one-use approval broker', { timeout: 8000 }, () => {
  it('requires the inspecting owner process and cleans the private socket under a long root', async (t) => {
    const { root, publish } = await fixture(t);
    const { ref, result } = await publish();
    const reviews = join(root, 'reviews');
    const [key] = await readdir(reviews);
    assert.match(key!, /^[a-f0-9]{64}$/);
    const directory = join(reviews, key!);
    assert.equal((await lstat(directory)).mode & 0o777, 0o700);
    const names = await readdir(directory);
    assert.equal(names.length, 1);
    const socket = await lstat(join(directory, names[0]!));
    assert.ok(socket.isSocket());
    assert.equal(socket.mode & 0o777, 0o600);
    await owner(root, ref, 'allow_once');
    assert.equal(await result, 'allow_once');
    assert.deepEqual(await readdir(reviews), []);
    await assert.rejects(inspectReview(root, ref));
    await assert.rejects(decideReview(root, ref, 'allow_once'));
  });

  it('rejects wrong bindings, uninspected and transferred decisions, and duplicate replies', async (t) => {
    const { root, publish } = await fixture(t);
    const { ref, result, request } = await publish();
    for (const key of Object.keys(ref)) {
      await assert.rejects(inspectReview(root, { ...ref, [key]: randomUUID() }));
    }
    await assert.rejects(decideReview(root, ref, 'allow_once'));
    await assert.rejects(decideReview(root, ref, 'deny'));
    assert.deepEqual(await inspectReview(root, ref), request);
    await owner(root, ref, 'uninspected');
    for (const key of Object.keys(ref)) {
      await assert.rejects(decideReview(root, { ...ref, [key]: randomUUID() }, 'allow_once'));
    }
    const replies = await Promise.allSettled([
      decideReview(root, ref, 'deny'), decideReview(root, ref, 'allow_once'),
    ]);
    assert.deepEqual(replies.map(r => r.status), ['fulfilled', 'rejected']);
    assert.equal(await result, 'deny');
  });

  it('isolates simultaneous requests and exposes only the bounded action snapshot', async (t) => {
    const { root, publish } = await fixture(t);
    const extra = { ...action(), conversationId: 'private', toolCallId: 'private', title: 'private' };
    const first = await publish(binding(), extra);
    const second = await publish(binding(), { ...action(), provider: 'grok', kind: 'execute', command: 'pwd', paths: [] });
    extra.paths.push('changed');
    const observed = await inspectReview(root, first.ref);
    assert.doesNotMatch(JSON.stringify(observed), /private|changed|title|toolCallId|conversationId/);
    observed.paths.push('another');
    assert.deepEqual((await inspectReview(root, first.ref)).paths, ['draft.txt']);
    assert.deepEqual(await inspectReview(root, second.ref), second.request);
    await decideReview(root, second.ref, 'allow_once');
    await decideReview(root, first.ref, 'deny');
    assert.equal(await first.result, 'deny');
    assert.equal(await second.result, 'allow_once');
  });

  it('rejects a second MCP server even inside the same owner process', async (t) => {
    const { root, publish } = await fixture(t);
    const { ref, result } = await publish();
    const first = new AbortController().signal;
    const other = new AbortController().signal;
    await inspectReview(root, ref, first);
    await assert.rejects(inspectReview(root, ref, other));
    await assert.rejects(decideReview(root, ref, 'allow_once', other));
    await assert.rejects(decideReview(root, ref, 'allow_once'));
    await decideReview(root, ref, 'deny', first);
    assert.equal(await result, 'deny');
  });

  it('denies when an inspecting process exits or the owner transport closes', async (t) => {
    const { root, publish } = await fixture(t);
    const first = await publish();
    await owner(root, first.ref, 'disconnect');
    assert.equal(await first.result, 'deny');
    const second = await publish();
    const lifetime = new AbortController();
    await inspectReview(root, second.ref, lifetime.signal);
    lifetime.abort();
    await assert.rejects(decideReview(root, second.ref, 'allow_once', lifetime.signal));
    assert.equal(await second.result, 'deny');
    assert.deepEqual(await readdir(join(root, 'reviews')), []);
  });

  it('rejects stale receipts after cancellation and expires without a decision', async (t) => {
    const { root, publish } = await fixture(t);
    const first = await publish();
    first.controller.abort();
    assert.equal(await first.result, 'deny');
    await assert.rejects(inspectReview(root, first.ref));
    const second = await publish();
    await inspectReview(root, second.ref);
    second.controller.abort();
    assert.equal(await second.result, 'deny');
    await assert.rejects(decideReview(root, second.ref, 'allow_once'));
    const expired = await publish(binding(), action(200));
    await inspectReview(root, expired.ref);
    assert.equal(await expired.result, 'deny');
    await assert.rejects(decideReview(root, expired.ref, 'allow_once'));
    assert.deepEqual(await readdir(join(root, 'reviews')), []);
  });

  it('does not publish invalid, stale, duplicate, overlong, or ineligible reviews', async (t) => {
    const { root, publish } = await fixture(t);
    const first = await publish();
    let announced = 0;
    const reject = async (ref: ReviewBinding, request: ReviewAction) => {
      assert.equal(await publishReview(root, ref, request, new AbortController().signal, () => { announced++; }), 'deny');
    };
    await reject(first.ref, action());
    await reject({ ...binding(), agentSessionId: '' }, action());
    await reject({ ...binding(), reviewId: '../bad' }, action());
    for (const invalid of [
      action(-1), action(130_000), { ...action(), provider: 'codex' }, { ...action(), provider: 'grok' },
      { ...action(), paths: ['a\nb'] }, { ...action(), paths: ['a'.repeat(4097)] },
    ]) await reject(binding(), invalid);
    assert.equal(announced, 0);
    await inspectReview(root, first.ref);
    await decideReview(root, first.ref, 'deny');
    assert.equal(await first.result, 'deny');
  });

  it('refuses unsafe storage without revealing a path or publishing a review', async (t) => {
    const { root, dir } = await fixture(t);
    await mkdir(root, { mode: 0o700 });
    await chmod(root, 0o777);
    const link = join(dir, 'link');
    await symlink(root, link);
    for (const bad of [root, link, 'relative', '/']) {
      const ref = binding();
      const decision = await publishReview(bad, ref, action(), new AbortController().signal, () => assert.fail());
      assert.equal(decision, 'deny');
      await assert.rejects(inspectReview(bad, ref), /^Error: Review unavailable/);
    }
  });
});
