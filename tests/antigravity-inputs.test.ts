import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it, type TestContext } from 'node:test';
import type { Stream, ToolCallUpdate } from '@agentclientprotocol/sdk/unstable';
import type { HarnessPermissionRequest } from '../src/adapters/types.js';
import type { PermissionDenialReason } from '../src/acp/diagnostics.js';
import { checkPreviewFields, editIdentity } from '../src/acp/antigravity-input.js';
import { decidePermission, inspectFileContent } from '../src/acp/permissions.js';

async function fixture(t: TestContext) {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), 'fbe-native-')));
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

it('reviews verified multi-hunk Antigravity edits once and rechecks identity before grant', async t => {
  const { cwd, path, check } = await fixture(t);
  const body = 'header\nALPHA_BEFORE\nmid\nBETA_BEFORE\nfooter\n';
  await writeFile(path, body);
  const chunkA = { Target: 'ALPHA_BEFORE', Replacement: 'PRIVATE_A' };
  const chunkB = { Target: 'BETA_BEFORE', Replacement: 'PRIVATE_B' };
  const diffA = { type: 'diff' as const, path, oldText: 'ALPHA_BEFORE', newText: 'PRIVATE_A' };
  const diffB = { type: 'diff' as const, path, oldText: 'BETA_BEFORE', newText: 'PRIVATE_B' };
  const raw = { Path: path, Edits: [chunkA, chunkB] };
  const locations = [{ path }];

  // Exact observed Antigravity 1.5.31 shape (no line on location, per-chunk snippet diffs).
  await check('edit', raw, true, { locations, content: [diffA, diffB] });
  // Contextual snippet diffs and independent full-file per-chunk diffs.
  await check('edit', raw, true, {
    locations: [{ path, line: null }],
    content: [
      { type: 'diff', path, oldText: 'header\nALPHA_BEFORE\nmid', newText: 'header\nPRIVATE_A\nmid' },
      { type: 'diff', path, oldText: 'mid\nBETA_BEFORE\nfooter', newText: 'mid\nPRIVATE_B\nfooter' },
    ],
  });
  await check('edit', raw, true, {
    locations: [{ path, line: 1 }],
    content: [
      { type: 'diff', path, oldText: body, newText: body.replace('ALPHA_BEFORE', 'PRIVATE_A') },
      { type: 'diff', path, oldText: body, newText: body.replace('BETA_BEFORE', 'PRIVATE_B') },
    ],
  });
  // Reverse chunk order accepts both Edits-order and file-offset-order per-chunk diffs, plus deletion.
  await check('edit', { Path: path, Edits: [chunkB, chunkA] }, true, { locations, content: [diffB, diffA] });
  await check('edit', { Path: path, Edits: [chunkB, chunkA] }, true, { locations, content: [diffA, diffB] });
  await check('edit', { Path: path, Edits: [{ Target: 'ALPHA_BEFORE', Replacement: '' }, chunkB] }, true, {
    locations,
    content: [{ type: 'diff', path, oldText: 'ALPHA_BEFORE', newText: '' }, diffB],
  });

  // Reviewer denial returns reject_once with review_not_approved after one review.
  const deniedReasons: string[] = [];
  let reviews = 0;
  const denied = await decidePermission({
    sessionId: 'fixture',
    options: [{ kind: 'allow_once', optionId: 'yes', name: 'Once' }, { kind: 'reject_once', optionId: 'no', name: 'No' }],
    toolCall: { toolCallId: 'multi-deny', kind: 'edit', rawInput: raw, locations, content: [diffA, diffB] },
  }, { cwd, prompt: '', onPermission: async () => { reviews++; return 'deny'; } },
  new AbortController().signal, new Set(), undefined, 'antigravity', reason => deniedReasons.push(reason));
  assert.deepEqual(denied.outcome, { outcome: 'selected', optionId: 'no' });
  assert.equal(reviews, 1);
  assert.deepEqual(deniedReasons, ['review_not_approved']);

  // Bounded 64-chunk upper boundary passes.
  const manyLines = Array.from({ length: 64 }, (_, i) => `ITEM_${i}_OLD`).join('\n') + '\n';
  await writeFile(path, manyLines);
  await check('edit', {
    Path: path,
    Edits: Array.from({ length: 64 }, (_, i) => ({ Target: `ITEM_${i}_OLD`, Replacement: `PRIVATE_${i}` })),
  }, true, {
    locations,
    content: Array.from({ length: 64 }, (_, i) => ({
      type: 'diff' as const, path, oldText: `ITEM_${i}_OLD`, newText: `PRIVATE_${i}`,
    })),
  });

  // Recheck before grant rejects inode swap, in-place modification, and hardlink creation during review.
  await writeFile(path, body);
  await check('edit', raw, false, { locations, content: [diffA, diffB] }, 'antigravity', async () => {
    await rename(path, `${path}.orig`);
    await writeFile(path, body);
  });
  await check('edit', raw, false, { locations, content: [diffA, diffB] }, 'antigravity', async () => {
    await writeFile(path, body.replace('mid', 'changed'));
  });
  await writeFile(path, body);
  await check('edit', raw, false, { locations, content: [diffA, diffB] }, 'antigravity', () => link(path, `${path}.link`));
  // Pre-existing hardlink and symlink are rejected before review.
  await check('edit', raw, false, { locations, content: [diffA, diffB] });
  await rm(path);
  await symlink(`${path}.link`, path);
  await check('edit', raw, false, { locations, content: [diffA, diffB] });
  await rm(path);
  await check('edit', raw, false, { locations, content: [diffA, diffB] });
});

it('rejects ambiguous overlaps, non-corresponding diffs, malformed chunks and unsupported shapes', async t => {
  const { cwd, path, check } = await fixture(t);
  const body = 'header\nALPHA_BEFORE\nmid\nDUP\nDUP\nBETA_BEFORE\nfooter\n';
  await writeFile(path, body);
  const other = join(cwd, 'other.txt');
  const chunkA = { Target: 'ALPHA_BEFORE', Replacement: 'PRIVATE_A' };
  const chunkB = { Target: 'BETA_BEFORE', Replacement: 'PRIVATE_B' };
  const diffA = { type: 'diff' as const, path, oldText: 'ALPHA_BEFORE', newText: 'PRIVATE_A' };
  const diffB = { type: 'diff' as const, path, oldText: 'BETA_BEFORE', newText: 'PRIVATE_B' };
  const edits = { Path: path, Edits: [chunkA, chunkB] };
  const locations = [{ path }];
  const replacementChunks = [{
    TargetContent: 'ALPHA_BEFORE', ReplacementContent: 'PRIVATE_A', StartLine: 2, EndLine: 2, AllowMultiple: false,
  }];

  // Missing/multiple locations or missing/single/mismatched diff counts are rejected.
  await check('edit', edits, false);
  await check('edit', edits, false, { locations, content: [] });
  await check('edit', edits, false, { locations, content: [diffA] });
  await check('edit', edits, false, { locations, content: [diffA, diffB, diffB] });
  await check('edit', edits, false, { content: [diffA, diffB] });
  await check('edit', edits, false, { locations: [], content: [diffA, diffB] });
  await check('edit', edits, false, { locations: [{ path }, { path }], content: [diffA, diffB] });
  await check('edit', edits, false, { locations: [{ path: other }], content: [diffA, diffB] });
  await check('edit', edits, false, { locations: [{ path: 'notes.txt' }], content: [diffA, diffB] });
  await check('edit', edits, false, { locations: [{ path, line: 0 }], content: [diffA, diffB] });

  // Correspondence rejections: missing target, duplicate target in file, duplicate chunks, overlaps,
  // duplicate diffs, mismatched replacement, combined diff, sequential diff.
  await check('edit', { Path: path, Edits: [chunkA, { Target: 'MISSING', Replacement: 'PRIVATE_B' }] }, false, {
    locations, content: [diffA, { type: 'diff', path, oldText: 'MISSING', newText: 'PRIVATE_B' }],
  });
  await check('edit', { Path: path, Edits: [chunkA, { Target: 'DUP', Replacement: 'PRIVATE_B' }] }, false, {
    locations, content: [diffA, { type: 'diff', path, oldText: 'DUP', newText: 'PRIVATE_B' }],
  });
  await check('edit', { Path: path, Edits: [chunkA, chunkA] }, false, { locations, content: [diffA, diffA] });
  await check('edit', {
    Path: path,
    Edits: [
      { Target: 'ALPHA_BEFORE\nmid', Replacement: 'PRIVATE_A\nmid' },
      { Target: 'mid\nDUP', Replacement: 'mid\nPRIVATE_B' },
    ],
  }, false, {
    locations,
    content: [
      { type: 'diff', path, oldText: 'ALPHA_BEFORE\nmid', newText: 'PRIVATE_A\nmid' },
      { type: 'diff', path, oldText: 'mid\nDUP', newText: 'mid\nPRIVATE_B' },
    ],
  });
  await check('edit', edits, false, { locations, content: [diffA, diffA] });
  await check('edit', edits, false, {
    locations, content: [diffA, { ...diffB, newText: 'OTHER_TEXT' }],
  });
  await check('edit', edits, false, {
    locations,
    content: [{
      type: 'diff', path, oldText: body,
      newText: body.replace('ALPHA_BEFORE', 'PRIVATE_A').replace('BETA_BEFORE', 'PRIVATE_B'),
    }],
  });
  const afterAlpha = body.replace('ALPHA_BEFORE', 'PRIVATE_A');
  await check('edit', edits, false, {
    locations,
    content: [
      { type: 'diff', path, oldText: body, newText: afterAlpha },
      { type: 'diff', path, oldText: afterAlpha, newText: afterAlpha.replace('BETA_BEFORE', 'PRIVATE_B') },
    ],
  });

  // Unsupported alternatives, <2 or >64 chunks, malformed chunks, controls, mixed targets, metadata, non-Antigravity.
  for (const raw of [
    { Path: path, Edits: [] },
    { Path: path, Edits: [chunkA] },
    { Path: 'notes.txt', Edits: [chunkA, chunkB] },
    { Path: `${cwd}//notes.txt`, Edits: [chunkA, chunkB] },
    { Path: join(cwd, '.env'), Edits: [chunkA, chunkB] },
    { Path: '/outside/notes.txt', Edits: [chunkA, chunkB] },
    { Path: path, Edits: [{ Target: '', Replacement: 'PRIVATE_A' }, chunkB] },
    { Path: path, Edits: [{ Target: 'ALPHA_BEFORE\0', Replacement: 'PRIVATE_A' }, chunkB] },
    { Path: path, Edits: [chunkA, { Target: 'BETA_BEFORE', Replacement: '\u001b' }] },
    { Path: path, Edits: [chunkA, { Target: '\ud800', Replacement: 'PRIVATE_B' }] },
    { Path: path, Edits: [chunkA, { ...chunkB, StartLine: 6, EndLine: 6, AllowMultiple: false }] },
    { Path: path, Edits: [chunkA, { ...chunkB, extra: true }] },
    { Path: path, Edits: [chunkA, chunkB], ArtifactMetadata: {} },
    { Path: path, Target: 'ALPHA_BEFORE', Replacement: 'PRIVATE_A', Edits: [chunkA, chunkB] },
    { Path: path, TargetFile: other, Target: 'ALPHA_BEFORE', Replacement: 'PRIVATE_A' },
    { Path: path, ReplacementChunks: replacementChunks },
    { TargetFile: path, ReplacementChunks: replacementChunks },
    { Path: path, Edits: Array.from({ length: 65 }, () => ({ ...chunkA })) },
  ]) {
    await check('edit', raw, false, { locations, content: [diffA, diffB] });
  }
  for (const unsafePath of [join(cwd, '.env'), '/outside/notes.txt', `${cwd}//notes.txt`]) {
    await check('edit', { Path: unsafePath, Edits: [chunkA, chunkB] }, false, {
      locations: [{ path: unsafePath }],
      content: [{ ...diffA, path: unsafePath }, { ...diffB, path: unsafePath }],
    });
  }
  await check('edit', edits, false, { locations, content: [diffA, { ...diffB, path: other }] });
  await check('edit', edits, false, { locations, content: [diffA, { type: 'terminal', terminalId: 'other' }] });
  await check('edit', edits, false, { locations, content: [diffA, { ...diffB, _meta: {} }] });
  await check('edit', edits, false, { locations, content: [diffA, { ...diffB, oldText: '\0' }] });
  await check('edit', edits, false, { locations, content: [diffA, { ...diffB, newText: '\udc00' }] });
  await check('edit', edits, false, { locations, content: [diffA, diffB], _meta: {} });
  await check('edit', edits, false, { locations, content: [diffA, diffB], rawOutput: {} });
  await check('edit', edits, false, { locations, content: [diffA, diffB] }, 'other');
});

it('rejects hidden multi-hunk diff and location fields stripped by the ACP SDK and reports safe diagnostics', async t => {
  const { cwd, path } = await fixture(t);
  const body = 'header\nALPHA_BEFORE\nmid\nBETA_BEFORE\nfooter\n';
  await writeFile(path, body);
  const { zRequestPermissionRequest } = await import(new URL(
    './schema/zod.gen.js', import.meta.resolve('@agentclientprotocol/sdk/unstable'),
  ).href);
  const chunkA = { Target: 'ALPHA_BEFORE', Replacement: 'PRIVATE_A' };
  const chunkB = { Target: 'BETA_BEFORE', Replacement: 'PRIVATE_B' };
  const diffA = { type: 'diff' as const, path, oldText: 'ALPHA_BEFORE', newText: 'PRIVATE_A' };
  const diffB = { type: 'diff' as const, path, oldText: 'BETA_BEFORE', newText: 'PRIVATE_B' };

  const throughSdk = async (
    toolCall: Record<string, unknown>,
    expected: 'allow' | 'file_content' | 'file_location',
  ) => {
    const rawMessage = {
      jsonrpc: '2.0',
      id: 1,
      method: 'session/request_permission',
      params: {
        sessionId: 'fixture',
        options: [{ kind: 'allow_once', optionId: 'yes', name: 'Once' }, { kind: 'reject_once', optionId: 'no', name: 'No' }],
        toolCall,
      },
    };
    const stream = checkPreviewFields({
      readable: new ReadableStream({ start(controller) { controller.enqueue(rawMessage as never); controller.close(); } }),
      writable: new WritableStream(),
    } as Stream);
    const next = await stream.readable.getReader().read();
    assert.equal(next.done, false);
    const parsed = zRequestPermissionRequest.parse((next.value as typeof rawMessage).params);
    let reviews = 0;
    const failures: string[][] = [];
    const reply = await decidePermission(parsed, {
      cwd, prompt: '', onPermission: async () => { reviews++; return 'allow_once'; },
    }, new AbortController().signal, new Set(), undefined, 'antigravity',
    (reason, gate) => failures.push([reason, gate ?? '']));
    if (expected === 'allow') {
      assert.deepEqual(reply.outcome, { outcome: 'selected', optionId: 'yes' });
      assert.equal(reviews, 1);
      assert.deepEqual(failures, []);
    } else {
      assert.deepEqual(reply.outcome, { outcome: 'selected', optionId: 'no' });
      assert.equal(reviews, 0);
      assert.deepEqual(failures, [['request_unrecognized', expected]]);
    }
  };

  await throughSdk({
    toolCallId: 'sdk-ok', kind: 'edit', rawInput: { Path: path, Edits: [chunkA, chunkB] },
    locations: [{ path }], content: [diffA, diffB],
  }, 'allow');
  await throughSdk({
    toolCallId: 'sdk-extra-diff', kind: 'edit', rawInput: { Path: path, Edits: [chunkA, chunkB] },
    locations: [{ path }], content: [diffA, { ...diffB, extra: true }],
  }, 'file_content');
  await throughSdk({
    toolCallId: 'sdk-extra-loc', kind: 'edit', rawInput: { Path: path, Edits: [chunkA, chunkB] },
    locations: [{ path, extra: true }], content: [diffA, diffB],
  }, 'file_location');

  // Safe diagnostics never read newText or Edits getters and classify second-item conflicts without leaks.
  const makeDiff = (extra: Record<string, unknown> = {}) => ({
    type: 'diff' as const, path, oldText: 'PRIVATE_OLD', ...extra,
    get newText(): string { throw new Error('PRIVATE_NEW'); },
  });
  const checkEvidence = (
    call: ToolCallUpdate,
    gate: 'file_shape' | 'file_content' | 'file_location',
    expected: Record<string, unknown>,
  ) => {
    const evidence = inspectFileContent(call, cwd, gate);
    assert.deepEqual(evidence, { gate, output: false, directory: false, ...expected });
    assert.doesNotMatch(JSON.stringify(evidence), /PRIVATE|ALPHA|BETA|notes\.txt/);
  };
  checkEvidence({
    toolCallId: 'opaque', kind: 'edit',
    rawInput: { Path: path, get Edits(): unknown { throw new Error('PRIVATE_EDITS'); } },
    locations: [{ path }], content: [makeDiff(), makeDiff({ path: join(cwd, 'other.txt') })],
  }, 'file_content', { target: 'single', location: 'matching', preview: 'other_diff', metadata: false });
  checkEvidence({
    toolCallId: 'opaque', kind: 'edit',
    rawInput: { Path: path, get Edits(): unknown { throw new Error('PRIVATE_EDITS'); } },
    locations: [{ path }], content: [makeDiff(), { type: 'terminal', terminalId: 'PRIVATE' }],
  }, 'file_content', { target: 'single', location: 'matching', preview: 'other', metadata: false });
  checkEvidence({
    toolCallId: 'opaque', kind: 'edit',
    rawInput: { Path: path, get Edits(): unknown { throw new Error('PRIVATE_EDITS'); } },
    locations: [{ path }], content: [makeDiff(), makeDiff({ _meta: {} })],
  }, 'file_content', { target: 'single', location: 'matching', preview: 'multiple', metadata: true });
  checkEvidence({
    toolCallId: 'opaque', kind: 'edit',
    rawInput: { TargetFile: path, get ReplacementChunks(): unknown { throw new Error('PRIVATE_CHUNKS'); } },
    locations: [{ path }], content: [makeDiff()],
  }, 'file_shape', { target: 'invalid', location: 'matching', preview: 'same_target_diff', metadata: false });
});

it('allows native file creation inside single, nested missing and existing parent directories', async t => {
  const { cwd } = await fixture(t);
  const runCreate = async (
    rawInput: Record<string, unknown>,
    extra: Partial<ToolCallUpdate> = {},
  ) => {
    const seen = new Set<string>();
    const reviews: HarnessPermissionRequest[] = [];
    const reasons: PermissionDenialReason[] = [];
    const request = {
      sessionId: 'fixture',
      options: [
        { kind: 'allow_once' as const, optionId: 'yes', name: 'Once' },
        { kind: 'reject_once' as const, optionId: 'no', name: 'No' },
      ],
      toolCall: { toolCallId: 'create-op', kind: 'edit' as const, rawInput, ...extra },
    };
    const decide = () => decidePermission(request, {
      cwd,
      prompt: '',
      onPermission: async action => {
        reviews.push(action);
        return 'allow_once';
      },
    }, new AbortController().signal, seen, undefined, 'antigravity', reason => reasons.push(reason));
    const reply = await decide();
    const replay = await decide();
    return { reply, replay, reviews, reasons };
  };

  // Single missing parent directory (absolute and relative, with and without Overwrite / diff preview).
  const single = join(cwd, 'newdir/file.ts');
  for (const raw of [
    { Path: single, Content: 'PRIVATE\n' },
    { Path: single, Content: 'PRIVATE\n', Overwrite: false },
    { Path: single, Content: 'PRIVATE\n', Overwrite: true },
    { Path: 'newdir/file.ts', Content: 'PRIVATE\n', Overwrite: false },
  ]) {
    const res = await runCreate(raw, {
      locations: [{ path: raw.Path, line: 1 }],
      content: [{ type: 'diff', path: raw.Path, oldText: null, newText: raw.Content }],
    });
    assert.deepEqual(res.reply.outcome, { outcome: 'selected', optionId: 'yes' });
    assert.deepEqual(res.replay.outcome, { outcome: 'selected', optionId: 'no' });
    assert.equal(res.reviews.length, 1);
    assert.equal(res.reviews[0]!.kind, 'edit');
    assert.deepEqual(res.reviews[0]!.paths, [raw.Path]);
    assert.deepEqual(res.reasons, ['request_repeated']);
    assert.doesNotMatch(JSON.stringify(res.reviews), /PRIVATE|create-op/);
  }

  // Nested missing parent directories when all parents are missing and when a prefix exists.
  const nested = join(cwd, '.e2e/logs/nested/file.mjs');
  const allMissing = await runCreate({ Path: nested, Content: 'export const ok = true;\n', Overwrite: false });
  assert.deepEqual(allMissing.reply.outcome, { outcome: 'selected', optionId: 'yes' });
  assert.equal(allMissing.reviews.length, 1);
  assert.deepEqual(allMissing.reasons, ['request_repeated']);

  await mkdir(join(cwd, '.e2e'));
  const partialMissing = await runCreate({ Path: nested, Content: 'export const ok = true;\n', Overwrite: true });
  assert.deepEqual(partialMissing.reply.outcome, { outcome: 'selected', optionId: 'yes' });
  assert.equal(partialMissing.reviews.length, 1);
  assert.deepEqual(partialMissing.reasons, ['request_repeated']);

  // Replacement-only edits (create: false) on missing paths stay denied before review.
  const replaceMissing = await runCreate({ Path: nested, Target: 'old', Replacement: 'new' });
  assert.deepEqual(replaceMissing.reply.outcome, { outcome: 'selected', optionId: 'no' });
  assert.equal(replaceMissing.reviews.length, 0);
  assert.deepEqual(replaceMissing.reasons, ['request_ineligible', 'request_repeated']);

  // Existing parent directory creation and Overwrite: false / true behavior remain unchanged.
  await mkdir(join(cwd, 'existing'));
  const inExisting = join(cwd, 'existing/created.ts');
  for (const raw of [
    { Path: inExisting, Content: 'first\n' },
    { Path: inExisting, Content: 'first\n', Overwrite: false },
    { Path: inExisting, Content: 'first\n', Overwrite: true },
  ]) {
    const res = await runCreate(raw);
    assert.deepEqual(res.reply.outcome, { outcome: 'selected', optionId: 'yes' });
    assert.equal(res.reviews.length, 1);
  }
  await writeFile(inExisting, 'exists\n');
  for (const raw of [
    { Path: inExisting, Content: 'second\n' },
    { Path: inExisting, Content: 'second\n', Overwrite: false },
  ]) {
    const denied = await runCreate(raw);
    assert.deepEqual(denied.reply.outcome, { outcome: 'selected', optionId: 'no' });
    assert.equal(denied.reviews.length, 0);
    assert.deepEqual(denied.reasons, ['request_ineligible', 'request_repeated']);
  }
  const overwritten = await runCreate({ Path: inExisting, Content: 'second\n', Overwrite: true });
  assert.deepEqual(overwritten.reply.outcome, { outcome: 'selected', optionId: 'yes' });
  assert.equal(overwritten.reviews.length, 1);
  assert.deepEqual(overwritten.reasons, ['request_repeated']);
});

it('rejects missing-parent creation under non-directory ancestors, symlinks and sensitive paths', async t => {
  const { cwd } = await fixture(t);
  await writeFile(join(cwd, 'blocker'), 'regular file');
  await mkdir(join(cwd, 'real-dir'));
  await symlink(join(cwd, 'real-dir'), join(cwd, 'dir-link'));
  await symlink(join(cwd, 'does-not-exist'), join(cwd, 'dangling-link'));
  await symlink(join(cwd, 'real-dir'), join(cwd, 'real-dir/sub-link'));

  const expectDeniedBeforeReview = async (target: string, checkDirectIdentity: boolean) => {
    if (checkDirectIdentity) {
      assert.equal(editIdentity(cwd, { path: target, create: true, replace: false }), undefined, target);
      assert.equal(editIdentity(cwd, { path: target, create: true, replace: true }), undefined, target);
    }
    let reviews = 0;
    const reasons: PermissionDenialReason[] = [];
    const reply = await decidePermission({
      sessionId: 'fixture',
      options: [
        { kind: 'allow_once', optionId: 'yes', name: 'Once' },
        { kind: 'reject_once', optionId: 'no', name: 'No' },
      ],
      toolCall: {
        toolCallId: `deny-${target}`,
        kind: 'edit',
        rawInput: { Path: target, Content: 'PRIVATE\n', Overwrite: false },
      },
    }, {
      cwd,
      prompt: '',
      onPermission: async () => { reviews++; return 'allow_once'; },
    }, new AbortController().signal, new Set(), undefined, 'antigravity', reason => reasons.push(reason));
    assert.deepEqual(reply.outcome, { outcome: 'selected', optionId: 'no' }, target);
    assert.equal(reviews, 0, target);
    assert.deepEqual(reasons, ['request_ineligible'], target);
  };

  for (const unsafe of [
    join(cwd, 'blocker/file.ts'),
    join(cwd, 'blocker/nested/file.ts'),
    join(cwd, 'dir-link/file.ts'),
    join(cwd, 'dir-link/nested/file.ts'),
    join(cwd, 'dangling-link/nested/file.ts'),
    join(cwd, 'real-dir/sub-link/missing/file.ts'),
    join(cwd, '../outside/newdir/file.ts'),
    '../outside/newdir/file.ts',
    '/outside/newdir/file.ts',
  ]) {
    await expectDeniedBeforeReview(unsafe, true);
  }

  for (const sensitiveTarget of [
    join(cwd, '.git/new/file'),
    join(cwd, '.ssh/new/file'),
    join(cwd, '.env/new/file'),
    '.git/new/file',
    '.ssh/new/file',
    '.env/new/file',
  ]) {
    await expectDeniedBeforeReview(sensitiveTarget, false);
  }
});

it('rechecks missing-parent creation ancestor chains and missing segments after review', async t => {
  const { cwd } = await fixture(t);
  await mkdir(join(cwd, 'symlink-target'));

  const expectToctouDenied = async (
    target: string,
    mutateDuringReview: () => Promise<void>,
    overwrite = false,
  ) => {
    let reviews = 0;
    const reasons: PermissionDenialReason[] = [];
    const reply = await decidePermission({
      sessionId: 'fixture',
      options: [
        { kind: 'allow_once', optionId: 'yes', name: 'Once' },
        { kind: 'reject_once', optionId: 'no', name: 'No' },
      ],
      toolCall: {
        toolCallId: `toctou-${target}-${overwrite}`,
        kind: 'edit',
        rawInput: { Path: target, Content: 'PRIVATE\n', Overwrite: overwrite },
      },
    }, {
      cwd,
      prompt: '',
      onPermission: async () => {
        reviews++;
        await mutateDuringReview();
        return 'allow_once';
      },
    }, new AbortController().signal, new Set(), undefined, 'antigravity', reason => reasons.push(reason));
    assert.deepEqual(reply.outcome, { outcome: 'selected', optionId: 'no' }, target);
    assert.equal(reviews, 1, target);
    assert.deepEqual(reasons, ['request_ineligible'], target);
  };

  // Missing intermediate directory created during review.
  await expectToctouDenied(
    join(cwd, '.e2e/logs/nested/file.mjs'),
    async () => { await mkdir(join(cwd, '.e2e/logs'), { recursive: true }); },
  );

  // Missing intermediate path created as a symlink during review.
  await expectToctouDenied(
    join(cwd, 'sym-race/nested/file.ts'),
    async () => { await symlink(join(cwd, 'symlink-target'), join(cwd, 'sym-race')); },
  );

  // Missing intermediate path created as a regular file during review.
  await expectToctouDenied(
    join(cwd, 'file-race/nested/file.ts'),
    async () => { await writeFile(join(cwd, 'file-race'), 'blocker'); },
  );

  // Nearest existing ancestor replaced/swapped during review.
  const swapParent = join(cwd, 'swap-parent');
  await mkdir(swapParent);
  await expectToctouDenied(
    join(swapParent, 'missing/file.ts'),
    async () => {
      await rename(swapParent, `${swapParent}.old`);
      await mkdir(swapParent);
    },
  );

  // Higher existing ancestor swapped while moving nearest existing ancestor intact (same inode).
  const outer = join(cwd, 'outer');
  const inner = join(outer, 'inner');
  await mkdir(inner, { recursive: true });
  await expectToctouDenied(
    join(inner, 'missing/file.ts'),
    async () => {
      await rename(outer, `${outer}.old`);
      await mkdir(outer);
      await rename(join(`${outer}.old`, 'inner'), inner);
    },
  );

  // Target file appears during review (denied for both Overwrite: false and Overwrite: true).
  const appearFalse = join(cwd, 'appear-false/nested/file.ts');
  await expectToctouDenied(appearFalse, async () => {
    await mkdir(join(cwd, 'appear-false/nested'), { recursive: true });
    await writeFile(appearFalse, 'appeared');
  }, false);

  const appearTrue = join(cwd, 'appear-true/nested/file.ts');
  await expectToctouDenied(appearTrue, async () => {
    await mkdir(join(cwd, 'appear-true/nested'), { recursive: true });
    await writeFile(appearTrue, 'appeared');
  }, true);
});
