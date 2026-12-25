import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { isSafeDeniedLabel } from '../acp/permissions.js';
import { isPermissionDenialReason, permissionDenialDetailOf, runSignalsOf } from '../acp/diagnostics.js';
import { switchInput } from '../approval/actor.js';
import { ApprovalPolicy, permissionRequest } from '../approval/index.js';
import {
  createDefaultRegistry,
  type HarnessRegistry,
} from '../adapters/registry.js';
import {
  DEFAULT_PROVIDER,
  NONE_AVAILABLE,
  UnavailableProvider,
  detectInstallation,
  inspectProviders,
  listProviderModels,
  type InstallationProbe,
} from '../discovery/index.js';
import {
  auditRepoForDroidCommit,
  findForbiddenAttribution,
  validateDroidCommitCommand,
} from '../git-guard/index.js';
import {
  RunStore,
  executeHarnessRun,
  type RunnerExecutionResult,
} from '../runner/index.js';
import type { SpaceClientOptions, WorkstreamSyncSummary } from '../workstream/index.js';
import { Router, routingError, type WrapperScope } from '../routing/index.js';
import { handoffSchema, routeRequest, RouteError } from '../routing/schema.js';
import { ThreadSwitches } from '../routing/switch.js';
import { prepareDelegation, publicAudit, publicRecord, runWarnings } from './delegation.js';
import { Turn } from './turn.js';
import { TerminalDiagnoses } from './diagnosis.js';

export const MCP_SERVER_NAME = 'factory-external-acp';
export const MCP_SERVER_VERSION = '0.5.5';

function readServerSha256(metaUrl: string): string | null {
  try {
    return createHash('sha256').update(readFileSync(fileURLToPath(metaUrl))).digest('hex');
  } catch {
    return null;
  }
}

const SERVER_SHA256 = readServerSha256(import.meta.url);

export interface HarnessMcpServerDependencies {
  registry?: HarnessRegistry;
  runStore?: RunStore;
  spaceOptions?: SpaceClientOptions;
  probe?: InstallationProbe;
  factoryHome?: string;
}

function jsonContent(payload: unknown, isError = false) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(payload),
      },
    ],
    ...(isError ? { isError: true } : {}),
  };
}

function buildRunResponsePayload(
  result: RunnerExecutionResult,
  workstreamSync: WorkstreamSyncSummary,
  agentLabel: string,
  interactive: boolean,
) {
  const { record, adapterResult, gitAudit } = result;
  const noEscalation = record.provider === 'codex';
  const deniedActions = adapterResult.deniedActions.map(({ action, displayName, reason, check, editShape }) => {
    const eligible = ['execute', 'read', 'edit'].includes(action);
    const handoff = !noEscalation && !interactive && (result.status === 'denied' || result.status === 'partial');
    const safeReason = isPermissionDenialReason(reason) ? reason : undefined;
    const detail = permissionDenialDetailOf(safeReason, { check, editShape }, action, { provider: record.provider });
    return {
      action: eligible ? action : 'Denied action',
      ...(safeReason && { reason: safeReason }),
      ...detail,
      ...(handoff && action === 'execute' && isSafeDeniedLabel(displayName) ? { displayName } : {}),
    };
  });
  let nextStep: string;
  if (gitAudit.policyViolation) {
    nextStep = 'Git policy violation. Inspect audit with user; do not reset.';
  } else if (noEscalation && (result.status === 'denied' || result.status === 'partial')) {
    nextStep = 'Denied. Do not seek approval or replay.';
  } else if (result.status === 'denied' || result.status === 'partial') {
    nextStep = deniedActions.some(action => action.displayName)
      ? 'Relay denied action to parent (not approval); fresh interactive decision required.'
      : 'Review denials; do not retry forbidden Git or infer permission.';
  } else if (result.status === 'auth_required') {
    nextStep = `${agentLabel} requires authentication. Verify CLI; do not switch providers.`;
  } else if (result.status === 'cancelled' || result.status === 'timeout') {
    nextStep = 'Stopped. Check partial edits; continue same conversation only if asked.';
  } else if (result.status !== 'success') {
    nextStep = 'Inspect failure and working tree; do not start a new conversation.';
  } else if (!record.changesVerified || !gitAudit.isGitRepo) {
    nextStep = 'Changes unverified; review workspace.';
  } else if (gitAudit.isGitRepo && gitAudit.changedFiles.length > 0) {
    nextStep = 'Review diffs, run harness_audit_git, commit via Droid (SSH-signed, no third-party attribution).';
  } else {
    nextStep = 'No changes to commit.';
  }

  const warnings = runWarnings(record.provider, adapterResult.warnings);
  return {
    runId: result.runId,
    protocol: record.protocol,
    provider: record.provider,
    agentLabel,
    status: result.status,
    conversationId: record.conversationId ?? null,
    requestedModel: record.requestedModel ?? null,
    requestedEffort: record.requestedEffort ?? null,
    model: record.model ?? null,
    effort: record.effort ?? null,
    ...(record.mode != null && { mode: record.mode }),
    cwd: record.cwd,
    response: adapterResult.response,
    ...(record.error != null && { error: record.error }),
    ...(record.authRequired && { authRequired: true }),
    durationSeconds: adapterResult.durationSeconds,
    ...(adapterResult.numTurns != null && { numTurns: adapterResult.numTurns }),
    ...(adapterResult.usage != null && { usage: adapterResult.usage }),
    toolCalls: record.toolCalls,
    deniedActions,
    ...(record.runSignals?.length && { runSignals: record.runSignals }),
    ...(record.appliedSkills?.length && { appliedSkills: record.appliedSkills }),
    ...(warnings.length > 0 && { warnings }),
    ...(adapterResult.structuredOutput != null && { structuredOutput: adapterResult.structuredOutput }),
    changesVerified: record.changesVerified === true,
    gitAudit: publicAudit(gitAudit, record.cwd),
    workstreamSync,
    logPath: result.logPath,
    nextStep,
  };
}

const waitSeconds = () => z.number().min(0).max(60).default(25);
const id = () => z.string().min(1);
const providerId = () => id().optional();
const runIdSchema = () => z.string().uuid();
const makeRunSharedSchema = () => ({
  provider: providerId(),
  prompt: z.string().trim().min(1),
  cwd: id().optional(),
  model: id().optional(),
  effort: id().optional(),
  mode: id().optional().describe('Omit for ordinary edits.'),
  addDirs: z.array(id()).optional(),
  timeoutSeconds: z.number().positive().max(2_147_483).optional(),
  jsonSchema: z.union([id(), z.record(z.unknown())]).optional().describe('Unsupported.'),
  sandbox: z.boolean().optional().describe('No downgrades.'),
  skills: z.array(id()).max(4).optional().describe('Factory skill names to inject; [] disables auto acp-default.'),
  workstreamSpaceId: z.string().trim().min(1).optional(),
  workstreamTaskId: z.string().trim().min(1).optional(),
  createWorkstreamTask: z.boolean().optional(),
  workstreamTaskTitle: id().optional(),
  agentSessionId: id().optional(),
  interactive: z.boolean().default(false).describe('One-use review; false for workers/no-escalation.'),
  waitSeconds: waitSeconds(),
});
const startSchema = z.object({
  ...makeRunSharedSchema(),
  handoff: handoffSchema.optional().describe('From harness_route.'),
}).strict();
const continueSchema = z.object({
  ...makeRunSharedSchema(),
  // These fields must reach the hook receipt check without trimming or defaults.
  workstreamSpaceId: id().optional(),
  workstreamTaskId: id().optional(),
  conversationId: id(),
}).strict();
type RunArgs = z.infer<typeof startSchema> & { conversationId?: string };
type Reply = ReturnType<typeof jsonContent>;

function staleRun(runId: string) {
  return jsonContent({
    runId,
    error: 'No live turn with this ID on this connection. No action taken.',
    nextStep: 'Inspect harness_status. Return to the original agent. If interrupted, offer an explicit scoped follow-up in the same conversation.',
  }, true);
}

export function createHarnessMcpServer(
  dependencies: HarnessMcpServerDependencies = {},
): McpServer {
  const registry = dependencies.registry ?? createDefaultRegistry();
  const runStore = dependencies.runStore ?? new RunStore();
  const spaceOptions = dependencies.spaceOptions;
  const probe = dependencies.probe ?? detectInstallation;
  const router = new Router(registry, probe, spaceOptions);
  const switches = new ThreadSwitches(runStore, registry, probe, spaceOptions);
  const approvals = new ApprovalPolicy(spaceOptions);
  const diagnoses = new TerminalDiagnoses(MCP_SERVER_VERSION);
  const lifetime = new AbortController();

  const server = new McpServer({
    name: MCP_SERVER_NAME,
    version: MCP_SERVER_VERSION,
  });
  server.server.oninitialized = () => {
    // Inventory only: never launch a vendor CLI during the MCP handshake.
    void Promise.allSettled(registry.listAdapters().map(({ binary }) => probe(binary, process.cwd())));
  };

  const turns = new Map<string, {
    turn: Turn<Reply>;
    snapshot: () => Reply;
  }>();
  server.server.onclose = () => {
    lifetime.abort();
    for (const { turn } of turns.values()) turn.cancel();
    turns.clear();
    diagnoses.clear();
  };

  async function wait(runId: string, seconds: number, signal: AbortSignal) {
    const live = turns.get(runId);
    if (!live) return staleRun(runId);
    await live.turn.wait(seconds, signal);
    if (!live.turn.result) return live.snapshot();
    turns.delete(runId);
    return live.turn.result;
  }

  async function start(args: RunArgs, signal: AbortSignal) {
    let scope: WrapperScope | undefined;
    if (!args.conversationId) {
      try {
        scope = await router.validate(args, undefined, signal);
      } catch (error) {
        return jsonContent({ status: 'error', error: routingError(error) }, true);
      }
    }
    try {
      const ingress = args.conversationId ? await switches.ingress(args) : undefined;
      const { target, sync, agentLabel, previousBinding } =
        await prepareDelegation(args, registry, runStore, spaceOptions, probe, ingress?.verified === true, signal);
      let policy;
      try {
        if (previousBinding) scope = await router.validate(args, previousBinding, signal);
        if (scope) target.agentSessionId = scope.agentSessionId;
        policy = await approvals.forTurn(scope, target.provider, args.interactive);
      } catch (error) {
        return jsonContent({ status: 'error', error: routingError(error) }, true);
      }
      lifetime.signal.throwIfAborted();
      signal.throwIfAborted();
      const offer = policy.offer;
      const turn = new Turn<Reply>({
        ...target,
        ...policy,
        conversationId: args.conversationId,
        interactive: args.interactive,
      });
      const summary = (): WorkstreamSyncSummary => sync?.getSummary() ?? ({
        enabled: false,
        errors: [],
      } as unknown as WorkstreamSyncSummary);
      turns.set(turn.runId, {
        turn,
        snapshot: () => {
          const warnings = runWarnings(target.provider);
          return jsonContent({
            ...target, agentLabel, ...turn.snapshot(), workstreamSync: summary(),
            ...(warnings.length > 0 && { warnings }),
          });
        },
      });

      async function execute() {
        try {
          const result = await executeHarnessRun({
            ...target,
            prompt: args.prompt,
            model: args.model,
            effort: args.effort,
            mode: args.mode,
            conversationId: args.conversationId,
            addDirs: args.addDirs,
            timeoutSeconds: args.timeoutSeconds,
            jsonSchema: args.jsonSchema,
            sandbox: args.sandbox,
            skills: args.skills,
            signal: turn.controller.signal,
            onEvent: turn.onEvent,
            onPermission: turn.canDecide ? turn.onPermission : undefined,
            permissionDiagnostics: () => turn.permissionDiagnostics,
          }, {
            registry,
            runStore,
            switches: scope && previousBinding ? switches.hooks(scope, args, ingress) : undefined,
            taskSync: sync?.hooks,
            requireExistingLink: !!scope,
            runIdGenerator: () => turn.runId,
            factoryHome: dependencies.factoryHome,
          });
          const failed = ['error', 'auth_required', 'timeout', 'policy_violation'].includes(result.status);
          const terminal = diagnoses.finish(turn.runId, result);
          const synced = summary();
          const handoff = scope && offer && synced.enabled && synced.taskVersion && !synced.errors.length
            ? await diagnoses.handoff(result, scope, synced.taskVersion,
              AbortSignal.any([lifetime.signal, turn.controller.signal]), offer)
            : {};
          return jsonContent({
            ...buildRunResponsePayload(result, synced, agentLabel, turn.canDecide),
            ...turn.permissionSummary(result.record.permissionDiagnostics),
            ...terminal,
            ...handoff,
          }, failed);
        } catch (err) {
          const workstreamSync = summary();
          return jsonContent({
            runId: turn.runId,
            status: 'error',
            conversationId: turn.conversationId ?? null,
            error: err instanceof Error ? err.message : String(err),
            ...target, agentLabel, workstreamSync,
            runSignals: runSignalsOf([...turn.runSignals, ...(workstreamSync.errors.length ? ['sync_failed'] : [])]),
            ...turn.permissionSummary(),
            warnings: runWarnings(target.provider),
            ...diagnoses.finish(turn.runId),
          }, true);
        }
      }

      void execute().then((reply) => {
        turn.finish(reply);
        // A turn may finish between wait calls. Never persist its response for polling.
        const { runId } = turn;
        setTimeout(() => turns.delete(runId), 150_000).unref();
      });
      return wait(turn.runId, args.waitSeconds, signal);
    } catch (err) {
      if (err instanceof UnavailableProvider) return jsonContent({ status: 'error', error: err.message }, true);
      return jsonContent({
        status: 'error',
        provider: args.provider,
        error: err instanceof Error ? err.message : String(err),
      }, true);
    }
  }

  server.registerTool(
    'harness_list',
    {
      title: 'List Harnesses',
      description: 'List installed ACP providers, bracketed labels, versions, bridges, and policy.',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (_args, extra) => {
      const providers = await inspectProviders(registry, probe, undefined, undefined, extra.signal);
      return jsonContent({
        serverSha256: SERVER_SHA256,
        defaultProvider: providers.some(p => p.provider === DEFAULT_PROVIDER) ? DEFAULT_PROVIDER : null,
        providers,
        ...(!providers.length ? { message: NONE_AVAILABLE } : {}),
        policy: {
          editOnlyGitGuard: true,
          thirdPartyAttributionAllowed: false,
          mandatoryAgentLabeling: true,
        },
      });
    },
  );

  server.registerTool(
    'harness_models',
    {
      title: 'List Harness Models',
      description: 'List advertised models for an installed provider via its official CLI; pass query to filter.',
      inputSchema: {
        provider: providerId(),
        query: z.string().trim().min(1).max(128).optional().describe('Case-insensitive id/name filter.'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ provider, query }, extra) => {
      try {
        const { adapter, models } = await listProviderModels(registry, provider, probe, extra.signal);
        const needle = query?.toLowerCase();
        const filtered = needle
          ? models.filter(m => m.id.toLowerCase().includes(needle) || m.displayName.toLowerCase().includes(needle))
          : models;
        return jsonContent({
          provider: adapter.id,
          displayName: adapter.displayName,
          agentLabel: adapter.agentLabel,
          count: filtered.length,
          ...(needle ? { totalCount: models.length } : {}),
          models: filtered.map(({ raw, ...model }) => model),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return jsonContent({ error: message }, true);
      }
    },
  );

  server.registerTool('harness_route', {
    title: 'Manage Workstream Model Routing',
    description: 'Orchestrator only: set, show, clear, or resolve Workstream model preferences and one-use handoffs.',
    inputSchema: routeRequest,
  }, async (args, extra) => {
    try {
      return jsonContent(await router.route(args, extra.signal));
    } catch (error) {
      return jsonContent({ status: 'error', error: routingError(error), route: null }, true);
    }
  });

  server.registerTool('harness_permissions', {
    title: 'Review Workstream ACP Permissions',
    description: 'Orchestrator only: show/set review mode, inspect and decide a live review once, or redeem a diagnosisRef.',
    inputSchema: permissionRequest,
  }, async (args, extra) => {
    try {
      return jsonContent(await approvals.ownerRequest(args, lifetime.signal, extra.signal));
    } catch (error) {
      return jsonContent({
        status: 'error',
        error: error instanceof RouteError ? error.message : 'Cannot verify a live Workstream review. No approval confirmed.',
      }, true);
    }
  });

  server.registerTool('harness_switch', {
    title: 'Switch Model on the Next ACP Turn',
    description: 'Orchestrator only: show, queue (set), or clear a next-turn model/effort switch using expectedRevision.',
    inputSchema: switchInput,
  }, async (args, extra) => {
    try {
      return jsonContent(await switches.ownerRequest(args, AbortSignal.any([lifetime.signal, extra.signal])));
    } catch (error) {
      return jsonContent({
        status: 'error',
        error: error instanceof RouteError || error instanceof UnavailableProvider ? error.message :
          'Cannot verify a single compatible linked ACP conversation. Check the wrapper, task and history.',
      }, true);
    }
  });

  server.registerTool('harness_run', {
    title: 'Start an ACP Turn',
    description: 'Start a scoped edit-only ACP turn after disclosing permissionNotice. Poll with harness_wait; not read-only.',
    inputSchema: startSchema,
  }, (args, extra) => start(args, extra.signal));

  server.registerTool('harness_continue', {
    title: 'Continue an ACP Conversation',
    description: 'Continue a finished ACP conversation with identical binding; omit model/effort to retain or apply a pending switch.',
    inputSchema: continueSchema,
  }, (args, extra) => start(args, extra.signal));

  server.registerTool('harness_wait', {
    title: 'Wait for Agent Progress',
    description: 'Wait for a live turn to finish, request permission, or report progress.',
    inputSchema: z.object({ runId: runIdSchema(), waitSeconds: waitSeconds() }).strict(),
  }, ({ runId, waitSeconds }, extra) => wait(runId, waitSeconds, extra.signal));

  server.registerTool('harness_cancel', {
    title: 'Stop this Agent Turn',
    description: 'Cancel a live turn and deny pending actions; wait for final audit.',
    inputSchema: z.object({ runId: runIdSchema() }).strict(),
  }, ({ runId }, extra) => {
    turns.get(runId)?.turn.cancel();
    return wait(runId, 1, extra.signal);
  });

  server.registerTool('harness_decide', {
    title: 'Answer One Agent Permission Request',
    description: 'Human review only: submit one decision with all four pending IDs.',
    inputSchema: z.object({
      runId: runIdSchema(),
      conversationId: id(),
      requestId: z.string().uuid(),
      toolCallId: id(),
      decision: z.enum(['allow_once', 'deny']),
      waitSeconds: waitSeconds(),
    }).strict(),
  }, (args, extra) => {
    const turn = turns.get(args.runId)?.turn;
    if (!turn) return staleRun(args.runId);
    if (extra.signal.aborted) turn.cancel();
    if (!turn.decide(args)) {
      return jsonContent({
        error: 'Stale or mismatched permission request. No action approved. Use harness_wait to inspect the original turn.',
      }, true);
    }
    return wait(args.runId, args.waitSeconds, extra.signal);
  });

  server.registerTool('harness_diagnose', {
    title: 'Inspect a Terminal ACP Issue',
    description: 'Return fixed diagnostic codes for one terminal run via its diagnosisKey.',
    inputSchema: z.object({ runId: runIdSchema(), diagnosisKey: z.string().uuid() }).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ runId, diagnosisKey }) => {
    const diagnosis = diagnoses.lookup(runId, diagnosisKey);
    return diagnosis ? jsonContent({ diagnosis }) : jsonContent({ error: 'diagnosis_unavailable' }, true);
  });

  server.registerTool(
    'harness_status',
    {
      title: 'Inspect Harness Run Status',
      description: 'Inspect one run by runId or list recent harness runs.',
      inputSchema: {
        runId: z.string().optional(),
        limit: z.number().int().min(1).max(100).default(10),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ runId, limit }) => {
      if (runId) {
        const record = await runStore.getRun(runId);
        if (!record) {
          return jsonContent(
            {
              found: false,
              runId,
              error: `Run '${runId}' was not found in ${runStore.runsDir}.`,
            },
            true,
          );
        }
        const live = turns.get(runId)?.turn;
        return jsonContent({
          found: true,
          run: {
            ...publicRecord(record),
            ...live?.permissionSummary(record.permissionDiagnostics),
            runSignals: runSignalsOf([...(record.runSignals ?? []), ...(live?.runSignals ?? [])]),
          },
          ...(live && !live.result ? { progress: live.snapshot(false).progress } : {}),
        });
      }

      const runs = await runStore.listRuns(limit);
      return jsonContent({
        count: runs.length,
        storeDir: runStore.baseDir,
        runs: runs.map((r) => {
          const warnings = runWarnings(r.provider);
          return {
            runId: r.runId,
            ...(r.protocol !== 'acp' && { protocol: r.protocol ?? null }),
            ...(r.agentSessionId != null && { agentSessionId: r.agentSessionId }),
            ...(r.spaceId != null && { spaceId: r.spaceId }),
            provider: r.provider,
            ...(r.requestedModel != null && { requestedModel: r.requestedModel }),
            ...(r.requestedEffort != null && { requestedEffort: r.requestedEffort }),
            ...(r.model != null && { model: r.model }),
            ...(r.effort != null && { effort: r.effort }),
            ...(r.mode != null && { mode: r.mode }),
            status: r.status,
            ...(r.permissionDiagnostics?.length && { permissionDiagnostics: r.permissionDiagnostics }),
            ...(r.runSignals?.length && { runSignals: r.runSignals }),
            ...(r.appliedSkills?.length && { appliedSkills: r.appliedSkills }),
            ...(r.conversationId != null && { conversationId: r.conversationId }),
            cwd: r.cwd,
            startedAt: r.startedAt,
            ...(r.durationMs != null ? { durationMs: r.durationMs } : r.finishedAt != null ? { finishedAt: r.finishedAt } : {}),
            ...(r.taskId != null && { taskId: r.taskId }),
            ...(r.policyViolation && { policyViolation: true }),
            recordedBlockedGitAttempts: r.gitAudit?.blockedGitCommands?.length ?? null,
            ...(warnings.length > 0 && { warnings }),
            ...(r.changesVerified && { changedFilesCount: r.gitAudit?.changedFiles.length ?? 0 }),
          };
        }),
      });
    },
  );

  server.registerTool(
    'harness_audit_git',
    {
      title: 'Audit Git State & Attribution',
      description: 'Audit Git diff, attribution, and optional commit message/command for a clean Droid SSH-signed commit.',
      inputSchema: {
        cwd: z.string().optional(),
        recentCommits: z.number().int().min(0).max(50).default(5),
        commitMessage: z.string().optional(),
        commitCommand: z.string().optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ cwd, recentCommits, commitMessage, commitCommand }) => {
      const resolvedCwd = cwd ? resolve(cwd) : process.cwd();
      const repoAudit = await auditRepoForDroidCommit(
        resolvedCwd,
        recentCommits,
      );

      const commitMessageAudit =
        commitMessage !== undefined
          ? (() => {
              const findings = findForbiddenAttribution(commitMessage);
              return { clean: findings.length === 0, ...(findings.length > 0 ? { findings } : {}) };
            })()
          : undefined;

      const commitCommandAudit =
        commitCommand !== undefined
          ? (() => {
              const v = validateDroidCommitCommand(commitCommand);
              return {
                isGitCommit: v.isGitCommit,
                allowed: v.allowed,
                ...(v.violations.length > 0 ? { violations: v.violations } : {}),
              };
            })()
          : undefined;

      const allChecksPassed =
        repoAudit.recentCommitFindings.length === 0 &&
        (commitMessageAudit?.clean ?? true) &&
        (commitCommandAudit?.allowed ?? true);

      const { repoRoot, stagedFiles, unstagedFiles, untrackedFiles, diffStat, recentCommitFindings, ...compactRepoAudit } = repoAudit;
      return jsonContent({
        cwd: resolvedCwd,
        allChecksPassed,
        repoAudit: {
          ...compactRepoAudit,
          ...(repoRoot && repoRoot !== resolvedCwd ? { repoRoot } : {}),
          ...(stagedFiles.length > 0 ? { stagedFiles } : {}),
          ...(unstagedFiles.length > 0 ? { unstagedFiles } : {}),
          ...(untrackedFiles.length > 0 ? { untrackedFiles } : {}),
          ...(diffStat ? { diffStat } : {}),
          ...(recentCommitFindings.length > 0 ? { recentCommitFindings } : {}),
        },
        ...(commitMessageAudit ? { commitMessageAudit } : {}),
        ...(commitCommandAudit ? { commitCommandAudit } : {}),
      });
    },
  );

  return server;
}

export async function startStdioMcpServer(
  dependencies: HarnessMcpServerDependencies = {},
): Promise<McpServer> {
  const server = createHarnessMcpServer(dependencies);
  const transport = new StdioServerTransport();
  // StdioServerTransport listens for data and errors but does not close on EOF.
  const close = () => { void server.close(); };
  process.stdin.once('end', close);
  process.stdin.once('close', close);
  process.stdin.once('error', close);
  process.stdout.once('error', close);
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  const onclose = server.server.onclose;
  server.server.onclose = () => {
    process.stdin.off('end', close);
    process.stdin.off('close', close);
    process.stdin.off('error', close);
    process.stdout.off('error', close);
    process.off('SIGINT', close);
    process.off('SIGTERM', close);
    onclose?.();
  };
  await server.connect(transport);
  return server;
}

function isDirectEntry(metaUrl: string): boolean {
  const argv1 = process.argv[1];
  if (!argv1) return false;
  try {
    return realpathSync(fileURLToPath(metaUrl)) === realpathSync(argv1);
  } catch {
    return resolve(fileURLToPath(metaUrl)) === resolve(argv1);
  }
}

if (isDirectEntry(import.meta.url)) {
  startStdioMcpServer().catch((err: unknown) => {
    const msg = err instanceof Error ? err.stack ?? err.message : String(err);
    process.stderr.write(`[factory-external-acp] MCP server fatal error: ${msg}\n`);
    process.exit(1);
  });
}
