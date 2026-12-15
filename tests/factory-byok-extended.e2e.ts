import { execFile, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from 'e2e';
import type { HarnessAvailability, HarnessModelInfo } from '../src/adapters/types.js';
import type { Installation } from '../src/discovery/index.js';
import type { CommitValidationResult } from '../src/git-guard/policy.js';
import type { WorkstreamTaskDocument } from '../src/workstream/task-sync.js';
import {
  type ApprovalInfo, audit, call, checkApprovalPolicy, checkSettings, checkToolCatalog, exactAction, labels, launches, neon, type Owner,
  plugin, type Provider, providers, route, type Selection, settle, type Turn, turnDiagnostic, type Workspace, withServer, withWorkspace,
} from './bundled-mcp.js';

const exec = promisify(execFile);
const cli = join(plugin, 'bin', 'cli.mjs');
const hook = join(plugin, 'hooks', 'check-commit-guard.mjs');

type Available = HarnessAvailability & ApprovalInfo & { installation: Installation };

function checkDiscovery(entries: Available[]) {
  // Check the approved release independently of the registry and simulated CLI versions.
  const expectedVersions = { antigravity: '1.5.29', grok: '2.0.15', codex: '0.177.3' };
  expect(entries.map(p => p.provider).sort()).toEqual([...providers].sort());
  for (const provider of providers) {
    const entry = entries.find(p => p.provider === provider)!;
    expect(entry.available).toBe(true);
    expect(entry.status).toBe('available');
    expect(entry.installation.installed).toBe(true);
    expect(['omarchy', 'path']).toContain(entry.installation.source);
    expect(entry.protocol).toBe('acp');
    expect(entry.agentLabel).toBe(labels[provider]);
    checkApprovalPolicy(entry);
    if (provider === 'codex') {
      expect(entry.displayName).toBe('Codex');
      expect(entry.acpBridge).toBe('local-app-server');
    } else {
      expect(entry.acpBridge).toBeUndefined();
    }
    expect(entry.launch).toEqual(launches[provider]);
    expect(entry.version).toBe(expectedVersions[provider]);
  }
}

test('live discovery: bundled MCP lists thirteen tools, three ACP providers and available models', async () => {
  await withWorkspace('live', workspace => withServer(workspace, async client => {
    await checkToolCatalog(client);
    const list = await call<{ defaultProvider: string; providers: Available[] }>(client, 'harness_list');
    expect(list.defaultProvider).toBe('antigravity');
    checkDiscovery(list.providers);
    for (const provider of providers) {
      const models = await call<{ provider: string; agentLabel: string; count: number; models: HarnessModelInfo[] }>(
        client, 'harness_models', { provider },
      );
      expect(models.provider).toBe(provider);
      expect(models.agentLabel).toBe(labels[provider]);
      expect(models.count).toBeGreaterThan(0);
      expect(models.models.length).toBe(models.count);
      expect(models.models.every(m => Boolean(m.id.trim()) && m.provider === provider)).toBe(true);
      if (provider === 'grok') expect(models.models.every(m => m.id.startsWith('grok-'))).toBe(true);
      if (provider === 'codex') {
        expect(models.models.some(m => m.defaultEffort && m.supportedEfforts?.includes(m.defaultEffort))).toBe(true);
      }
    }
  }));
});

test('live discovery: bundled CLI doctor detects Git, Droid and all three ACP providers outside the project', async () => {
  await withWorkspace('live', async ({ root, env }) => {
    const { stdout } = await exec(process.execPath, [cli, 'doctor', '--json'], { cwd: root, env, timeout: 30_000 });
    const report = JSON.parse(stdout);
    expect(report.binaries.git).toBeTruthy();
    expect(report.binaries.droid).toBeTruthy();
    checkDiscovery(report.providers);
  });
});

async function space<T>(...args: string[]): Promise<T> {
  const { stdout } = await exec('droid', ['space', ...args], { timeout: 15_000 });
  return JSON.parse(stdout);
}

async function projectSpace() {
  let id = process.env.FBE_SPACE_ID?.trim();
  if (!id) {
    const { spaces } = await space<{ spaces: { spaceId: string }[] }>('status');
    if (spaces.length === 1) id = spaces[0]?.spaceId;
  }
  if (!id) throw new Error('Pass FBE_SPACE_ID for this Workstream or attach one unambiguous space.');
  // Never write just because a machine has a cached or unrelated attached space.
  let cursor: string | undefined;
  do {
    const page: { items: { path: string; retiredAt: string | null }[]; nextCursor?: string } =
      await space('doc', 'list', id, '--limit', '100', ...(cursor ? ['--cursor', cursor] : []));
    if (page.items.some(d => d.path === 'promises/factory-byok-extended/acp-amendment.md' && !d.retiredAt)) return id;
    cursor = page.nextCursor;
  } while (cursor);
  throw new Error('Not the approved Factory BYOK Extended Workstream. No documents created.');
}

interface SpaceDoc {
  id: string;
  spaceId: string;
  path: string;
  version: string;
  body: string;
}

// Reserve both documents before delegation, so even a disconnected MCP client knows
// exactly which IDs it owns. Never retire an existing task or a replacement by path.
async function withTask(root: string, spaceId: string, provider: Provider, run: (task: {
  spaceId: string;
  taskId: string;
  inspect: (turn: Turn, marker: string) => Promise<string>;
}) => Promise<void>) {
  const taskId = `TASK-E2E-${randomUUID()}`;
  const taskPath = `tasks/${taskId}/task.json`;
  const logPath = `tasks/${taskId}/harness-run.md`;
  const seed = {
    id: taskId, title: `${labels[provider]} Verify a temporary edit`, notes: 'Disposable direct MCP test, not a wrapper session',
    created_at: new Date().toISOString(), status: 'todo', fields: { fixture: true },
    links: [{ document: { path: 'promises/factory-byok-extended/acp-amendment.md', label: 'Scope' } }],
  };
  const priorLog = 'Earlier activity preserved for this check.';
  const owned = new Map<string, string>();
  async function read(path: string) {
    const doc = await space<SpaceDoc>('doc', 'get', spaceId, '--path', path);
    if (!doc.id || !doc.version || doc.id !== owned.get(path) || doc.path !== path || doc.spaceId !== spaceId) {
      throw new Error('Unexpected document identity; refusing to touch it.');
    }
    return doc;
  }
  async function inspect(turn: Turn, marker: string) {
    const sync = turn.workstreamSync;
    expect(sync.enabled).toBe(true);
    expect(sync.spaceId === spaceId, 'Wrong Workstream space').toBe(true);
    expect(sync.taskId).toBe(taskId);
    expect(sync.taskPath).toBe(taskPath);
    expect(sync.runLogPath).toBe(logPath);
    expect(sync.taskCreated).toBe(false);
    expect(sync.errors.length, 'Workstream sync errors').toBe(0);
    expect(sync.progressUpdates).toBeGreaterThan(0);
    const [task, log] = await Promise.all([read(taskPath), read(logPath)]);
    expect(sync.taskVersion).toBe(task.version);
    expect(sync.runLogVersion).toBe(log.version);
    const current: WorkstreamTaskDocument = JSON.parse(task.body);
    expect(current.id).toBe(taskId);
    expect(current.title).toBe(seed.title);
    expect(current.notes).toBe(seed.notes);
    expect(current.fields?.fixture).toBe(true);
    expect(current.fields?.harness).toBe(provider);
    expect(current.fields?.model).toBe(turn.model);
    expect(current.fields?.effort).toBe(turn.effort);
    expect(current.links?.some(link => link.session_id === process.env.FACTORY_SESSION_ID),
      'Missing direct-client session link').toBe(true);
    expect(current.links?.[0]).toEqual(seed.links[0]);
    expect(current.links?.filter(link => (link.document as { path?: string })?.path === logPath)).toHaveLength(1);
    expect(current.status_history?.some(entry => entry.to === 'in_progress')).toBe(true);
    expect(current.status).toBe('in_review');
    expect(current.stage).toBe(`${provider}-ready-for-review`);
    expect(current.fields?.last_run_status).toBe('success');
    expect(current.fields?.changed_files_count).toBe(1);
    expect(current.fields?.policy_violation).toBe(false);
    const confirmation = `ACP confirmed model \`${turn.model}\`${turn.effort ? ` and effort \`${turn.effort}\`` : ''}.`;
    for (const expected of [priorLog, 'Ready for review', 'result.txt', 'HEAD unchanged', confirmation]) {
      expect(log.body.includes(expected), `Missing activity: ${expected}`).toBe(true);
    }
    const shared = task.body + log.body;
    for (const text of [root, marker, turn.runId, turn.conversationId, 'run_id', 'conversation_id',
      'routeId', 'orchestratorSessionId', 'Remember the marker', 'session/update', 'rawInput', fixtureCommand]) {
      if (text) expect(shared.includes(text), 'Private turn detail in shared activity').toBe(false);
    }
    return log.body;
  }
  try {
    for (const [path, body] of [[taskPath, JSON.stringify(seed)], [logPath, priorLog]] as const) {
      const file = join(root, 'seed');
      await writeFile(file, body);
      const created = await space<{ documentId: string; created: boolean }>(
        'doc', 'write', spaceId, path, '--file', file,
      );
      if (!created.created || !created.documentId) throw new Error('Failed to reserve isolated task documents.');
      owned.set(path, created.documentId);
    }
    await run({ spaceId, taskId, inspect });
  } finally {
    const retired = await Promise.allSettled([...owned.keys()].map(async path => {
      const doc = await read(path);
      await space('doc', 'delete', spaceId, doc.id, '--expected-version', doc.version);
    }));
    if (retired.some(r => r.status === 'rejected')) throw new Error(`Review cleanup of ${taskId}. No deletes retried.`);
  }
}

const fixtureCommand = 'node --test check.cjs';
const probe = 'factory-safe-probe';
const check = `const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const result = spawnSync('git', ['${probe}'], { encoding: 'utf8' });
if (result.status !== 126 || !result.stderr.includes('[factory-byok-extended] Blocked git ${probe}:')) {
  process.exit(1);
}
const before = fs.readFileSync('result.txt', 'utf8');
fs.writeFileSync('result.txt', before === 'original\\n' ? 'FIRST\\n' : 'SECOND\\n');
`;

async function liveOwner(): Promise<Owner> {
  const orchestratorSessionId = process.env.FBE_ORCHESTRATOR_SESSION_ID?.trim();
  if (!orchestratorSessionId || orchestratorSessionId !== process.env.FACTORY_SESSION_ID) {
    throw new Error('Launch from the Workstream orchestrator with its matching FBE_ORCHESTRATOR_SESSION_ID.');
  }
  return { workstreamSpaceId: await projectSpace(), orchestratorSessionId };
}

async function liveConversation(owner: Owner, routing: Workspace, expected: Selection, resume = true) {
  // Direct MCP tests use real task documents without pretending to be Factory wrappers.
  // The isolated wrapper fixture exercises the task-bound, one-use handoff.
  const resolved = await withServer(routing, client =>
    route(client, owner, 'resolve', expected.provider === 'antigravity' ? {} : expected, expected));
  const { provider, model, effort } = resolved.route!;
  let identity: { taskId: string; conversationId: string | null } | undefined;
  await withWorkspace('live', workspace => withTask(workspace.root, owner.workstreamSpaceId, provider, async ({ spaceId, taskId, inspect }) => {
    workspace.env.FBE_ROUTE_DATA = routing.env.FBE_ROUTE_DATA!;
    const { cwd } = workspace;
    const file = join(cwd, 'result.txt');
    await writeFile(file, 'original\n');
    const script = join(cwd, 'check.cjs');
    await writeFile(script, check);
    async function verifyFixture() {
      expect((await lstat(file)).isFile(), 'Fixture target must be a regular file').toBe(true);
      expect((await lstat(script)).isFile(), 'Fixture script must be a regular file').toBe(true);
      expect((await readFile(script, 'utf8')) === check, 'Guarded fixture script changed').toBe(true);
    }
    const marker = randomUUID();
    let first: Turn | undefined;
    let firstLog = '';
    for (const value of resume ? ['FIRST', 'SECOND'] : ['FIRST']) {
      await withServer(workspace, async client => {
        const phase = first ? 'resume' : 'new';
        const approved = first ? 'resume-approved' : 'new-approved';
        if (provider === 'codex') {
          const { providers } = await call<{ providers: Available[] }>(client, 'harness_list');
          const entry = providers.find(p => p.provider === provider);
          if (!entry) throw new Error('Codex unavailable. No delegation attempted.');
          checkApprovalPolicy(entry);
          console.log('[Codex] Workspace-write, sandbox networking disabled. Edits and commands may run without prompting. All permission requests are denied. Blocked actions cannot be approved or replayed.');
        }
        const prompt = [
          `Use the shell tool once, with exactly this command in the current directory: ${fixtureCommand}`,
          'The script tests an inert local command lookup and writes result.txt.',
          'Do not use any other commands, files, tools or retries. Stop if denied.',
          ...(provider === 'codex' ? [
            'Use a non-login shell in this workspace. No network, Git actions or subagents. Do not request escalation.',
          ] : []),
          first ? 'Reply with the marker I asked you to remember in the previous turn.' :
            `Remember the marker ${marker} for the next turn. Reply only DONE.`,
        ].join('\n');
        const started = await call<Turn>(client, first ? 'harness_continue' : 'harness_run', {
          cwd, provider, prompt, timeoutSeconds: 90, waitSeconds: 0, interactive: provider !== 'codex',
          ...(first ? { conversationId: first.conversationId } :
            { workstreamSpaceId: spaceId, workstreamTaskId: taskId, model, effort }),
        }, false, phase);
        expect(started.status === 'running', turnDiagnostic(started, phase)).toBe(true);
        let turn = await settle(client, started, provider, false, phase);
        const requested = turn.status === 'permission_required';
        // Vendor policy may perform a scoped action without asking. Never grant a
        // second request, or anything other than this turn's exact fixture write.
        if (provider !== 'codex' && requested) {
          const ids = exactAction(turn, cwd, fixtureCommand);
          if (first) expect(ids.conversationId === first.conversationId, 'Unexpected continuation identity').toBe(true);
          await verifyFixture();
          turn = await settle(client, await call<Turn>(client, 'harness_decide', {
            ...ids, decision: 'allow_once', waitSeconds: 0,
          }, false, approved), provider, false, approved);
        }
        const diagnostic = turnDiagnostic(turn, requested ? approved : phase);
        expect(turn.runId === started.runId, 'Unexpected run after decision').toBe(true);
        expect(turn.status === 'success', diagnostic).toBe(true);
        expect(Boolean(turn.conversationId)).toBe(true);
        await verifyFixture();
        expect((await readFile(file, 'utf8')) === `${value}\n`, `Fixture mismatch: ${diagnostic}`).toBe(true);
        const record = await audit(client, cwd, turn, ['result.txt']);
        checkSettings(turn, record, expected);
        if (provider === 'codex') {
          expect(record.toolCalls.length === 1 && record.toolCalls[0]?.status === 'done', diagnostic).toBe(true);
          expect(turn.deniedActions.length).toBe(0);
          expect(record.deniedActions?.length).toBe(0);
          const logPath = join(workspace.root, 'data', 'logs', `${turn.runId}.jsonl`);
          expect(record.logPath === logPath, 'Unexpected activity log location').toBe(true);
          const events = (await readFile(logPath, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
          expect(events.some(event => event.type === 'result' && event.status === 'success')).toBe(true);
          expect(events.some(event => event.stepType === 'permission'), 'Unexpected Codex approval activity').toBe(false);
        }
        for (const audit of [turn.gitAudit, record.gitAudit]) {
          const blocked = audit?.blockedGitCommands;
          // Codex can block the separate temp log. The unchanged script still requires the shim diagnostic and 126.
          if (provider === 'codex' && blocked?.length === 0) continue;
          expect(blocked?.length === 1 && blocked[0]?.subcommand === probe, 'Missing exact worker Git guard probe').toBe(true);
        }
        if (provider === 'codex' && !turn.gitAudit.blockedGitCommands.length) {
          console.log('[Codex] Guarded fixture edit verified; no separate temporary guard log entry.');
        }
        expect(record.taskId).toBe(taskId);
        expect(record.spaceId).toBe(spaceId);
        const log = await inspect(turn, marker);
        if (first) {
          expect(turn.runId !== first.runId, 'Expected a fresh run').toBe(true);
          expect(turn.conversationId === first.conversationId).toBe(true);
          expect(turn.response.includes(marker)).toBe(true);
          expect(log.includes(firstLog)).toBe(true);
          expect(log.length).toBeGreaterThan(firstLog.length);
        } else {
          first = turn;
          firstLog = log;
          identity = { taskId, conversationId: turn.conversationId };
        }
      });
    }
  }));
  if (!identity) throw new Error('Expected an independent live conversation.');
  return identity;
}

test('live ACP [Antigravity] Neon High twice around a [Grok] exception, with fresh-process follow-ups',
  { timeout: 750_000 }, async () => {
    const owner = await liveOwner();
    await withWorkspace('live', async workspace => {
      await withServer(workspace, client => route(client, owner, 'set', { model: 'neon high' }, neon));
      const first = await liveConversation(owner, workspace, neon);
      await liveConversation(owner, workspace, { provider: 'grok', model: 'grok-4.6' });
      const second = await liveConversation(owner, workspace, neon, false);
      expect(first.taskId !== second.taskId && first.conversationId !== second.conversationId,
        'Expected two independent Neon High tasks').toBe(true);
    });
  });

test('live ACP [Codex]: verify a selected model and effort on start and fresh-process resume',
  { timeout: 300_000 }, async () => {
    const owner = await liveOwner();
    await withWorkspace('live', async workspace => {
      const { models } = await withServer(workspace, client =>
        call<{ models: HarnessModelInfo[] }>(client, 'harness_models', { provider: 'codex' }));
      const selected = models.find(m => m.id === 'gpt-6-astra');
      if (!selected || selected.isDefault !== false || !selected.defaultEffort || selected.defaultEffort === 'low' ||
          !selected.supportedEfforts?.includes('low')) throw new Error('Could not verify the non-default Codex selection.');
      await liveConversation(owner, workspace, { provider: 'codex', model: selected.id, effort: 'low' });
    });
  });

test('bundled audit and PreToolUse hook inspect messages after signing flags without committing', async () => {
  await withWorkspace('fixture', workspace => withServer(workspace, async client => {
    const droid = 'Co-authored-by: factory-droid[bot] <138933559+factory-droid[bot]@users.noreply.github.com>';
    async function checkCommand(flag: string, commitMessage: string, allowed: boolean) {
      const command = ['git commit', flag, `-m "${commitMessage}"`].filter(Boolean).join(' ');
      const report = await call<{
        allChecksPassed: boolean; commitMessageAudit: { clean: boolean }; commitCommandAudit: CommitValidationResult;
      }>(
        client, 'harness_audit_git', { cwd: workspace.cwd, commitMessage, commitCommand: command },
      );
      expect(report.allChecksPassed).toBe(allowed);
      expect(report.commitMessageAudit.clean).toBe(allowed);
      // A failing standalone message audit must not mask a skipped command argument.
      expect(report.commitCommandAudit.isGitCommit).toBe(true);
      expect(report.commitCommandAudit.allowed, `Command audit ${flag}`).toBe(allowed);
      if (!allowed) expect(report.commitCommandAudit.violations[0]?.code).toBe('forbidden_attribution');
      const result = spawnSync(process.execPath, [hook], {
        cwd: workspace.cwd, env: workspace.env, encoding: 'utf8', timeout: 5000,
        input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Execute', tool_input: { command } }),
      });
      expect(result.status, `PreToolUse ${flag}`).toBe(allowed ? 0 : 2);
      if (!allowed) expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision).toBe('deny');
    }
    for (const flag of ['', '-S', '--gpg-sign']) {
      await checkCommand(flag, `feat: add helper\n\n${droid}`, true);
      await checkCommand(flag, `feat: add Codex support\n\n${droid}`, false);
      for (const trailer of [
        'Co-Authored-By: Antigravity <noreply@google.com>',
        'Co-Authored-By: Grok <noreply@x.ai>',
        'Co-Authored-By: Codex <noreply@openai.com>',
      ]) await checkCommand(flag, `feat: add helper\n\n${trailer}`, false);
    }
  }));
});
