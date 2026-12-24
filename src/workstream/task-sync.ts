import {
  formatHarnessAgentTitle,
  isSafeEffort,
  isSafeModelId,
  isValidAgentLabel,
} from '../adapters/types.js';
import { activity, gitChange } from '../runner/progress.js';
import type {
  RunnerExecutionResult,
  TaskSyncContext,
  TaskSyncHooks,
} from '../runner/execute.js';
import {
  discoverActiveSpaceId,
  getSpaceDoc,
  updateJsonSpaceDoc,
  writeSpaceDoc,
  type OptimisticWriteParams,
  type SpaceClientOptions,
} from './space.js';

export interface WorkstreamTaskStatusHistoryEntry {
  from?: string;
  to: string;
  at: string;
  stage?: string;
  [key: string]: unknown;
}

export interface WorkstreamTaskDocument {
  id: string;
  title: string;
  notes?: string;
  status: string;
  created_at: string;
  updated_at?: string;
  completed_at?: string;
  created_by_session_id?: string | null;
  links?: Array<Record<string, unknown>>;
  stage?: unknown;
  fields?: Record<string, unknown>;
  status_history?: WorkstreamTaskStatusHistoryEntry[];
  [key: string]: unknown;
}

export interface WorkstreamTaskSyncOptions {
  agentSessionId?: string;
  spaceId?: string;
  taskId?: string;
  createTask?: boolean;
  taskTitle?: string;
  taskNotes?: string;
  displayName?: string;
  agentLabel?: string;
  progressThrottleMs?: number;
  spaceOptions?: SpaceClientOptions;
  now?: () => Date;
}

export interface WorkstreamSyncSummary {
  enabled: boolean;
  reason?: string;
  spaceId?: string;
  taskId?: string;
  taskCreated: boolean;
  taskPath?: string;
  runLogPath?: string;
  taskVersion?: string;
  runLogVersion?: string;
  progressUpdates: number;
  errors: string[];
}

export interface WorkstreamTaskSyncController {
  hooks: TaskSyncHooks;
  getSummary(): WorkstreamSyncSummary;
}

const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  antigravity: 'Antigravity',
  grok: 'Grok',
  codex: 'Codex',
  claude: 'Claude Code',
};

const PROVIDER_AGENT_LABELS: Record<string, string> = {
  antigravity: '[Antigravity]',
  grok: '[Grok]',
  codex: '[Codex]',
  claude: '[Claude]',
};

const PROVIDER_CODES: Record<string, string> = {
  antigravity: 'AGY',
  grok: 'GROK',
  codex: 'CODEX',
  claude: 'CLAUDE',
};

function getDisplayName(provider: string, override?: string): string {
  if (override?.trim()) return override.trim();
  return (
    PROVIDER_DISPLAY_NAMES[provider.toLowerCase()] ??
    (provider.charAt(0).toUpperCase() + provider.slice(1))
  );
}

function getAgentLabel(
  provider: string,
  displayName: string,
  optionOverride?: string,
  ctxLabel?: string,
): string {
  if (optionOverride && isValidAgentLabel(optionOverride)) {
    return optionOverride;
  }
  if (ctxLabel && isValidAgentLabel(ctxLabel)) {
    return ctxLabel;
  }
  const known = PROVIDER_AGENT_LABELS[provider.toLowerCase()];
  if (known) return known;
  const sanitized = displayName.replace(/[\[\]]/g, '').trim() || 'External';
  return `[${sanitized}]`;
}

function getProviderCode(provider: string): string {
  const known = PROVIDER_CODES[provider.toLowerCase()];
  if (known) return known;
  const cleaned = provider.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return cleaned || 'EXT';
}

export function generateWorkstreamTaskId(provider: string, runId: string): string {
  const code = getProviderCode(provider);
  const short = runId.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase() || 'RUN';
  return `TASK-${code}-${short}`;
}

function ensureDocumentLink(
  existingLinks: Array<Record<string, unknown>> | undefined,
  docPath: string,
  label: string,
  sessionId?: string | null,
): Array<Record<string, unknown>> {
  const links: Array<Record<string, unknown>> = Array.isArray(existingLinks)
    ? existingLinks.map((item) => ({ ...item }))
    : [];

  if (sessionId) {
    const hasSession = links.some((l) => l.session_id === sessionId);
    if (!hasSession) {
      links.push({ session_id: sessionId });
    }
  }

  const existingDocLink = links.find((l) => {
    const doc = l.document as { path?: unknown } | undefined;
    return doc && typeof doc === 'object' && doc.path === docPath;
  });

  if (!existingDocLink) {
    links.push({
      document: {
        path: docPath,
        label,
      },
    });
  }

  return links;
}

function appendStatusHistory(
  existingHistory: WorkstreamTaskStatusHistoryEntry[] | undefined,
  prevStatus: string | undefined,
  prevStage: unknown,
  nextStatus: string,
  nextStage: string,
  at: string,
): WorkstreamTaskStatusHistoryEntry[] {
  const history = Array.isArray(existingHistory) ? [...existingHistory] : [];
  if (history.length > 0 && prevStatus === nextStatus && prevStage === nextStage) {
    return history;
  }
  const entry: WorkstreamTaskStatusHistoryEntry = {
    to: nextStatus,
    at,
    stage: nextStage,
  };
  if (prevStatus && prevStatus !== nextStatus) {
    entry.from = prevStatus;
  }
  history.push(entry);
  return history;
}

function outcome(result?: RunnerExecutionResult): { stage: string; text: string; status?: string } {
  switch (result?.status) {
    case 'success':
      if (result.gitAudit.changedFiles.length) {
        return { stage: 'ready-for-review', text: 'Ready for review. Check the working-tree changes before committing.', status: 'in_review' };
      }
      return { stage: 'completed', text: 'Turn complete. Review the response in the linked agent.', status: 'in_review' };
    case 'cancelled':
      return { stage: 'stopped', text: 'Stopped. Review any partial work before continuing.', status: 'canceled' };
    case 'denied':
      return { stage: 'denied', text: 'Action denied. Review the request in the agent before a scoped retry.' };
    case 'partial':
      return { stage: 'partial', text: 'Partial result. Review completed actions before retrying outstanding work.' };
    case 'policy_violation':
      return { stage: 'policy-violation', text: 'Stop: Git policy violation. Inspect the repository before continuing.' };
    case 'auth_required':
      return { stage: 'authentication-required', text: 'Requires an authorized local account. Ask the user to check the selected CLI before retrying.' };
    case 'timeout':
      return { stage: 'timeout', text: 'Timed out. Review partial work before retrying.' };
    default:
      return { stage: 'error', text: 'Turn failed. Review the agent for the next step and check for partial edits.' };
  }
}

function confirmedSettings(result?: RunnerExecutionResult) {
  const { model, effort } = result?.record ?? {};
  return {
    model: isSafeModelId(model) ? model : null,
    effort: isSafeEffort(effort) ? effort : null,
  };
}

function renderUpdate(
  title: string,
  startedAt: string,
  message: string,
  actions: readonly string[],
  result?: RunnerExecutionResult,
): string {
  const lines = [`## ${title} · ${startedAt}`, '', message, ''];
  if (result) {
    const { gitAudit, record, adapterResult } = result;
    const { model, effort } = confirmedSettings(result);
    const settings = [model && `model \`${model}\``, effort && `effort \`${effort}\``].filter(Boolean);
    if (settings.length) lines.push(`ACP confirmed ${settings.join(' and ')}.`, '');
    else if (record.requestedModel || record.requestedEffort) lines.push('Requested settings were not confirmed by ACP.', '');
    if (record.changesVerified) {
      const count = gitAudit.changedFiles.length;
      lines.push(`**${count} ${count === 1 ? 'file' : 'files'} changed during the turn**`);
      for (const file of gitAudit.changedFiles.slice(0, 30)) {
        lines.push(`- \`${file.replace(/[\x00-\x1f\x7f`]/g, '?').slice(0, 200)}\``);
      }
      if (gitAudit.changedFiles.length > 30) lines.push('- More paths are available in the local audit.');
    } else {
      lines.push('File changes could not be verified. Review the workspace manually.');
    }
    if (gitAudit.isGitRepo) {
      const nextStep = gitAudit.policyViolation ? 'Do not commit.' : 'No new commit observed.';
      lines.push('', `Git ${gitChange(gitAudit)}. ${nextStep}`);
    }
    lines.push(`Recorded blocked Git attempts: ${gitAudit.blockedGitCommands.length}.`);
    if (record.provider === 'codex') {
      lines.push('The Codex sandbox may prevent writes to the temporary guard log. An empty log is inconclusive about attempts or interception.');
    }
    if (adapterResult.deniedActions.length) {
      lines.push(`Denied actions: ${adapterResult.deniedActions.length}.`);
    }
    lines.push('');
  }
  if (actions.length) lines.push('**Recent activity**', '', ...actions.map((item) => `- ${item}`));
  return `${lines.join('\n').trimEnd()}\n`;
}

export function createWorkstreamTaskSync(
  options: WorkstreamTaskSyncOptions = {},
): WorkstreamTaskSyncController {
  const now = options.now ?? (() => new Date());
  const spaceOptions = options.spaceOptions ?? {};
  const summary: WorkstreamSyncSummary = {
    enabled: false, taskCreated: false, progressUpdates: 0, errors: [],
  };
  let startedAt = '';
  let generated = false;
  let lastProgress = 0;
  let displayName = '';
  let title = '';
  let logMeta: OptimisticWriteParams | undefined;
  let previous: string | undefined;
  let writes = Promise.resolve();
  const actions: string[] = [];
  const tools = new Map<number, string>();

  const recordError = (context: string) => {
    if (!summary.errors.includes(context)) summary.errors.push(context);
  };

  async function updateTask(
    ctx: TaskSyncContext,
    stage: string,
    status: string,
    result?: RunnerExecutionResult,
    initial = false,
  ) {
    const { taskPath, runLogPath } = summary;
    if (!ctx.taskId || !ctx.spaceId || !taskPath || !runLogPath) return;
    const { taskId, spaceId } = ctx;
    let created = false;
    const saved = await updateJsonSpaceDoc<WorkstreamTaskDocument>(
      spaceId, taskPath, (current) => {
        const timestamp = now().toISOString();
        if ((!current && !generated) || (current && current.id !== taskId)) {
          throw new Error('The requested task does not exist in this space.');
        }
        // A linked turn must never recreate a withdrawn link. Recheck the version
        // being written, including every retry after a concurrent task edit.
        if (ctx.requireExistingLink && (!current || !['todo', 'in_progress', 'in_review'].includes(current.status) ||
            !ctx.agentSessionId || !current.links?.some(link => link.session_id === ctx.agentSessionId))) {
          throw new Error('The original wrapper is no longer linked to an active task.');
        }
        if ((initial && generated && current) ||
            (!initial && current?.fields?.harness_turn_started_at !== startedAt)) {
          throw new Error('Another turn now owns this task.');
        }
        created = !current;
        const base = current ?? {
          id: taskId,
          title,
          created_at: timestamp,
          created_by_session_id: ctx.agentSessionId ?? null,
          notes: options.taskNotes ?? `Delegated to ${displayName} under the edit-only Git guard.`,
        };
        const nextStage = `${ctx.provider}-${stage}`;
        return {
          ...base,
          status,
          updated_at: timestamp,
          stage: nextStage,
          links: ensureDocumentLink(current?.links, runLogPath, `${displayName} activity`, ctx.agentSessionId),
          fields: {
            ...current?.fields,
            harness: ctx.provider,
            ...confirmedSettings(result),
            harness_turn_started_at: startedAt,
            last_run_status: result?.status ?? (stage === 'error' ? 'error' : 'running'),
            changed_files_count: result?.record.changesVerified ? result.gitAudit.changedFiles.length : null,
            policy_violation: result?.gitAudit.policyViolation ?? null,
            denied_actions_count: result?.adapterResult.deniedActions.length ?? null,
          },
          status_history: appendStatusHistory(
            current?.status_history, current?.status, current?.stage, status, nextStage, timestamp,
          ),
        };
      }, 3, spaceOptions,
    );
    summary.taskVersion = saved.writeResult.version;
    if (initial) summary.taskCreated = created;
  }

  async function writeActivity(ctx: TaskSyncContext, body: string) {
    if (!ctx.spaceId || !summary.runLogPath) return;
    if (previous === undefined) {
      const existing = await getSpaceDoc(ctx.spaceId, summary.runLogPath, spaceOptions);
      previous = existing?.body ?? '';
      if (existing) logMeta = { documentId: existing.documentId, expectedVersion: existing.version };
    }
    // Only replace this turn's section. Never retry an optimistic conflict
    // with another writer's version and our stale copy of earlier turns.
    const content = previous ? `${body}\n---\n\n${previous}` : body;
    const saved = await writeSpaceDoc(ctx.spaceId, summary.runLogPath, content, logMeta, spaceOptions);
    logMeta = { documentId: saved.documentId, expectedVersion: saved.version };
    summary.runLogVersion = saved.version;
  }

  function enqueue(
    ctx: TaskSyncContext,
    message: string,
    stage?: string,
    status = 'in_progress',
    result?: RunnerExecutionResult,
    progress = false,
  ) {
    const body = renderUpdate(displayName, startedAt, message, actions, result);
    writes = writes.then(async () => {
      if (stage) {
        try {
          await updateTask(ctx, stage, status, result);
        } catch {
          recordError('Could not update the linked task. Check for newer activity.');
          if (ctx.requireExistingLink) return;
        }
      }
      try {
        await writeActivity(ctx, body);
        if (progress) summary.progressUpdates++;
      } catch {
        recordError('Could not update the activity log. Check the task and space access.');
      }
    });
    return writes;
  }

  function finish(ctx: TaskSyncContext, result?: RunnerExecutionResult) {
    if (!summary.enabled) return;
    const { stage, text, status } = outcome(result);
    return enqueue(ctx, text, stage, status, result);
  }

  const hooks: TaskSyncHooks = {
    hasErrors: () => summary.errors.length > 0,
    async onStart(ctx) {
      const supplied = ctx.taskId ?? options.taskId;
      try {
        for (const key of ['spaceId', 'taskId', 'agentSessionId'] as const) {
          if (ctx[key] && options[key] && ctx[key] !== options[key]) {
            throw new Error('Workstream target does not match the conversation.');
          }
        }
        const env = spaceOptions.env ?? process.env;
        ctx.agentSessionId ??= options.agentSessionId?.trim() || spaceOptions.sessionId?.trim() ||
          env.FACTORY_SESSION_ID?.trim() || undefined;
        const spaceId = await discoverActiveSpaceId(ctx.spaceId ?? options.spaceId, {
          ...spaceOptions, sessionId: ctx.agentSessionId,
        });
        if (!spaceId) {
          summary.reason = 'no_active_space';
          if (supplied !== undefined) throw new Error('No unambiguous task space.');
          return;
        }
        if (supplied === undefined && !options.createTask) {
          summary.reason = 'no_task_target';
          return;
        }
        const taskId = supplied?.trim() ?? generateWorkstreamTaskId(ctx.provider, ctx.runId);
        generated = supplied === undefined;
        if (!/^[A-Za-z0-9_-]{1,128}$/.test(taskId)) {
          summary.reason = 'invalid_task_id';
          throw new Error('Invalid task ID.');
        }
        summary.taskPath = `tasks/${taskId}/task.json`;
        summary.runLogPath = `tasks/${taskId}/harness-run.md`;
        displayName = getDisplayName(ctx.provider, options.displayName);
        const label = getAgentLabel(ctx.provider, displayName, ctx.agentLabel, options.agentLabel);
        title = formatHarnessAgentTitle(label, options.taskTitle?.trim() || 'Delegated task');
        startedAt = now().toISOString();
        await updateTask({ ...ctx, taskId, spaceId }, 'running', 'in_progress', undefined, true);
        ctx.taskId = summary.taskId = taskId;
        ctx.spaceId = summary.spaceId = spaceId;
        summary.enabled = true;
        await enqueue(ctx, 'Working under the edit-only Git guard. Vendor rules may allow or deny actions without a prompt.');
      } catch {
        summary.enabled = false;
        const message = 'Could not verify the linked task. Check its ID, space and agent before retrying.';
        recordError(message);
        throw new Error(message);
      }
    },

    onProgress(ctx, event) {
      if (!summary.enabled) return;
      let text: string;
      let stage: string | undefined;
      if (event.type === 'tool_start' || event.type === 'tool_end') {
        const name = activity(event.toolName, event.parameters);
        const key = event.stepIndex;
        if (event.type === 'tool_start') {
          if (key !== undefined) tools.set(key, name);
          text = `${name} (requested)`;
        } else {
          const label = event.parameters?.command || key === undefined ? name : tools.get(key) ?? name;
          if (key !== undefined) tools.delete(key);
          text = `${label} (${event.error ? 'failed' : 'completed'})`;
        }
      } else if (event.type === 'status' && event.state === 'planning') {
        text = 'Planning the next steps.';
      } else if (event.type === 'status' && event.stepType === 'permission') {
        if (event.state === 'waiting') {
          text = 'Waiting for a decision in the linked agent.';
          stage = 'waiting-for-approval';
        } else if (event.state === 'denied' || event.state === 'allowed') {
          text = event.state === 'denied' ? 'Action denied.' : 'One action approved.';
          stage = 'running';
        } else return;
      } else return;
      actions.push(text);
      if (actions.length > 20) actions.shift();
      const time = now().getTime();
      if (!stage && time - lastProgress < (options.progressThrottleMs ?? 3000)) return;
      lastProgress = time;
      return enqueue(ctx, text, stage, 'in_progress', undefined, true);
    },

    onComplete: finish,
    onError(ctx, _error, partial) {
      return finish(ctx, partial);
    },
  };

  return {
    hooks,
    getSummary: () => ({ ...summary, errors: [...summary.errors] }),
  };
}
