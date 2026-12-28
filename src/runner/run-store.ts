import { createHash, randomUUID } from 'node:crypto';
import {
  appendFile,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isSafeEffort, isSafeModelId, normalizeModelSelection } from '../adapters/types.js';
import {
  isPermissionDenialReason, permissionDenialDetailOf, permissionDiagnosticsOf, runSignalsOf,
  type PermissionDiagnostic, type RunSignal,
} from '../acp/diagnostics.js';
import type {
  HarnessDeniedAction,
  HarnessEvent,
  HarnessRunStatus,
  HarnessTokenUsage,
  HarnessToolCall,
} from '../adapters/types.js';
import type { GitPostRunAudit } from '../git-guard/audit.js';
import type { WrapperScope } from '../routing/index.js';
import { selectionHistory, selectionSchema, type Selection } from './selection.js';

export type StoredRunStatus =
  | 'running'
  | 'policy_violation'
  | HarnessRunStatus;

export interface RunRecord {
  runId: string;
  protocol?: 'acp';
  agentSessionId?: string;
  ownerPid?: number;
  changesVerified?: boolean;
  provider: string;
  // Pin verified defaults even if the session drifts or the worker exits.
  initialSettings?: { model?: string; effort?: string };
  selection?: Selection;
  requestedModel?: string;
  requestedEffort?: string;
  model?: string;
  effort?: string;
  mode?: string;
  sandbox?: boolean;
  conversationId?: string;
  cwd: string;
  prompt?: string;
  status: StoredRunStatus;
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  usage?: HarnessTokenUsage;
  toolCalls: HarnessToolCall[];
  deniedActions?: HarnessDeniedAction[];
  permissionDiagnostics?: PermissionDiagnostic[];
  runSignals?: RunSignal[];
  warnings?: string[];
  appliedSkills?: string[];
  gitAudit?: GitPostRunAudit;
  response?: string;
  error?: string;
  authRequired?: boolean;
  policyViolation?: boolean;
  taskId?: string;
  spaceId?: string;
  logPath: string;
}

export interface RunStoreOptions {
  baseDir?: string;
}

export interface ConversationTarget {
  provider: string;
  cwd: string;
  conversationId: string;
  model?: string;
  effort?: string;
  sandbox?: boolean;
  taskId?: string;
  spaceId?: string;
  agentSessionId?: string;
  /** The Factory host may claim a transfer; Router still verifies its owner and task. */
  allowOwnershipTransfer?: boolean;
}

type Choice = { model: string; effort?: string };
export type SwitchPending = Choice & { revision: string };
export interface SwitchTarget {
  provider: string;
  cwd: string;
  conversationId: string;
  busy: boolean;
  confirmed?: Choice;
  applying?: Choice;
  uncertain: boolean;
  epoch: string;
  consumedRevision?: string;
}

export interface SwitchHooks {
  scope: WrapperScope;
  read(target: SwitchTarget): Promise<SwitchPending | undefined>;
  validate(target: SwitchTarget, pending: SwitchPending): Promise<void>;
}

function assertRunId(runId: string): void {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(runId)) throw new Error('Invalid run ID.');
}

function isLive(pid: number | undefined): boolean {
  if (!pid || !Number.isSafeInteger(pid) || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

type Lookup = ConversationTarget | WrapperScope;

function sanitizeStoredDeniedAction(provider: string, entry: unknown): HarnessDeniedAction | null {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const raw = entry as Record<string, unknown>;
  const originalAction = typeof raw.action === 'string' ? raw.action : false;
  const reason = isPermissionDenialReason(raw.reason) ? raw.reason : undefined;
  const detail = permissionDenialDetailOf(
    reason,
    { check: raw.check, editShape: raw.editShape },
    originalAction,
    { provider, allowAnonymizedAction: true },
  );
  return {
    action: 'Denied action',
    ...(reason && { reason }),
    ...detail,
  };
}

function sanitizeStoredDeniedActions(provider: string, entries: readonly unknown[]): HarnessDeniedAction[] {
  return entries
    .map((entry) => sanitizeStoredDeniedAction(provider, entry))
    .filter((entry): entry is HarnessDeniedAction => entry !== null);
}

function normalizeStoredDeniedActions(record: RunRecord): RunRecord {
  if (Array.isArray(record.deniedActions)) {
    return {
      ...record,
      deniedActions: sanitizeStoredDeniedActions(record.provider, record.deniedActions),
    };
  }
  if ('deniedActions' in record) {
    const { deniedActions: _malformed, ...rest } = record;
    return rest;
  }
  return record;
}

function parseRecord(raw: string, target?: Lookup): RunRecord | null {
  const record = JSON.parse(raw) as RunRecord;
  if (typeof record?.startedAt !== 'string' || typeof record.provider !== 'string') {
    throw new Error('Invalid local turn record.');
  }
  if (target && ('conversationId' in target
    ? record.conversationId !== target.conversationId || record.provider.toLowerCase() !== target.provider.toLowerCase()
    : record.spaceId !== target.workstreamSpaceId || record.taskId !== target.workstreamTaskId ||
      record.agentSessionId !== target.agentSessionId)) return null;
  if (record.selection !== undefined && !selectionSchema.safeParse(record.selection).success) {
    throw new Error('Invalid local selection record.');
  }
  if ((record.model !== undefined && !isSafeModelId(record.model)) ||
      (record.effort !== undefined && !isSafeEffort(record.effort)) ||
      (record.initialSettings !== undefined && (!record.initialSettings ||
        typeof record.initialSettings !== 'object' || Array.isArray(record.initialSettings))) ||
      (record.initialSettings?.model !== undefined && !isSafeModelId(record.initialSettings.model)) ||
      (record.initialSettings?.effort !== undefined && !isSafeEffort(record.initialSettings.effort)) ||
      (record.requestedModel !== undefined && !isSafeModelId(record.requestedModel)) ||
      (record.requestedEffort !== undefined && !isSafeEffort(record.requestedEffort))) {
    throw new Error('Invalid local model or effort.');
  }
  const diagnostics = permissionDiagnosticsOf(record.permissionDiagnostics);
  const signals = runSignalsOf(record.runSignals);
  if (diagnostics) record.permissionDiagnostics = diagnostics;
  else delete record.permissionDiagnostics;
  if (signals) record.runSignals = signals;
  else delete record.runSignals;
  // Older records fell back to the request when no model was confirmed.
  if (!record.initialSettings && record.model && !record.requestedModel && !record.requestedEffort && !record.effort) {
    record.requestedModel = record.model;
    delete record.model;
  }
  const normalized = normalizeStoredDeniedActions(record);
  if (normalized.protocol === 'acp' && normalized.status === 'running' && !isLive(normalized.ownerPid)) {
    return {
      ...normalized,
      ownerPid: undefined,
      status: 'error',
      changesVerified: false,
      finishedAt: normalized.finishedAt ?? new Date().toISOString(),
      model: undefined,
      effort: undefined,
      error: 'Worker interrupted. Review the workspace before resuming the original conversation.',
    };
  }
  return normalized;
}

export function resolveDefaultRunStoreDir(): string {
  const fromPluginData = process.env.DROID_PLUGIN_DATA?.trim();
  if (fromPluginData) {
    return fromPluginData;
  }
  // Keep the original data path so the plugin rename cannot orphan conversation history.
  return join(homedir(), '.factory', 'data', 'factory-byok-extended');
}

export class RunStore {
  public readonly baseDir: string;
  public readonly runsDir: string;
  public readonly logsDir: string;

  constructor(options: RunStoreOptions = {}) {
    this.baseDir = options.baseDir ?? resolveDefaultRunStoreDir();
    this.runsDir = join(this.baseDir, 'runs');
    this.logsDir = join(this.baseDir, 'logs');
  }

  public getRunPath(runId: string): string {
    assertRunId(runId);
    return join(this.runsDir, `${runId}.json`);
  }

  public getLogPath(runId: string): string {
    assertRunId(runId);
    return join(this.logsDir, `${runId}.jsonl`);
  }

  public async ensureDirectories(): Promise<void> {
    await Promise.all([
      mkdir(this.runsDir, { recursive: true, mode: 0o700 }),
      mkdir(this.logsDir, { recursive: true, mode: 0o700 }),
    ]);
  }

  public async saveRun(record: RunRecord): Promise<void> {
    await this.ensureDirectories();
    const sanitized = normalizeStoredDeniedActions(record);
    const target = this.getRunPath(sanitized.runId);
    const tmp = `${target}.${randomUUID()}.tmp`;
    await writeFile(tmp, `${JSON.stringify(sanitized, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await rename(tmp, target);
  }

  public async appendEventLog(runId: string, event: HarnessEvent): Promise<void> {
    await this.ensureDirectories();
    await appendFile(this.getLogPath(runId), `${JSON.stringify(event)}\n`, { mode: 0o600 });
  }

  private async reconcileIfDead(raw: string, parsed: RunRecord | null): Promise<RunRecord | null> {
    if (!parsed || parsed.protocol !== 'acp' || parsed.status !== 'error') return parsed;
    try {
      const orig = JSON.parse(raw) as { status?: unknown; ownerPid?: unknown };
      if (orig.status !== 'running' || typeof orig.ownerPid !== 'number') return parsed;
      const deadPid = orig.ownerPid;
      const persist = async () => {
        const currentRaw = await readFile(this.getRunPath(parsed.runId), 'utf8').catch(() => null);
        if (!currentRaw) return;
        const currentOrig = JSON.parse(currentRaw) as { status?: unknown; ownerPid?: unknown };
        if (currentOrig.status !== 'running' || currentOrig.ownerPid !== deadPid) return;
        const rechecked = parseRecord(currentRaw);
        if (rechecked && rechecked.status === 'error') {
          await this.saveRun(rechecked);
        }
      };
      if (parsed.conversationId) {
        await this.withSelectionLock(parsed, persist).catch(() => {});
      } else {
        await persist().catch(() => {});
      }
    } catch {
      // Best-effort reconciliation must never fail status reads.
    }
    return parsed;
  }

  public async getRun(runId: string): Promise<RunRecord | null> {
    try {
      const raw = await readFile(this.getRunPath(runId), 'utf8');
      return await this.reconcileIfDead(raw, parseRecord(raw));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }

  public async listRuns(limit = 20): Promise<RunRecord[]> {
    return this.readRecords(limit);
  }

  private async readRecords(limit: number, target?: Lookup): Promise<RunRecord[]> {
    let entries: string[];
    try {
      entries = await readdir(this.runsDir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw err;
    }

    const records: RunRecord[] = [];
    for (const file of entries) {
      if (!file.endsWith('.json')) continue;
      try {
        const raw = await readFile(join(this.runsDir, file), 'utf8');
        const record = parseRecord(raw, target);
        if (record) {
          if (!target) await this.reconcileIfDead(raw, record);
          records.push(record);
        }
      } catch {
        // A damaged record might be the turn that tightened restrictions.
        if (target) throw new Error('Incomplete local turn history. Cannot verify continuation restrictions.');
      }
    }

    records.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return limit > 0 ? records.slice(0, limit) : records;
  }

  public async resolveConversation(target: ConversationTarget): Promise<RunRecord> {
    return (await this.resolveTurn(target)).previous;
  }

  public async resolveTurn(target: ConversationTarget, ownerLookup = false) {
    const turns = await this.readRecords(0, target);
    if (!target.conversationId.trim() || !turns.length) {
      throw new Error('No local conversation for this provider. Check the conversation or start a new one.');
    }
    const acp = turns.filter((r) => r.protocol === 'acp');
    if (!acp.length) {
      throw new Error('Legacy conversation cannot resume over ACP. Its logs are preserved. Start a new conversation explicitly.');
    }
    const cwd = await realpath(target.cwd);
    if (acp.some((r) => r.cwd !== cwd)) {
      throw new Error('This conversation belongs to a different workspace. Use its original workspace.');
    }
    const provider = target.provider.toLowerCase();
    const { last, pin, head, consumed, ...state } = selectionHistory(provider, acp);
    const previous = { ...last };
    if ((ownerLookup || last.selection) && acp.length !== turns.length) {
      throw new Error('Cannot verify a mixed legacy and ACP conversation.');
    }
    for (const key of ['spaceId', 'taskId'] as const) {
      const bound = new Set(acp.map((r) => r[key]).filter(Boolean));
      if (bound.size > 1 || (target[key] !== undefined && bound.size && !bound.has(target[key])) ||
          ((ownerLookup || last.selection) && acp.some(r => !r[key]))) {
        throw new Error('This conversation belongs to another Workstream, task or agent. Use its original link.');
      }
      previous[key] = bound.values().next().value;
    }
    const agents = new Set(acp.map(r => r.agentSessionId).filter(Boolean));
    if (target.agentSessionId !== undefined) {
      if (agents.size && !agents.has(target.agentSessionId)) {
        if (agents.size !== 1 || !target.allowOwnershipTransfer) {
          throw new Error('This conversation belongs to another Workstream, task or agent. Use its original link.');
        }
        previous.agentSessionId = agents.values().next().value;
      } else {
        if (agents.size > 1) {
          const chronological = [...acp].reverse();
          const transfers = chronological.slice(1).filter((r, index) =>
            r.agentSessionId !== chronological[index]?.agentSessionId).length;
          if (agents.size !== 2 || transfers !== 1 || acp[0]?.agentSessionId !== target.agentSessionId) {
            throw new Error('This conversation has an ambiguous ownership history. Use its current link.');
          }
        }
        previous.agentSessionId = target.agentSessionId;
      }
    } else {
      if (agents.size > 1) throw new Error('This conversation has multiple owners. Supply its current owner.');
      previous.agentSessionId = agents.values().next().value;
    }
    if ((ownerLookup || last.selection || target.agentSessionId !== undefined) && acp.some(r => !r.agentSessionId)) {
      throw new Error('This conversation belongs to another Workstream, task or agent. Use its original link.');
    }
    const active = acp.filter(r => r.status === 'running');
    if (active.length && (!ownerLookup || active.length > 1)) {
      throw new Error('A turn is already running for this conversation. Wait for it or stop it first.');
    }
    const requested = normalizeModelSelection(provider, target.model, target.effort);
    for (const key of ['model', 'effort'] as const) {
      if (requested[key] !== undefined && pin[key] !== requested[key]) {
        throw new Error('Cannot change the model or effort for this conversation. Start a new conversation explicitly.');
      }
      previous[key === 'model' ? 'requestedModel' : 'requestedEffort'] = pin[key];
    }
    if (previous.provider === 'antigravity') {
      // The sandbox is a launch flag, not a setting restored by session/load.
      const required = acp.some((r) => r.sandbox === true);
      if (required && target.sandbox === false) {
        throw new Error('Cannot disable the sandbox for this conversation. Start a new conversation explicitly.');
      }
      if (!required && target.sandbox !== true && acp.some((r) => r.sandbox !== false)) {
        throw new Error('The original sandbox setting is unknown. Resume with sandbox enabled or start a new conversation explicitly.');
      }
      previous.sandbox = required || target.sandbox === true;
    }
    const thread: SwitchTarget = {
      provider, cwd, conversationId: target.conversationId, busy: !!active.length, ...state,
    };
    return { previous, thread, head, consumed };
  }

  public async withSwitchTarget<T>(
    scope: WrapperScope, fn: (target: SwitchTarget) => Promise<T>, expectedHead?: string,
  ): Promise<T> {
    const { workstreamSpaceId: spaceId, workstreamTaskId: taskId, agentSessionId } = scope;
    if (!spaceId || !taskId || !agentSessionId || !scope.orchestratorSessionId) {
      throw new Error('Missing or invalid linked conversation owner.');
    }
    return this.withSelectionLock({ spaceId, taskId, agentSessionId }, async () => {
      const linked = await this.readRecords(0, scope);
      const first = linked[0];
      if (!first?.conversationId || linked.some(r => r.protocol !== 'acp' || r.provider !== first.provider ||
          r.conversationId !== first.conversationId || r.cwd !== first.cwd)) {
        throw new Error('Cannot identify one linked ACP conversation for this wrapper and task.');
      }
      const { thread, head } = await this.resolveTurn({
        provider: first.provider, cwd: first.cwd, conversationId: first.conversationId, spaceId, taskId, agentSessionId,
      }, true);
      if (expectedHead !== undefined && head !== expectedHead) throw new Error('The linked history changed.');
      if (!thread.confirmed) throw new Error('The linked conversation has no verified model yet.');
      return await fn(thread);
    });
  }

  public async withSelectionLock<T>(
    { spaceId, taskId, agentSessionId }: Pick<RunRecord, 'spaceId' | 'taskId' | 'agentSessionId'>,
    fn: () => Promise<T>,
  ): Promise<T> {
    if (!spaceId || !taskId || !agentSessionId) return fn();
    const release = await this.claim(['selection', spaceId, taskId, agentSessionId],
      'The linked selection is being updated. Check it again.', Date.now() + 5000);
    try {
      return await fn();
    } finally {
      await release();
    }
  }

  public async claimConversation(provider: string, conversationId: string): Promise<() => Promise<void>> {
    return this.claim([provider, conversationId],
      'A turn is already running for this conversation. Wait for it or stop it first.');
  }

  private async claim(identity: string[], conflict: string, deadline = 0): Promise<() => Promise<void>> {
    // Each contender creates its own ticket before checking peers. Never unlink a
    // competing process's ticket; a crash leaves an inert ticket rather than a stale lock.
    const key = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
    const dir = join(this.baseDir, 'turns', key);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const ticket = `${process.pid}-${randomUUID()}`;
    const path = join(dir, ticket);
    await writeFile(path, '', { flag: 'wx', mode: 0o600 });
    const release = () => unlink(path);
    try {
      const peers = await readdir(dir);
      if (peers.some((name) => name !== ticket && isLive(Number(name.split('-')[0])))) {
        if (Date.now() >= deadline) throw new Error(conflict);
        await release();
        await delay(15 + Math.random() * 25);
        return this.claim(identity, conflict, deadline);
      }
      return release;
    } catch (error) {
      await release();
      throw error;
    }
  }

  public async readEventLog(runId: string): Promise<HarnessEvent[]> {
    try {
      const raw = await readFile(this.getLogPath(runId), 'utf8');
      const events: HarnessEvent[] = [];
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          events.push(JSON.parse(trimmed) as HarnessEvent);
        } catch {
          // Ignore malformed log lines.
        }
      }
      return events;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw err;
    }
  }
}
