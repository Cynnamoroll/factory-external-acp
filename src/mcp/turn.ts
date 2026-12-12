import { randomUUID } from 'node:crypto';
import { isEligiblePermission } from '../acp/permissions.js';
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

export interface Decision {
  requestId: string;
  conversationId: string;
  toolCallId: string;
  decision: HarnessPermissionDecision;
}

interface TurnOptions {
  provider: string;
  cwd: string;
  conversationId?: string;
  interactive?: boolean;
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
    settle: (decision: HarnessPermissionDecision) => void;
  };
  private readonly waiters = new Set<() => void>();
  private idle?: NodeJS.Timeout;

  constructor(private readonly options: TurnOptions) {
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
      !request.toolCallId || !isEligiblePermission(request)
    ) return 'deny';

    const expires = Date.now() + 120_000;
    const action: PendingPermission = {
      requestId: randomUUID(),
      expiresAt: new Date(expires).toISOString(),
      conversationId: request.conversationId,
      toolCallId: request.toolCallId,
      title: request.title,
      kind: request.kind,
      command: request.command,
      paths: [...request.paths],
      cwd: request.cwd,
    };
    this.renew();
    return new Promise<HarnessPermissionDecision>((resolve) => {
      const deny = () => settle('deny');
      const timer = setTimeout(deny, expires - Date.now());
      const settle = (decision: HarnessPermissionDecision) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', deny);
        this.pending = undefined;
        this.progress = decision === 'allow_once' ? 'Allowed one action' : 'Action denied';
        resolve(decision);
      };
      this.pending = { action, settle };
      signal.addEventListener('abort', deny, { once: true });
      this.notify();
    });
  };

  decide(reply: Decision): boolean {
    const action = this.pending?.action;
    if (!this.canDecide || !action || action.conversationId !== reply.conversationId ||
        action.toolCallId !== reply.toolCallId || action.requestId !== reply.requestId ||
        this.controller.signal.aborted || Date.parse(action.expiresAt) <= Date.now() ||
        (reply.decision !== 'allow_once' && reply.decision !== 'deny')) return false;
    if (reply.decision === 'allow_once' && !isEligiblePermission(action)) {
      this.pending!.settle('deny');
      return false;
    }
    this.pending!.settle(reply.decision);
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

  snapshot() {
    const permission = this.pending?.action;
    const stopping = this.controller.signal.aborted;
    return {
      runId: this.runId,
      conversationId: this.conversationId ?? null,
      status: stopping ? 'cancelling' : permission ? 'permission_required' : 'running',
      progress: stopping ? 'Stopping the turn' : permission ? 'Waiting for approval' : this.progress,
      permission,
      nextStep: permission
        ? 'Ask the user about this exact action and workspace. Use harness_decide once with the returned IDs. Deny if unanswered or unclear.'
        : 'Call harness_wait for this runId until the final result. Use harness_cancel to stop.',
    };
  }

  async wait(seconds: number, signal: AbortSignal) {
    if (signal.aborted) this.cancel();
    if (this.result || this.pending || signal.aborted) return;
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
