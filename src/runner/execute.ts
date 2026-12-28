import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { delimiter } from 'node:path';
import { createDefaultRegistry, type HarnessRegistry } from '../adapters/registry.js';
import { isSafeEffort, isSafeModelId, normalizeModelSelection } from '../adapters/types.js';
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
import { readSwitchPending } from '../routing/switch-store.js';
import { resolveTurnSkills, type ResolvedTurnSkills } from '../skills/index.js';
import { snapshotChanges, summarizeChanges } from './changes.js';
import { gitChange, redactSecrets, summarizeAudit, summarizeEvent, summarizeTool } from './progress.js';
import { RunStore, type RunRecord, type StoredRunStatus, type SwitchHooks } from './run-store.js';
import { selectionSchema } from './selection.js';
import {
  isPermissionDenialReason, permissionDenialDetailOf, permissionDiagnosticsOf, runSignalsOf,
  type PermissionDiagnostic, type RunSignal,
} from '../acp/diagnostics.js';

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
  requireExistingLink?: boolean;
  provider: string;
  agentLabel?: string;
  requestedModel?: string;
  requestedEffort?: string;
  mode?: string;
  cwd: string;
  prompt: string;
  taskId?: string;
  spaceId?: string;
  logPath: string;
}

export interface TaskSyncHooks {
  hasErrors?(): boolean;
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
  skills?: string[];
  dangerouslySkipPermissions?: boolean;
  extraEnv?: Record<string, string | undefined>;
  signal?: AbortSignal;
  onPermission?: HarnessRunOptions['onPermission'];
  permissionDiagnostics?: () => readonly PermissionDiagnostic[];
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
  requireExistingLink?: boolean;
  gitGuardOptions?: GitGuardOptions;
  runIdGenerator?: () => string;
  switches?: SwitchHooks;
  factoryHome?: string;
}

export interface RunnerExecutionResult {
  runId: string;
  status: StoredRunStatus;
  record: RunRecord;
  adapterResult: HarnessRunResult;
  gitAudit: GitPostRunAudit;
  logPath: string;
}

export function wrapEditOnlyPrompt(prompt: string, skillsBlock?: string): string {
  return skillsBlock
    ? `${EDIT_ONLY_PROMPT_PREFIX}\n\n${skillsBlock}\n\n${prompt}`
    : `${EDIT_ONLY_PROMPT_PREFIX}\n\n${prompt}`;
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

async function prepareContinuation(
  store: RunStore, request: HarnessExecutionRequest & { conversationId: string }, hooks?: SwitchHooks,
) {
  const { previous, thread, head, consumed } = await store.resolveTurn({
    ...request,
    allowOwnershipTransfer: !!hooks?.scope &&
      hooks.scope.orchestratorSessionId === hooks.scope.agentSessionId,
  });
  const inherited = { model: previous.requestedModel, effort: previous.requestedEffort };
  const linked = previous.spaceId && previous.taskId && previous.agentSessionId;
  const scope = hooks?.scope;
  const ownershipTransfer = !!scope && scope.orchestratorSessionId === scope.agentSessionId &&
    scope.agentSessionId !== previous.agentSessionId;
  if (scope && (!linked || scope.workstreamSpaceId !== previous.spaceId ||
      scope.workstreamTaskId !== previous.taskId ||
      (scope.agentSessionId !== previous.agentSessionId && !ownershipTransfer))) {
    throw new Error('Cannot change the linked owner or task without a verified transfer.');
  }
  const pending = linked && await store.withSelectionLock(previous, () =>
    hooks ? hooks.read(thread) : readSwitchPending(store.baseDir, thread));
  if (!pending) {
    if (thread.uncertain) throw new Error('Uncertain configuration. Ask the orchestrator to set or clear the switch.');
    return { previous, settings: inherited,
      selection: previous.selection && selectionSchema.parse({ version: 1, previous: head }) };
  }
  if (!hooks || !thread.confirmed || consumed.has(pending.revision) ||
      request.model !== undefined || request.effort !== undefined || !request.prompt.trim()) {
    throw new Error('A pending switch requires new work from the verified wrapper without a settings override.');
  }
  const settings = normalizeModelSelection(thread.provider, pending.model, pending.effort);
  if (!settings.model || settings.model !== pending.model || settings.effort !== pending.effort) {
    throw new Error('Cannot verify the queued model or effort.');
  }
  const selection = selectionSchema.parse({ version: 1, previous: head, revision: pending.revision });
  await hooks.validate(thread, pending);
  return {
    previous, settings, selection,
    claimSwitch: (record: RunRecord) => store.withSwitchTarget(hooks.scope, async current => {
      const latest = await hooks.read(current);
      if (current.busy || current.provider !== thread.provider || current.cwd !== thread.cwd ||
          current.conversationId !== thread.conversationId || current.epoch !== thread.epoch ||
          record.agentSessionId !== previous.agentSessionId || record.taskId !== previous.taskId ||
          record.spaceId !== previous.spaceId || latest?.revision !== selection.revision ||
          latest?.model !== settings.model || latest?.effort !== settings.effort) {
        throw new Error('The linked conversation or queued selection changed. Check the switch again.');
      }
      // Saving the attempt spends exactly this revision. A later queue operation
      // can replace the metadata without being erased when this turn finishes.
      request.signal?.throwIfAborted();
      await store.saveRun(record);
    }, head),
  };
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
    const continuation = conversationId !== undefined
      ? await prepareContinuation(runStore, { ...request, provider, cwd, conversationId }, deps.switches)
      : undefined;
    const prior = continuation?.previous;
    const resolvedSkills = await resolveTurnSkills({
      cwd,
      requestedSkills: request.skills,
      isContinuation: conversationId !== undefined,
      reinjectDefaults: prior !== undefined && prior.status !== 'success',
      factoryHome: deps.factoryHome,
    });
    const selection = continuation?.settings ?? normalizeModelSelection(provider, request.model, request.effort);
    return await runTurn({
      ...request, provider, cwd, ...selection,
      sandbox: request.sandbox ?? prior?.sandbox,
      mode: request.mode ?? (prior?.mode === 'plan' ? 'plan' : undefined),
      taskId: request.taskId ?? prior?.taskId,
      spaceId: request.spaceId ?? prior?.spaceId,
      agentSessionId: request.agentSessionId ?? prior?.agentSessionId,
    }, { ...deps, registry, runStore }, adapter.agentLabel, resolvedSkills, continuation);
  } finally {
    await release?.();
  }
}

async function runTurn(
  request: HarnessExecutionRequest,
  deps: RunnerDependencies & { registry: HarnessRegistry; runStore: RunStore },
  agentLabel: string,
  resolvedSkills: ResolvedTurnSkills,
  continuation?: Awaited<ReturnType<typeof prepareContinuation>>,
): Promise<RunnerExecutionResult> {
  const { registry, runStore, taskSync } = deps;
  const { cwd, provider, model, effort, mode, signal } = request;
  const runId = deps.runIdGenerator?.() ?? randomUUID();
  const logPath = runStore.getLogPath(runId);
  const startedMs = Date.now();
  const ctx: TaskSyncContext = {
    runId, provider, cwd, agentLabel, mode, logPath,
    requireExistingLink: deps.requireExistingLink || !!continuation?.selection,
    requestedModel: model, requestedEffort: effort,
    prompt: request.prompt,
    taskId: request.taskId,
    spaceId: request.spaceId,
    agentSessionId: request.agentSessionId,
  };
  const running: RunRecord = {
    runId, provider, cwd, mode, logPath,
    initialSettings: {}, requestedModel: model, requestedEffort: effort,
    selection: continuation?.selection,
    sandbox: provider === 'antigravity' ? request.sandbox ?? false : undefined,
    protocol: 'acp',
    ownerPid: process.pid,
    conversationId: request.conversationId,
    status: 'running',
    startedAt: new Date(startedMs).toISOString(),
    toolCalls: [],
    ...(resolvedSkills.appliedSkills.length > 0 && { appliedSkills: resolvedSkills.appliedSkills }),
    taskId: ctx.taskId,
    spaceId: ctx.spaceId,
    agentSessionId: ctx.agentSessionId,
  };
  if (await runStore.getRun(runId)) throw new Error('Run ID already exists. Original logs were preserved.');
  let writes = Promise.resolve();
  const pending = new Set<Promise<void>>();
  const warnings = new Set<string>();
  const diagnostics = new Set<PermissionDiagnostic>();
  const signals = new Set<RunSignal>();
  const observe = async (fn: () => void | Promise<void> | undefined, sync = false) => {
    try {
      await fn();
    } catch {
      signals.add(sync ? 'sync_failed' : 'progress_not_saved');
      warnings.add('A progress update could not be delivered.');
    }
  };
  let mismatchedSession = false;
  let ready = false;
  const confirmation = (settings: Pick<HarnessRunResult, 'model' | 'effort'>) => {
    const confirmedModel = isSafeModelId(settings.model) ? settings.model : undefined;
    const confirmedEffort = isSafeEffort(settings.effort) ? settings.effort : undefined;
    const expectedModel = running.model ?? model;
    const expectedEffort = running.effort ?? effort;
    if ((expectedModel !== undefined && confirmedModel !== expectedModel) ||
        (expectedEffort !== undefined && confirmedEffort !== expectedEffort)) return;
    return { model: confirmedModel, effort: confirmedEffort };
  };
  const beforePrompt: NonNullable<HarnessRunOptions['beforePrompt']> = async settings => {
    const initialSettings = confirmation(settings);
    if (ready || mismatchedSession || settings.provider !== provider || !settings.conversationId.trim() ||
        (running.conversationId && settings.conversationId !== running.conversationId) || !initialSettings) {
      throw new Error('Could not verify the ACP session and settings.');
    }
    signal?.throwIfAborted();
    const verified = { ...running, conversationId: settings.conversationId, initialSettings, ...initialSettings };
    await writes;
    await runStore.withSelectionLock(verified, () => runStore.saveRun(verified));
    Object.assign(running, verified);
    ready = true;
  };
  const associate = (id?: string, initialSettings?: RunRecord['initialSettings']) => {
    if (!id) return;
    if (running.conversationId && running.conversationId !== id) {
      mismatchedSession = true;
    } else if (!ready && !running.selection && (!running.conversationId || initialSettings)) {
      running.conversationId = id;
      if (initialSettings) {
        running.initialSettings = initialSettings;
        running.model = initialSettings.model;
        running.effort = initialSettings.effort;
      }
      writes = writes.then(() => runStore.saveRun(running)).catch(() => {
        signals.add('progress_not_saved');
        warnings.add('The live conversation link could not be saved.');
      });
    }
  };
  const onEvent = (event: HarnessEvent) => {
    if (event.type === 'status') {
      for (const code of permissionDiagnosticsOf([event.permissionDiagnostic]) ?? []) diagnostics.add(code);
      for (const code of runSignalsOf([event.runSignal]) ?? []) signals.add(code);
    }
    if (event.type === 'init' || event.type === 'result') {
      const confirmed = event.provider === provider && (!running.selection || ready) ? confirmation(event) : undefined;
      event = { ...event, model: confirmed?.model, effort: confirmed?.effort };
      associate(event.conversationId, event.type === 'init' ? confirmed : undefined);
    }
    const safe = summarizeEvent(event);
    if (safe) {
      writes = writes.then(() => runStore.appendEventLog(runId, safe)).catch(() => {
        signals.add('progress_not_saved');
        warnings.add('A local activity update could not be saved.');
      });
    }
    const update = Promise.all([
      observe(() => request.onEvent?.(event)),
      observe(() => taskSync?.onProgress?.(ctx, event), true),
    ]).then(() => { pending.delete(update); });
    pending.add(update);
  };
  const permissionEvent = (state: string, permissionDiagnostic?: PermissionDiagnostic) => onEvent({
    type: 'status', timestamp: new Date().toISOString(),
    provider, stepType: 'permission', state, permissionDiagnostic,
  });
  const onPermission: HarnessRunOptions['onPermission'] = request.onPermission
    ? async (action, actionSignal) => {
        if (signal?.aborted || actionSignal.aborted) {
          diagnostics.add('turn_stopping');
          permissionEvent('denied', 'turn_stopping');
          return 'deny';
        }
        if ((running.selection && !ready) || mismatchedSession || running.conversationId !== action.conversationId ||
            action.cwd !== cwd) {
          diagnostics.add('session_unverified');
          permissionEvent('denied', 'session_unverified');
          return 'deny';
        }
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
  // onStart publishes running activity. Claim first, then release the short
  // selection lock before task sync so a newer request can queue independently.
  const claimSwitch = continuation?.claimSwitch;
  if (claimSwitch) await claimSwitch(running);
  let started = false;
  try {
    if (claimSwitch) signal?.throwIfAborted();
    await taskSync?.onStart?.(ctx);
    started = true;
    if (claimSwitch) {
      if (running.taskId !== ctx.taskId || running.spaceId !== ctx.spaceId ||
          running.agentSessionId !== ctx.agentSessionId) {
        throw new Error('The linked task changed after the switch claim.');
      }
    } else {
      // A new task or its space may only be known after onStart.
      Object.assign(running, { taskId: ctx.taskId, spaceId: ctx.spaceId, agentSessionId: ctx.agentSessionId });
      await runStore.withSelectionLock(running, () => runStore.saveRun(running));
    }
    signal?.throwIfAborted();
    adapterResult = await withGitGuard(async (guard) => {
      const extraEnv = buildGuardedExtraEnv(guard.binDir, guard.buildEnv(process.env), request.extraEnv);
      try {
        signal?.throwIfAborted();
        return await registry.run(provider, {
          prompt: wrapEditOnlyPrompt(request.prompt, resolvedSkills.block),
          cwd, model, effort, mode, signal, onPermission, beforePrompt, extraEnv,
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
    }, {
      ...deps.gitGuardOptions,
      protectedRepoRoot: deps.gitGuardOptions?.protectedRepoRoot !== undefined
        ? deps.gitGuardOptions.protectedRepoRoot
        : before.repoRoot,
      protectedGitCommonDir: deps.gitGuardOptions?.protectedGitCommonDir !== undefined
        ? deps.gitGuardOptions.protectedGitCommonDir
        : before.gitCommonDir,
    });
    associate(adapterResult.conversationId);
    if (mismatchedSession || adapterResult.provider !== provider) {
      throw new Error('The provider returned a different conversation. The original link was preserved.');
    }
  } catch (error) {
    if (!claimSwitch && !started) throw error;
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
  const confirmed = running.selection && !ready ? undefined : confirmation(adapterResult);
  adapterResult = {
    ...adapterResult,
    model: confirmed?.model,
    effort: confirmed?.effort,
    ...(!confirmed && adapterResult.status === 'success' ? {
      status: 'error',
      error: 'ACP did not confirm the requested model or effort. Review any partial work.',
    } : {}),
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
    model: adapterResult.model,
    effort: adapterResult.effort,
    status, gitAudit, changesVerified,
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - startedMs,
    usage: adapterResult.usage,
    toolCalls: adapterResult.toolCalls.map(summarizeTool),
    deniedActions: adapterResult.deniedActions.map(({ action, reason, check, editShape }) => {
      const safeReason = isPermissionDenialReason(reason) ? reason : undefined;
      const detail = permissionDenialDetailOf(safeReason, { check, editShape }, action, { provider });
      return {
        action: 'Denied action',
        ...(safeReason && { reason: safeReason }),
        ...detail,
      };
    }),
    permissionDiagnostics: permissionDiagnosticsOf([
      ...diagnostics, ...(request.permissionDiagnostics?.() ?? []),
      ...adapterResult.deniedActions.map(action => action.reason),
    ]),
    runSignals: runSignalsOf([...signals, ...(adapterResult.signals ?? [])]),
    warnings: [...warnings],
    error: !error
      ? undefined
      : status === 'policy_violation'
        ? error
        : failure && error !== 'The provider returned a different conversation. The original link was preserved.'
          ? `Turn ended: ${status}. Review the agent for details.`
          : redactSecrets(error).slice(0, 500),
    authRequired: adapterResult.authRequired,
    policyViolation: gitAudit.policyViolation,
  };
  const result: RunnerExecutionResult = {
    runId, status, gitAudit, logPath, adapterResult, record: { ...record, error },
  };
  try {
    await runStore.withSelectionLock(record, () => runStore.saveRun(record));
  } finally {
    if (failure && status === 'error') {
      await observe(() => taskSync?.onError?.(ctx, failure!, result), true);
    } else {
      await observe(() => taskSync?.onComplete?.(ctx, result), true);
    }
  }
  if (taskSync?.hasErrors?.()) signals.add('sync_failed');
  const finalSignals = runSignalsOf([...(record.runSignals ?? []), ...signals]);
  if (JSON.stringify(finalSignals) !== JSON.stringify(record.runSignals)) {
    record.runSignals = result.record.runSignals = finalSignals;
    await runStore.withSelectionLock(record, () => runStore.saveRun(record));
  }
  if (failure && status === 'error') throw failure;
  return result;
}
