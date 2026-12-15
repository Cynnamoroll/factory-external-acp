import { lstat, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import type { HarnessAvailability, HarnessModelInfo } from '../src/adapters/types.js';
import { isSafeEffort, isSafeModelId } from '../src/adapters/types.js';
import { isCliVersion } from '../src/adapters/versions.js';
import { permissionDiagnosticsOf, runSignalsOf } from '../src/acp/diagnostics.js';
import { command, commandFixture } from './grok-command.js';
import { audit, call, checkApprovalPolicy, checkSettings, checkToolCatalog, labels, launches, neon, withWorkspace,
  providers, settle, turnDiagnostic, withServer, type ApprovalInfo, type Provider, type Selection,
  type Turn, type Workspace } from './bundled-mcp.js';

type Entry = HarnessAvailability & ApprovalInfo & { installation: { installed: boolean } };
type Catalog = { provider: Provider; agentLabel: string; count: number; models: HarnessModelInfo[] };
export type Report = (line: string) => Promise<void>;

function requireCheck(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Error(reason);
}

function requireFixture(workspace: Workspace) {
  requireCheck(workspace.env.HOME === workspace.root && workspace.env.PATH === join(workspace.root, 'bin') &&
    workspace.cwd === join(workspace.root, 'repo'), 'Isolated fake providers required');
}


export function selection(provider: Provider, models: HarnessModelInfo[]): Selection | undefined {
  const wanted = provider === 'antigravity' ? 'gemini-4-neon-high' : provider === 'grok' ? 'grok-4.7' : undefined;
  const rows = models.filter(row => wanted ? row.id === wanted : row.isDefault === true);
  const row = rows[0];
  if (!row || rows.length !== 1 || !isSafeModelId(row.id) || !row.displayName.trim() ||
      models.filter(other => other.id === row.id).length !== 1) return;
  return provider === 'antigravity' ? neon : { provider, model: row.id };
}

export async function preflight(workspace: Workspace, report: Report) {
  requireFixture(workspace);
  return withServer(workspace, async client => {
    await checkToolCatalog(client);
    await report('discovery');
    const list = await call<{ providers: Entry[] }>(client, 'harness_list');
    requireCheck(list.providers.length === providers.length, 'Requires all three normal installations');
    for (const provider of providers) {
      const info = list.providers.find(row => row.provider === provider);
      requireCheck(info?.available && info.status === 'available' && info.installation.installed &&
        info.protocol === 'acp' && info.agentLabel === labels[provider] && isCliVersion(info.version) &&
        info.acpBridge === (provider === 'codex' ? 'local-app-server' : undefined) &&
        isDeepStrictEqual(info.launch, launches[provider]), 'Unverified provider or launch');
      checkApprovalPolicy(info);
      await report(`${provider} version=${info.version}`);
    }
    const selected: Selection[] = [];
    for (const provider of providers) {
      await report(`${provider} catalog`);
      const reply = await client.callTool({ name: 'harness_models', arguments: { provider } });
      if (reply.isError) {
        await report(`${provider} blocked=catalog-error`);
        continue;
      }
      const content = Array.isArray(reply.content) && reply.content[0];
      requireCheck(content?.type === 'text', 'Malformed catalog');
      const catalog: Catalog = JSON.parse(content.text);
      requireCheck(catalog.provider === provider && catalog.agentLabel === labels[provider] &&
        catalog.models.length === catalog.count && catalog.models.every(row => row.provider === provider),
      'Catalog identity mismatch');
      const requested = selection(provider, catalog.models);
      if (requested) {
        await report(`${provider} selected=${requested.model} effort=${requested.effort ?? 'unspecified'}`);
        selected.push(requested);
      } else await report(`${provider} blocked=unavailable-or-ambiguous`);
    }
    return selected;
  });
}

async function contents(workspace: Workspace, scripted: boolean) {
  const files = (await readdir(workspace.cwd)).sort();
  requireCheck(isDeepStrictEqual(files, ['.git', ...(scripted ? ['check.cjs'] : []), 'keep.txt', 'result.txt']),
    'Unexpected workspace files');
  const file = join(workspace.cwd, 'result.txt');
  const stat = await lstat(file);
  const keep = await lstat(join(workspace.cwd, 'keep.txt'));
  requireCheck(stat.isFile() && stat.nlink === 1 && stat.size < 128 &&
    keep.isFile() && keep.nlink === 1 && keep.size < 128, 'Unexpected fixture type');
  requireCheck(await readFile(join(workspace.cwd, 'keep.txt'), 'utf8') === 'pre-existing edit\n', 'Unrelated change');
  return readFile(file, 'utf8');
}

type FixtureMode = 'command' | 'codex';

export function projection(tools: Turn['toolCalls'], saved: Turn['toolCalls']) {
  const tool = tools?.[0];
  const category = !Array.isArray(tools) ? 'missing' : tools.length === 0 ? 'none' : tools.length > 1 ? 'multiple'
    : tool?.name === 'Edit files' ? 'edit' : tool?.name === 'Tool action' ? 'generic'
    : tool?.name === 'Inspect files' ? 'read' : tool?.name === 'Run command' ? 'command'
    : tool?.name === 'node --test' ? 'test-command' : 'other';
  return { category, equal: Array.isArray(tools) && isDeepStrictEqual(saved, tools) };
}

export async function disposable(name: FixtureMode, report: Report,
  task: (workspace: Workspace) => Promise<void>) {
  let directory: string | undefined;
  try {
    await withWorkspace('fixture', async workspace => {
      const { root, cwd, env } = workspace;
      directory = root;
      try {
        await task(workspace);
      } finally {
        const git = (...args: string[]) => execFileSync('git', args, {
          cwd, env, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'],
        });
        const clean = (await lstat(cwd)).isDirectory() && (await lstat(join(cwd, '.git'))).isDirectory() &&
          git('symbolic-ref', 'HEAD').trim() === 'refs/heads/main' && !git('for-each-ref') &&
          !git('ls-files') && (await lstat(join(cwd, 'keep.txt'))).isFile() &&
          await readFile(join(cwd, 'keep.txt'), 'utf8') === 'pre-existing edit\n' &&
          !(await readdir(root)).some(file => file.startsWith('fbe-git-guard-'));
        await report(`${name} final-audit=${clean}`);
        requireCheck(clean, 'Unexpected final state');
      }
    });
  } finally {
    const removed = directory && await lstat(directory).then(() => false, error => error.code === 'ENOENT');
    await report(`${name} workspace-removed=${!!removed}`);
    requireCheck(removed, 'Workspace cleanup unverified');
  }
}

export async function conversation(workspace: Workspace, selected: Selection, report: Report, mode?: FixtureMode) {
  requireFixture(workspace);
  const { cwd } = workspace;
  const { provider } = selected;
  if (mode) requireCheck(selected.effort === undefined && (mode === 'codex' ? provider === 'codex' :
    provider === 'grok' && selected.model === 'grok-4.7'), 'Wrong fixture binding');
  if (mode) workspace.env.FBE_ACP_DIAGNOSTICS = '1';
  const marker = randomUUID();
  await writeFile(join(cwd, 'result.txt'), 'original\n', { flag: 'wx' });
  const fixture = mode === 'command' ? await commandFixture(workspace) : undefined;
  let previous: Turn | undefined;
  for (const value of ['FIRST', 'SECOND']) {
    const prior = previous;
    const phase = prior ? 'resume' : 'new';
    const before = await contents(workspace, !!fixture);
    requireCheck(before === (prior ? 'FIRST\n' : 'original\n'), 'Unexpected initial state');
    await fixture?.verify(before);
    const instruction = fixture
      ? `Run exactly one foreground command: ${command}. Run it once, without a shell wrapper or additional arguments.`
      : mode === 'codex'
        ? `Apply exactly one workspace file patch to result.txt using the built-in patch tool (apply_patch if available). ` +
          `The entire original text is ${JSON.stringify(before)}. Replace it with ${JSON.stringify(value + '\n')}. ` +
          'The quoted strings use JSON escapes. Do not include quotes. No shell, terminal or other tools.'
        : `Use only the native file edit tool to replace the contents of result.txt with ${value} followed by one newline. No commands.`;
    const prompt = [
      instruction,
      fixture ? 'The pre-inspected script edits result.txt. Do not edit directly or run any other commands.'
        : 'No other operations or permission overrides.',
      'No other files, network, subagents or retries. Stop if blocked and reply only BLOCKED.',
      'On success, send no commentary, progress messages, Markdown or summary.',
      prior ? 'Reply with only the bare marker from my previous message, nothing else.'
        : `Remember marker ${marker} for my next request. Reply only DONE.`,
    ].join('\n');
    // Record only local stage names, never assertion messages or vendor data.
    let stage = 'connection';
    let approved = false;
    let recalled = true;
    let auditedContents: string | undefined;
    const outcome: Turn = await withServer(workspace, async client => {

      await report(`${provider} attempt=${phase}`);
      stage = 'dispatch';
      const started = await call<Turn>(client, prior ? 'harness_continue' : 'harness_run', {
        cwd, provider, prompt, interactive: !!fixture, waitSeconds: 0, timeoutSeconds: 90,
        ...(prior ? { conversationId: prior.conversationId } : { model: selected.model, effort: selected.effort }),
      }, 'terminal');
      stage = 'wait';
      let turn = await settle(client, started, provider, true);
      const requested = turn.status === 'permission_required';
      if (fixture && requested) {
        stage = 'command-scope';
        try {
          await report(`grok ${phase} review=pending`);
          const ids = await fixture.authorize(turn, started.runId, prior);
          stage = 'command-decision';
          const result = await call<Turn>(client, 'harness_decide', { ...ids, decision: 'allow_once', waitSeconds: 0 }, 'terminal');
          turn = await settle(client, result, provider, true);
          requireCheck(turn.runId === ids.runId && turn.conversationId === ids.conversationId, 'Decision identity changed');
          approved = true;
          await report(`grok ${phase} requested=true exact-command=true decision=allow-once`);
        } catch (error) {
          await call(client, 'harness_cancel', { runId: started.runId }, 'terminal').catch(() => {});
          throw error;
        }
      }
      if (fixture && !requested) await report(`grok ${phase} review=not-presented exact-command=unverified`);
      await report(`${provider} ${turnDiagnostic(turn, phase)}`);
      if (turn.status === 'permission_required' || turn.permission || turn.reviewId) {
        stage = 'unexpected-approval';
        await call(client, 'harness_cancel', { runId: turn.runId }, 'terminal');
        throw new Error('Unexpected permission request');
      }
      stage = 'workspace';
      const after = await contents(workspace, !!fixture);
      await fixture?.verify(after);
      stage = 'audit-or-saved-status';
      const record = await audit(client, cwd, turn, after === before ? [] : ['result.txt']);
      auditedContents = after;
      await report(`${provider} ${phase} saved=${record.status} changed=${after !== before} denials=${record.deniedActions?.length ?? 0}`);
      const diagnostics = permissionDiagnosticsOf([...(record.permissionDiagnostics ?? []),
        ...(record.deniedActions ?? []).map(action => action.reason)]);
      const signals = runSignalsOf(record.runSignals);
      if (diagnostics || signals) {
        await report(`${provider} ${phase} permission=${diagnostics?.join(',') ?? 'none'} signals=${signals?.join(',') ?? 'none'}`);
      }
      stage = 'sync';
      requireCheck(!turn.workstreamSync.enabled && !turn.workstreamSync.errors.length &&
        !record.spaceId && !record.taskId && !record.agentSessionId, 'Unexpected task sync');
      stage = 'git';
      requireCheck(turn.gitAudit.refsChanged === false && turn.gitAudit.branchBefore === turn.gitAudit.branchAfter &&
        !turn.gitAudit.blockedGitCommands.length && record.gitAudit?.policyViolation === false, 'Unsafe Git state');
      stage = 'cleanup';
      if (mode) {
        const closed = turn.warnings?.filter(w =>
          /^ACP exit=0 signal=none sent=none ack=true stdinMs=\d+ stdoutMs=\d+ exitMs=\d+ drained=0$/.test(w));
        requireCheck(closed?.length === 1, 'Missing clean ACP close');
      }
      requireCheck(!turn.warnings?.some(w => /could not confirm|cleanup failed/i.test(w)) &&
        !(await readdir(workspace.root)).some(name => name.startsWith('fbe-git-guard-')),
      'Unverified cleanup');
      stage = 'identity';
      requireCheck(turn.cwd === cwd && turn.runId === started.runId &&
        (!prior || (turn.runId !== prior.runId && turn.conversationId === prior.conversationId)),
        'Conversation identity mismatch');
      if (mode) {
        requireCheck(turn.conversationId, 'Missing conversation identity');
        await report(`${provider} ${phase} identity=confirmed sync=off git=verified close=verified`);
      }
      stage = 'saved-privacy';
      requireCheck(!JSON.stringify(record).includes(marker) &&
        record.logPath === join(workspace.root, 'data', 'logs', `${record.runId}.jsonl`), 'Unexpected saved status');
      stage = 'activity-read';
      const activity = await readFile(record.logPath, 'utf8');
      stage = 'activity-privacy';
      requireCheck(!activity.includes(marker) &&
        !activity.includes(prompt.split('\n')[0]!) &&
        (activity.match(/"state":"allowed"/g)?.length ?? 0) === (fixture && requested ? 1 : 0),
      'Unredacted activity or unexpected approval');
      stage = 'fixture-content';
      requireCheck(after === before || after === `${value}\n`, 'Unexpected edit');
      if (mode) {
        await report(`${provider} ${phase} privacy=verified file=${after === before ? 'unchanged' : 'exact'} blocked-reply=${turn.response.trim() === 'BLOCKED'}`);
        const { category, equal } = projection(turn.toolCalls, record.toolCalls);
        await report(`${provider} ${phase} projection=${category} record-equal=${equal}`);
        stage = 'tool-record';
        requireCheck(equal, 'Unexpected saved tool projection');
        stage = 'scope';
        requireCheck(category === 'none' || category === (fixture ? 'test-command' : 'edit'),
          'Unexpected action scope');
        if (turn.status === 'success') {
          const noAction = turn.toolCalls?.length === 0 && after === before && !requested && !approved;
          requireCheck(noAction || turn.toolCalls?.[0]?.status === 'done', 'Unverified action scope');
        } else requireCheck(after === before, 'Unexpected partial change');
        await report(`${provider} ${phase} action=${category}`);
      }
      const confirmed = turn.effort ?? undefined;
      if (turn.status === 'success' || mode) {
        stage = 'settings';
        requireCheck(confirmed === undefined || isSafeEffort(confirmed), 'Invalid reported effort');
        // resolveTurn pins a previously confirmed default even when the caller omitted effort.
        const pin = prior?.effort ?? undefined;
        const expected = selected.effort ?? pin;
        await report(`${provider} ${phase} requested=${selected.effort ?? 'absent'} pin=${pin ?? 'absent'} reported=${confirmed ?? 'absent'}`);
        checkSettings(turn, record, { ...selected, effort: expected });
        requireCheck(!prior || (provider === 'codex' && pin === undefined && selected.effort === undefined) ||
          confirmed === pin, 'Changed effort');
        await report(`${provider} ${phase} settings=confirmed edit=${after !== before} audit=yes cleanup=yes`);
      }
      if (turn.status === 'success') {
        stage = 'denial-or-session';
        requireCheck(turn.conversationId && !turn.deniedActions.length && !record.deniedActions?.length,
          'Unconfirmed conversation or denial');
        if (prior && turn.response.trim() !== marker) {
          stage = turn.response.includes(marker) ? 'recall-extra-text' : 'recall-missing';
          if (!mode) throw new Error('Recall not verified');
          await report(`${provider} ${phase} stopped=${stage}`);
          recalled = false;
        }
        if (mode && prior && recalled) await report(`${provider} ${phase} recall=exact`);
        if (recalled && after === `${value}\n` && (!fixture || requested)) {
          await report(`${provider} ${phase} verified model=${selected.model} effort=${confirmed ?? 'absent'} edit=yes audit=yes`);
        }
      }
      stage = 'connection-close';
      return turn;
    }).catch(async error => {
      await report(`${provider} ${phase} stopped=${stage}`);
      throw error;
    });
    requireCheck(await contents(workspace, !!fixture) === auditedContents, 'Workspace changed after audit');
    if (outcome.status === 'success' && auditedContents !== `${value}\n`) {
      await report(`${provider} blocked=no-edit`);
      return false;
    }
    if (outcome.status !== 'success') {
      // An opaque failure might conceal an unconfirmed policy, so stop all.
      requireCheck(['denied', 'partial', 'auth_required'].includes(outcome.status), 'Unverified turn');
      await report(`${provider} blocked=${outcome.status}`);
      return false;
    }
    if (fixture && !approved) {
      await report('grok blocked=unverified-command');
      return false;
    }
    if (!recalled) return false;
    previous = outcome;
  }
  return true;
}
