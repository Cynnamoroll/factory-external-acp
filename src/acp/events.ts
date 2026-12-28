import type { PromptResponse, SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import type { HarnessEvent, HarnessRunResult, HarnessToolCall } from '../adapters/types.js';
import {
  classifyToolKind,
  isPermissionDenialReason,
  permissionDenialDetailOf,
  safeCheckLabel,
  type PermissionDenialDetail,
  type PermissionDenialReason,
  type RunSignal,
} from './diagnostics.js';

type EventPayload<E> = E extends HarnessEvent ? Omit<E, 'timestamp' | 'provider'> : never;

function checkName(rawInput: unknown): string | undefined {
  const raw = rawInput as Record<string, unknown> | undefined;
  const command = raw?.CommandLine ?? raw?.command ?? raw?.command_line;
  if (typeof command !== 'string') return;
  return safeCheckLabel(command);
}

function normalizeToolKind(
  provider: string,
  u: Extract<SessionUpdate, { sessionUpdate: 'tool_call' | 'tool_call_update' }>,
): string | undefined {
  if (u.kind && u.kind !== 'other') return u.kind;
  if (provider === 'grok') {
    const xai = u._meta?.['x.ai/tool'] as Record<string, unknown> | undefined;
    if (xai && typeof xai === 'object') {
      if (typeof xai.kind === 'string' && xai.kind && xai.kind !== 'other') return xai.kind;
      if (typeof xai.name === 'string') {
        const fromName = classifyToolKind(xai.name);
        if (fromName) return fromName;
      }
      if (typeof xai.label === 'string') {
        const fromLabel = classifyToolKind(xai.label);
        if (fromLabel) return fromLabel;
      }
    }
    if (typeof u.title === 'string') {
      const fromTitle = classifyToolKind(u.title);
      if (fromTitle) return fromTitle;
    }
  }
  return u.kind ?? undefined;
}

export class TurnEvents {
  private tools = new Map<string, HarnessToolCall>();
  private denied = new Set<string>();
  private readonly signals = new Set<RunSignal>();
  private lastSettledToolStatus?: 'done' | 'error';
  readonly result: HarnessRunResult;

  constructor(provider: string, private readonly onEvent?: (event: HarnessEvent) => void) {
    this.result = {
      provider, status: 'error', exitCode: null, durationSeconds: 0, rawEventsCount: 0,
      response: '', stderr: '', toolCalls: [], deniedActions: [], warnings: [],
    };
  }

  emit(event: EventPayload<HarnessEvent>) {
    this.onEvent?.({ ...event, provider: this.result.provider, timestamp: new Date().toISOString() });
  }

  deny(
    id: string,
    kind?: string | null,
    displayName?: string,
    reason?: PermissionDenialReason,
    detail?: PermissionDenialDetail,
  ) {
    this.denied.add(id);
    const action = kind ?? 'unknown';
    const safeReason = isPermissionDenialReason(reason) ? reason : undefined;
    const verified = permissionDenialDetailOf(safeReason, detail, action, { provider: this.result.provider });
    this.result.deniedActions.push({
      action,
      ...(displayName && { displayName }),
      ...(safeReason && { reason: safeReason }),
      ...verified,
    });
    if (safeReason) this.emit({ type: 'status', permissionDiagnostic: safeReason });
  }

  signal(code: RunSignal) {
    if (!this.signals.has(code)) this.emit({ type: 'status', runSignal: code });
    this.signals.add(code);
  }

  update(u: SessionUpdate) {
    this.result.rawEventsCount++;
    if (u.sessionUpdate === 'agent_message_chunk' && u.content.type === 'text') {
      this.result.response += u.content.text;
      this.emit({ type: 'text_delta', text: u.content.text });
    }
    if (u.sessionUpdate === 'plan') this.emit({ type: 'status', state: 'planning' });
    if (u.sessionUpdate !== 'tool_call' && u.sessionUpdate !== 'tool_call_update') return;
    if (this.result.provider === 'codex' && u._meta?.['factory/denied'] === true) {
      this.deny(u.toolCallId, u.kind, undefined, 'no_escalation');
    } else if (this.result.provider === 'claude' && u._meta?.['factory/denied'] === true) {
      this.deny(u.toolCallId, u.kind, undefined, 'request_ineligible');
    } else if (this.result.provider === 'codex' && u._meta?.['factory/providerDeclined'] === true) {
      this.deny(u.toolCallId, u.kind);
      this.signal('provider_refused');
    }
    let tool = this.tools.get(u.toolCallId);
    const resolvedKind = normalizeToolKind(this.result.provider, u);
    const effectiveKind = resolvedKind && resolvedKind !== 'other'
      ? resolvedKind
      : (tool?.name ?? resolvedKind ?? 'tool');
    const command = effectiveKind === 'execute' ? checkName(u.rawInput) : undefined;
    if (!tool) {
      tool = { name: effectiveKind, status: 'active', stepIndex: this.tools.size };
      if (command) tool.parameters = { command };
      this.tools.set(u.toolCallId, tool);
      this.result.toolCalls.push(tool);
      this.emit({ type: 'tool_start', toolName: tool.name, stepIndex: tool.stepIndex, parameters: tool.parameters });
    } else if ((tool.name === 'other' || tool.name === 'tool') && resolvedKind && resolvedKind !== 'other') {
      tool.name = resolvedKind;
    }
    if (command) tool.parameters = { command };
    if (tool.status !== 'active' || (u.status !== 'completed' && u.status !== 'failed')) return;
    tool.status = u.status === 'completed' && !this.denied.has(u.toolCallId) ? 'done' : 'error';
    this.lastSettledToolStatus = tool.status;
    if (tool.status === 'error') tool.error = { message: 'ACP tool failed or was denied.' };
    if (u.status === 'failed' && !this.denied.has(u.toolCallId)) this.signal('tool_failed');
    this.emit({ type: 'tool_end', toolName: tool.name, stepIndex: tool.stepIndex, error: tool.error, parameters: tool.parameters });
  }

  complete({ stopReason, usage, _meta }: PromptResponse) {
    const r = this.result;
    r.numTurns = 1;
    if (usage) {
      r.usage = {
        inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, totalTokens: usage.totalTokens,
        thinkingTokens: usage.thoughtTokens ?? undefined, cacheReadTokens: usage.cachedReadTokens ?? undefined,
      };
      this.emit({ type: 'checkpoint', usage: r.usage });
    }
    const progress = r.toolCalls.some(t => t.status === 'done') || !!r.response.trim();
    // Grok and Codex can cancel a turn on rejection, even after streaming text.
    // An explicit local stop or deadline takes precedence in runAcpTurn.
    if ((r.provider === 'grok' || r.provider === 'codex') && stopReason === 'cancelled' && r.deniedActions.length) {
      r.status = 'denied';
      r.error = 'An action was denied. Review changes and request a scoped follow-up if needed.';
    } else if (stopReason === 'cancelled') {
      this.signal('provider_cancelled');
      r.status = 'cancelled';
      r.error = 'The ACP server cancelled the turn.';
    } else if (r.deniedActions.length || stopReason === 'refusal') {
      if (stopReason === 'refusal') this.signal('provider_refused');
      r.status = progress ? 'partial' : 'denied';
      r.error = 'An action was denied. Review changes and request a scoped follow-up if needed.';
    } else if (
      stopReason !== 'end_turn' ||
      r.toolCalls.some(t => t.status === 'active') ||
      this.lastSettledToolStatus === 'error'
    ) {
      r.status = progress ? 'partial' : 'error';
      r.error = 'The ACP turn or a tool did not complete. Review partial work.';
    } else {
      r.status = 'success';
      const boundary = _meta?.['factory/codexFinal'] as { offset?: unknown; length?: unknown } | undefined;
      if (r.provider === 'codex' && boundary?.length === r.response.length &&
          typeof boundary.offset === 'number' && Number.isSafeInteger(boundary.offset) &&
          boundary.offset > 0 && boundary.offset < r.response.length) {
        r.response = r.response.slice(boundary.offset);
      }
    }
  }

  finish(start: number): HarnessRunResult {
    const r = this.result;
    r.durationSeconds = (Date.now() - start) / 1000;
    if (r.status === 'auth_required') this.signal('access_required');
    if (this.signals.size) r.signals = [...this.signals];
    this.emit({
      type: 'result', status: r.status, conversationId: r.conversationId, response: r.response,
      ...(r.model && { model: r.model }), ...(r.effort && { effort: r.effort }),
      error: r.error, durationSeconds: r.durationSeconds, numTurns: r.numTurns, usage: r.usage,
      deniedActions: r.deniedActions.map(({ action, reason }) => ({ action, ...(reason && { reason }) })),
    });
    return r;
  }
}
