import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import {
  AgentApp, type AgentContext, type ClientApp, type InitialSessionConfigOption, type PromptResponse, type SessionUpdate,
} from '@agentclientprotocol/sdk/unstable';
import { isSafeEffort, isSafeModelId, type HarnessModelInfo } from '../adapters/types.js';
import { catalog, confirmedConfig, requestedSelection, visibleModelId, type CodexSelection } from './models.js';
import { AppServer, fields, identifier, type Fields } from './rpc.js';

const approvals = {
  approvalPolicy: {
    granular: {
      sandbox_approval: false, rules: false, request_permissions: false,
      skill_approval: false, mcp_elicitations: false,
    },
  },
  approvalsReviewer: 'user',
};

function confirmed(settings: Fields, sandbox: Fields, cwd: string) {
  return settings.cwd === cwd && settings.approvalsReviewer === approvals.approvalsReviewer &&
    isDeepStrictEqual(settings.approvalPolicy, approvals.approvalPolicy) &&
    sandbox.type === 'workspaceWrite' && sandbox.networkAccess === false &&
    sandbox.excludeTmpdirEnvVar === true && sandbox.excludeSlashTmp === true &&
    Array.isArray(sandbox.writableRoots) && sandbox.writableRoots.every(root => root === cwd);
}

export function codexEnv(cwd: string, extra?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const { HOME, PATH, USER, SHELL, LANG, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS } = process.env;
  return { HOME, PATH: extra?.PATH ?? PATH, USER, SHELL, LANG, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS, PWD: cwd };
}

export async function listCodexModels(binary: string, path?: string, signal?: AbortSignal): Promise<HarnessModelInfo[]> {
  signal?.throwIfAborted();
  const child = spawn(binary, ['app-server', '--stdio'], { cwd: '/', env: codexEnv('/', { PATH: path }) });
  const closed = new Promise<void>(resolve => child.once('close', () => resolve()));
  child.stderr.resume();
  const stop = () => { child.kill('SIGKILL'); };
  const timer = setTimeout(stop, 10_000);
  signal?.addEventListener('abort', stop, { once: true });
  let models: HarnessModelInfo[];
  try {
    const server = new AppServer(child);
    await server.initialize();
    models = (await catalog(server)).map(entry => entry.info);
  } catch {
    throw new Error('Unable to list Codex models through App Server.');
  } finally {
    child.stdin.end();
    await closed;
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
  signal?.throwIfAborted();
  return models;
}

function commandText(value: unknown) {
  if (typeof value !== 'string') return;
  // The CLI can render a simple invocation as a single quoted shell argument.
  return /^(?:\/(?:usr\/)?bin\/)?(?:ba|z|da)?sh -c '([^']+)'$/.exec(value)?.[1] ?? value;
}

// App Server deltas have an itemId, but only the completed agentMessage
// establishes the phase. Never infer a final answer from the last chunk.
class AnswerBoundary {
  private seen = new Set<string>();
  private current?: string;
  private text = '';
  private length = 0;
  private offset?: number;
  private ambiguous = false;

  delta(id: unknown, text: string) {
    if (this.ambiguous) return;
    if (typeof id !== 'string' || !id || this.seen.has(id) || this.offset !== undefined ||
        (this.current !== undefined && this.current !== id)) {
      this.ambiguous = true;
      return;
    }
    this.current = id;
    this.text += text;
  }

  completed(item: Fields) {
    if (this.ambiguous) return;
    if (!this.current || item.id !== this.current || !this.text || item.text !== this.text ||
        item.delivery != null || (item.phase !== 'commentary' && item.phase !== 'final_answer')) {
      this.ambiguous = true;
      return;
    }
    if (item.phase === 'final_answer') this.offset = this.length;
    this.length += this.text.length;
    this.seen.add(this.current);
    this.current = undefined;
    this.text = '';
  }

  metadata() {
    if (!this.ambiguous && this.offset) return { 'factory/codexFinal': { offset: this.offset, length: this.length } };
  }
}

const MAX_EARLY_NOTIFICATIONS = 256;

class Turn {
  private answer = new AnswerBoundary();
  private id?: string;
  private early: Array<{ method: string; params: Fields }> = [];
  private cancelled = false;
  private finished = false;
  private denied = new Set<string>();
  private updates = Promise.resolve();
  private resolve!: (reply: PromptResponse) => void;
  private reject!: (error: Error) => void;
  private readonly result = new Promise<PromptResponse>((resolve, reject) => {
    this.resolve = resolve;
    this.reject = reject;
  });

  constructor(
    private server: AppServer,
    private client: AgentContext,
    private sessionId: string,
    private cwd: string,
  ) {}

  start(text: string, selection?: CodexSelection) {
    void this.server.request('turn/start', {
      threadId: this.sessionId, input: [{ type: 'text', text }], cwd: this.cwd,
      model: selection?.model, effort: selection?.effort,
      ...approvals,
      sandboxPolicy: {
        type: 'workspaceWrite', writableRoots: [this.cwd], networkAccess: false,
        excludeTmpdirEnvVar: true, excludeSlashTmp: true,
      },
    }).then(reply => {
      this.id = identifier(fields(reply.turn).id);
      const queued = this.early;
      this.early = [];
      for (const frame of queued) this.notify(frame.method, frame.params);
      if (this.cancelled) this.sendInterrupt();
    }).catch(() => this.fail());
    return this.result;
  }

  fail() {
    this.finished = true;
    this.reject(new Error('Codex turn failed.'));
  }

  owns(turnId: unknown) {
    return !this.finished && (this.id === undefined || turnId === this.id);
  }

  interrupt() {
    if (this.cancelled) return;
    this.cancelled = true;
    this.sendInterrupt();
  }

  private sendInterrupt() {
    if (!this.id || this.finished) return;
    void this.server.request('turn/interrupt', { threadId: this.sessionId, turnId: this.id }).catch(() => this.fail());
  }

  private update(update: SessionUpdate) {
    this.updates = this.updates.then(() => this.client.notify('session/update', {
      sessionId: this.sessionId, update,
    })).catch(() => this.fail());
  }

  notify(method: string, params: Fields) {
    if (this.finished || params.threadId !== this.sessionId) return;
    if (!this.id) {
      if (this.early.length < MAX_EARLY_NOTIFICATIONS) this.early.push({ method, params });
      return;
    }
    if (method === 'turn/completed') {
      const turn = fields(params.turn);
      if (turn.id !== this.id) return;
      this.finished = true;
      void this.updates.then(() => {
        if (turn.status !== 'completed' && turn.status !== 'interrupted') return this.fail();
        this.resolve(turn.status === 'completed'
          ? { stopReason: 'end_turn', _meta: this.answer.metadata() } : { stopReason: 'cancelled' });
      });
      return;
    }
    if (params.turnId !== this.id || this.cancelled) return;
    if (method === 'item/agentMessage/delta' && typeof params.delta === 'string') {
      this.answer.delta(params.itemId, params.delta);
      this.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: params.delta } });
    }
    if (method !== 'item/started' && method !== 'item/completed') return;
    const item = fields(params.item);
    if (method === 'item/completed' && item.type === 'agentMessage') this.answer.completed(item);
    const kind = item.type === 'commandExecution' ? 'execute' : item.type === 'fileChange' ? 'edit' : 'other';
    // A completed turn can still contain unsuccessful tools. Forward only
    // their failure state, not MCP names, arguments, results or diagnostics.
    if (kind === 'other') {
      if (method !== 'item/completed') return;
      if (item.status === 'declined') return this.refuse({ ...params, itemId: item.id }, kind, 'provider');
      if (item.status === 'failed' || item.status === 'interrupted' || item.success === false || item.error != null) {
        this.update({ sessionUpdate: 'tool_call_update', toolCallId: identifier(item.id), kind, status: 'failed' });
      }
      return;
    }
    const toolCallId = identifier(item.id);
    if (method === 'item/started') {
      this.update({
        sessionUpdate: 'tool_call', toolCallId, kind, title: kind === 'execute' ? 'Run command' : 'Edit file',
        status: 'pending', rawInput: kind === 'execute' ? { command: commandText(item.command) } : undefined,
      });
    } else {
      if (item.status === 'declined') return this.refuse({ ...params, itemId: toolCallId }, kind, 'provider');
      const ok = item.status === 'completed' && (kind !== 'execute' || item.exitCode === 0);
      this.update({ sessionUpdate: 'tool_call_update', toolCallId, kind, status: ok ? 'completed' : 'failed' });
    }
  }

  refuse(params: Fields, kind: 'execute' | 'edit' | 'other', source: 'provider' | 'bridge') {
    if (this.finished || this.cancelled || !this.id ||
        (params.turnId != null && params.turnId !== this.id) ||
        (params.threadId != null && params.threadId !== this.sessionId)) return;
    const toolCallId = typeof params.itemId === 'string' && params.itemId
      ? params.itemId : `restricted-${this.denied.size}`;
    if (this.denied.has(toolCallId)) return;
    this.denied.add(toolCallId);
    // Report a final denial as a tool outcome, never as an ACP decision.
    this.update({
      sessionUpdate: 'tool_call_update', toolCallId, kind, status: 'failed',
      _meta: source === 'bridge' ? { 'factory/denied': true } : { 'factory/providerDeclined': true },
    });
  }
}

export function connectCodex(
  app: ClientApp, child: ChildProcessWithoutNullStreams, cwd: string, path: string, onDrift: () => void,
) {
  const server = new AppServer(child);
  let sessionId: string | undefined;
  let selection: CodexSelection | undefined;
  const supported = (value: unknown) => isSafeEffort(value) && (!selection || selection.supportedEfforts?.includes(value));
  let model: string | undefined;
  let effort: string | undefined;
  let drifted = false;
  let turn: Turn | undefined;
  server.onNotification = (method, params) => {
    // turn/start returns Turn metadata only. Refuse any subsequent settings
    // change that does not match the verified start/resume policy.
    if (sessionId && params.threadId === sessionId && !drifted) {
      const settings = method === 'thread/settings/updated' ? fields(params.threadSettings ?? {}) : undefined;
      if ((method === 'model/rerouted' && turn?.owns(params.turnId)) ||
          (settings && (!confirmed(settings, fields(settings.sandboxPolicy ?? {}), cwd) ||
            (model !== undefined && settings.model !== model) ||
            (settings.effort != null && !supported(settings.effort)) ||
            (effort !== undefined && settings.effort !== effort)))) {
        drifted = true;
        turn?.interrupt();
        onDrift();
        return;
      }
    }
    turn?.notify(method, params);
  };
  server.onDisconnect = () => turn?.fail();
  server.onRequest = async (method, params) => {
    const kind = method === 'item/commandExecution/requestApproval' ? 'execute'
      : method === 'item/fileChange/requestApproval' ? 'edit' : 'other';
    turn?.refuse(params, kind, 'bridge');
    if (kind !== 'other') {
      const cancel = Array.isArray(params.availableDecisions) && params.availableDecisions.includes('cancel');
      return { decision: cancel ? 'cancel' : 'decline' };
    }
    if (method === 'item/permissions/requestApproval') {
      return { permissions: {}, scope: 'turn' };
    }
    if (method === 'mcpServer/elicitation/request') return { action: 'decline', content: null, _meta: null };
    if (method === 'applyPatchApproval' || method === 'execCommandApproval') return { decision: 'abort' };
    throw new Error('Unsupported Codex request.');
  };
  const open = async (dir: string, initial?: InitialSessionConfigOption[], threadId?: string) => {
    if (dir !== cwd || sessionId) throw new Error('Wrong workspace or session.');
    selection = await requestedSelection(server, initial);
    const reply = await server.request(threadId ? 'thread/resume' : 'thread/start', {
      model: selection?.model,
      cwd, ...approvals, sandbox: 'workspace-write', threadId, ...(threadId && { excludeTurns: true }),
      config: {
        model_reasoning_effort: selection?.effort,
        // Shell startup can replace inherited PATH. Rebind the current turn's
        // guard even when a resumed thread points at an expired shim directory.
        allow_login_shell: false,
        shell_environment_policy: { set: { PATH: path } },
        sandbox_workspace_write: {
          network_access: false, exclude_tmpdir_env_var: true, exclude_slash_tmp: true, writable_roots: [],
        },
      },
    });
    const thread = fields(reply.thread);
    const sandbox = fields(reply.sandbox);
    if (thread.cwd !== cwd || (threadId && thread.id !== threadId) || !confirmed(reply, sandbox, cwd)) {
      throw new Error('Codex did not confirm the requested safeguards.');
    }
    model = reply.model == null ? undefined : identifier(reply.model);
    effort = reply.reasoningEffort == null ? undefined : identifier(reply.reasoningEffort);
    if ((model !== undefined && !isSafeModelId(model)) || (effort !== undefined && !supported(effort)) ||
        (selection && (model !== selection.model || (selection.effort !== undefined && effort !== selection.effort)))) {
      throw new Error('Codex did not confirm the requested selection.');
    }
    sessionId = identifier(thread.id);
    const visibleId = selection?.id ?? (model && await visibleModelId(server, model));
    return { sessionId, configOptions: confirmedConfig(visibleId, effort) };
  };
  const bridge = new AgentApp()
    .onRequest('initialize', async () => {
      // The CLI gates granular approvalPolicy on this protocol capability.
      await server.initialize({ experimentalApi: true, requestAttestation: false });
      return { protocolVersion: 1, agentCapabilities: { sessionCapabilities: { options: {}, resume: {}, close: {} } } };
    })
    .onRequest('session/options', () => ({}))
    .onRequest('session/new', ({ params }) => open(params.cwd, params.configOptions))
    .onRequest('session/resume', async ({ params }) => {
      const { configOptions } = await open(params.cwd, params.configOptions, identifier(params.sessionId));
      return { configOptions };
    })
    .onRequest('session/prompt', async ({ params, client }) => {
      const block = params.prompt[0];
      if (drifted || !sessionId || sessionId !== params.sessionId || turn || params.prompt.length !== 1 || block?.type !== 'text') {
        throw new Error('Unsupported prompt or session.');
      }
      turn = new Turn(server, client, sessionId, cwd);
      try {
        return await turn.start(block.text, selection);
      } finally {
        turn = undefined;
      }
    })
    .onNotification('session/cancel', ({ params }) => {
      if (sessionId === params.sessionId) turn?.interrupt();
    })
    .onRequest('session/close', async ({ params }) => {
      if (!sessionId || sessionId !== params.sessionId || turn) throw new Error('Invalid session.');
      const { status } = await server.request('thread/unsubscribe', { threadId: sessionId });
      if (status !== 'unsubscribed') throw new Error('Unable to confirm thread unsubscribe.');
      sessionId = undefined;
      return {};
    });
  return app.connect(bridge);
}
