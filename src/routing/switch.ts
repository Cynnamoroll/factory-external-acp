import { realpath } from 'node:fs/promises';
import type { z } from 'zod';
import type { HarnessRegistry } from '../adapters/registry.js';
import { consumeContinuationActor, consumeSwitchActor, type switchInput } from '../approval/actor.js';
import type { InstallationProbe } from '../discovery/index.js';
import type { RunStore, SwitchHooks } from '../runner/index.js';
import type { SpaceClientOptions } from '../workstream/index.js';
import { routingError, verifySpace, verifyWrapper, type WrapperScope } from './index.js';
import { resolveModels } from './models.js';
import { RouteError } from './schema.js';
import { readSwitchPending, switchSnapshot, switchView, writeSwitch } from './switch-store.js';

type SwitchRequest = z.infer<typeof switchInput>;
type Pair = { model: string; effort?: string };
interface Continuation {
  provider?: string;
  conversationId?: string;
  agentSessionId?: string;
  cwd?: string;
  sandbox?: boolean;
  model?: string;
  effort?: string;
}

function checkRevision(expected: string | undefined, current: string) {
  if (expected !== current) {
    throw new RouteError('The thread selection changed. Show it again before setting or clearing a switch.');
  }
}

export class ThreadSwitches {
  constructor(
    private readonly store: RunStore,
    private readonly registry: HarnessRegistry,
    private readonly probe: InstallationProbe,
    private readonly options: SpaceClientOptions = {},
  ) {}

  private get actorRoot() {
    return (this.options.env ?? process.env).FBE_ROUTE_DATA ?? '';
  }

  private async verifyOwner(scope: WrapperScope) {
    const { orchestratorSessionId, workstreamSpaceId } = scope;
    if (await verifySpace(this.options, orchestratorSessionId, workstreamSpaceId) !== orchestratorSessionId) {
      throw new RouteError('Only the verified Workstream orchestrator can switch models.');
    }
    await verifyWrapper(this.options, scope);
  }

  private async choices(provider: string, model: string, effort?: string, signal?: AbortSignal) {
    const query = provider === 'grok' && /^\d+\.\d+$/.test(model) ? `grok-${model}` : model;
    const routes = await resolveModels(this.registry, { provider, model: query, effort }, this.probe, signal);
    return routes.map(route => ({ model: route.model!, effort: route.effort }));
  }

  async ownerRequest(input: SwitchRequest, signal: AbortSignal) {
    if (!await consumeSwitchActor(input, this.actorRoot)) {
      throw new RouteError('Cannot verify the Factory caller or the exact switch operation.');
    }
    const { workstreamSpaceId, orchestratorSessionId, workstreamTaskId, agentSessionId, action } = input;
    const scope = { workstreamSpaceId, orchestratorSessionId, workstreamTaskId, agentSessionId };
    await this.verifyOwner(scope);
    const root = this.store.baseDir;
    const current = await this.store.withSwitchTarget(scope, target => switchView(root, target, scope));
    if (action === 'show') return { status: 'current', ...current };
    checkRevision(input.expectedRevision, current.revision);
    const recovery = action === 'clear' && current.uncertain;
    let pending: Pair | null = null;
    if (action === 'set' || recovery) {
      if (!input.model && !recovery && (current.applying || current.uncertain)) {
        throw new RouteError('Cannot change only effort while a model is applying or unverified.');
      }
      const model = recovery ? current.confirmed?.model :
        input.model ?? current.pending?.model ?? current.confirmed?.model;
      if (!model) throw new RouteError('No confirmed model is available. Specify an advertised model.');
      const effort = recovery ? current.confirmed?.effort : input.effort;
      const choices = await this.choices(current.provider, model, effort, signal);
      if (choices.length !== 1) return { status: 'ambiguous', choices };
      pending = choices[0]!;
      if (!input.model && (pending.model !== model || pending.effort !== effort)) {
        throw new RouteError('The original selection is no longer advertised.');
      }
    }
    await this.verifyOwner(scope);
    // Catalog discovery runs outside the short lock. An old answer must not
    // replace a newer choice, even if it selected the same model again.
    return this.store.withSwitchTarget(scope, async target => {
      checkRevision(input.expectedRevision, (await switchView(root, target, scope)).revision);
      signal.throwIfAborted();
      await writeSwitch(root, target, scope, pending);
      return { status: pending ? 'queued' : 'cleared', ...(recovery && { recovery: true }),
        ...await switchView(root, target, scope) };
    });
  }

  async ingress(args: Continuation) {
    const verified = await consumeContinuationActor(args, this.actorRoot);
    const { provider, conversationId, cwd, agentSessionId } = args;
    if (!provider || !conversationId || !cwd || !agentSessionId) return;
    const thread = { provider, conversationId, cwd: await realpath(cwd) };
    const { id, saved } = await switchSnapshot(this.store.baseDir, thread);
    // A consumed selection stays on disk. Another follow-up can spend the
    // same file while discovery is in progress without changing its ID.
    const consumed = saved?.pending && (await this.store.resolveTurn({
      ...thread, sandbox: args.sandbox, agentSessionId,
      allowOwnershipTransfer: verified ||
        agentSessionId === (this.options.env ?? process.env).FACTORY_SESSION_ID,
    })).thread.consumedRevision === id;
    return { verified, id, thread, consumed };
  }

  hooks(scope: WrapperScope, args: Continuation, ingress: Awaited<ReturnType<ThreadSwitches['ingress']>>): SwitchHooks {
    return {
      scope,
      read: target => {
        if (ingress && !ingress.consumed && target.consumedRevision === ingress.id) {
          throw new RouteError('Another follow-up already claimed this switch. Check the conversation before continuing.');
        }
        return readSwitchPending(this.store.baseDir, target, scope, ingress?.id);
      },
      validate: async (target, pending) => {
        if (!ingress?.verified || ingress.thread.provider !== target.provider ||
            ingress.thread.cwd !== target.cwd || ingress.thread.conversationId !== target.conversationId) {
          throw new RouteError('A queued switch requires a verified follow-up from the original conversation owner.');
        }
        if (args.model !== undefined || args.effort !== undefined) {
          throw new RouteError('Omit model and effort on a follow-up with a queued switch.');
        }
        try {
          const choices = await this.choices(target.provider, pending.model, pending.effort);
          if (choices.length !== 1 || choices[0]?.model !== pending.model || choices[0]?.effort !== pending.effort) {
            throw new RouteError('The queued settings are no longer advertised. Check the selection before continuing.');
          }
          await verifyWrapper(this.options, scope);
        } catch (error) {
          throw new RouteError(routingError(error));
        }
      },
    };
  }
}
