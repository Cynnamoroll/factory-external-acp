import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { SUPPORTED_VERSIONS } from '../src/adapters/versions.js';
import { TerminalDiagnoses } from '../src/mcp/diagnosis.js';
import { inspectFileContent } from '../src/acp/permissions.js';
import { offerDiagnosis, redeemDiagnosis } from '../src/approval/broker.js';
import type { RunnerExecutionResult } from '../src/runner/index.js';
import { isolatedBinaries } from './discovery-fixture.js';

const tempRoot = async (prefix: string) => realpath(await mkdtemp(join(tmpdir(), prefix)));

test('bundled terminal denial automatically diagnoses a preview without retaining or replaying it', async t => {
  const root = await tempRoot('diagnosis-');
  const cwd = join(root, 'repo');
  const data = join(root, 'data');
  const client = new Client({ name: 'diagnosis-fixture', version: '1' });
  t.after(async () => {
    await client.close();
    await rm(root, { recursive: true, force: true });
  });
  execFileSync('/usr/bin/git', ['init', '-q', '-b', 'main', cwd]);
  const bin = await isolatedBinaries(root);
  await symlink(process.execPath, join(bin, 'node'));
  await writeFile(join(bin, 'agy'), `#!/usr/bin/env node
const args = process.argv.slice(2).join(' ');
if (args === '--version') { console.log('${SUPPORTED_VERSIONS.antigravity}'); process.exit(0); }
if (args === 'acp --help') { console.log('Usage: agy acp [flags]'); process.exit(0); }
if (args !== 'acp') process.exit(2);
const send = data => console.log(JSON.stringify({ jsonrpc: '2.0', ...data }));
const scenario = require('node:fs').readFileSync('scenario', 'utf8');
const sessionId = 'PRIVATE_SESSION_' + scenario;
const path = process.cwd() + '/PRIVATE_FILE';
const toolCall = { kind: 'edit', title: 'PRIVATE_TITLE', toolCallId: 'PRIVATE_ID', rawInput: { path },
  locations: [{ path, line: 1 }], content: [{ type: 'diff', path, oldText: 'PRIVATE_OLD', newText: 'PRIVATE_NEW' }] };
if (scenario === 'valid' || scenario === 'unknown') {
  toolCall.rawInput = { Path: path, Target: 'PRIVATE_OLD', Replacement: 'PRIVATE_NEW' };
  if (scenario === 'unknown') toolCall.content[0].extra = true;
}
if (scenario === 'shape') toolCall.rawInput = { path, content: 'PRIVATE_TEXT' };
if (scenario === 'location') {
  toolCall.locations = [{ path, line: -1 }];
  toolCall.content = [];
}
const options = ['allow_once', 'reject_once'].map(kind => ({ kind, optionId: kind, name: kind }));
let turn;
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, result } = JSON.parse(line);
  if (method === 'initialize') return send({ id, result: { protocolVersion: scenario === 'protocol' ? 2 : 1, agentCapabilities: {} } });
  if (method === 'session/new') return send({ id, result: { sessionId: scenario === 'missing' ? ' ' : sessionId } });
  if (method === 'session/prompt') {
    turn = id;
    return send({ id: 1, method: 'session/request_permission', params: { sessionId, toolCall, options } });
  }
  if (result?.outcome?.optionId !== 'reject_once') process.exit(3);
  send({ id: turn, result: { stopReason: 'end_turn' } });
});`);
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [join(import.meta.dirname, '../plugin/bin/mcp-server.mjs')],
    cwd, env: { PATH: bin, HOME: root, DROID_PLUGIN_DATA: data },
  }));
  const call = async (name: string, args: Record<string, unknown>) => {
    const reply = await client.callTool({ name, arguments: args });
    return JSON.parse((reply.content as { text: string }[])[0]!.text);
  };
  const run = async (scenario: string) => {
    await writeFile(join(cwd, 'scenario'), scenario);
    return call('harness_run', { provider: 'antigravity', cwd, prompt: 'PRIVATE_PROMPT', interactive: false, waitSeconds: 10 });
  };
  const terminal = await run('diff');
  assert.equal(terminal.status, 'denied');
  assert.deepEqual(terminal.diagnosis, {
    version: '0.5.5', provider: 'antigravity', issue: 'file_content', next: 'preserve_denial',
    audit: 'checked', permissions: ['request_unrecognized'], signals: [],
    file: { gate: 'file_content', preview: 'same_target_diff', target: 'single', location: 'matching',
      metadata: false, output: false, directory: false },
  });
  assert.equal(terminal.nativeHandoff, undefined);
  const { runId, diagnosisKey } = terminal;
  const lookup = { runId, diagnosisKey };
  for (const fields of [{ ...lookup, runId: randomUUID() }, { ...lookup, diagnosisKey: randomUUID() }]) {
    assert.deepEqual(await call('harness_diagnose', fields), { error: 'diagnosis_unavailable' });
  }
  for (const fields of [{ runId }, { ...lookup, issue: 'file_content' }, { ...lookup, cwd }]) {
    assert.equal((await client.callTool({ name: 'harness_diagnose', arguments: fields })).isError, true);
  }
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await call('harness_diagnose', lookup), { diagnosis: terminal.diagnosis });
  }
  const history = await call('harness_status', {});
  assert.equal(history.count, 1);
  for (const record of [JSON.stringify(history), JSON.stringify(await call('harness_status', { runId })),
    await readFile(join(data, 'runs', runId + '.json'), 'utf8'),
    await readFile(join(data, 'logs', runId + '.jsonl'), 'utf8')]) {
    assert.equal(record.includes(diagnosisKey), false);
    assert.doesNotMatch(record, /PRIVATE_(?:OLD|NEW|TITLE|FILE|PROMPT)|same_target_diff|nativeHandoff/);
  }
  await writeFile(join(cwd, 'PRIVATE_FILE'), 'PRIVATE_OLD');
  const valid = await run('valid');
  assert.equal(valid.status, 'denied');
  assert.deepEqual(valid.deniedActions.map((action: { reason: string }) => action.reason), ['review_disabled']);
  const unknown = await run('unknown');
  assert.equal(unknown.diagnosis.issue, 'file_content');
  assert.equal(unknown.diagnosis.file.preview, 'same_target_diff');
  assert.equal(unknown.diagnosis.file.replacement, true);
  for (const [scenario, issue] of Object.entries({
    shape: 'file_shape', location: 'file_location', protocol: 'protocol_version', missing: 'session_missing',
  })) {
    const next = await run(scenario);
    assert.equal(next.diagnosis.issue, issue);
    assert.equal(next.nativeHandoff, undefined);
    assert.doesNotMatch(JSON.stringify(next.diagnosis), /PRIVATE|\/|scenario/);
    if (scenario === 'location') assert.equal(next.diagnosis.file.location, 'unsupported_line');
    if (scenario === 'shape') assert.equal(next.diagnosis.file.target, 'single');
  }
});

test('missing audit, expiration, eviction and disconnect cannot yield a handoff', () => {
  let time = 0;
  const proofs = new TerminalDiagnoses('test', () => time);
  const run = randomUUID();
  const first = proofs.finish(run);
  assert.ok('diagnosisKey' in first && first.diagnosisKey);
  assert.equal(first.diagnosis?.issue, 'incomplete');
  assert.equal('nativeHandoff' in first, false);
  assert.deepEqual(proofs.finish(run), {});
  assert.equal(new TerminalDiagnoses('test').lookup(run, first.diagnosisKey), undefined);
  time = 300_000;
  assert.equal(proofs.lookup(run, first.diagnosisKey), undefined);
  const second = proofs.finish('next');
  assert.ok('diagnosisKey' in second && second.diagnosisKey);
  for (let i = 0; i < 64; i++) proofs.finish(randomUUID());
  assert.equal(proofs.lookup('next', second.diagnosisKey), undefined);
  const last = proofs.finish('last');
  assert.ok('diagnosisKey' in last && last.diagnosisKey);
  proofs.clear();
  assert.equal(proofs.lookup('last', last.diagnosisKey), undefined);
  assert.deepEqual(proofs.finish('late'), {});
});

test('triage distinguishes operational failures from plugin defects and drops forged details', () => {
  const proofs = new TerminalDiagnoses('test');
  for (const [status, signal, expected] of [
    ['auth_required', undefined, 'access'], ['partial', 'provider_refused', 'refusal'],
    ['denied', 'tool_failed', 'tool_failure'], ['timeout', undefined, 'timeout'],
    ['cancelled', undefined, 'cancelled'], ['error', undefined, 'unknown'],
    ['success', 'sync_failed', 'recording'], ['success', 'progress_not_saved', 'recording'],
    ['policy_violation', undefined, 'git_policy'], ['denied', undefined, 'permission'],
    ['success', undefined, undefined],
  ] as const) {
    const runId = randomUUID();
    const result = {
      runId, status, record: { runId, status, provider: 'PRIVATE', permissionDiagnostics: ['PRIVATE'],
        runSignals: [signal, 'PRIVATE', signal] },
      gitAudit: { isGitRepo: false, blockedGitCommands: [] },
      adapterResult: { status, fileContent: { gate: 'file_content', preview: 'PRIVATE' }, response: 'PRIVATE',
        deniedActions: status === 'denied' ? [{ action: 'edit', reason: 'request_unrecognized' }] : [] },
    } as unknown as RunnerExecutionResult;
    const reply = proofs.finish(runId, result);
    assert.equal(reply.diagnosis?.issue, expected);
    assert.equal('nativeHandoff' in reply, false);
    assert.doesNotMatch(JSON.stringify(reply), /PRIVATE|file_content/);
    assert.equal(proofs.finish(randomUUID(), result).diagnosis?.issue, 'incomplete');
  }
});

test('preview evidence handles conflicting scope without opening the destination or inspecting text', () => {
  const path = '/fixture/PRIVATE_MISSING';
  const inspect = (value: Parameters<typeof inspectFileContent>[0]) => inspectFileContent(value, '/fixture');
  const item = { type: 'diff' as const, path, oldText: 'PRIVATE_OLD',
    get newText(): string { throw new Error('PRIVATE_TEXT'); } };
  const call = { toolCallId: 'PRIVATE', rawInput: { path }, content: [item] };
  assert.equal(inspect(call)?.preview, 'same_target_diff');
  const write = { ...call, locations: [{ path }], rawInput: { Path: path, Overwrite: true,
    get Content(): string { throw new Error('PRIVATE_TEXT'); } } };
  const evidence = inspectFileContent(write, '/fixture', 'file_shape');
  assert.equal(evidence?.target, 'single');
  assert.equal(evidence?.location, 'matching');
  assert.equal(inspect({ ...call, rawInput: { Path: path, path } })?.target, 'invalid');
  assert.equal(inspect({ ...call, content: [item, item] })?.preview, 'multiple');
  for (const rawInput of [{}, { path: '/outside' }, { path: '.env' }, { path, file_path: path }]) {
    assert.equal(inspect({ ...call, rawInput })?.target, 'invalid');
  }
  assert.equal(inspect({ ...call, locations: [{ path, line: 0 }] })?.location, 'conflicting');
  assert.equal(inspect({ ...call, locations: [{ path, line: undefined }] })?.location, 'unsupported_line');
  assert.equal(inspect({ ...call, locations: [{ path: 'elsewhere' }] })?.location, 'conflicting');
  assert.equal(inspect({ ...call, content: [{ type: 'terminal', terminalId: 'PRIVATE' }] })?.preview, 'other');
  assert.equal(inspect({ ...call, content: [{ type: 'diff', oldText: 'x', newText: 'y', path: 'other' }] })?.preview, 'other_diff');
});

test('an expired, cancelled or concurrently consumed diagnostic channel never yields another proof', async t => {
  const root = await tempRoot('terminal-channel-');
  t.after(() => rm(root, { recursive: true, force: true }));
  const scope = { workstreamSpaceId: 'space', workstreamTaskId: 'task', orchestratorSessionId: 'owner', agentSessionId: 'wrapper' };
  const proof = { provider: 'grok', input: 'session', issue: 'session_missing', audit: 'checked' } as const;
  let time = Date.now();
  t.mock.method(Date, 'now', () => time);
  const owner = new AbortController();
  const wrapper = new AbortController();
  const offer = () => offerDiagnosis(root, scope, proof, wrapper.signal, async () => true);
  const redeem = (ref: string) => redeemDiagnosis(root, scope, ref, owner.signal);
  const ref = await offer();
  assert.ok(ref);
  const attempts = await Promise.allSettled([redeem(ref), redeem(ref)]);
  assert.deepEqual(attempts.filter(r => r.status === 'fulfilled').map(r => r.value), [proof]);
  const expired = await offer();
  time += 120_001;
  await assert.rejects(redeem(expired!));
  const cancelled = await offer();
  wrapper.abort();
  await assert.rejects(redeem(cancelled!));
  assert.deepEqual(await readdir(join(root, 'reviews')), []);
});

test('unverified reference scans suppress maintenance even for a concrete protocol failure', async () => {
  const proofs = new TerminalDiagnoses('test');
  const scope = { workstreamSpaceId: 'space', workstreamTaskId: 'task', orchestratorSessionId: 'owner', agentSessionId: 'wrapper' };
  const runId = randomUUID();
  const result = {
    runId, status: 'error',
    record: { runId, status: 'error', provider: 'antigravity', agentSessionId: 'wrapper', taskId: 'task', spaceId: 'space',
      protocol: 'acp', changesVerified: true, finishedAt: new Date().toISOString() },
    adapterResult: { provider: 'antigravity', status: 'error', adapterIssue: 'session_missing', deniedActions: [], toolCalls: [] },
    gitAudit: { isGitRepo: true, blockedGitCommands: [], policyViolation: false, refsVerified: false, refsChanged: false,
      headChanged: false, unauthorizedCommits: [], attributionFindings: [] },
  } as unknown as RunnerExecutionResult;
  const { diagnosis } = proofs.finish(runId, result);
  assert.ok(diagnosis && 'audit' in diagnosis && diagnosis.audit === 'unknown');
  assert.deepEqual(await proofs.handoff(result, scope, '1', new AbortController().signal,
    async () => assert.fail('unverified audit reached the broker')), {});
});

test('native dry run checks verified public base and constrained PR diff, never executes a Git write', async t => {
  const root = await tempRoot('maintenance-plan-');
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = join(import.meta.dirname, '../plugin/skills/external-harness/scripts/maintenance.mjs');
  const base = 'a'.repeat(40);
  const branch = 'droid/acp-file-content-' + base.slice(0, 12);
  const origin = 'https://github.com/Cynnamoroll/factory-external-acp.git';
  const issue = 'file_content';
  const data = join(root, 'data');
  const cwd = join(root, 'clone');
  await mkdir(data, { mode: 0o700 });
  await mkdir(join(cwd, '.git'), { recursive: true });
  const intake = { owner: true, authorized: true, linked: true, redeemed: true, audit: true, isolated: true,
    currentBase: true, noRelatedPR: true, originalTurn: true };
  const checks = { ...intake, regression: true, minimal: true, typecheck: true, build: true, offline: true,
    review: true, gitAudit: true, signature: true };
  const diff = ['100644 100644 a b M\tsrc/acp/events.ts', '000000 100644 0 c A\ttests/regression.test.ts',
    '100755 100755 a d M\tplugin/bin/mcp-server.mjs'].map(line => ':' + line).join('\n');
  const replies = {
    'rev-parse --show-toplevel': cwd, remote: 'origin', 'remote get-url --all origin': origin,
    'remote get-url --push --all origin': origin, 'status --porcelain --untracked-files=all': '',
    'rev-parse --verify refs/remotes/origin/main': base, 'branch --show-current': branch,
    'log -1 --format=%P': base, 'diff-tree --no-commit-id --no-renames -r --raw HEAD': diff,
    'cat-file commit HEAD': 'tree abc\ngpgsig -----BEGIN SSH SIGNATURE-----\n synthetic\n\nsubject',
  };
  await writeFile(join(root, 'git'), `#!${process.execPath}
const fs = require('node:fs');
const replies = JSON.parse(process.env.REPLIES);
const command = process.argv.slice(3).join(' ');
if (process.argv[2] !== '--no-optional-locks' || !Object.hasOwn(replies, command)) {
  fs.writeFileSync('unexpected', 'attempt'); process.exit(2);
}
console.log(replies[command]);`, { mode: 0o700 });
  const run = (input: object, overrides = {}) => JSON.parse(execFileSync(process.execPath, [script, data], {
    input: JSON.stringify(input), env: { PATH: root, REPLIES: JSON.stringify({ ...replies, ...overrides }) },
    cwd, encoding: 'utf8',
  }));
  const source = { 'branch --show-current': 'main', 'rev-parse HEAD': base };
  const request = { stage: 'reproduce', checks: intake, issue };
  const preview = { stage: 'pr', issue, checks };
  assert.deepEqual(run(preview), { next: 'stop' });
  assert.deepEqual(run({ ...request, checks: { ...intake, authorized: false } }, source), { next: 'stop' });
  assert.deepEqual(await readdir(data), []);
  const attempt = () => new Promise<string>((resolve, reject) => {
    const child = spawn(process.execPath, [script, data], {
      cwd, env: { PATH: root, REPLIES: JSON.stringify({ ...replies, ...source }) },
    });
    child.on('error', reject);
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.once('close', code => code === 0 ? resolve(output.trim()) : reject(new Error('unexpected failure')));
    child.stdin.end(JSON.stringify(request));
  });
  assert.deepEqual((await Promise.all([attempt(), attempt()])).sort(),
    [JSON.stringify({ next: 'offline_regression', branch }), JSON.stringify({ next: 'stop' })]);
  assert.deepEqual(run(request, source), { next: 'stop' });
  assert.deepEqual(run({ ...request, issue: 'session_missing' }, source),
    { next: 'offline_regression', branch: 'droid/acp-session-missing-' + base.slice(0, 12) });
  assert.deepEqual(run({ ...request, issue: 'session_missing' }, source), { next: 'stop' });
  for (const key of Object.keys(checks)) {
    assert.deepEqual(run({ ...preview, checks: { ...checks, [key]: false } }), { next: 'stop' });
  }
  for (const input of [{}, { ...preview, command: 'PRIVATE' }, { ...preview, publicationAuthorized: true }]) {
    assert.deepEqual(run(input), { next: 'stop' });
  }
  for (const overrides of [{ 'remote get-url --push --all origin': 'PRIVATE' }, { 'branch --show-current': 'main' },
    { 'log -1 --format=%P': base + ' ' + base },
    { 'diff-tree --no-commit-id --no-renames -r --raw HEAD': diff + '\n:100644 100644 a b M\t.github/workflows/ci.yml' }]) {
    assert.deepEqual(run(preview, overrides), { next: 'stop' });
  }
  assert.deepEqual(run(preview), { next: 'open_pr', origin, branch, base: 'main' });
  assert.deepEqual(run(preview), { next: 'stop' });
  await assert.rejects(readFile(join(cwd, 'unexpected')), { code: 'ENOENT' });
});

test('maintenance guard accepts valid issue slugs, rejects invalid slugs, and enforces allowed PR paths', async t => {
  const root = await tempRoot('maintenance-broad-');
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = join(import.meta.dirname, '../plugin/skills/external-harness/scripts/maintenance.mjs');
  const base = 'b'.repeat(40);
  const origin = 'https://github.com/Cynnamoroll/factory-external-acp.git';
  const data = join(root, 'data');
  const cwd = join(root, 'clone');
  await mkdir(data, { mode: 0o700 });
  await mkdir(join(cwd, '.git'), { recursive: true });
  const intake = { owner: true, authorized: true, linked: true, redeemed: true, audit: true, isolated: true,
    currentBase: true, noRelatedPR: true, originalTurn: true };
  const checks = { ...intake, regression: true, minimal: true, typecheck: true, build: true, offline: true,
    review: true, gitAudit: true, signature: true };
  const baseReplies = {
    'rev-parse --show-toplevel': cwd, remote: 'origin', 'remote get-url --all origin': origin,
    'remote get-url --push --all origin': origin, 'status --porcelain --untracked-files=all': '',
    'rev-parse --verify refs/remotes/origin/main': base, 'branch --show-current': 'main',
    'rev-parse HEAD': base, 'log -1 --format=%P': base,
    'cat-file commit HEAD': 'tree abc\ngpgsig -----BEGIN SSH SIGNATURE-----\n synthetic\n\nsubject',
  };
  await writeFile(join(root, 'git'), `#!${process.execPath}
const fs = require('node:fs');
const replies = JSON.parse(process.env.REPLIES);
const command = process.argv.slice(3).join(' ');
if (process.argv[2] !== '--no-optional-locks' || !Object.hasOwn(replies, command)) {
  fs.writeFileSync('unexpected', 'attempt'); process.exit(2);
}
console.log(replies[command]);`, { mode: 0o700 });
  const run = (input: object, overrides: Record<string, string> = {}) => JSON.parse(execFileSync(process.execPath, [script, data], {
    input: JSON.stringify(input), env: { PATH: root, REPLIES: JSON.stringify({ ...baseReplies, ...overrides }) },
    cwd, encoding: 'utf8',
  }));

  for (const [issue, expectedBranch] of [
    ['path_unsafe', 'droid/acp-path-unsafe-' + base.slice(0, 12)],
    ['edit_identity_missing_parent', 'droid/acp-edit-identity-missing-parent-' + base.slice(0, 12)],
  ] as const) {
    assert.deepEqual(run({ stage: 'reproduce', issue, checks: intake }), { next: 'offline_regression', branch: expectedBranch });
    assert.deepEqual(run({ stage: 'reproduce', issue, checks: intake }), { next: 'stop' });
  }

  for (const invalid of [
    '../escape', 'UPPER', 'bad slug', '', 'a'.repeat(49),
    'nested/slug', 'a', '-leading', '_leading', '1leading', null, 123,
  ]) {
    assert.deepEqual(run({ stage: 'reproduce', issue: invalid, checks: intake }), { next: 'stop' }, String(invalid));
  }

  const pathBranch = 'droid/acp-path-unsafe-' + base.slice(0, 12);
  const validCoreDiff = [
    ':100644 100644 a b M\tsrc/acp/permissions.ts',
    ':100644 100644 a b M\tsrc/runner/index.ts',
    ':100644 100644 a b M\tplugin/skills/external-harness/SKILL.md',
    ':100644 100644 a b M\tplugin/skills/external-harness/maintenance.md',
    ':100644 100644 a b M\tplugin/skills/external-harness/scripts/maintenance.mjs',
    ':100644 100644 a b M\tdocs/reference.md',
    ':100755 100755 a b M\tplugin/bin/cli.mjs',
    ':100755 100755 a b M\tplugin/bin/mcp-server.mjs',
    ':000000 100644 0 c A\ttests/acp/path-unsafe.test.ts',
  ].join('\n');

  for (const badDiff of [
    validCoreDiff + '\n:100644 100644 a b M\t.github/workflows/ci.yml',
    validCoreDiff + '\n:100644 100644 a b M\tpackage.json',
    validCoreDiff + '\n:100644 100644 a b M\tpnpm-lock.yaml',
    validCoreDiff + '\n:000000 100644 0 c A\t.env',
    validCoreDiff + '\n:000000 100644 0 c A\tplugin/skills/external-harness/.env',
    validCoreDiff + '\n:000000 100644 0 c A\tplugin/skills/external-harness/secret.key',
    validCoreDiff + '\n:100644 100644 a b M\tsrc/../package.json',
    validCoreDiff + '\n:100644 100644 a b M\tdocs/nested/guide.md',
    validCoreDiff + '\n:100644 100644 a b M\tCHANGELOG.md',
    ':100644 100644 a b M\tsrc/acp/permissions.ts\n:000000 100644 0 c A\ttests/acp/path-unsafe.test.ts',
    ':000000 100644 0 c A\ttests/only.test.ts',
    ':100644 100644 a b M\tsrc/acp/permissions.ts',
    [...Array.from({ length: 19 }, (_, i) => `:100644 100644 a b M\tsrc/file-${i}.ts`),
      ':100755 100755 a b M\tplugin/bin/mcp-server.mjs',
      ':000000 100644 0 c A\ttests/cap.test.ts'].join('\n'),
  ]) {
    assert.deepEqual(
      run({ stage: 'pr', issue: 'path_unsafe', checks }, {
        'branch --show-current': pathBranch,
        'diff-tree --no-commit-id --no-renames -r --raw HEAD': badDiff,
      }),
      { next: 'stop' },
      badDiff,
    );
  }

  assert.deepEqual(
    run({ stage: 'pr', issue: 'path_unsafe', checks }, {
      'branch --show-current': pathBranch,
      'diff-tree --no-commit-id --no-renames -r --raw HEAD': validCoreDiff,
    }),
    { next: 'open_pr', origin, branch: pathBranch, base: 'main' },
  );

  const skillBranch = 'droid/acp-edit-identity-missing-parent-' + base.slice(0, 12);
  const skillDocDiff = [
    ':100644 100644 a b M\tplugin/skills/external-harness/SKILL.md',
    ':100644 100644 a b M\tplugin/skills/external-harness/maintenance.md',
    ':100644 100644 a b M\tdocs/reference.md',
    ':100644 100644 a b M\ttests/terminal-diagnosis.test.ts',
  ].join('\n');
  assert.deepEqual(
    run({ stage: 'pr', issue: 'edit_identity_missing_parent', checks }, {
      'branch --show-current': skillBranch,
      'diff-tree --no-commit-id --no-renames -r --raw HEAD': skillDocDiff,
    }),
    { next: 'open_pr', origin, branch: skillBranch, base: 'main' },
  );

  await assert.rejects(readFile(join(cwd, 'unexpected')), { code: 'ENOENT' });
});

test('proactive maintenance skill, runbook, and reference document autonomous PR repair without extra prompts', async () => {
  const [skill, runbook, reference] = await Promise.all([
    readFile(join(import.meta.dirname, '../plugin/skills/external-harness/SKILL.md'), 'utf8'),
    readFile(join(import.meta.dirname, '../plugin/skills/external-harness/maintenance.md'), 'utf8'),
    readFile(join(import.meta.dirname, '../docs/reference.md'), 'utf8'),
  ]);

  assert.doesNotMatch(skill, /Only under separate explicit human authorization/i);
  for (const term of [
    'ACP diagnosis notice or reproducible plugin defect',
    'directly observe a reproducible plugin defect',
    'proactively',
    'in parallel',
    'https://github.com/Cynnamoroll/factory-external-acp.git',
    'origin/main',
    'failing offline unit/contract test',
    'pnpm typecheck',
    'pnpm build',
    'pnpm test',
    'harness_audit_git',
    'SSH-signed commit',
    'never push directly to `main`, never force-push',
    'open one clean PR upstream',
    'report the PR link concisely',
    'safe denials of genuinely unsafe actions are not defects',
    "customer's workspace",
    'installed plugin cache',
  ]) {
    assert.ok(skill.includes(term), `SKILL.md missing: ${term}`);
  }

  assert.doesNotMatch(runbook, /Require explicit human authorization|Without it, \*\*stop\*\* without prompting|native_pr_preview/i);
  for (const term of [
    'proactive autonomous repair in parallel',
    'directly observe a reproducible plugin defect',
    '/^[a-z][a-z0-9_-]{1,47}$/',
    'https://github.com/Cynnamoroll/factory-external-acp.git',
    'origin/main',
    'offline_regression',
    'pnpm typecheck',
    'pnpm build',
    'pnpm test',
    'harness_audit_git',
    'Co-authored-by: factory-droid[bot] <138933559+factory-droid[bot]@users.noreply.github.com>',
    '"next": "open_pr"',
    'never push directly to `main`, never force-push',
    'report the PR link',
    'Safe denials of genuinely unsafe actions',
  ]) {
    assert.ok(runbook.includes(term), `maintenance.md missing: ${term}`);
  }

  assert.doesNotMatch(reference, /requires separate explicit authorization/i);
  for (const term of [
    'proactively in parallel',
    'reproducible plugin defect',
    '/^[a-z][a-z0-9_-]{1,47}$/',
    'open_pr',
    'safe denials of genuinely unsafe actions are not defects',
  ]) {
    assert.ok(reference.includes(term), `docs/reference.md missing: ${term}`);
  }
});

test('prioritizes verified denial checks for terminal file categories including multi-hunk probes', async () => {
  const scope = {
    workstreamSpaceId: 'space', workstreamTaskId: 'task',
    orchestratorSessionId: 'owner', agentSessionId: 'wrapper',
  };
  const checkedAudit = {
    isGitRepo: true, refsVerified: true, policyViolation: false,
    headChanged: false, refsChanged: false, headBefore: 'aaa', headAfter: 'aaa',
    branchBefore: 'main', branchAfter: 'main',
    blockedGitCommands: [], unauthorizedCommits: [], attributionFindings: [],
  };
  const makeResult = (
    runId: string,
    deniedActions: unknown[],
    fileContent?: unknown,
    overrides: Partial<{ audit: unknown; status: string; provider: string; permissions: string[]; signals: string[] }> = {},
  ) => ({
    runId,
    status: overrides.status ?? 'denied',
    record: {
      runId,
      status: overrides.status ?? 'denied',
      provider: overrides.provider ?? 'antigravity',
      protocol: 'acp',
      conversationId: 'conv-1',
      agentSessionId: scope.agentSessionId,
      taskId: scope.workstreamTaskId,
      spaceId: scope.workstreamSpaceId,
      changesVerified: true,
      finishedAt: '2026-12-15T12:00:00.000Z',
      permissionDiagnostics: overrides.permissions ?? ['request_unrecognized'],
      runSignals: overrides.signals ?? [],
    },
    adapterResult: {
      provider: overrides.provider ?? 'antigravity',
      status: overrides.status ?? 'denied',
      conversationId: 'conv-1',
      deniedActions,
      toolCalls: [],
      fileContent,
    },
    gitAudit: overrides.audit ?? checkedAudit,
  }) as unknown as RunnerExecutionResult;

  // 1. Verified denial check maps to file_location even without adapterResult.fileContent (e.g. plain edit with 2 locations).
  {
    const proofs = new TerminalDiagnoses('test');
    const runId = randomUUID();
    const res = makeResult(runId, [
      { action: 'edit', reason: 'request_unrecognized', check: 'unrecognized_location_count' },
    ]);
    const { diagnosis } = proofs.finish(runId, res);
    assert.equal(diagnosis?.issue, 'file_location');
    assert.equal(diagnosis && 'file' in diagnosis ? diagnosis.file : undefined, undefined);
    assert.deepEqual(await proofs.handoff(res, scope, '1', new AbortController().signal,
      async () => assert.fail('handoff requires file evidence')), {});
  }

  // 2. Verified denial check takes precedence over a disagreeing fileContent.gate and suppresses handoff on mismatch.
  {
    const proofs = new TerminalDiagnoses('test');
    const runId = randomUUID();
    const res = makeResult(
      runId,
      [{ action: 'edit', reason: 'request_unrecognized', check: 'unrecognized_file_fields', editShape: 's2' }],
      {
        gate: 'file_content', target: 'single', location: 'matching', preview: 'same_target_diff',
        output: false, metadata: false, directory: false, replacement: true,
      },
    );
    const { diagnosis } = proofs.finish(runId, res);
    assert.equal(diagnosis?.issue, 'file_shape');
    assert.equal(diagnosis && 'file' in diagnosis ? diagnosis.file?.replacement : undefined, undefined);
    assert.deepEqual(await proofs.handoff(res, scope, '1', new AbortController().signal,
      async () => assert.fail('mismatched gate must not hand off')), {});
  }

  // 3. Multi-hunk probes map to file_content, file_location and file_shape, never marked replacement or handed off.
  const target = '/fixture/multi.txt';
  const twoHunks = [
    { Target: 'one', Replacement: 'ONE' },
    { Target: 'two', Replacement: 'TWO' },
  ];
  const twoDiffs = [
    { type: 'diff' as const, path: target, oldText: 'one', newText: 'ONE' },
    { type: 'diff' as const, path: target, oldText: 'two', newText: 'TWO' },
  ];

  // Multi-hunk missing preview -> file_content with preview='absent', target='single'
  {
    const evidence = inspectFileContent(
      { toolCallId: 'mh-1', kind: 'edit', rawInput: { Path: target, Edits: twoHunks }, content: [] },
      '/fixture',
      'file_content',
    );
    assert.deepEqual(evidence, {
      gate: 'file_content', target: 'single', location: 'absent', preview: 'absent',
      output: false, metadata: false, directory: false,
    });
    const proofs = new TerminalDiagnoses('test');
    const runId = randomUUID();
    const res = makeResult(runId, [{ action: 'edit', reason: 'request_unrecognized', check: 'unrecognized_preview' }], evidence);
    const { diagnosis } = proofs.finish(runId, res);
    assert.equal(diagnosis?.issue, 'file_content');
    assert.equal(diagnosis && 'file' in diagnosis ? diagnosis.file?.replacement : undefined, undefined);
    assert.deepEqual(await proofs.handoff(res, scope, '1', new AbortController().signal,
      async () => assert.fail('multi-hunk must not hand off')), {});
  }

  // Multi-hunk bad location -> file_location with preview='multiple', location='unsupported_line'
  {
    const evidence = inspectFileContent(
      {
        toolCallId: 'mh-2', kind: 'edit',
        rawInput: { Path: target, Edits: twoHunks },
        content: twoDiffs,
        locations: [{ path: target, line: undefined }],
      },
      '/fixture',
      'file_location',
    );
    assert.deepEqual(evidence, {
      gate: 'file_location', target: 'single', location: 'unsupported_line', preview: 'multiple',
      output: false, metadata: false, directory: false,
    });
    const proofs = new TerminalDiagnoses('test');
    const runId = randomUUID();
    const res = makeResult(runId, [{ action: 'edit', reason: 'request_unrecognized', check: 'unrecognized_location_line' }], evidence);
    const { diagnosis } = proofs.finish(runId, res);
    assert.equal(diagnosis?.issue, 'file_location');
    assert.equal(diagnosis && 'file' in diagnosis ? diagnosis.file?.replacement : undefined, undefined);
    assert.deepEqual(await proofs.handoff(res, scope, '1', new AbortController().signal,
      async () => assert.fail('multi-hunk location must not hand off')), {});
  }

  // Multi-hunk invalid shape (single hunk) -> file_shape with target='invalid'
  {
    const evidence = inspectFileContent(
      {
        toolCallId: 'mh-3', kind: 'edit',
        rawInput: { Path: target, Edits: [twoHunks[0]!] },
        content: [twoDiffs[0]!],
        locations: [{ path: target, line: 1 }],
      },
      '/fixture',
      'file_shape',
    );
    assert.deepEqual(evidence, {
      gate: 'file_shape', target: 'invalid', location: 'matching', preview: 'same_target_diff',
      output: false, metadata: false, directory: false,
    });
    const proofs = new TerminalDiagnoses('test');
    const runId = randomUUID();
    const res = makeResult(runId, [{ action: 'edit', reason: 'request_unrecognized', check: 'unrecognized_file_fields', editShape: 's0' }], evidence);
    const { diagnosis } = proofs.finish(runId, res);
    assert.equal(diagnosis?.issue, 'file_shape');
    assert.equal(diagnosis && 'file' in diagnosis ? diagnosis.file?.replacement : undefined, undefined);
    assert.deepEqual(await proofs.handoff(res, scope, '1', new AbortController().signal,
      async () => assert.fail('invalid multi-hunk shape must not hand off')), {});
  }
});

test('distinguishes recognized single-file replacement from generic explicit edit only in eligible audited terminal evidence without reading text or files', async () => {
  const scope = {
    workstreamSpaceId: 'space', workstreamTaskId: 'task',
    orchestratorSessionId: 'owner', agentSessionId: 'wrapper',
  };
  const checkedAudit = {
    isGitRepo: true, refsVerified: true, policyViolation: false,
    headChanged: false, refsChanged: false, headBefore: 'aaa', headAfter: 'aaa',
    branchBefore: 'main', branchAfter: 'main',
    blockedGitCommands: [], unauthorizedCommits: [], attributionFindings: [],
  };
  const missingTarget = '/fixture/NONEXISTENT_SYNTHETIC_FILE.txt';

  // 1. inspectFileContent marks recognized replacement without invoking Target/Replacement/newText getters or opening the file.
  let getterCalls = 0;
  const trappedReplacement: Record<string, unknown> = { Path: missingTarget };
  for (const key of ['Target', 'Replacement']) {
    Object.defineProperty(trappedReplacement, key, {
      enumerable: true,
      get() { getterCalls++; throw new Error('must not evaluate text'); },
    });
  }
  const trappedDiff = {
    type: 'diff' as const,
    path: missingTarget,
    oldText: 'SYNTHETIC_OLD',
    get newText(): string { getterCalls++; throw new Error('must not evaluate diff newText'); },
  };
  const replacementContentEvidence = inspectFileContent(
    { toolCallId: 'rep-1', kind: 'edit', rawInput: trappedReplacement, content: [trappedDiff], locations: [{ path: missingTarget, line: 1 }] },
    '/fixture',
    'file_content',
  );
  assert.equal(replacementContentEvidence?.target, 'single');
  assert.equal(replacementContentEvidence?.preview, 'same_target_diff');
  assert.equal(replacementContentEvidence?.replacement, true);

  const replacementLocationEvidence = inspectFileContent(
    { toolCallId: 'rep-2', kind: 'edit', rawInput: trappedReplacement, content: [], locations: [{ path: missingTarget, line: undefined }] },
    '/fixture',
    'file_location',
  );
  assert.equal(replacementLocationEvidence?.location, 'unsupported_line');
  assert.equal(replacementLocationEvidence?.preview, 'absent');
  assert.equal(replacementLocationEvidence?.replacement, true);

  // file_shape and conflicting aliases never set replacement, and never read getters.
  const shapeEvidence = inspectFileContent(
    { toolCallId: 'rep-3', kind: 'edit', rawInput: trappedReplacement, content: [trappedDiff], locations: [{ path: missingTarget, line: 1 }] },
    '/fixture',
    'file_shape',
  );
  assert.equal(shapeEvidence?.replacement, undefined);
  assert.equal(shapeEvidence?.target, 'invalid');

  const aliasInput: Record<string, unknown> = { Path: missingTarget, path: missingTarget };
  for (const key of ['Target', 'Replacement']) {
    Object.defineProperty(aliasInput, key, {
      enumerable: true,
      get() { getterCalls++; throw new Error('must not evaluate alias text'); },
    });
  }
  const aliasEvidence = inspectFileContent(
    { toolCallId: 'rep-4', kind: 'edit', rawInput: aliasInput, content: [trappedDiff], locations: [{ path: missingTarget, line: 1 }] },
    '/fixture',
    'file_content',
  );
  assert.equal(aliasEvidence?.target, 'invalid');
  assert.equal(aliasEvidence?.replacement, undefined);
  assert.equal(getterCalls, 0);

  const explicitContentEvidence = inspectFileContent(
    { toolCallId: 'exp-1', kind: 'edit', rawInput: { path: missingTarget }, content: [trappedDiff], locations: [{ path: missingTarget, line: 1 }] },
    '/fixture',
    'file_content',
  );
  assert.equal(explicitContentEvidence?.replacement, undefined);

  const makeAudited = (
    runId: string,
    check: 'unrecognized_preview' | 'unrecognized_location_line',
    fileContent: unknown,
    refsVerified = true,
  ) => ({
    runId,
    status: 'denied',
    record: {
      runId, status: 'denied', provider: 'antigravity', protocol: 'acp',
      conversationId: 'conv-1', agentSessionId: scope.agentSessionId,
      taskId: scope.workstreamTaskId, spaceId: scope.workstreamSpaceId,
      changesVerified: true, finishedAt: '2026-12-15T12:00:00.000Z',
      permissionDiagnostics: ['request_unrecognized'], runSignals: [],
    },
    adapterResult: {
      provider: 'antigravity', status: 'denied', conversationId: 'conv-1',
      deniedActions: [{ action: 'edit', reason: 'request_unrecognized', check }],
      toolCalls: [], fileContent,
    },
    gitAudit: { ...checkedAudit, refsVerified },
  }) as unknown as RunnerExecutionResult;

  // 2. Eligible audited replacement produces replacement=true and investigation input='replacement' for both file_content and file_location.
  for (const [check, evidence, expectedIssue] of [
    ['unrecognized_preview', replacementContentEvidence, 'file_content'],
    ['unrecognized_location_line', replacementLocationEvidence, 'file_location'],
  ] as const) {
    const proofs = new TerminalDiagnoses('test');
    const runId = randomUUID();
    const res = makeAudited(runId, check, evidence, true);
    const { diagnosis } = proofs.finish(runId, res);
    assert.equal(diagnosis?.issue, expectedIssue);
    assert.equal(diagnosis && 'file' in diagnosis ? diagnosis.file?.replacement : undefined, true);
    const offered: unknown[] = [];
    const handoff = await proofs.handoff(res, scope, '1', new AbortController().signal, async (proof) => {
      offered.push(proof);
      return randomUUID();
    });
    assert.deepEqual(offered, [{ provider: 'antigravity', issue: expectedIssue, input: 'replacement', audit: 'checked' }]);
    assert.ok(handoff.nativeHandoff?.diagnosisRef);
  }

  // 3. Generic explicit edit keeps replacement omitted and investigation input='explicit'.
  {
    const proofs = new TerminalDiagnoses('test');
    const runId = randomUUID();
    const res = makeAudited(runId, 'unrecognized_preview', explicitContentEvidence, true);
    const { diagnosis } = proofs.finish(runId, res);
    assert.equal(diagnosis?.issue, 'file_content');
    assert.equal(diagnosis && 'file' in diagnosis ? diagnosis.file?.replacement : undefined, undefined);
    const offered: unknown[] = [];
    await proofs.handoff(res, scope, '1', new AbortController().signal, async (proof) => {
      offered.push(proof);
      return randomUUID();
    });
    assert.deepEqual(offered, [{ provider: 'antigravity', issue: 'file_content', input: 'explicit', audit: 'checked' }]);
  }

  // 4. Unaudited (refsVerified=false) or ineligible (output/metadata/directory/other_diff) evidence strips replacement and suppresses handoff.
  for (const [label, evidence, refsVerified] of [
    ['unaudited git refs', replacementContentEvidence, false],
    ['with rawOutput', { ...replacementContentEvidence!, output: true }, true],
    ['with metadata', { ...replacementContentEvidence!, metadata: true }, true],
    ['with directory', { ...replacementContentEvidence!, directory: true }, true],
    ['with other_diff preview', { ...replacementContentEvidence!, preview: 'other_diff' as const }, true],
  ] as const) {
    const proofs = new TerminalDiagnoses('test');
    const runId = randomUUID();
    const res = makeAudited(runId, 'unrecognized_preview', evidence, refsVerified);
    const { diagnosis } = proofs.finish(runId, res);
    assert.equal(diagnosis && 'file' in diagnosis ? diagnosis.file?.replacement : undefined, undefined, label);
    assert.deepEqual(await proofs.handoff(res, scope, '1', new AbortController().signal,
      async () => assert.fail(`${label} must not hand off`)), {});
  }
});
