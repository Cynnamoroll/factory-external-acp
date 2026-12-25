import { isAbsolute } from 'node:path';
import { z } from 'zod';
import type { HarnessRegistry } from '../adapters/registry.js';
import { type InstallationProbe, UnavailableProvider } from '../discovery/index.js';
import { defaultExecCommand, getSpaceDoc, type SpaceClientOptions } from '../workstream/index.js';
import { resolveModels } from './models.js';
import { bindingId, handoffSchema, routeRequest, RouteError } from './schema.js';
import { RouteStore } from './store.js';

type RouteRequest = z.infer<typeof routeRequest>;
interface NewTurn {
  provider?: string;
  model?: string;
  effort?: string;
  cwd?: string;
  workstreamSpaceId?: string;
  workstreamTaskId?: string;
  agentSessionId?: string;
  createWorkstreamTask?: boolean;
  handoff?: z.infer<typeof handoffSchema>;
  interactive?: boolean;
}

export interface WrapperScope {
  workstreamSpaceId: string;
  orchestratorSessionId: string;
  workstreamTaskId: string;
  agentSessionId: string;
}

const membership = z.object({
  sessionId: bindingId,
  spaces: z.array(z.object({
    spaceId: bindingId, mission: z.object({ ownerSessionId: bindingId }).nullish(),
  })),
});

async function sessionSpaces(options: SpaceClientOptions, sessionId: string) {
  const env = options.env ?? process.env;
  const result = await (options.execCommand ?? defaultExecCommand)(options.droidBinary ?? 'droid',
    ['space', 'status', '--session', sessionId], { env, cwd: options.cwd, timeoutMs: options.timeoutMs });
  const status = result.exitCode === 0 && membership.parse(JSON.parse(result.stdout));
  if (!status || status.sessionId !== sessionId) throw new RouteError('Cannot verify the Factory session.');
  return status.spaces;
}

// The Factory hook checks the invoking actor. Status verifies the declared
// session's membership and mission owner, not the MCP caller's identity.
export async function verifySpace(options: SpaceClientOptions, sessionId: string, spaceId: string) {
  const host = (options.env ?? process.env).FACTORY_SESSION_ID;
  if (host !== undefined && host !== sessionId) throw new RouteError('The Factory session does not match this request.');
  return missionOwner(options, sessionId, spaceId);
}

async function missionOwner(options: SpaceClientOptions, sessionId: string, spaceId: string) {
  const spaces = (await sessionSpaces(options, sessionId)).filter(s => s.spaceId === spaceId);
  if (spaces.length !== 1 || !spaces[0]?.mission) {
    throw new RouteError('Could not verify this Factory session and Workstream.');
  }
  return spaces[0].mission.ownerSessionId;
}

export class WrapperMismatch extends RouteError {}

export async function verifyWrapper(options: SpaceClientOptions, scope: WrapperScope, version?: string) {
  const { workstreamSpaceId: space, orchestratorSessionId: owner, workstreamTaskId: taskId, agentSessionId: wrapper } = scope;
  const verified = owner === wrapper
    ? await verifySpace(options, owner, space)
    : await missionOwner(options, wrapper, space);
  if (verified !== owner) throw new WrapperMismatch('Cannot verify the conversation and Workstream owner.');
  const current = await verifyTask(options, space, taskId, wrapper, version);
  if (owner === wrapper && current.links?.some(link => link.session_id && link.session_id !== owner)) {
    throw new WrapperMismatch('This task has another conversation owner. Resolve its link before reviewing or switching.');
  }
}

const task = z.object({
  id: bindingId,
  status: z.enum(['todo', 'in_progress', 'in_review']),
  links: z.array(z.object({ session_id: bindingId.optional() })).optional(),
});

async function verifyTask(options: SpaceClientOptions, space: string, taskId: string, wrapper?: string, version?: string) {
  const doc = await getSpaceDoc(space, `tasks/${taskId}/task.json`, options);
  const current = doc && task.parse(JSON.parse(doc.body));
  if (current?.id !== taskId || (version !== undefined && doc?.version !== version)) {
    throw new RouteError('Verify the active Workstream task and real wrapper link before delegating.');
  }
  if (wrapper && !current.links?.some(link => link.session_id === wrapper)) {
    throw new WrapperMismatch('Verify the active Workstream task and real wrapper link before delegating.');
  }
  return current;
}

export function routingError(error: unknown) {
  return error instanceof RouteError || error instanceof UnavailableProvider ? error.message :
    'Could not verify this private Workstream route. Do not delegate.';
}

export class Router {
  constructor(
    private readonly registry: HarnessRegistry,
    private readonly probe: InstallationProbe,
    private readonly options: SpaceClientOptions = {},
  ) {}

  private get data() {
    return (this.options.env ?? process.env).FBE_ROUTE_DATA;
  }

  async route(request: RouteRequest, signal?: AbortSignal) {
    const { action, workstreamSpaceId: space, orchestratorSessionId: owner, workstreamTaskId: taskId,
      model, provider, effort } = request;
    if ((action !== 'resolve' && taskId) || (action === 'set' && !model) || (effort && !model) ||
        ((action === 'show' || action === 'clear') && (model || provider))) {
      throw new RouteError('Set requires a model. Only resolve accepts a task. Show and clear take only scope.');
    }
    if (await verifySpace(this.options, owner, space) !== owner) {
      throw new RouteError('Only the Workstream orchestrator can manage the route.');
    }
    const store = new RouteStore(this.data ?? '', owner, space);
    if (action === 'clear') {
      signal?.throwIfAborted();
      await store.clear();
      return { status: 'cleared', route: null };
    }
    const current = await store.current();
    const inherited = !model && !provider;
    if (inherited && !current) return { status: 'unset', route: null };
    if (action === 'show') return { status: 'selected', route: current?.route };
    if (taskId) await verifyTask(this.options, space, taskId);
    const choices = await resolveModels(this.registry, inherited ? current!.route : request, this.probe, signal);
    if (choices.length !== 1) return { status: 'ambiguous', choices, route: null };
    const route = choices[0]!;
    if (inherited && (route.model !== current!.route.model || route.effort !== current!.route.effort)) {
      throw new RouteError('The saved selection is no longer advertised. Resolve a new model.');
    }
    // The catalog can still resolve if the caller cancels during its cleanup.
    signal?.throwIfAborted();
    if (action === 'set') await store.set(route);
    const handoff = taskId && {
      orchestratorSessionId: owner,
      routeId: await store.issue(taskId, route, inherited ? current!.routeId : undefined),
    };
    return { status: 'selected', route, handoff };
  }

  async validate(args: NewTurn, previous?: {
    spaceId?: string; taskId?: string; agentSessionId?: string;
  }, signal?: AbortSignal): Promise<WrapperScope | undefined> {
    const { handoff, agentSessionId: wrapper } = args;
    const taskId = args.workstreamTaskId ?? previous?.taskId;
    const space = args.workstreamSpaceId ?? previous?.spaceId;
    const env = this.options.env ?? process.env;
    if (!handoff && !taskId && !wrapper && !space && !args.createWorkstreamTask && !previous?.agentSessionId) {
      if (args.interactive && this.data !== undefined && env.FACTORY_SESSION_ID) {
        const actor = bindingId.parse(env.FACTORY_SESSION_ID);
        const spaces = await sessionSpaces(this.options, actor);
        if (spaces.some(s => s.mission && s.mission.ownerSessionId !== actor)) {
          throw new RouteError('Workstream wrappers must supply their assigned task and session.');
        }
      }
      return;
    }
    // Legacy non-interactive clients may create a task, but never receive a grant.
    if (!args.interactive && !handoff && this.data === undefined && (!taskId || previous)) return;
    // Task sync fills an omitted actor from the host. Only an unassigned direct
    // owner run may rely on that fallback; it is never a wrapper handoff.
    const actor = wrapper ?? (this.options.sessionId?.trim() || env.FACTORY_SESSION_ID?.trim());
    if (!actor || !taskId || !space || args.createWorkstreamTask || !args.cwd || !isAbsolute(args.cwd)) {
      throw new RouteError('Supply the real conversation owner, Workstream, existing task and absolute workspace.');
    }
    [actor, taskId, space].forEach(id => bindingId.parse(id));
    if (previous && (previous.agentSessionId || wrapper) &&
        (!wrapper || !args.workstreamSpaceId || !args.workstreamTaskId)) {
      throw new RouteError('Repeat the original Workstream, task and conversation owner on follow-ups.');
    }
    const owner = await verifySpace(this.options, actor, space);
    const direct = wrapper === owner;
    if (previous && (previous.spaceId !== space || previous.taskId !== taskId ||
        (!direct && previous.agentSessionId !== actor))) {
      throw new RouteError('Cannot change the original task or conversation owner without a verified transfer.');
    }
    const store = new RouteStore(this.data ?? '', owner, space);
    const scope = { workstreamSpaceId: space, workstreamTaskId: taskId, agentSessionId: actor, orchestratorSessionId: owner };
    const claim = async () => {
      if (!handoff) return;
      if (handoff.orchestratorSessionId !== owner) {
        throw new RouteError('The conversation owner must belong to the selected Workstream orchestrator.');
      }
      signal?.throwIfAborted();
      const route = await store.claim(taskId, handoff.routeId, args);
      const choices = await resolveModels(this.registry, route, this.probe, signal);
      if (choices.length !== 1 || choices[0]?.model !== route.model || choices[0]?.effort !== route.effort) {
        throw new RouteError('The selected model or effort is no longer advertised.');
      }
    };
    if (direct) {
      const current = await verifyTask(this.options, space, taskId, owner);
      if (current.links?.some(link => link.session_id && link.session_id !== owner)) {
        throw new RouteError('This task has another conversation owner. Resolve its link before continuing.');
      }
      if (previous) return scope;
      if (!handoff && (await store.current() || await store.hasAssignment(taskId))) {
        throw new RouteError('A fresh task handoff from the orchestrator is required.');
      }
      await claim();
      return scope;
    }
    if (!wrapper) {
      if (handoff || actor !== owner || await store.hasAssignment(taskId)) {
        throw new RouteError('Supply the wrapper session and the task handoff from the orchestrator.');
      }
      const current = await verifyTask(this.options, space, taskId, previous ? actor : undefined);
      if (current.links?.some(link => link.session_id && link.session_id !== owner)) {
        throw new RouteError('This task already has a wrapper. Return to the linked session.');
      }
      return;
    }
    if (handoff && handoff.orchestratorSessionId !== owner) {
      throw new RouteError('The wrapper must belong to the selected Workstream orchestrator.');
    }
    if (!args.workstreamSpaceId || !args.workstreamTaskId) {
      throw new RouteError('Repeat the original Workstream, task and conversation owner on follow-ups.');
    }
    await verifyTask(this.options, space, taskId, wrapper);
    if (previous) return scope;
    if (!handoff && (await store.current() || await store.hasAssignment(taskId))) {
      throw new RouteError('A fresh task handoff from the orchestrator is required.');
    }
    await claim();
    return scope;
  }
}
