import { z } from 'zod';
import type { ReviewHandler } from '../mcp/turn.js';
import { verifySpace, verifyWrapper, WrapperMismatch, type WrapperScope } from '../routing/index.js';
import { bindingId, RouteError } from '../routing/schema.js';
import { approvalMode, RouteStore } from '../routing/store.js';
import type { SpaceClientOptions } from '../workstream/index.js';
import { consumePermissionActor } from './actor.js';
import { decideReview, inspectReview, offerDiagnosis, publishReview, redeemDiagnosis } from './broker.js';
import type { Investigation } from '../acp/diagnostics.js';

export const permissionRequest = z.object({
  action: z.enum(['show', 'set', 'inspect', 'decide', 'diagnose']),
  diagnosisRef: z.string().uuid().optional().describe('One-use diagnostic reference only, never a review ID.'),
  workstreamSpaceId: bindingId,
  orchestratorSessionId: bindingId,
  mode: approvalMode.optional().describe('Set only, on a direct human instruction.'),
  workstreamTaskId: bindingId.optional(),
  agentSessionId: bindingId.optional().describe('Real linked conversation owner for inspect, decide or diagnose.'),
  reviewId: z.string().uuid().optional().describe('Live review reference from that conversation owner.'),
  decision: z.enum(['allow_once', 'deny']).optional().describe('Decide only, after inspecting this exact action.'),
}).strict();

export class ApprovalPolicy {
  constructor(private readonly options: SpaceClientOptions = {}) {}

  private get root() {
    return (this.options.env ?? process.env).FBE_ROUTE_DATA ?? '';
  }

  async ownerRequest(input: z.infer<typeof permissionRequest>, lifetime: AbortSignal, signal: AbortSignal) {
    const root = this.root;
    if (!await consumePermissionActor(input, root)) {
      throw new RouteError('Cannot verify the Factory caller for this permission operation.');
    }
    const { action, workstreamSpaceId, orchestratorSessionId, workstreamTaskId, agentSessionId, reviewId, decision } = input;
    if (await verifySpace(this.options, orchestratorSessionId, workstreamSpaceId) !== orchestratorSessionId) {
      throw new RouteError('Only the Workstream orchestrator can manage decisions.');
    }
    const store = new RouteStore(root, orchestratorSessionId, workstreamSpaceId);
    lifetime.throwIfAborted();
    signal.throwIfAborted();
    if (action === 'set' && input.mode) {
      await store.setPermissions(input.mode);
      return { status: 'selected', mode: input.mode };
    }
    const { mode } = await store.permissions();
    if (action === 'show') return { status: 'selected', mode };
    if (mode !== 'orchestrator' || !workstreamTaskId || !agentSessionId) {
      throw new RouteError('No orchestrator review is available for this request.');
    }
    if (action === 'diagnose' && input.diagnosisRef) {
      const scope = { workstreamSpaceId, orchestratorSessionId, workstreamTaskId, agentSessionId };
      await verifyWrapper(this.options, scope);
      const proof = await redeemDiagnosis(root, scope, input.diagnosisRef, AbortSignal.any([signal, lifetime]));
      return { status: 'diagnosed', proof, publicationAuthorized: false };
    }
    if (!reviewId) throw new RouteError('A live review reference is required.');
    const binding = { workstreamSpaceId, orchestratorSessionId, workstreamTaskId, agentSessionId, reviewId };
    await verifyWrapper(this.options, binding);
    lifetime.throwIfAborted();
    signal.throwIfAborted();
    if (action === 'inspect') {
      const { provider, cwd, kind, command, paths, expiresAt } = await inspectReview(root, binding, lifetime);
      return { status: 'pending', mode, reviewId, provider, cwd, kind, command, paths, expiresAt };
    }
    if (action !== 'decide' || !decision) throw new RouteError('Specify a single decision for this review.');
    await decideReview(root, binding, decision, lifetime);
    return { status: 'submitted', mode, reviewId, decision };
  }

  async forTurn(scope: WrapperScope | undefined, provider: string, interactive: boolean) {
    if (!scope || !interactive || (provider !== 'antigravity' && provider !== 'grok')) return {};
    const root = this.root;
    const store = new RouteStore(root, scope.orchestratorSessionId, scope.workstreamSpaceId);
    const policy = await store.permissions();
    const current = async (version?: string) => {
      try {
        await verifyWrapper(this.options, scope, version);
      } catch (error) {
        if (error instanceof WrapperMismatch) return false;
        throw error;
      }
      const latest = await store.permissions();
      // A switch away and back cannot resurrect a withdrawn decision.
      return latest.mode === policy.mode && latest.revision === policy.revision;
    };
    if (policy.mode === 'human') return { verifyHuman: current };
    const review: ReviewHandler = async (request, signal, onReady, report) => {
      const { reviewId, cwd, kind, command, paths, expiresAt } = request;
      const linked = async () => {
        if (signal.aborted) return false;
        const verified = await current().catch(() => undefined);
        if (signal.aborted) return false;
        if (verified !== true) report?.(verified === false ? 'review_link_changed' : 'review_unverified');
        return verified === true;
      };
      if (!await linked()) return 'deny';
      const decision = await publishReview(root, { ...scope, reviewId },
        { provider, cwd, kind, command, paths, expiresAt }, signal, onReady, report);
      return decision === 'allow_once' && await linked() && !signal.aborted ? 'allow_once' : 'deny';
    };
    const offer = (proof: Investigation, version: string, signal: AbortSignal, live: () => boolean) =>
      offerDiagnosis(root, scope, proof, signal, async () => live() && await current(version) && live());
    return { review, offer, directReview: scope.orchestratorSessionId === scope.agentSessionId };
  }
}
