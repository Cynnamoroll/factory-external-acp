import assert from 'node:assert/strict';
import { link, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it, type TestContext } from 'node:test';
import type { ToolCallUpdate } from '@agentclientprotocol/sdk/unstable';
import type { HarnessPermissionRequest } from '../src/adapters/types.js';
import { decidePermission, inspectFileContent } from '../src/acp/permissions.js';

async function fixture(t: TestContext) {
  const cwd = await mkdtemp(join(tmpdir(), 'fbe-native-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const path = join(cwd, 'notes.txt');
  await writeFile(path, 'before');
  const { zRequestPermissionRequest } = await import(new URL(
    './schema/zod.gen.js', import.meta.resolve('@agentclientprotocol/sdk/unstable'),
  ).href);
  const check = async (kind: ToolCallUpdate['kind'], rawInput: unknown, eligible: boolean,
    extra: Partial<ToolCallUpdate> = {}, provider = 'antigravity', duringReview?: () => Promise<void>) => {
    const request = zRequestPermissionRequest.parse({
      sessionId: 'fixture',
      options: [{ kind: 'allow_once', optionId: 'yes', name: 'Once' },
        { kind: 'reject_once', optionId: 'no', name: 'No' }],
      toolCall: { toolCallId: 'opaque', kind, rawInput, ...extra },
    });
    const seen = new Set<string>();
    const reviews: HarnessPermissionRequest[] = [];
    const decide = () => decidePermission(request, { cwd, prompt: '', onPermission: async action => {
      reviews.push(action);
      await duringReview?.();
      return 'allow_once';
    } }, new AbortController().signal, seen, undefined, provider);
    assert.deepEqual((await decide()).outcome, { outcome: 'selected', optionId: eligible ? 'yes' : 'no' });
    assert.deepEqual((await decide()).outcome, { outcome: 'selected', optionId: 'no' });
    assert.equal(reviews.length, eligible || duringReview ? 1 : 0);
    if (reviews.length) {
      assert.equal(reviews[0]!.kind, kind);
      assert.equal(reviews[0]!.command, kind === 'execute' ? 'pwd' : undefined);
      assert.deepEqual(reviews[0]!.paths, kind === 'execute' ? [] : [path]);
      assert.doesNotMatch(JSON.stringify(reviews), /PRIVATE|before|opaque/);
    }
  };
  return { cwd, path, check };
}

it('reviews a replacement with a same-file snippet or full-file preview only once', async t => {
  const { path, check } = await fixture(t);
  const raw = { Path: path, Target: 'before', Replacement: 'PRIVATE' };
  const diff = { type: 'diff' as const, path, oldText: 'before', newText: 'PRIVATE' };
  const locations = [{ path, line: 1 }];
  await check('edit', raw, true, { locations, content: [diff] });
  const full = { ...diff, oldText: 'prefix\nbefore\nsuffix', newText: 'prefix\nPRIVATE\nsuffix', _meta: null };
  await check('edit', raw, true, { locations, content: [full] });
  await check('edit', raw, false, { locations, content: [diff], rawOutput: {} });
  await check('edit', raw, false, { locations, content: [diff], _meta: {} });
  await check('edit', raw, false, { locations: [{ path: 'other' }], content: [diff] });
  await check('edit', raw, false, { content: [diff] }, 'other');
  await check('edit', raw, false, { locations, content: [diff] }, 'antigravity', async () => {
    await rename(path, `${path}.original`);
    await writeFile(path, 'before');
  });
});

it('distinguishes a reviewer denial from malformed replacement previews', async t => {
  const { cwd, path } = await fixture(t);
  const diff = { type: 'diff', path, oldText: 'before', newText: 'PRIVATE' };
  const run = async (content: unknown[], expected: 'review' | 'multiple' | 'other' | 'other_diff' | 'same_target_diff') => {
    const toolCall: ToolCallUpdate = { toolCallId: 'operation', kind: 'edit', locations: [{ path }],
      rawInput: { Path: path, Target: 'before', Replacement: 'PRIVATE' }, content: content as ToolCallUpdate['content'] };
    let reviews = 0;
    const failures: string[][] = [];
    const result = await decidePermission({ sessionId: 'fixture', toolCall, options: [
      { kind: 'allow_once', optionId: 'yes', name: 'Once' }, { kind: 'reject_once', optionId: 'no', name: 'No' },
    ] }, { cwd, prompt: '', onPermission: async () => { reviews++; return 'deny'; } },
    new AbortController().signal, new Set(), undefined, 'antigravity',
    (reason, gate) => failures.push([reason, gate ?? '']));
    assert.deepEqual(result.outcome, { outcome: 'selected', optionId: 'no' });
    assert.equal(reviews, expected === 'review' ? 1 : 0);
    assert.deepEqual(failures, [expected === 'review' ? ['review_not_approved', ''] : ['request_unrecognized', 'file_content']]);
    if (expected !== 'review') {
      const evidence = inspectFileContent(toolCall, cwd);
      assert.equal(evidence?.preview, expected);
      assert.equal(evidence?.metadata, !!(content[0] as typeof diff & { _meta?: unknown })._meta);
      assert.doesNotMatch(JSON.stringify(evidence), /PRIVATE|before|notes\.txt/);
    }
  };
  await run([diff], 'review');
  await run([diff, diff], 'multiple');
  await run([{ type: 'terminal', terminalId: 'other' }], 'other');
  await run([{ ...diff, path: 'another.txt' }], 'other_diff');
  for (const extra of [{ _meta: {} }, { unknown: true }, { oldText: '\0' }, { newText: '\u001b' },
    { newText: [] }, { oldText: '\ud800' }, { newText: '\udc00' }]) await run([{ ...diff, ...extra }], 'same_target_diff');
  for (const oldText of [null, undefined, 42, {}]) await run([{ ...diff, oldText }], 'other_diff');
});

const shell = { CommandLine: 'pwd', WaitMsBeforeAsync: 10000, toolSummary: 'PRIVATE summary' };

it('reviews the native shell command, not its summary', async t => {
  const { check } = await fixture(t);
  await check('execute', shell, true);
  await check('execute', { ...shell, Cwd: '.' }, true);
  await check('execute', { ...shell, BypassSandbox: false, IsDaemon: false, NotificationTimeoutSeconds: 5 }, true);
});

it('rejects ambiguous, escalated and malformed command requests', async t => {
  const { check } = await fixture(t);
  for (const extra of [
    { CommandLine: 'git push' }, { command: 'pwd' }, { Path: 'notes.txt' }, { Cwd: '..' },
    { toolSummary: { command: 'pwd' } }, { WaitMsBeforeAsync: '1000' }, { env: {} },
    { BypassSandbox: true }, { IsDaemon: true }, { IsDaemon: 'false' }, { NotificationTimeoutSeconds: -1 },
  ]) await check('execute', { ...shell, ...extra }, false);
  await check('execute', shell, false, {}, 'other');
  await check('execute', shell, false, { locations: [{ path: 'notes.txt' }] });
  await check('execute', shell, false, { _meta: { command: 'pwd' } });
});

it('reviews one native read or replacement without disclosing text', async t => {
  const { path, check } = await fixture(t);
  const location = { locations: [{ path, line: 1 }] };
  await check('read', { Path: path, StartLine: 1, EndLine: 5 }, true, location);
  await check('read', { Path: path, ByteOffset: 0 }, true);
  await check('edit', { Path: path, Target: 'before', Replacement: 'PRIVATE' }, true, location);
});

it('rejects conflicting native targets, unknown instructions and mixed operations', async t => {
  const { path, check } = await fixture(t);
  const edit = { Path: path, Target: 'before', Replacement: 'PRIVATE' };
  for (const extra of [{ path }, { Path: '../escape' }, { destination: path }, { CommandLine: 'pwd' },
    { Target: '' }, { Replacement: {} }, { Content: 'PRIVATE' }]) await check('edit', { ...edit, ...extra }, false);
  await check('edit', edit, false, { locations: [{ path: join(path, 'other') }] });
  await check('edit', edit, false, { locations: [{ path }, { path }] });
  for (const extra of [{ StartLine: -1 }, { ByteOffset: '1' }, { StartLine: 3, EndLine: 2 },
    { TargetFile: path }, { depth: 2 }, { Content: 'PRIVATE' }]) await check('read', { Path: path, ...extra }, false);
});

it('reviews a single native overwrite or creation with a matching ACP diff', async t => {
  const { path, check } = await fixture(t);
  const write = { Path: path, Content: 'PRIVATE\n', Overwrite: true };
  const preview = { type: 'diff' as const, path, oldText: 'before', newText: write.Content };
  await check('edit', write, true, { locations: [{ path }], content: [preview] });
  await rm(path);
  await check('edit', { ...write, Overwrite: false }, true,
    { locations: [{ path, line: 1 }], content: [{ ...preview, oldText: null }] });
  await check('edit', { Path: path, Content: write.Content }, true);
});

it('rejects unrelated, malformed or conflicting write previews and destinations', async t => {
  const { path, check } = await fixture(t);
  const write = { Path: path, Content: 'PRIVATE\n', Overwrite: true };
  const diff = { type: 'diff' as const, path, oldText: 'before', newText: write.Content };
  for (const extra of [{ path }, { Path: '../escape' }, { Overwrite: 'true' }, { Append: true },
    { Content: ['PRIVATE'] }, { Content: '\0' }, { Cwd: '/' }, { CommandLine: 'pwd' }, { ArtifactMetadata: {} }]) {
    await check('edit', { ...write, ...extra }, false);
  }
  for (const content of [[{ ...diff, path: `${path}.other` }], [diff, diff], [{ ...diff, newText: 'other' }],
    [{ ...diff, _meta: {} }]]) await check('edit', write, false, { content });
  await check('edit', write, false, { locations: [{ path: `${path}.other` }], content: [diff] });
  await check('edit', write, false, { rawOutput: {} });
  await check('edit', { ...write, Overwrite: false }, false);
  await check('edit', write, false, {}, 'other');
  await link(path, `${path}.link`);
  await check('edit', write, false);
  await rm(path);
  await symlink(`${path}.link`, path);
  await check('edit', write, false);
});

it('rechecks the exact write destination after review', async t => {
  const { path, check } = await fixture(t);
  const write = { Path: path, Content: 'PRIVATE', Overwrite: true };
  await check('edit', write, false, {}, 'antigravity', () => link(path, `${path}.link`));
  await rm(path);
  await check('edit', write, false, {}, 'antigravity', () => writeFile(path, 'changed'));
});
