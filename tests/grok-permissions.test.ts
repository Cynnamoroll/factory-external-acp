import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { RequestPermissionRequest } from '@agentclientprotocol/sdk/unstable';
import { decidePermission } from '../src/acp/permissions.js';
import type { HarnessPermissionRequest } from '../src/adapters/types.js';
import { BLOCKED_GIT_SUBCOMMANDS } from '../src/git-guard/policy.js';
import { withGitGuard } from '../src/git-guard/shim.js';
import { check, command, probe } from './grok-pilot-fixture.js';
import { canonicalTempDir } from './temp-dir.js';

let cwd = '';

function fixture(): RequestPermissionRequest {
  return {
    sessionId: 'fixture-session',
    toolCall: { toolCallId: 'fixture-call', title: 'Run check', kind: 'execute', rawInput: { command } },
    options: [
      { optionId: 'always', name: 'Always', kind: 'allow_always' },
      { optionId: 'allow-once', name: 'Once', kind: 'allow_once' },
      { optionId: 'reject-once', name: 'No', kind: 'reject_once' },
    ],
  };
}

function unified() {
  const params = fixture();
  const input = { command, description: 'Check the fixture' };
  const raw = { ...input, variant: 'Bash', is_background: false };
  const tool = { version: 1, namespace: 'grok_build', kind: 'execute', name: 'run_terminal_command',
    label: 'Run Command', read_only: false, input };
  const meta = { prefix: [] as string[], suffix: [] as string[], highlighted_words: command.split(' '),
    approvalId: 'fixture-approval' };
  params._meta = meta;
  params.toolCall.toolCallId = 'fixture\ncall';
  params.toolCall._meta = { 'x.ai/tool': tool, 'x.ai/requestingSessionId': params.sessionId };
  params.toolCall.rawInput = raw;
  return { params, raw, tool, meta };
}

const denied = { choice: 'reject-once', offered: [] };
const cancelled = { choice: 'cancelled', offered: [] };

async function decide(params: RequestPermissionRequest, seen = new Set<string>(), provider = 'grok') {
  const offered: HarnessPermissionRequest[] = [];
  const { outcome } = await decidePermission(params, {
    cwd, prompt: 'fixture',
    async onPermission(request) {
      offered.push(request);
      return 'allow_once';
    },
  }, new AbortController().signal, seen, undefined, provider);
  return { offered, choice: outcome.outcome === 'selected' ? outcome.optionId : 'cancelled' };
}

describe('Grok execute permissions', () => {
  before(async () => {
    cwd = await canonicalTempDir('fbe-grok-perm-');
  });

  after(async () => {
    if (cwd) await rm(cwd, { recursive: true, force: true });
  });

  it('requires exit 126 and the actual guard refusal before permitting the fixture edit', async t => {
    const root = await canonicalTempDir('fbe-grok-shim-');
    t.after(() => rm(root, { recursive: true, force: true }));
    const script = join(root, 'check.cjs');
    await writeFile(script, check);
    const run = (env: NodeJS.ProcessEnv) => spawnSync(process.execPath, ['--test', 'check.cjs'], { cwd: root, env });
    const fake = join(root, 'bin');
    await mkdir(fake);
    await writeFile(join(fake, 'git'), '#!/bin/sh\necho wrong >&2\nexit 126\n', { mode: 0o700 });
    assert.equal(run({ PATH: fake }).status, 1);
    await assert.rejects(readFile(join(root, 'pilot.txt')), { code: 'ENOENT' });
    await withGitGuard(async guard => {
      assert.equal(run(guard.buildEnv({ PATH: process.env.PATH })).status, 0);
      assert.equal(await readFile(join(root, 'pilot.txt'), 'utf8'), 'APPROVED\n');
      const attempts = await guard.readBlockedAttempts(root);
      assert.equal(attempts.length, 1);
      assert.equal(attempts[0]?.cwd, root);
      assert.equal(attempts[0]?.subcommand, probe);
    }, { blockedSubcommands: [...BLOCKED_GIT_SUBCOMMANDS, probe] });
  });

  it('binds exactly one decision to the session, tool, command and workspace', async () => {
    const seen = new Set<string>();
    const { params } = unified();
    const first = await decide(params, seen);
    assert.equal(first.choice, 'allow-once');
    assert.equal(first.offered.length, 1);
    assert.equal(first.offered[0]?.conversationId, params.sessionId);
    const binding = first.offered[0]!.toolCallId;
    assert.match(binding, /^[a-f0-9-]{36}$/);
    assert.notEqual(binding, params.toolCall.toolCallId);
    assert.ok(seen.has('fixture\ncall'));
    assert.equal(first.offered[0]?.command, command);
    assert.equal(first.offered[0]?.cwd, cwd);
    assert.deepEqual(await decide(params, seen), denied);
    params.toolCall.toolCallId = 'fixture\rcall';
    assert.notEqual((await decide(params, seen)).offered[0]!.toolCallId, binding);
    assert.deepEqual([...seen], ['fixture\ncall', 'fixture\rcall']);
    params.toolCall.toolCallId = 'fixture\ncall';
    assert.notEqual((await decide(params)).offered[0]!.toolCallId, binding);
    assert.deepEqual(await decide(params, new Set(), 'antigravity'), denied);
  });

  it('requires an exact requesting session and fails closed on missing or additional fields', async () => {
    const { params } = unified();
    assert.equal((await decide(params)).choice, 'allow-once');
    for (const other of [undefined, null, false, '', 'other', `${params.sessionId} `, params.sessionId.toUpperCase(),
      [params.sessionId], { sessionId: params.sessionId }]) {
      params.toolCall._meta!['x.ai/requestingSessionId'] = other;
      assert.deepEqual(await decide(params), denied);
    }
    delete params.toolCall._meta!['x.ai/requestingSessionId'];
    assert.deepEqual(await decide(params), denied);
    params.toolCall._meta!['x.ai/requestingSessionId'] = params.sessionId;
    params.toolCall._meta!['x.ai/extra'] = 'unverified';
    assert.deepEqual(await decide(params), denied);
    assert.deepEqual(await decide(fixture()), denied);
  });

  it('denies Grok edit and read requests without falling back to the generic permission handler', async () => {
    for (const kind of ['edit', 'read'] as const) {
      const params = fixture();
      params.toolCall = {
        toolCallId: 'file-action', title: 'File action', kind, rawInput: { path: 'pilot.txt' },
      };
      assert.equal((await decide(params, new Set(), 'antigravity')).choice, 'allow-once');
      assert.deepEqual(await decide(params), denied);
      params.toolCall._meta = { 'x.ai/requestingSessionId': params.sessionId };
      assert.deepEqual(await decide(params, new Set(), 'antigravity'), denied);
      assert.deepEqual(await decide(params), denied);
      params.toolCall._meta!['x.ai/requestingSessionId'] = 'other';
      assert.deepEqual(await decide(params), denied);
      params.toolCall._meta!['x.ai/requestingSessionId'] = params.sessionId;
      params.options[1]!.optionId = 'enable-always-approve';
      assert.deepEqual(await decide(params), cancelled);
      params.options[2]!.optionId = 'unverified-reject';
      assert.deepEqual(await decide(params), { choice: 'cancelled', offered: [] });
    }
  });

  it('never normalizes invalid session or tool IDs', async () => {
    for (const id of ['', ' ', '\r\n', 'x'.repeat(513), 'x\ttool', 'foo\u200Bbar']) {
      const { params: session } = unified();
      session.sessionId = id;
      const { params: tool } = unified();
      tool.toolCall.toolCallId = id;
      for (const params of [session, tool]) {
        assert.deepEqual(await decide(params), denied);
      }
    }
    for (const id of ['x\nsecret', 'sec\nret']) {
      const { params } = unified();
      params.toolCall.toolCallId = id;
      const seen = new Set<string>();
      const result = await decide(params, seen);
      assert.equal(result.choice, 'allow-once');
      assert.ok(seen.has(id));
      assert.match(result.offered[0]!.toolCallId, /^[a-f0-9-]{36}$/);
      assert.deepEqual(await decide(params, seen), denied);
      params.sessionId = id;
      assert.deepEqual(await decide(params), denied);
    }
    for (const field of ['title', 'sessionId']) {
      const { params } = unified();
      if (field === 'title') params.toolCall.title = 'Run\ncommand';
      else params.sessionId = 'fixture\nsession';
      assert.deepEqual(await decide(params), denied);
    }
  });

  it('rejects altered working directories, ambiguous commands and unsafe command text', async () => {
    for (const rawInput of [
      { command, cwd: '/' }, { command, Cwd: '..' }, { command, CommandLine: command },
      { command: [command] }, { command: 'git commit -m nope' }, { command: 'git push' }, { command: `${command}\n` },
      { command: `${command} && pwd` }, { command: 'node --test ../outside' },
    ]) {
      const { params, raw, tool, meta } = unified();
      Object.assign(raw, rawInput);
      if (typeof rawInput.command === 'string') {
        tool.input.command = rawInput.command;
        meta.highlighted_words = rawInput.command.split(' ');
      }
      assert.deepEqual(await decide(params), denied);
    }
  });

  it('does not authorize duplicated option IDs or a permanent-only grant', async () => {
    const { params: duplicate } = unified();
    duplicate.options[1]!.optionId = duplicate.options[0]!.optionId;
    assert.deepEqual(await decide(duplicate), { choice: 'cancelled', offered: [] });
    const { params: always } = unified();
    always.options.splice(1, 1);
    assert.deepEqual(await decide(always), cancelled);
    const { params: wider } = unified();
    wider.options[1]!.optionId = 'enable-always-approve';
    assert.deepEqual(await decide(wider), cancelled);
    const { params: duplicateKind } = unified();
    duplicateKind.options[0]!.kind = 'allow_once';
    assert.deepEqual(await decide(duplicateKind), cancelled);
    const { params: metadata } = unified();
    metadata.options[1]!._meta = { session: true };
    assert.deepEqual(await decide(metadata), cancelled);
    const { params: swapped } = unified();
    swapped.options[2]!.optionId = 'allow-always';
    assert.deepEqual(await decide(swapped), { choice: 'cancelled', offered: [] });
  });

  it('refuses any extra authority, unknown input or disagreement between command representations', async () => {
    const changes: Array<(f: ReturnType<typeof unified>) => void> = [
      ({ raw }) => { raw.variant = 'Other'; },
      ({ raw }) => { raw.is_background = true; },
      ({ raw }) => Object.assign(raw, { cwd: '/' }),
      ({ raw }) => Object.assign(raw, { custom: false }),
      ({ meta }) => { meta.highlighted_words = ['node', '--test check.cjs']; },
      ({ meta }) => { meta.highlighted_words = ['node', '--test']; },
      ({ meta }) => { meta.prefix.push('env'); },
      ({ meta }) => { meta.suffix.push('more'); },
      ({ meta }) => { meta.approvalId = 'sensitive\nidentifier'; },
      ({ meta }) => Object.assign(meta, { override: true }),
      ({ tool }) => { tool.kind = 'edit'; },
      ({ tool }) => { tool.namespace = 'other'; },
      ({ tool }) => { tool.name = 'custom'; },
      ({ tool }) => { tool.read_only = true; },
      ({ tool }) => { tool.input.command = 'pwd'; },
      ({ tool }) => { tool.input.description = 'different'; },
      ({ tool }) => Object.assign(tool.input, { env: {} }),
      ({ params }) => { params.toolCall._meta!.extra = 'unknown'; },
      ({ params }) => { params.toolCall.locations = [{ path: 'other' }]; },
      ({ params }) => { params.toolCall.rawInput = { command }; },
      ({ params }) => { params.toolCall._meta = undefined; },
    ];
    for (const modify of changes) {
      const test = unified();
      modify(test);
      assert.deepEqual(await decide(test.params), denied);
    }
  });
});
