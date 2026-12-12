import { execFileSync } from 'node:child_process';
import { chmod, copyFile, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { expect } from 'e2e';
import { SUPPORTED_VERSIONS } from '../src/adapters/versions.js';
import type { RunRecord } from '../src/runner/run-store.js';
import type { WorkstreamSyncSummary } from '../src/workstream/task-sync.js';

export const plugin = join(import.meta.dirname, '..', 'plugin');
export const nativeProviders = ['antigravity', 'grok'] as const;
export const providers = [...nativeProviders, 'codex'] as const;
export type Provider = typeof providers[number];
export const labels = { antigravity: '[Antigravity]', grok: '[Grok]', codex: '[Codex]' } as const;
export const launches = {
  antigravity: { command: 'agy', args: ['acp'] },
  grok: { command: 'grok', args: ['--no-auto-update', 'agent', 'stdio'] },
  // The bridge speaks ACP to the plugin; its CLI target speaks App Server JSON-RPC.
  codex: { command: 'codex', args: ['app-server', '--stdio'] },
} as const;

export interface ApprovalInfo {
  provider: string;
  approvalPolicy?: string;
  permissionNotice?: string;
}

export function checkApprovalPolicy(entry: ApprovalInfo) {
  if (entry.provider === 'codex') {
    expect(entry.approvalPolicy).toBe('no-escalation');
    const notice = entry.permissionNotice ?? '';
    for (const limit of ['workspace-write', 'sandbox networking disabled', 'may run without prompting',
      'permission requests are denied', 'cannot be approved or replayed']) {
      expect(notice.includes(limit), `Missing Codex disclosure: ${limit}`).toBe(true);
    }
  } else {
    expect(entry.approvalPolicy).toBeUndefined();
    expect(entry.permissionNotice).toBeUndefined();
  }
}

export interface Workspace {
  root: string;
  cwd: string;
  env: Record<string, string>;
}

export async function withWorkspace(
  kind: 'live' | 'fixture',
  test: (workspace: Workspace) => Promise<void>,
) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'fbe-e2e-')));
  try {
    const cwd = join(root, 'repo');
    const env = { ...getDefaultEnvironment(), DROID_PLUGIN_DATA: join(root, 'data'), TMPDIR: root };
    await mkdir(cwd);
    // Keep an unborn HEAD and an unrelated dirty file: no identity, signing or commit needed.
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd, env });
    await writeFile(join(cwd, 'keep.txt'), 'pre-existing edit\n');
    if (kind === 'fixture') {
      // The simulated agent cannot fall through to an installed vendor binary or Droid.
      const bin = join(root, 'bin');
      await mkdir(bin);
      await symlink(process.execPath, join(bin, 'node'));
      await symlink('/usr/bin/git', join(bin, 'git'));
      for (const provider of providers) {
        const { command } = launches[provider];
        await writeFile(join(root, `${command}-version`), SUPPORTED_VERSIONS[provider]);
        await copyFile(join(import.meta.dirname, 'fixtures', 'acp-peer.cjs'), join(bin, command));
        await chmod(join(bin, command), 0o700);
      }
      Object.assign(env, { HOME: root, PATH: bin });
    } else {
      if (process.env.FBE_ACP_DIAGNOSTICS === '1') Object.assign(env, { FBE_ACP_DIAGNOSTICS: '1' });
      for (const name of ['LANG', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS']) {
        if (process.env[name]) Object.assign(env, { [name]: process.env[name] });
      }
    }
    await test({ cwd, root, env });
    expect(await readFile(join(cwd, 'keep.txt'), 'utf8') === 'pre-existing edit\n', 'Unrelated fixture edit changed').toBe(true);
    expect(execFileSync('git', ['for-each-ref'], { cwd, env, encoding: 'utf8' }).length, 'Unexpected Git refs').toBe(0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export async function withServer(workspace: Workspace, test: (client: Client) => Promise<void>) {
  const client = new Client({ name: 'fbe-e2e', version: '1.0.0' });
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [join(plugin, 'bin', 'mcp-server.mjs')],
      cwd: workspace.root,
      env: workspace.env,
      stderr: 'ignore',
    }));
    await test(client);
  } finally {
    await client.close();
  }
}

type LivePhase = 'new' | 'resume' | 'new-approved' | 'resume-approved';

// Return only fixed labels, counts and flags. An MCP error may contain vendor output.
export function turnDiagnostic(body: Partial<Turn>, phase?: LivePhase) {
  const known = ['running', 'permission_required', 'success', 'error', 'partial', 'denied',
    'cancelled', 'timeout', 'auth_required', 'policy_violation'];
  const status = body.status && known.includes(body.status) ? body.status : 'unknown';
  const reason = [
    [/worker exited abnormally/, 'worker-exit'],
    [/worker disconnected/, 'request-or-disconnect'],
    [/Could not launch/, 'launch'],
    [/Could not resume|Cannot restore/, 'restore'],
    [/did not negotiate/, 'negotiation'],
    [/tool did not complete/, 'incomplete'],
    [/No live turn/, 'stale-turn'],
    [/different conversation/, 'binding'],
    [/requires an existing authorized/, 'authentication'],
  ] as const;
  const code = reason.find(([pattern]) => pattern.test(body.error ?? ''))?.[1] ?? (body.error ? 'other' : 'none');
  const count = (list: unknown) => Array.isArray(list) ? list.length : 'unknown';
  const lifecycle = /^ACP exit=(?:null|-?\d+) signal=(?:none|SIG[A-Z0-9]+) sent=(?:none|SIGTERM|SIGKILL) ack=(?:true|false) stdinMs=-?\d+ stdoutMs=-?\d+ exitMs=-?\d+ drained=-?\d+$/;
  return [
    phase, `status=${status}`, `reason=${code}`, `session=${Boolean(body.conversationId)}`,
    `reply=${Boolean(body.response)}`, `tools=${count(body.toolCalls)}`,
    `done=${Array.isArray(body.toolCalls) ? body.toolCalls.filter(t => t?.status === 'done').length : 'unknown'}`,
    `denied=${count(body.deniedActions)}`, `verified=${body.changesVerified === true}`,
    `changes=${count(body.gitAudit?.changedFiles)}`, `syncErrors=${count(body.workstreamSync?.errors)}`,
    `closeWarning=${Array.isArray(body.warnings) && body.warnings.some(w => /Could not confirm session close/.test(w))}`,
    Array.isArray(body.warnings) && body.warnings.find(w => typeof w === 'string' && lifecycle.test(w)),
  ].filter(Boolean).join(' ');
}

export async function call<T>(
  client: Client, name: string, args: Record<string, unknown> = {}, error: boolean | 'terminal' = false,
  phase?: LivePhase,
): Promise<T> {
  const reply = await client.callTool({ name, arguments: args });
  const first = Array.isArray(reply.content) && reply.content[0];
  if (first?.type !== 'text') throw new Error(`${name} did not return text`);
  let body;
  try {
    body = JSON.parse(first.text);
  } catch {
    throw new Error(`${name} ${phase ?? ''} returned non-JSON content`);
  }
  const expected = error === 'terminal' ? ['error', 'timeout'].includes(body.status) : error;
  if (phase && process.env.FBE_ACP_DIAGNOSTICS === '1' && body.status === 'success') console.log(turnDiagnostic(body, phase));
  expect(Boolean(reply.isError), `${name} ${turnDiagnostic(body, phase)}`).toBe(expected);
  return body;
}

export interface Turn {
  runId: string;
  provider: Provider;
  status: string;
  conversationId: string | null;
  agentLabel: string;
  progress: string;
  nextStep: string;
  workstreamSync: WorkstreamSyncSummary;
  permission?: {
    requestId: string;
    conversationId: string;
    toolCallId: string;
    kind: string;
    command?: string;
    paths: string[];
    cwd: string;
    expiresAt: string;
  };
  protocol: string;
  response: string;
  error?: string | null;
  toolCalls?: RunRecord['toolCalls'];
  warnings?: string[];
  changesVerified: boolean;
  gitAudit: NonNullable<RunRecord['gitAudit']>;
  deniedActions: unknown[];
}

export function exactAction(turn: Turn, cwd: string, command: string) {
  if (turn.provider === 'codex') throw new Error('Codex approvals are forbidden.');
  const action = turn.permission;
  if (turn.status !== 'permission_required' || !action || !turn.conversationId ||
    action.conversationId !== turn.conversationId || !action.toolCallId || !action.requestId ||
    action.cwd !== cwd || action.kind !== 'execute' || action.command !== command ||
    action.paths.length !== 0 || !(Date.parse(action.expiresAt) > Date.now())) {
    throw new Error('Not the one expected fixture action; refusing approval.');
  }
  return {
    runId: turn.runId, conversationId: turn.conversationId,
    requestId: action.requestId, toolCallId: action.toolCallId,
  };
}

export async function settle(
  client: Client, turn: Turn, provider: Provider = 'antigravity', error = false, phase?: LivePhase,
): Promise<Turn> {
  const { runId } = turn;
  for (;;) {
    expect(turn.runId === runId, 'Wait returned a different run').toBe(true);
    expect(turn.provider).toBe(provider);
    expect(turn.agentLabel).toBe(labels[provider]);
    if (provider === 'codex' && (turn.status === 'permission_required' || turn.permission)) {
      await call(client, 'harness_cancel', { runId });
      throw new Error('Unexpected Codex permission request. Cancelled without granting access.');
    }
    if (turn.status !== 'running' && turn.status !== 'cancelling') return turn;
    expect(turn.progress.length).toBeGreaterThan(0);
    expect(turn.nextStep.includes('harness_wait'), 'Missing wait instruction').toBe(true);
    turn = await call<Turn>(client, 'harness_wait', { runId, waitSeconds: 10 }, error ? 'terminal' : false, phase);
  }
}

export async function audit(client: Client, cwd: string, turn: Turn, changedFiles: string[]) {
  expect(turn.agentLabel).toBe(labels[turn.provider]);
  expect(turn.protocol).toBe('acp');
  expect(turn.changesVerified).toBe(true);
  expect(turn.gitAudit.isGitRepo).toBe(true);
  expect(turn.gitAudit.headChanged).toBe(false);
  expect(turn.gitAudit.policyViolation).toBe(false);
  expect(turn.gitAudit.attributionFindings.length).toBe(0);
  const expectedFiles = (files?: string[]) =>
    files?.length === changedFiles.length && files.every((file, i) => file === changedFiles[i]);
  expect(expectedFiles(turn.gitAudit.changedFiles), 'Unexpected file changes').toBe(true);
  const check = await call<{ allChecksPassed: boolean }>(client, 'harness_audit_git', { cwd });
  expect(check.allChecksPassed).toBe(true);
  const { run } = await call<{ run: RunRecord }>(client, 'harness_status', { runId: turn.runId });
  expect(run.runId === turn.runId, 'Stored run identity mismatch').toBe(true);
  expect(run.provider).toBe(turn.provider);
  expect(run.cwd === cwd, 'Stored workspace mismatch').toBe(true);
  expect((run.conversationId ?? null) === turn.conversationId).toBe(true);
  expect(run.protocol).toBe('acp');
  expect(turn.status).toBe(run.status);
  expect(run.changesVerified).toBe(true);
  expect(expectedFiles(run.gitAudit?.changedFiles), 'Stored changes mismatch').toBe(true);
  expect(run.prompt === undefined && run.response === undefined, 'Unexpected persisted content').toBe(true);
  return run;
}
