import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { isEligiblePermission, isPermissionExpiry } from '../acp/permissions.js';
import { permissionDiagnosticsOf, runSignalsOf, type PermissionDiagnostic, type RunSignal } from '../acp/diagnostics.js';
import { activity } from '../runner/progress.js';
import type {
  HarnessEvent,
  HarnessPermissionDecision,
  HarnessPermissionHandler,
  HarnessPermissionRequest,
} from '../adapters/types.js';

interface PendingPermission extends HarnessPermissionRequest {
  requestId: string;
  expiresAt: string;
}

type ReviewReport = (code: Extract<PermissionDiagnostic, 'review_unverified' | 'review_link_changed' | 'review_declined' | 'review_lost'>) => void;

export interface Decision {
  requestId: string;
  conversationId: string;
  toolCallId: string;
  decision: HarnessPermissionDecision;
}

export type ReviewHandler = (
  request: HarnessPermissionRequest & { reviewId: string; expiresAt: string },
  signal: AbortSignal,
  onReady: () => void,
  report?: ReviewReport,
) => Promise<HarnessPermissionDecision>;

interface TurnOptions {
  provider: string;
  cwd: string;
  conversationId?: string;
  interactive?: boolean;
  review?: ReviewHandler;
  directReview?: boolean;
  verifyHuman?: () => Promise<boolean>;
}

function copyAction({ conversationId, toolCallId, cwd, title, kind, command, paths }: HarnessPermissionRequest) {
  return { conversationId, toolCallId, cwd, title, kind, command, paths: [...paths] };
}

// Only the connected MCP server holds the reply capability, never RunStore or the task.
export class Turn<T> {
  readonly runId = randomUUID();
  readonly controller = new AbortController();
  readonly canDecide: boolean;
  conversationId?: string;
  progress = 'Starting the agent';
  result?: T;
  private pending?: {
    action: PendingPermission;
    reviewId?: string;
    ready: boolean;
    announced: boolean;
    settle: (decision: HarnessPermissionDecision) => void;
  };
  private readonly waiters = new Set<() => void>();
  private idle?: NodeJS.Timeout;
  private expired = false;
  // Bounded, fixed codes only. Never retain action strings or verifier errors.
  private readonly diagnostics = new Set<PermissionDiagnostic>();
  private readonly signals = new Set<RunSignal>();

  get permissionDiagnostics(): PermissionDiagnostic[] {
    return [...this.diagnostics];
  }

  get runSignals(): RunSignal[] {
    return [...this.signals];
  }

  /** Merges saved runner codes with this live controller's codes. */
  permissionSummary(saved?: readonly PermissionDiagnostic[]) {
    const codes = permissionDiagnosticsOf([...(saved ?? []), ...this.diagnostics]);
    return {
      ...(codes && { permissionDiagnostics: codes }),
      ...(this.expired && {
        permissionExpired: true,
        permissionReason: 'A permission request expired and was denied. Do not replay it.',
      }),
    };
  }

  get permissionExpired(): boolean {
    return this.expired;
  }

  constructor(private readonly options: TurnOptions) {
    this.options = { ...options };
    this.canDecide = options.interactive === true && (options.provider === 'antigravity' || options.provider === 'grok');
    this.conversationId = options.conversationId;
    this.renew();
  }

  private renew() {
    clearTimeout(this.idle);
    // The wrapper may disappear without closing the shared MCP connection.
    this.idle = setTimeout(() => this.cancel(), 150_000).unref();
  }

  private notify() {
    for (const wake of this.waiters) wake();
  }

  readonly onEvent = (event: HarnessEvent) => {
    if (event.provider !== this.options.provider || this.controller.signal.aborted) return;
    if (event.type === 'status') {
      for (const code of permissionDiagnosticsOf([event.permissionDiagnostic]) ?? []) this.diagnostics.add(code);
      for (const code of runSignalsOf([event.runSignal]) ?? []) this.signals.add(code);
    }
    switch (event.type) {
      case 'init':
        if (this.conversationId && this.conversationId !== event.conversationId) {
          this.cancel();
          return;
        }
        this.conversationId = event.conversationId;
        this.progress = 'Working on the request';
        break;
      case 'tool_start':
        this.progress = `In progress: ${activity(event.toolName, event.parameters)}`;
        break;
      case 'tool_end':
        this.progress = `${activity(event.toolName, event.parameters)}: ${event.error ? 'failed' : 'finished'}`;
        break;
      case 'result':
        this.progress = 'Checking Git state and recording the result';
        break;
    }
  };

  readonly onPermission: HarnessPermissionHandler = async (request, signal) => {
    if (
      !this.canDecide || signal.aborted || this.controller.signal.aborted ||
      this.pending || this.result || !this.conversationId ||
      request.conversationId !== this.conversationId || request.cwd !== this.options.cwd ||
      (this.options.provider === 'grok' && request.kind !== 'execute') ||
      !request.toolCallId || !isEligiblePermission(request)
    ) {
      this.diagnostics.add('request_not_reviewable');
      return 'deny';
    }

    const { review } = this.options;
    const lifetime = new AbortController();
    const expires = Date.now() + 120_000;
    const original = copyAction(request);
    const action: PendingPermission = {
      ...original,
      requestId: randomUUID(),
      expiresAt: new Date(expires).toISOString(),
    };
    this.renew();
    return new Promise<HarnessPermissionDecision>((resolve) => {
      const deny = () => settle('deny');
      const timer = setTimeout(() => settle('deny', true), expires - Date.now());
      const settle = (decision: HarnessPermissionDecision, timedOut = false) => {
        // A late verifier or broker result must never settle a newer request.
        if (this.pending?.action !== action) return;
        const expired = timedOut || isPermissionExpiry(signal) ||
          (!signal.aborted && !this.controller.signal.aborted && Date.now() >= expires);
        this.expired ||= expired;
        const allowed = decision === 'allow_once' && !expired &&
          !signal.aborted && !this.controller.signal.aborted && this.conversationId === action.conversationId &&
          isEligiblePermission(request) && isDeepStrictEqual(original, copyAction(request));
        if (!allowed) {
          this.diagnostics.add(expired ? 'permission_expired'
            : signal.aborted || this.controller.signal.aborted ? 'permission_cancelled'
            : review && !this.pending.ready ? 'review_unavailable'
            : 'review_not_allowed');
        }
        clearTimeout(timer);
        signal.removeEventListener('abort', deny);
        this.controller.signal.removeEventListener('abort', deny);
        this.pending = undefined;
        lifetime.abort();
        this.progress = allowed ? 'Allowed one action' : 'Action denied';
        resolve(allowed ? 'allow_once' : 'deny');
        this.notify();
      };
      const reviewId = review ? randomUUID() : undefined;
      this.pending = { action, settle, reviewId, ready: !review, announced: false };
      signal.addEventListener('abort', deny, { once: true });
      this.controller.signal.addEventListener('abort', deny, { once: true });
      if (!review || !reviewId) return this.notify();

      const onReady = () => {
        if (this.pending?.action !== action || this.pending.ready) return;
        this.pending.ready = true;
        this.notify();
      };
      const reviewRequest = { ...copyAction(action), reviewId, expiresAt: action.expiresAt };
      Object.freeze(reviewRequest.paths);
      try {
        const report: ReviewReport = code => {
          if (this.pending?.action === action) this.diagnostics.add(code);
        };
        void review(Object.freeze(reviewRequest), lifetime.signal, onReady, report).then(decision => {
          settle(this.pending?.ready ? decision : 'deny');
        }, deny);
      } catch {
        deny();
      }
    });
  };

  decide(reply: Decision): boolean {
    const pending = this.pending;
    if (!this.canDecide || !pending?.ready || pending.reviewId) return false;
    const { action, settle } = pending;
    if (action.conversationId !== reply.conversationId ||
        action.toolCallId !== reply.toolCallId || action.requestId !== reply.requestId ||
        this.controller.signal.aborted || Date.parse(action.expiresAt) <= Date.now() ||
        (reply.decision !== 'allow_once' && reply.decision !== 'deny')) return false;
    if (reply.decision === 'allow_once' && !isEligiblePermission(action)) {
      settle('deny');
      return false;
    }
    const { verifyHuman } = this.options;
    if (reply.decision === 'allow_once' && verifyHuman) {
      pending.ready = false;
      this.progress = 'Verifying human review';
      const refuse = (code: 'review_link_changed' | 'review_unverified') => {
        if (this.pending === pending) this.diagnostics.add(code);
        settle('deny');
      };
      void Promise.resolve().then(() => this.pending === pending && verifyHuman()).then(
        verified => verified === true ? settle('allow_once') : refuse(verified === false ? 'review_link_changed' : 'review_unverified'),
        () => refuse('review_unverified'),
      );
    } else {
      if (reply.decision === 'deny') this.diagnostics.add('review_declined');
      settle(reply.decision);
    }
    return true;
  }

  cancel = () => {
    if (this.result || this.controller.signal.aborted) return;
    clearTimeout(this.idle);
    this.controller.abort();
    this.pending?.settle('deny');
    this.notify();
  };

  finish(result: T) {
    clearTimeout(this.idle);
    this.pending?.settle('deny');
    this.result = result;
    this.notify();
  }

  snapshot(announce = true) {
    const pending = this.pending?.ready ? this.pending : undefined;
    const stopping = this.controller.signal.aborted;
    if (pending && announce) pending.announced = true;
    return {
      runId: this.runId,
      conversationId: this.conversationId ?? null,
      status: stopping ? 'cancelling' : pending ? 'permission_required' : 'running',
      progress: stopping ? 'Stopping the turn' : pending ? 'Waiting for approval' : this.progress,
      ...this.permissionSummary(),
      ...(this.signals.size && { runSignals: [...this.signals] }),
      ...(pending?.reviewId && {
        approvalMode: 'orchestrator' as const, reviewId: pending.reviewId, expiresAt: pending.action.expiresAt,
      }),
      ...(pending && !pending.reviewId && { permission: { ...pending.action, paths: [...pending.action.paths] } }),
      nextStep: pending?.reviewId
        ? this.options.directReview
          ? 'Inspect this reviewId with harness_permissions using your own agentSessionId, decide once, then use harness_wait.'
          : 'Notify the orchestrator once with the task and reviewId only. Use harness_wait while awaiting the decision.'
        : pending
          ? 'Ask the user about this exact action and workspace. Use harness_decide once with the returned IDs. Deny if unanswered or unclear.'
          : 'Call harness_wait for this runId until the final result. Use harness_cancel to stop.',
    };
  }

  async wait(seconds: number, signal: AbortSignal) {
    if (signal.aborted) this.cancel();
    if (this.result || signal.aborted) return;
    // Only the first owner notice should break a bounded wait. Human review
    // keeps returning immediately so the wrapper can ask about the action.
    if (this.pending?.ready && (!this.pending.reviewId || !this.pending.announced)) return;
    if (!this.controller.signal.aborted) this.renew();
    await new Promise<void>((resolve) => {
      const wake = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', this.cancel);
        this.waiters.delete(wake);
        resolve();
      };
      const timer = setTimeout(wake, seconds * 1000);
      this.waiters.add(wake);
      signal.addEventListener('abort', this.cancel, { once: true });
    });
  }
}
