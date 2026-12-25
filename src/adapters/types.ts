import type {
  FileContentEvidence,
  PermissionDenialCheck,
  PermissionDenialReason,
  PermissionDiagnostic,
  RunSignal,
  UnrecognizedEditShape,
} from '../acp/diagnostics.js';

export type HarnessProviderId = 'antigravity' | 'grok' | 'codex' | 'claude' | (string & {});

export type HarnessMode = 'default' | 'plan' | 'accept-edits';

export type HarnessEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'extra' | 'xhigh' | 'max';

export function isSafeModelId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(value);
}

export function isSafeEffort(value: unknown): value is string {
  // Codex ultra may proactively launch additional agents.
  return typeof value === 'string' && /^(?:none|minimal|low|medium|high|extra|xhigh|max)$/.test(value);
}

export function isClaudeEffort(value: unknown): value is 'low' | 'medium' | 'high' | 'xhigh' | 'max' {
  return typeof value === 'string' && /^(?:low|medium|high|xhigh|max)$/.test(value);
}

export function normalizeModelSelection(provider: string, model?: string, effort?: string): { model?: string; effort?: string } {
  if (model !== undefined && !isSafeModelId(model)) throw new Error('Invalid model ID.');
  if (effort !== undefined && !isSafeEffort(effort)) throw new Error('Invalid effort.');
  // Only Antigravity uses catalog IDs that combine independent ACP controls.
  if (provider === 'antigravity' && model) {
    const parts = /^(.+)-(low|medium|high|extra|xhigh|max)$/.exec(model);
    if (parts) {
      if (effort !== undefined && effort !== parts[2]) throw new Error('Model and effort disagree.');
      model = parts[1];
      effort = parts[2];
    }
  }
  return { ...(model && { model }), ...(effort && { effort }) };
}

export type HarnessAvailabilityStatus =
  | 'available'
  | 'missing_binary'
  | 'planned'
  | 'error';

export const AGENT_LABEL_PATTERN = /^\[[^\]]+\]$/;

export function isValidAgentLabel(label: string): boolean {
  return (
    typeof label === 'string' &&
    AGENT_LABEL_PATTERN.test(label) &&
    label.slice(1, -1).trim().length > 0
  );
}

export function formatHarnessAgentTitle(
  agentLabel: string,
  summary: string,
): string {
  if (!isValidAgentLabel(agentLabel)) {
    throw new Error(
      `Invalid harness agentLabel '${agentLabel}'. Expected a bracketed label such as '[Antigravity]'.`,
    );
  }
  const trimmed = summary.trim();
  if (!trimmed) {
    return agentLabel;
  }
  if (trimmed === agentLabel || trimmed.startsWith(`${agentLabel} `)) {
    return trimmed;
  }
  return `${agentLabel} ${trimmed}`;
}

export interface HarnessLaunch {
  readonly command: string;
  readonly args: readonly string[];
}

export interface HarnessAvailability {
  provider: string;
  displayName: string;
  agentLabel: string;
  binary: string;
  protocol: 'acp' | null;
  acpBridge?: 'local-app-server' | 'local-agent-sdk';
  launch?: HarnessLaunch;
  available: boolean;
  status: HarnessAvailabilityStatus;
  resolvedPath?: string;
  version?: string;
  reason?: string;
  docsPath?: string;
}

export type HarnessListEntry = HarnessAvailability;

export interface HarnessModelInfo {
  id: string;
  displayName: string;
  provider: string;
  /** Verified wire ID behind an advertised alias. */
  resolvedModel?: string;
  supportedEfforts?: string[];
  defaultEffort?: string;
  isDefault?: boolean;
  raw?: string;
}

export interface HarnessTokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  thinkingTokens?: number;
  cacheReadTokens?: number;
  totalTokens?: number;
}

export interface HarnessToolError {
  type?: string;
  message: string;
}

export interface HarnessToolCall {
  stepIndex?: number;
  name: string;
  parameters?: Record<string, unknown>;
  output?: string;
  error?: HarnessToolError;
  durationSeconds?: number;
  status: 'active' | 'done' | 'error';
}

export interface HarnessDeniedAction {
  action: string;
  displayName?: string;
  reason?: PermissionDenialReason;
  check?: PermissionDenialCheck;
  editShape?: UnrecognizedEditShape;
}

export type HarnessRunStatus =
  | 'success'
  | 'partial'
  | 'denied'
  | 'error'
  | 'timeout'
  | 'auth_required'
  | 'cancelled';

export interface HarnessPermissionRequest {
  conversationId: string;
  toolCallId: string;
  title: string;
  kind: string;
  command?: string;
  paths: string[];
  cwd: string;
}

export type HarnessPermissionDecision = 'allow_once' | 'deny';

export type HarnessPermissionHandler = (
  request: HarnessPermissionRequest,
  signal: AbortSignal,
) => Promise<HarnessPermissionDecision>;

export interface HarnessRunOptions {
  prompt: string;
  cwd: string;
  model?: string;
  effort?: HarnessEffort | string;
  mode?: HarnessMode | string;
  allowShell?: boolean;
  /** Opaque ACP session ID, scoped to the original provider and workspace. */
  conversationId?: string;
  addDirs?: string[];
  timeoutSeconds?: number;
  jsonSchema?: string | Record<string, unknown>;
  sandbox?: boolean;
  dangerouslySkipPermissions?: boolean;
  extraEnv?: Record<string, string | undefined>;
  signal?: AbortSignal;
  onPermission?: HarnessPermissionHandler;
  beforePrompt?: (confirmed: {
    provider: string; conversationId: string; model?: string; effort?: string;
  }) => Promise<void>;
}

export interface HarnessInitEvent {
  type: 'init';
  timestamp: string;
  provider: string;
  conversationId?: string;
  cwd?: string;
  model?: string;
  effort?: string;
  permissionMode?: string;
  tools?: string[];
  raw?: unknown;
}

export interface HarnessTextDeltaEvent {
  type: 'text_delta';
  timestamp: string;
  provider: string;
  text: string;
  stepIndex?: number;
  state?: string;
}

export interface HarnessToolStartEvent {
  type: 'tool_start';
  timestamp: string;
  provider: string;
  stepIndex?: number;
  toolName: string;
  parameters?: Record<string, unknown>;
}

export interface HarnessToolEndEvent {
  type: 'tool_end';
  timestamp: string;
  provider: string;
  stepIndex?: number;
  toolName: string;
  parameters?: Record<string, unknown>;
  output?: string;
  error?: HarnessToolError;
  durationSeconds?: number;
}

export interface HarnessCheckpointEvent {
  type: 'checkpoint';
  timestamp: string;
  provider: string;
  stepIndex?: number;
  durationSeconds?: number;
  usage?: HarnessTokenUsage;
}

export interface HarnessStatusEvent {
  type: 'status';
  timestamp: string;
  provider: string;
  stepIndex?: number;
  stepType?: string;
  state?: string;
  message?: string;
  permissionDiagnostic?: PermissionDiagnostic;
  runSignal?: RunSignal;
}

export interface HarnessStderrEvent {
  type: 'stderr';
  timestamp: string;
  provider: string;
  line: string;
}

export interface HarnessResultEvent {
  type: 'result';
  timestamp: string;
  provider: string;
  status: HarnessRunStatus;
  conversationId?: string;
  model?: string;
  effort?: string;
  response: string;
  error?: string;
  durationSeconds?: number;
  numTurns?: number;
  usage?: HarnessTokenUsage;
  structuredOutput?: unknown;
  deniedActions?: HarnessDeniedAction[];
}

export type HarnessEvent =
  | HarnessInitEvent
  | HarnessTextDeltaEvent
  | HarnessToolStartEvent
  | HarnessToolEndEvent
  | HarnessCheckpointEvent
  | HarnessStatusEvent
  | HarnessStderrEvent
  | HarnessResultEvent;

export interface HarnessRunResult {
  provider: string;
  status: HarnessRunStatus;
  exitCode: number | null;
  signal?: NodeJS.Signals | null;
  conversationId?: string;
  model?: string;
  effort?: string;
  response: string;
  error?: string;
  authRequired?: boolean;
  durationSeconds: number;
  numTurns?: number;
  usage?: HarnessTokenUsage;
  toolCalls: HarnessToolCall[];
  deniedActions: HarnessDeniedAction[];
  /** Fixed codes for observable non-permission outcomes. */
  signals?: RunSignal[];
  fileContent?: FileContentEvidence;
  adapterIssue?: 'protocol_version' | 'session_missing';
  warnings: string[];
  structuredOutput?: unknown;
  stderr: string;
  rawEventsCount: number;
}

export interface HarnessProbeOptions {
  path?: string;
  cwd?: string;
  signal?: AbortSignal;
}

export interface HarnessAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly agentLabel: string;
  readonly binary: string;
  readonly protocol: 'acp';
  readonly launch: HarnessLaunch;
  checkAvailability(options?: HarnessProbeOptions): Promise<HarnessAvailability>;
  listModels(availability?: HarnessAvailability, signal?: AbortSignal): Promise<HarnessModelInfo[]>;
}

export interface PlannedProviderInfo {
  id: string;
  displayName: string;
  agentLabel: string;
  binary: string;
  status: 'planned';
  protocol: 'acp';
  launch: HarnessLaunch;
  docsPath: string;
  description: string;
}

export type PlannedProviderMetadata = PlannedProviderInfo;
