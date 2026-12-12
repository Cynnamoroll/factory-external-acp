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
import type {
  HarnessDeniedAction,
  HarnessEvent,
  HarnessRunStatus,
  HarnessTokenUsage,
  HarnessToolCall,
} from '../adapters/types.js';
import type { GitPostRunAudit } from '../git-guard/audit.js';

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
  model?: string;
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
  warnings?: string[];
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
  sandbox?: boolean;
  taskId?: string;
  spaceId?: string;
  agentSessionId?: string;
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

function parseRecord(raw: string): RunRecord {
  const record = JSON.parse(raw) as RunRecord;
  if (typeof record?.startedAt !== 'string' || typeof record.provider !== 'string') {
    throw new Error('Invalid local turn record.');
  }
  if (record.protocol === 'acp' && record.status === 'running' && !isLive(record.ownerPid)) {
    return {
      ...record, status: 'error', changesVerified: false,
      error: 'Worker interrupted. Review the workspace before resuming the original conversation.',
    };
  }
  return record;
}

export function resolveDefaultRunStoreDir(): string {
  const fromPluginData = process.env.DROID_PLUGIN_DATA?.trim();
  if (fromPluginData) {
    return fromPluginData;
  }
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
    const target = this.getRunPath(record.runId);
    const tmp = `${target}.${randomUUID()}.tmp`;
    await writeFile(tmp, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await rename(tmp, target);
  }

  public async appendEventLog(runId: string, event: HarnessEvent): Promise<void> {
    await this.ensureDirectories();
    await appendFile(this.getLogPath(runId), `${JSON.stringify(event)}\n`, { mode: 0o600 });
  }

  public async getRun(runId: string): Promise<RunRecord | null> {
    try {
      const raw = await readFile(this.getRunPath(runId), 'utf8');
      return parseRecord(raw);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }

  public async listRuns(limit = 20): Promise<RunRecord[]> {
    return this.readRecords(limit, false);
  }

  private async readRecords(limit: number, requireComplete: boolean): Promise<RunRecord[]> {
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
        records.push(parseRecord(raw));
      } catch {
        // A damaged record might be the turn that tightened restrictions.
        if (requireComplete) throw new Error('Incomplete local turn history. Cannot verify continuation restrictions.');
      }
    }

    records.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return limit > 0 ? records.slice(0, limit) : records;
  }

  public async resolveConversation(target: ConversationTarget): Promise<RunRecord> {
    const turns = (await this.readRecords(0, true)).filter(
      (r) => r.conversationId === target.conversationId &&
        r.provider.toLowerCase() === target.provider.toLowerCase(),
    );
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
    const previous = { ...acp[0]! };
    for (const key of ['spaceId', 'taskId', 'agentSessionId'] as const) {
      const bound = new Set(acp.map((r) => r[key]).filter(Boolean));
      if (bound.size > 1 || (target[key] !== undefined && bound.size && !bound.has(target[key]))) {
        throw new Error('This conversation belongs to another Workstream, task or agent. Use its original link.');
      }
      previous[key] = bound.values().next().value;
    }
    if (acp.some((r) => r.status === 'running')) {
      throw new Error('A turn is already running for this conversation. Wait for it or stop it first.');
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
    return previous;
  }

  public async claimConversation(provider: string, conversationId: string): Promise<() => Promise<void>> {
    // Each contender creates its own ticket before checking peers. Never unlink a
    // competing process's ticket; a crash leaves an inert ticket rather than a stale lock.
    const key = createHash('sha256').update(JSON.stringify([provider, conversationId])).digest('hex');
    const dir = join(this.baseDir, 'turns', key);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const ticket = `${process.pid}-${randomUUID()}`;
    const path = join(dir, ticket);
    await writeFile(path, '', { flag: 'wx', mode: 0o600 });
    const release = () => unlink(path);
    try {
      const peers = await readdir(dir);
      if (peers.some((name) => name !== ticket && isLive(Number(name.split('-')[0])))) {
        throw new Error('A turn is already running for this conversation. Wait for it or stop it first.');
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
