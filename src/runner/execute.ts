import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { delimiter } from 'node:path';
import { createDefaultRegistry, type HarnessRegistry } from '../adapters/registry.js';
import type {
  HarnessEvent,
  HarnessMode,
  HarnessRunOptions,
  HarnessRunResult,
} from '../adapters/types.js';
import {
  capturePostRunGitAudit,
  capturePreRunGitSnapshot,
  type GitPostRunAudit,
} from '../git-guard/audit.js';
import { withGitGuard, type BlockedGitAttempt, type GitGuardOptions } from '../git-guard/shim.js';
import { snapshotChanges, summarizeChanges } from './changes.js';
import { gitChange, summarizeAudit, summarizeEvent, summarizeTool } from './progress.js';
import { RunStore, type RunRecord, type StoredRunStatus } from './run-store.js';

export const EDIT_ONLY_PROMPT_PREFIX = [
  '[Edit-Only Boundary]',
  'You are executing as a delegated coding harness in edit-only mode.',
  'You may inspect files, edit workspace files, and run read-only/build/test commands as permitted.',
  'Do NOT run git commit, git push, git tag, git merge, git rebase, git cherry-pick, or any command that mutates git commits or history.',
  'Leave all edits in the working tree for Factory Droid to review, sign, and commit.',
].join(' ');

export interface TaskSyncContext {
  runId: string;
  agentSessionId?: string;
  provider: string;
  agentLabel?: string;
  model?: string;
  mode?: string;
  cwd: string;
  prompt: string;
  taskId?: string;
  spaceId?: string;
  logPath: string;
}

export interface TaskSyncHooks {
  onStart?(ctx: TaskSyncContext): Promise<void> | void;
  onProgress?(ctx: TaskSyncContext, event: HarnessEvent): Promise<void> | void;
  onComplete?(
    ctx: TaskSyncContext,
    result: RunnerExecutionResult,
  ): Promise<void> | void;
  onError?(
    ctx: TaskSyncContext,
    error: Error,
    partialResult?: RunnerExecutionResult,
  ): Promise<void> | void;
}

export interface HarnessExecutionRequest {
  provider: string;
  prompt: string;
  cwd: string;
  model?: string;
  effort?: string;
  mode?: HarnessMode | string;
  allowShell?: boolean;
  conversationId?: string;
  addDirs?: string[];
  timeoutSeconds?: number;
  jsonSchema?: string | Record<string, unknown>;
  sandbox?: boolean;
  dangerouslySkipPermissions?: boolean;
  extraEnv?: Record<string, string | undefined>;
  signal?: AbortSignal;
  onPermission?: HarnessRunOptions['onPermission'];
  agentSessionId?: string;
  taskId?: string;
  spaceId?: string;
  skipEditOnlyInstruction?: boolean;
  onEvent?: (event: HarnessEvent) => void;
}

export interface RunnerDependencies {
  registry?: HarnessRegistry;
  runStore?: RunStore;
  taskSync?: TaskSyncHooks;
  gitGuardOptions?: GitGuardOptions;
  runIdGenerator?: () => string;
}

export interface RunnerExecutionResult {
  runId: string;
  status: StoredRunStatus;
  record: RunRecord;
  adapterResult: HarnessRunResult;
  gitAudit: GitPostRunAudit;
  logPath: string;
}

export function wrapEditOnlyPrompt(prompt: string): string {
  return `${EDIT_ONLY_PROMPT_PREFIX}\n\n${prompt}`;
}

function buildGuardedExtraEnv(
  guardBinDir: string,
  baseGuardedEnv: NodeJS.ProcessEnv,
  callerExtraEnv?: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = {};
  if (callerExtraEnv) {
    Object.assign(result, callerExtraEnv);
  }

  // Ensure the git guard shim directory always stays at the front of PATH,
  // even if callerExtraEnv supplied its own PATH override.
  const incomingPath =
    callerExtraEnv && typeof callerExtraEnv.PATH === 'string'
      ? callerExtraEnv.PATH
      : baseGuardedEnv.PATH ?? process.env.PATH ?? '';
  const pathParts = incomingPath
    .split(delimiter)
    .filter((entry) => entry && entry !== guardBinDir);
  result.PATH = [guardBinDir, ...pathParts].join(delimiter);
  return result;
}

export async function executeHarnessRun(
  request: HarnessExecutionRequest,
  deps: RunnerDependencies = {},
): Promise<RunnerExecutionResult> {
  const registry = deps.registry ?? createDefaultRegistry();
  const adapter = registry.get(request.provider);
  const runStore = deps.runStore ?? new RunStore();
  const cwd = await realpath(request.cwd);
  const provider = adapter.id;
  if (request.skipEditOnlyInstruction || request.dangerouslySkipPermissions) {
    throw new Error('The edit-only boundary and permission checks cannot be disabled.');
  }

  const { conversationId } = request;
  const release = conversationId
    ? await runStore.claimConversation(provider, conversationId)
    : undefined;
  try {
    const prior = conversationId !== undefined
      ? await runStore.resolveConversation({ ...request, provider, cwd, conversationId })
      : undefined;
    return await runTurn({
      ...request, provider, cwd,
      sandbox: request.sandbox ?? prior?.sandbox,
      mode: request.mode ?? (prior?.mode === 'plan' ? 'plan' : undefined),
      taskId: request.taskId ?? prior?.taskId,
      spaceId: request.spaceId ?? prior?.spaceId,
      agentSessionId: request.agentSessionId ?? prior?.agentSessionId,
    }, { ...deps, registry, runStore }, adapter.agentLabel);
  } finally {
    await release?.();
  }
}

async function runTurn(
  request: HarnessExecutionRequest,
  deps: RunnerDependencies & { registry: HarnessRegistry; runStore: RunStore },
  agentLabel: string,
): Promise<RunnerExecutionResult> {
  const { registry, runStore, taskSync } = deps;
  const { cwd, provider, model, mode, signal } = request;
  const runId = deps.runIdGenerator?.() ?? randomUUID();
  const logPath = runStore.getLogPath(runId);
  const startedMs = Date.now();
  const ctx: TaskSyncContext = {
    runId, provider, cwd, agentLabel, model, mode, logPath,
    prompt: request.prompt,
    taskId: request.taskId,
    spaceId: request.spaceId,
    agentSessionId: request.agentSessionId,
  };
  const running: RunRecord = {
    runId, provider, cwd, model, mode, logPath,
    sandbox: provider === 'antigravity' ? request.sandbox ?? false : undefined,
    protocol: 'acp',
    ownerPid: process.pid,
    conversationId: request.conversationId,
    status: 'running',
    startedAt: new Date(startedMs).toISOString(),
    toolCalls: [],
    taskId: ctx.taskId,
    spaceId: ctx.spaceId,
    agentSessionId: ctx.agentSessionId,
  };
  if (await runStore.getRun(runId)) throw new Error('Run ID already exists. Original logs were preserved.');
  // Binding an existing task is a precondition, not a best-effort progress event.
  await taskSync?.onStart?.(ctx);
  let writes = Promise.resolve();
  const pending = new Set<Promise<void>>();
  const warnings = new Set<string>();
  const observe = async (fn: () => void | Promise<void> | undefined) => {
    try {
      await fn();
    } catch {
      warnings.add('A progress update could not be delivered.');
    }
  };
  // onStart can discover the active space and create a new linked task.
  Object.assign(running, {
    taskId: ctx.taskId, spaceId: ctx.spaceId, agentSessionId: ctx.agentSessionId,
  });
  let mismatchedSession = false;
  const associate = (id?: string) => {
    if (!id) return;
    if (running.conversationId && running.conversationId !== id) {
      mismatchedSession = true;
    } else if (!running.conversationId) {
      running.conversationId = id;
      writes = writes.then(() => runStore.saveRun(running)).catch(() => {
        warnings.add('The live conversation link could not be saved.');
      });
    }
  };
  const onEvent = (event: HarnessEvent) => {
    if (event.type === 'init' || event.type === 'result') associate(event.conversationId);
    const safe = summarizeEvent(event);
    if (safe) {
      writes = writes.then(() => runStore.appendEventLog(runId, safe)).catch(() => {
        warnings.add('A local activity update could not be saved.');
      });
    }
    const update = Promise.all([
      observe(() => request.onEvent?.(event)),
      observe(() => taskSync?.onProgress?.(ctx, event)),
    ]).then(() => { pending.delete(update); });
    pending.add(update);
  };
  const permissionEvent = (state: string) => onEvent({
    type: 'status', timestamp: new Date().toISOString(),
    provider, stepType: 'permission', state,
  });
  const onPermission: HarnessRunOptions['onPermission'] = request.onPermission
    ? async (action, actionSignal) => {
        if (mismatchedSession || running.conversationId !== action.conversationId ||
            action.cwd !== cwd || signal?.aborted || actionSignal.aborted) return 'deny';
        permissionEvent('waiting');
        let allowed = false;
        try {
          const decision = await request.onPermission!(action, actionSignal);
          allowed = decision === 'allow_once' && !signal?.aborted && !actionSignal.aborted;
        } catch {
          // An unavailable decision surface must never grant permission.
        }
        permissionEvent(allowed ? 'allowed' : 'denied');
        return allowed ? 'allow_once' : 'deny';
      }
    : undefined;

  const before = await capturePreRunGitSnapshot(cwd);
  const changes = await snapshotChanges(before.repoRoot);
  let blocked: BlockedGitAttempt[] = [];
  let failure: Error | undefined;
  let adapterResult: HarnessRunResult;
  try {
    await runStore.saveRun(running);
    signal?.throwIfAborted();
    adapterResult = await withGitGuard(async (guard) => {
      const extraEnv = buildGuardedExtraEnv(guard.binDir, guard.buildEnv(process.env), request.extraEnv);
      try {
        signal?.throwIfAborted();
        return await registry.run(provider, {
          prompt: wrapEditOnlyPrompt(request.prompt),
          cwd, model, mode, signal, onPermission, extraEnv,
          effort: request.effort,
          allowShell: request.allowShell,
          conversationId: request.conversationId,
          addDirs: request.addDirs,
          timeoutSeconds: request.timeoutSeconds,
          jsonSchema: request.jsonSchema,
          sandbox: request.sandbox,
        }, onEvent);
      } finally {
        blocked = await guard.readBlockedAttempts();
      }
    }, deps.gitGuardOptions);
    associate(adapterResult.conversationId);
    if (mismatchedSession || adapterResult.provider !== provider) {
      throw new Error('The provider returned a different conversation. The original link was preserved.');
    }
  } catch (error) {
    failure = error instanceof Error ? error : new Error('The external turn failed.');
    adapterResult = {
      provider, status: 'error', exitCode: null, response: '', stderr: '',
      error: failure.message, durationSeconds: (Date.now() - startedMs) / 1000,
      toolCalls: [], deniedActions: [], warnings: [], rawEventsCount: 0,
    };
  }
  const gitAudit = summarizeAudit(await capturePostRunGitAudit(cwd, before, blocked));
  const changesVerified = await summarizeChanges(gitAudit, changes);
  await Promise.all([writes, ...pending]);

  if (!changesVerified) warnings.add('File changes could not be verified. Review the workspace manually.');
  adapterResult = {
    ...adapterResult,
    conversationId: running.conversationId,
    warnings: [...adapterResult.warnings, ...warnings],
    ...(signal?.aborted ? {
      status: 'cancelled',
      error: 'Stopped. Review any partial work before continuing.',
    } : {}),
  };
  const status = gitAudit.policyViolation ? 'policy_violation' : adapterResult.status;
  const error = gitAudit.policyViolation
    ? `Git edit-only policy violation: ${gitChange(gitAudit)}. Stop and review the repository before continuing.`
    : adapterResult.error;
  const record: RunRecord = {
    ...running,
    ownerPid: undefined,
    model: adapterResult.model ?? model,
    status, gitAudit, changesVerified,
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - startedMs,
    usage: adapterResult.usage,
    toolCalls: adapterResult.toolCalls.map(summarizeTool),
    deniedActions: adapterResult.deniedActions.map(() => ({ action: 'Denied action' })),
    warnings: [...warnings],
    error: error && status !== 'policy_violation' ? `Turn ended: ${status}. Review the agent for details.` : error,
    authRequired: adapterResult.authRequired,
    policyViolation: gitAudit.policyViolation,
  };
  const result: RunnerExecutionResult = {
    runId, status, gitAudit, logPath, adapterResult, record: { ...record, error },
  };
  try {
    await runStore.saveRun(record);
  } finally {
    if (failure && status === 'error') {
      await observe(() => taskSync?.onError?.(ctx, failure!, result));
    } else {
      await observe(() => taskSync?.onComplete?.(ctx, result));
    }
  }
  if (failure && status === 'error') throw failure;
  return result;
}
