import assert from 'node:assert/strict';
import { mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it, type TestContext } from 'node:test';
import type { RequestPermissionRequest } from '@agentclientprotocol/sdk/unstable';
import type { HarnessPermissionRequest, HarnessRunOptions } from '../src/adapters/types.js';
import type { PermissionDenialReason } from '../src/acp/diagnostics.js';
import { decidePermission, isEligiblePermission, isSafeDeniedLabel } from '../src/acp/permissions.js';
import { canonicalTempDir } from './temp-dir.js';

async function fixture(t: TestContext) {
  const cwd = await canonicalTempDir('fbe-eligibility-');
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await mkdir(join(cwd, 'src'));
  await mkdir(join(cwd, 'tests'));
  await writeFile(join(cwd, 'src/git-guard.ts'), 'export const guard = true;');
  await writeFile(join(cwd, 'tests/guard.test.ts'), '');
  await writeFile(join(cwd, 'keep.txt'), 'guard');
  await writeFile(join(cwd, '.env'), 'SYNTHETIC_ONLY=1');
  const base: HarnessPermissionRequest = {
    cwd, conversationId: 'secret-thread', toolCallId: 'git-check', title: 'Check git guard',
    kind: 'execute', command: 'pwd', paths: [],
  };
  const params = (rawInput: unknown = { command: 'pwd' }): RequestPermissionRequest => ({
    sessionId: base.conversationId,
    toolCall: { toolCallId: base.toolCallId, title: 'PRIVATE token label', kind: 'execute', rawInput },
    options: [{ kind: 'allow_once', optionId: 'allow', name: 'Allow once' },
      { kind: 'reject_once', optionId: 'reject', name: 'Deny' }],
  });
  return { cwd, base, params };
}

it('allows structurally valid opaque metadata and ordinary source names', async t => {
  const { base } = await fixture(t);
  assert.ok(isEligiblePermission(base));
  assert.ok(isEligiblePermission({ ...base, kind: 'read', command: undefined, paths: ['src/git-guard.ts'] }));
  assert.ok(isEligiblePermission({ ...base, kind: 'edit', command: undefined, paths: ['src/gh-helper.ts'] }));
  for (const value of ['', ' ', 'x'.repeat(513), 'bad\nid', 'bad\u200bid']) {
    assert.equal(isEligiblePermission({ ...base, toolCallId: value }), false);
  }
});

it('allows a directory root only for reads, never edits or mixed execution', async t => {
  const { base, cwd } = await fixture(t);
  for (const path of ['.', './', cwd]) {
    assert.ok(isEligiblePermission({ ...base, kind: 'read', command: undefined, paths: [path] }), path);
    assert.equal(isEligiblePermission({ ...base, kind: 'edit', command: undefined, paths: [path] }), false, path);
  }
  assert.equal(isEligiblePermission({ ...base, paths: ['keep.txt'] }), false);
});

it('never offers writes to Claude settings, but still allows reading them', async t => {
  const { base } = await fixture(t);
  for (const path of ['.claude/settings.json', '.claude/settings.local.json']) {
    assert.equal(isEligiblePermission({ ...base, kind: 'edit', command: undefined, paths: [path] }), false, path);
    assert.ok(isEligiblePermission({ ...base, kind: 'read', command: undefined, paths: [path] }), path);
    for (const command of [`touch ${path}`, `echo ok > ${path}`, `printf ok >> ${path}`]) {
      assert.equal(isEligiblePermission({ ...base, command }), false, command);
    }
  }
  assert.ok(isEligiblePermission({ ...base, kind: 'edit', command: undefined, paths: ['.claude/notes.md'] }));
});

it('recognizes bounded nonrecursive listing and common selected test forms', async t => {
  const { base } = await fixture(t);
  for (const command of [
    'pwd', 'ls', 'ls .', 'ls -la .', 'ls -1 -- src tests', 'ls "keep.txt"',
    'npm test', 'pnpm run test', 'yarn build', 'pnpm test -- --runInBand',
    'npm test -- tests/guard.test.ts', 'pnpm test tests/guard.test.ts -t "git guard"',
    'pnpm test -- --testNamePattern="git guard"', 'pnpm lint src/git-guard.ts',
    'node --test', 'node --test tests/guard.test.ts',
    'node --test --test-only --test-concurrency=2 --test-name-pattern "git guard" tests/guard.test.ts',
    'echo APPROVED > pilot.txt', 'touch pilot.txt',
  ]) assert.ok(isEligiblePermission({ ...base, command }), command);
});

it('allows searches only with disabled configuration and explicit regular files', async t => {
  const { base, cwd } = await fixture(t);
  for (const path of ['my password.txt', 'token backup.txt']) {
    await writeFile(join(cwd, path), 'fixture');
    for (const command of [`ls "${path}"`, `rg --no-config guard '${path}'`]) {
      assert.equal(isEligiblePermission({ ...base, command }), false, command);
    }
  }
  for (const command of [
    'rg --no-config guard keep.txt', 'rg --no-config -n -F "git guard" src/git-guard.ts',
    'rg --no-config -l -e guard -- keep.txt src/git-guard.ts',
    'rg --no-config --files keep.txt',
  ]) assert.ok(isEligiblePermission({ ...base, command }), command);
  for (const command of [
    'rg guard keep.txt', 'rg --no-config guard', 'rg --no-config guard .',
    'rg --no-config guard src', 'rg --no-config --files src', 'rg --no-config guard missing.txt',
    'rg --no-config --hidden guard keep.txt', 'rg --no-config --follow guard keep.txt',
    'rg --no-config --pre cat guard keep.txt', 'rg --no-config --no-ignore guard keep.txt',
    'rg --no-config -e guard -e other keep.txt', 'rg --no-config guard .env',
  ]) assert.equal(isEligiblePermission({ ...base, command }), false, command);
});

it('rejects unsafe options, implicit expansions, arbitrary shells and escapes', async t => {
  const { base } = await fixture(t);
  for (const command of [
    'ls -R .', 'ls -L .', 'ls --recursive .', 'ls --dereference .', 'ls ../',
    'ls *', 'ls $HOME', 'ls ~/src', 'ls .; pwd', 'pwd && pnpm test', 'pwd\nls', 'ls\u00a0src',
    'node --test --require ./keep.txt', 'node --test --import tsx tests/guard.test.ts',
    'node --test --test-reporter-destination=.env', 'node --test --test-concurrency=65',
    'node --test ../outside.test.ts', 'node --test src',
    'node --test "**/*.js"', 'pnpm test -t --require', 'pnpm test --testNamePattern ../../outside',
    'ls .git-credentials', 'ls my-secret.json',
    'pnpm --dir /tmp test', 'npm test -- --outputFile .env', 'pnpm test --watch',
    'pnpm exec node --test', 'git commit -m x', 'git push', 'git add keep.txt', 'git branch evil', 'git tag v1', 'git -c core.pager=sh log', 'git -C /tmp status', 'gh issue list', 'sudo ls', 'sh -c pwd',
    'touch --reference=.env', 'touch --help', 'echo secret > .env', 'echo ok > .git/HEAD',
    'pnpm test $(pwd)', "pnpm test 'a'\\''b.test.ts'",
  ]) assert.equal(isEligiblePermission({ ...base, command }), false, command);
});

it('rejects sensitive paths, symlinks including collapsed traversal, and special search targets', async t => {
  const { base, cwd } = await fixture(t);
  await symlink(tmpdir(), join(cwd, 'outside'));
  await symlink(join(cwd, 'keep.txt'), join(cwd, 'inside-link'));
  for (const path of ['.env', '.env.local', '.git/config', '.ssh/config', '.npmrc', '.netrc',
    'credentials.json', '.git-credentials', 'my-secret.json', 'api_key.txt', 'private.key', 'id_ed25519', '../escape', 'outside/x', 'inside-link',
    'outside/../keep.txt', '.git/new/file', '.ssh/new/file', '.env/new/file']) {
    assert.equal(isEligiblePermission({ ...base, kind: 'read', command: undefined, paths: [path] }), false, path);
    assert.equal(isEligiblePermission({ ...base, kind: 'edit', command: undefined, paths: [path] }), false, path);
  }
  for (const path of ['newdir/file.ts', '.e2e/logs/nested/file.mjs']) {
    assert.ok(isEligiblePermission({ ...base, kind: 'edit', command: undefined, paths: [path] }), path);
  }
  for (const command of ['rg --no-config guard inside-link', 'rg --no-config guard /dev/null', 'ls outside',
    'node --test outside/../tests/guard.test.ts']) {
    assert.equal(isEligiblePermission({ ...base, command }), false, command);
  }
});

it('never expands retry hints to selected tests, search inputs or paths', () => {
  for (const command of ['pwd', 'pnpm test', 'npm run build', 'node --test']) assert.ok(isSafeDeniedLabel(command));
  for (const command of ['ls .', 'rg --no-config guard keep.txt', 'pnpm test -- --runInBand',
    'node --test keep.test.js', 'Check git guard']) assert.equal(isSafeDeniedLabel(command), false);
});

it('normalizes private metadata without changing replay keys or masking operations', async t => {
  const { cwd, params } = await fixture(t);
  const reasons: PermissionDenialReason[] = [];
  const requests: HarnessPermissionRequest[] = [];
  const seen = new Set<string>();
  const options: HarnessRunOptions = { cwd, prompt: '', onPermission: async action => {
    requests.push(action);
    return 'allow_once';
  } };
  const first = await decidePermission(params(), options, new AbortController().signal, seen, undefined, 'antigravity', r => reasons.push(r));
  assert.deepEqual(first, { outcome: { outcome: 'selected', optionId: 'allow' } });
  assert.equal(requests.length, 1);
  assert.doesNotMatch(JSON.stringify(requests[0]), /PRIVATE|git-check|token label/);
  assert.equal(requests[0]!.command, 'pwd');
  assert.ok(seen.has('git-check'));
  await decidePermission(params(), options, new AbortController().signal, seen, undefined, 'antigravity', r => reasons.push(r));
  assert.deepEqual(reasons, ['request_repeated']);
  assert.equal(requests.length, 1);
  for (const raw of [
    { command: 'pwd', CommandLine: 'git push' }, { command: 'pwd', args: ['&&', 'git', 'push'] },
    { command: 'pwd', script: 'git push' }, { command: 'pwd', Cwd: '' },
    { command: 'pwd', env: { NODE_OPTIONS: '--require ./keep.txt' } },
    { command: 'pwd', payload: 'git push' },
    { command: 'pwd', TargetFile: 'keep.txt', path: 'src/git-guard.ts' },
    { command: 'pwd', Recursive: true },
  ]) {
    const calls: PermissionDenialReason[] = [];
    await decidePermission(params(raw), options, new AbortController().signal, new Set(), undefined, 'antigravity', r => calls.push(r));
    assert.deepEqual(calls, ['request_unrecognized']);
  }
  const mixed = params({ command: 'pwd', TargetFile: 'keep.txt' });
  const calls: PermissionDenialReason[] = [];
  await decidePermission(mixed, options, new AbortController().signal, new Set(), undefined, 'antigravity', r => calls.push(r));
  assert.deepEqual(calls, ['request_ineligible']);
  assert.equal(requests.length, 1);
});

for (const source of ['direct', 'SDK']) {
  it(`reviews a single matching file location with optional ACP line metadata once (${source})`, async t => {
    const { cwd, params } = await fixture(t);
    // The SDK doesn't export its v1 permission parser from the package entry point.
    const { zRequestPermissionRequest } = await import(new URL(
      './schema/zod.gen.js', import.meta.resolve('@agentclientprotocol/sdk/unstable'),
    ).href);
    const path = join(cwd, 'keep.txt');
    const raw = { TargetFile: path, Cwd: cwd };
    const location = { path, line: 42 };
    const check = async (kind: 'read' | 'edit', locations: unknown[], reason: PermissionDenialReason,
      rawInput: unknown = raw) => {
      const input = params(rawInput);
      Object.assign(input.toolCall, { kind, locations });
      const request = source === 'SDK' ? zRequestPermissionRequest.parse(input) : input;
      const reviews: HarnessPermissionRequest[] = [];
      const reasons: PermissionDenialReason[] = [];
      const seen = new Set<string>();
      const decide = () => decidePermission(request, { cwd, prompt: '', onPermission: async action => {
        reviews.push(action);
        return 'deny';
      } }, new AbortController().signal, seen, undefined, 'antigravity', r => reasons.push(r));
      const rejection = { outcome: { outcome: 'selected', optionId: 'reject' } };
      assert.deepEqual(await decide(), rejection);
      assert.deepEqual(reasons, [reason]);
      if (reason === 'review_not_approved') {
        assert.deepEqual(await decide(), rejection);
        assert.deepEqual(reasons, [reason, 'request_repeated']);
        assert.equal(reviews.length, 1);
        assert.equal(reviews[0]!.kind, kind);
        assert.deepEqual(reviews[0]!.paths, [path]);
        assert.equal(reviews[0]!.command, undefined);
      } else assert.deepEqual(reviews, []);
    };
    for (const kind of ['read', 'edit'] as const) {
      for (const item of [{ path }, { path, line: null }, { path, line: 1 }, location, { path, line: 4294967295 }]) {
        await check(kind, [item], 'review_not_approved');
      }
      for (const line of [undefined, 0, -1, 1.5, 4294967296, '42']) {
        await check(kind, [{ path, line }], 'request_unrecognized');
      }
      await check(kind, [{ ...location, _meta: {} }], 'request_unrecognized');
      // The SDK strips unknown location keys before the permission callback.
      if (source === 'direct') await check(kind, [{ ...location, extra: true }], 'request_unrecognized');
      await check(kind, [{ path: 'keep.txt', line: 1 }], 'request_unrecognized');
      await check(kind, [location, location], 'request_unrecognized');
      await check(kind, [location], 'request_unrecognized', {});
      await check(kind, [location], 'request_unrecognized', { ...raw, depth: 1 });
      await check(kind, [{ path: '../outside', line: 1 }], 'request_ineligible', { path: '../outside' });
    }
  });
}

it('rejects incomplete or ambiguous native file operations before review', async t => {
  const { cwd, params } = await fixture(t);
  const offered: string[] = [];
  for (const [kind, raw, extra] of [
    ['read', { path: '.', depth: 10 }], ['edit', { path: 'keep.txt', destination: '../outside' }],
    ['read', { path: 'my password.txt' }], ['read', { path: 'token backup.txt' }],
    ['edit', { path: 'token backup.txt' }],
    ['read', { path: 'keep.txt', file_path: 'keep.txt' }],
    ['edit', { path: 'keep.txt', cwd, Cwd: cwd }],
    ['read', {}, { locations: [{ path: '.' }] }],
    ['edit', { path: 'keep.txt' }, { locations: [{ path: 'src/git-guard.ts' }] }],
    ['read', { path: '.' }, { _meta: { recursive: true } }],
    ['edit', { path: 'keep.txt' }, { rawOutput: 'PRIVATE' }],
    ['read', { path: '.' }, { content: [{ type: 'content', content: { type: 'text', text: 'PRIVATE' } }] }],
  ] as const) {
    const input = params(raw);
    Object.assign(input.toolCall, { kind }, extra);
    await decidePermission(input, { cwd, prompt: '', onPermission: async () => {
      offered.push(JSON.stringify(raw));
      return 'allow_once';
    } }, new AbortController().signal, new Set(), undefined, 'antigravity');
  }
  assert.deepEqual(offered, []);
});

it('reports one fixed first-gate reason for every nongrant response', async t => {
  const { cwd, params } = await fixture(t);
  const once = async (input: RequestPermissionRequest, options: Partial<HarnessRunOptions> = {},
    signal = new AbortController().signal) => {
    const reasons: PermissionDenialReason[] = [];
    const response = await decidePermission(input, { cwd, prompt: '', ...options }, signal, new Set(),
      undefined, 'antigravity', r => reasons.push(r));
    assert.equal(reasons.length, 1);
    assert.notEqual(response.outcome.outcome === 'selected' && response.outcome.optionId, 'allow');
    return reasons[0];
  };
  assert.equal(await once(params(), {}, AbortSignal.abort()), 'request_cancelled');
  for (const options of [[], [{ kind: 'allow_once', optionId: 'allow' }],
    [{ kind: 'allow_once', optionId: 'x' }, { kind: 'reject_once', optionId: 'x' }],
    [...params().options, { kind: 'allow_once', optionId: 'other' }],
    [{ kind: 'allow_once', optionId: 'bad\nid' }, { kind: 'reject_once', optionId: 'reject' }]]) {
    assert.equal(await once({ ...params(), options } as RequestPermissionRequest), 'options_invalid');
  }
  assert.equal(await once(params({ command: 'pwd', command_line: 'pwd' })), 'request_unrecognized');
  assert.equal(await once(params({ command: 'git push' })), 'request_ineligible');
  assert.equal(await once(params()), 'review_disabled');
  assert.equal(await once(params(), { onPermission: async () => { throw new Error('PRIVATE'); } }), 'review_failed');
  assert.equal(await once(params(), { onPermission: async () => 'deny' }), 'review_not_approved');
  const controller = new AbortController();
  assert.equal(await once(params(), { onPermission: async () => {
    controller.abort();
    return 'allow_once';
  } }, controller.signal), 'request_cancelled');
  let reports = 0;
  const response = await decidePermission(params(), { cwd, prompt: '', onPermission: async () => 'deny' },
    new AbortController().signal, new Set(), undefined, 'antigravity', () => {
      reports++;
      throw new Error('Synthetic observer error');
    });
  assert.equal(reports, 1);
  assert.deepEqual(response, { outcome: { outcome: 'selected', optionId: 'reject' } });
});

it('distinguishes permission expiry from upstream TimeoutError and closes synchronous abort races', async t => {
  const { cwd, params } = await fixture(t);
  let timer = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => timer.signal);
  const reasons: PermissionDenialReason[] = [];
  await decidePermission(params(), { cwd, prompt: '', onPermission: async () => {
    timer.abort(new DOMException('Synthetic deadline', 'TimeoutError'));
    return 'allow_once';
  } }, new AbortController().signal, new Set(), undefined, 'antigravity', r => reasons.push(r));
  assert.deepEqual(reasons, ['review_expired']);
  const outer = new AbortController();
  timer = new AbortController();
  const outerReasons: PermissionDenialReason[] = [];
  await decidePermission(params(), { cwd, prompt: '', onPermission: () => {
    outer.abort(new DOMException('Upstream timeout', 'TimeoutError'));
    return new Promise(() => {});
  } }, outer.signal, new Set(), undefined, 'antigravity', r => outerReasons.push(r));
  assert.deepEqual(outerReasons, ['request_cancelled']);
});

it('bounds argument and path counts and rechecks symlink changes', async t => {
  const { cwd, base } = await fixture(t);
  assert.equal(isEligiblePermission({ ...base, command: `ls ${Array(33).fill('.').join(' ')}` }), false);
  assert.equal(isEligiblePermission({ ...base, command: 'rg --no-config guard ' + Array(17).fill('keep.txt').join(' ') }), false);
  assert.equal(isEligiblePermission({ ...base, kind: 'read', command: undefined, paths: Array(17).fill('keep.txt') }), false);
  assert.ok(isEligiblePermission({ ...base, command: 'rg --no-config guard keep.txt' }));
  await rm(join(cwd, 'keep.txt'));
  await symlink(join(cwd, '.env'), join(cwd, 'keep.txt'));
  assert.equal(isEligiblePermission({ ...base, command: 'rg --no-config guard keep.txt' }), false);
});

it('reviews the expanded native operations through the real permission entry point', async t => {
  const { cwd, params } = await fixture(t);
  for (const command of ['ls .', 'rg --no-config guard keep.txt',
    'node --test tests/guard.test.ts', 'pnpm test -- --runInBand']) {
    let reviewed = 0;
    const reasons: PermissionDenialReason[] = [];
    const response = await decidePermission(params({ command }), { cwd, prompt: '', onPermission: async action => {
      reviewed++;
      assert.equal(action.command, command);
      return 'allow_once';
    } }, new AbortController().signal, new Set(), undefined, 'antigravity', r => reasons.push(r));
    assert.deepEqual(response, { outcome: { outcome: 'selected', optionId: 'allow' } });
    assert.equal(reviewed, 1);
    assert.deepEqual(reasons, []);
  }
  const read = params({ path: '.' });
  read.toolCall.kind = 'read';
  let reviewed = 0;
  await decidePermission(read, { cwd, prompt: '', onPermission: async action => {
    assert.deepEqual(action.paths, ['.']);
    assert.equal(action.command, undefined);
    reviewed++;
    return 'allow_once';
  } }, new AbortController().signal, new Set(), undefined, 'antigravity');
  assert.equal(reviewed, 1);
});

it('preserves the Grok strict foreground envelope and private exact replay IDs', async t => {
  const { cwd } = await fixture(t);
  const envelope = (): RequestPermissionRequest => ({
    sessionId: 'session',
    options: [{ kind: 'allow_once', optionId: 'allow-once', name: 'Allow once' },
      { kind: 'reject_once', optionId: 'reject-once', name: 'Deny' }],
    _meta: { prefix: [], highlighted_words: ['ls', '.'], suffix: [], approvalId: 'private-approval' },
    toolCall: {
      toolCallId: 'private-secret\ngit-check', title: 'PRIVATE token label', kind: 'execute',
      rawInput: { command: 'ls .', variant: 'Bash', description: 'PRIVATE description', is_background: false },
      _meta: { 'x.ai/requestingSessionId': 'session', 'x.ai/tool': {
        version: 1, name: 'run_terminal_command', kind: 'execute', namespace: 'grok_build',
        label: 'Run Command', read_only: false, input: { command: 'ls .', description: 'PRIVATE description' },
      } },
    },
  });
  const seen = new Set<string>();
  const reasons: PermissionDenialReason[] = [];
  let reviewed = 0;
  const options: HarnessRunOptions = { cwd, prompt: '', onPermission: async action => {
    reviewed++;
    assert.equal(action.command, 'ls .');
    assert.doesNotMatch(JSON.stringify(action), /PRIVATE|private-secret|git-check/);
    return 'allow_once';
  } };
  const response = await decidePermission(envelope(), options, new AbortController().signal, seen,
    undefined, 'grok', r => reasons.push(r));
  assert.deepEqual(response, { outcome: { outcome: 'selected', optionId: 'allow-once' } });
  assert.ok(seen.has('private-secret\ngit-check'));
  await decidePermission(envelope(), options, new AbortController().signal, seen,
    undefined, 'grok', r => reasons.push(r));
  assert.deepEqual(reasons, ['request_repeated']);
  const mutations: Array<(request: RequestPermissionRequest) => void> = [
    request => { request.toolCall.kind = 'read'; },
    request => { (request.toolCall.rawInput as Record<string, unknown>).is_background = true; },
    request => { (request.toolCall.rawInput as Record<string, unknown>).args = ['--recursive']; },
    request => { request.toolCall.locations = [{ path: 'keep.txt' }]; },
    request => { request.toolCall.rawOutput = 'PRIVATE'; },
    request => { request._meta!.prefix = ['pwd']; },
    request => { request._meta!.highlighted_words = ['pwd']; },
    request => { request.toolCall._meta!['x.ai/requestingSessionId'] = 'another-session'; },
    request => { (request.toolCall._meta!['x.ai/tool'] as Record<string, unknown>).read_only = true; },
    request => { (request.toolCall._meta!['x.ai/tool'] as Record<string, unknown>).input = { command: 'pwd', description: 'PRIVATE description' }; },
  ];
  for (const mutate of mutations) {
    const request = envelope();
    mutate(request);
    const denied: PermissionDenialReason[] = [];
    await decidePermission(request, options, new AbortController().signal, new Set(),
      undefined, 'grok', r => denied.push(r));
    assert.deepEqual(denied, ['request_unrecognized']);
  }
  assert.equal(reviewed, 1);
});

it('allows read-only git inspection, expanded local check runners, and ordinary source files with auth/token names', async t => {
  const { base, cwd } = await fixture(t);
  await mkdir(join(cwd, 'src/lexer'), { recursive: true });
  await writeFile(join(cwd, 'src/lexer/token.rs'), 'pub struct Token;');
  await writeFile(join(cwd, 'src/auth_password.ts'), 'export const check = true;');
  await writeFile(join(cwd, 'scripts.sh'), '#!/bin/sh\necho ok\n');

  for (const path of ['src/lexer/token.rs', 'src/auth_password.ts', 'tests/secret-parser.test.ts']) {
    assert.ok(isEligiblePermission({ ...base, kind: 'read', command: undefined, paths: [path] }), `read ${path}`);
    assert.ok(isEligiblePermission({ ...base, kind: 'edit', command: undefined, paths: [path] }), `edit ${path}`);
  }
  for (const path of ['secrets/prod.json', 'credentials/gcp.json', 'tokens/oauth.yaml', 'api_key.sh', 'credentials.md']) {
    assert.equal(isEligiblePermission({ ...base, kind: 'read', command: undefined, paths: [path] }), false, `deny read ${path}`);
    assert.equal(isEligiblePermission({ ...base, kind: 'edit', command: undefined, paths: [path] }), false, `deny edit ${path}`);
  }

  for (const command of [
    'git status',
    'git status --short',
    'git diff',
    'git diff --stat origin/main...HEAD',
    'git log -n 5 --oneline',
    'git show HEAD:src/lexer/token.rs',
    'git rev-parse --abbrev-ref HEAD',
    'git branch --show-current',
    'git branch --list',
    'git tag --list',
    'cargo test',
    'cargo check --workspace --all-targets',
    'cargo clippy --all-targets -- -D warnings',
    'cargo fmt --check',
    'cargo fmt -- --check',
    'cmake --build build -j 4',
    'ctest --test-dir build --output-on-failure',
    'pytest -q tests',
    'python3 -m pytest -q tests',
    'go test ./...',
    'go vet ./...',
    'bun test',
    'vitest run tests/guard.test.ts',
    'jest tests/guard.test.ts',
    'tsc --noEmit',
    'bash -n scripts.sh',
    'shellcheck scripts.sh',
    'ruff check src',
    'ruff format --check src',
    'eslint src',
    'make test',
    'make check',
  ]) {
    assert.ok(isEligiblePermission({ ...base, command }), command);
  }

  for (const command of [
    'git show HEAD:.env',
    'git show HEAD:/etc/passwd',
    'git show :0:.env',
    'git -p status',
    'git blame --contents=/etc/passwd keep.txt',
    'git diff -O/etc/passwd',
    'git diff -- .env',
    'git diff --output=out.patch',
    'git checkout -- keep.txt',
    'git restore keep.txt',
    'git clean -fd',
    'cargo fmt',
    'cargo test && git push',
    'cmake -S . -B build',
    'cmake --build build --target install',
    'shellcheck -x scripts.sh',
    'bash scripts.sh',
    'tsc',
    'ruff format src',
    'make install',
    'python3 -c "print(1)"',
    'ls secrets/sub',
  ]) {
    assert.equal(isEligiblePermission({ ...base, command }), false, command);
  }
});
