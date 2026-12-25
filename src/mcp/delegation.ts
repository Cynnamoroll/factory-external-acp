import { realpath } from 'node:fs/promises';
import { isPermissionDenialReason, permissionDenialDetailOf } from '../acp/diagnostics.js';
import { launchArgs } from '../acp/settings.js';
import type { HarnessRegistry } from '../adapters/registry.js';
import { selectProvider, type InstallationProbe } from '../discovery/index.js';
import type { RunRecord, RunStore } from '../runner/index.js';
import {
  createWorkstreamTaskSync,
  discoverActiveSpaceId,
  type SpaceClientOptions,
} from '../workstream/index.js';

interface Delegation {
  provider?: string;
  prompt: string;
  addDirs?: string[];
  sandbox?: boolean;
  cwd?: string;
  conversationId?: string;
  mode?: string;
  model?: string;
  effort?: string;
  jsonSchema?: string | Record<string, unknown>;
  agentSessionId?: string;
  workstreamSpaceId?: string;
  workstreamTaskId?: string;
  createWorkstreamTask?: boolean;
  workstreamTaskTitle?: string;
}

export async function prepareDelegation(
  args: Delegation,
  registry: HarnessRegistry,
  runStore: RunStore,
  spaceOptions?: SpaceClientOptions,
  probe?: InstallationProbe,
  factoryAttested = false,
  signal?: AbortSignal,
) {
  const cwd = await realpath(args.cwd ?? process.cwd());
  const adapter = await selectProvider(registry, args.provider, probe, cwd, signal);
  // Reject incompatible legacy settings before creating a task or opening a session.
  launchArgs(adapter, { ...args, cwd });
  const conversationId = args.conversationId;
  const target = {
    cwd,
    provider: adapter.id,
    spaceId: args.workstreamSpaceId,
    taskId: args.workstreamTaskId,
    agentSessionId: args.agentSessionId,
  };
  let previousBinding: Pick<RunRecord, 'spaceId' | 'taskId' | 'agentSessionId'> | undefined;
  if (conversationId !== undefined) {
    const previous = await runStore.resolveConversation({
      ...target, conversationId, sandbox: args.sandbox, model: args.model, effort: args.effort,
      allowOwnershipTransfer: !!args.agentSessionId && (factoryAttested ||
        args.agentSessionId === (spaceOptions?.env ?? process.env).FACTORY_SESSION_ID),
    });
    target.spaceId ??= previous.spaceId;
    target.taskId ??= previous.taskId;
    target.agentSessionId ??= previous.agentSessionId;
    previousBinding = { spaceId: previous.spaceId, taskId: previous.taskId, agentSessionId: previous.agentSessionId };
  }
  if ((target.taskId || args.createWorkstreamTask) && !target.spaceId) {
    const spaceId = await discoverActiveSpaceId(target.spaceId, {
      ...spaceOptions,
      sessionId: target.agentSessionId ?? spaceOptions?.sessionId ?? (spaceOptions?.env ?? process.env).FACTORY_SESSION_ID,
    });
    if (!spaceId) {
      throw new Error('Cannot identify a single Workstream space. Specify workstreamSpaceId (CLI: --space-id) before delegating.');
    }
    target.spaceId = spaceId;
  }
  const { taskId, spaceId, agentSessionId } = target;
  const sync = taskId || args.createWorkstreamTask
    ? createWorkstreamTaskSync({
        taskId,
        spaceId,
        agentSessionId,
        createTask: !taskId && args.createWorkstreamTask,
        taskTitle: args.workstreamTaskTitle,
        displayName: adapter.displayName,
        agentLabel: adapter.agentLabel,
        spaceOptions,
      })
    : undefined;
  return { target, sync, agentLabel: adapter.agentLabel, previousBinding };
}

export const CODEX_LOG_WARNING =
  'Codex sandbox may block the temporary guard log; an empty log is inconclusive.';

export function runWarnings(provider: string, warnings: string[] = []) {
  return provider === 'codex' && !warnings.includes(CODEX_LOG_WARNING) ? [...warnings, CODEX_LOG_WARNING] : warnings;
}

export function publicAudit(audit: NonNullable<RunRecord['gitAudit']>, cwd?: string) {
  const { diffStat, unauthorizedCommits, dirtyBefore, repoRoot, headBefore, headAfter, ...rest } = audit;
  const showHeads = audit.headChanged || audit.policyViolation;
  return {
    ...rest,
    ...(repoRoot && repoRoot !== cwd ? { repoRoot } : {}),
    ...(showHeads ? { headBefore, headAfter } : {}),
    ...(dirtyBefore ? { dirtyBefore: true } : {}),
    ...(diffStat ? { diffStat } : {}),
    ...(unauthorizedCommits?.length ? { unauthorizedCommits } : {}),
    recordedBlockedGitAttempts: audit.blockedGitCommands?.length ?? null,
  };
}

export function publicRecord(record: RunRecord) {
  // Legacy files can contain full prompts, replies and tool arguments. Never echo them.
  if (!record.protocol) {
    const { runId, provider, cwd, conversationId, startedAt, status, logPath } = record;
    return { runId, provider, cwd, conversationId, startedAt, status, logPath, protocol: null,
      warnings: runWarnings(provider),
      nextStep: 'Legacy logs preserved. Start a new ACP conversation explicitly.' };
  }
  const { ownerPid, prompt, response, initialSettings, selection, finishedAt, policyViolation, sandbox, ...summary } = record;
  const deniedActions = Array.isArray(summary.deniedActions)
    ? summary.deniedActions.map(({ action, reason, check, editShape }) => {
        const safeReason = isPermissionDenialReason(reason) ? reason : undefined;
        const detail = permissionDenialDetailOf(
          safeReason,
          { check, editShape },
          action,
          { provider: record.provider, allowAnonymizedAction: true },
        );
        return {
          action: 'Denied action',
          ...(safeReason && { reason: safeReason }),
          ...detail,
        };
      })
    : undefined;
  const warnings = runWarnings(record.provider, record.warnings);
  return {
    ...summary,
    ...(sandbox ? { sandbox: true } : {}),
    ...(policyViolation ? { policyViolation: true } : {}),
    ...(finishedAt && summary.durationMs == null ? { finishedAt } : {}),
    ...(deniedActions !== undefined && { deniedActions }),
    ...(warnings.length > 0 && { warnings }),
    ...(record.gitAudit && { gitAudit: publicAudit(record.gitAudit, record.cwd) }),
  };
}
