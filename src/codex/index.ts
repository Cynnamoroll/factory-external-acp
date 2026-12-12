import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { AgentApp, type AgentContext, type ClientApp, type PromptResponse, type SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import type { HarnessModelInfo } from '../adapters/types.js';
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

export async function listCodexModels(binary: string, path?: string): Promise<HarnessModelInfo[]> {
  const child = spawn(binary, ['app-server', '--stdio'], { cwd: '/', env: codexEnv('/', { PATH: path }) });
  const closed = new Promise<void>(resolve => child.once('close', () => resolve()));
  child.stderr.resume();
  const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
  try {
    const server = new AppServer(child);
    await server.initialize();
    const models: HarnessModelInfo[] = [];
    const visited = new Set<string>();
    let cursor: string | undefined;
    do {
      const result = await server.request('model/list', { limit: 100, includeHidden: false, cursor });
      if (!Array.isArray(result.data)) throw new Error();
      for (const entry of result.data) {
        const item = fields(entry);
        if (item.hidden) continue;
        const id = identifier(item.id);
        models.push({ provider: 'codex', id, displayName: identifier(item.displayName ?? id) });
      }
      cursor = result.nextCursor ? identifier(result.nextCursor) : undefined;
      if (cursor) {
        if (visited.has(cursor)) throw new Error();
        visited.add(cursor);
      }
    } while (cursor);
    return models;
  } catch {
    throw new Error('Unable to list Codex models through App Server.');
  } finally {
    child.stdin.end();
    await closed;
    clearTimeout(timer);
  }
}

function commandText(value: unknown) {
  if (typeof value !== 'string') return;
  // The CLI can render a simple invocation as a single quoted shell argument.
  return /^(?:\/(?:usr\/)?bin\/)?(?:ba|z|da)?sh -c '([^']+)'$/.exec(value)?.[1] ?? value;
}

class Turn {
  private id?: string;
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

  start(text: string) {
    void this.server.request('turn/start', {
      threadId: this.sessionId, input: [{ type: 'text', text }], cwd: this.cwd,
      ...approvals,
      sandboxPolicy: {
        type: 'workspaceWrite', writableRoots: [this.cwd], networkAccess: false,
        excludeTmpdirEnvVar: true, excludeSlashTmp: true,
      },
    }).then(reply => {
      this.id = identifier(fields(reply.turn).id);
      if (this.cancelled) this.interrupt();
    }).catch(() => this.fail());
    return this.result;
  }

  fail() {
    this.finished = true;
    this.reject(new Error('Codex turn failed.'));
  }

  interrupt() {
    this.cancelled = true;
    if (!this.id || this.finished) return;
    void this.server.request('turn/interrupt', { threadId: this.sessionId, turnId: this.id }).catch(() => this.fail());
  }

  private update(update: SessionUpdate) {
    this.updates = this.updates.then(() => this.client.notify('session/update', {
      sessionId: this.sessionId, update,
    })).catch(() => this.fail());
  }

  notify(method: string, params: Fields) {
    if (this.finished || params.threadId !== this.sessionId || !this.id) return;
    if (method === 'turn/completed') {
      const turn = fields(params.turn);
      if (turn.id !== this.id) return;
      this.finished = true;
      void this.updates.then(() => {
        if (turn.status !== 'completed' && turn.status !== 'interrupted') return this.fail();
        this.resolve({ stopReason: turn.status === 'completed' ? 'end_turn' : 'cancelled' });
      });
      return;
    }
    if (params.turnId !== this.id || this.cancelled) return;
    if (method === 'item/agentMessage/delta' && typeof params.delta === 'string') {
      this.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: params.delta } });
    }
    if (method !== 'item/started' && method !== 'item/completed') return;
    const item = fields(params.item);
    const kind = item.type === 'commandExecution' ? 'execute' : item.type === 'fileChange' ? 'edit' : 'other';
    // A completed turn can still contain unsuccessful tools. Forward only
    // their failure state, not MCP names, arguments, results or diagnostics.
    if (kind === 'other') {
      if (method !== 'item/completed') return;
      if (item.status === 'declined') return this.refuse({ ...params, itemId: item.id });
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
      if (item.status === 'declined') return this.refuse({ ...params, itemId: toolCallId }, kind);
      const ok = item.status === 'completed' && (kind !== 'execute' || item.exitCode === 0);
      this.update({ sessionUpdate: 'tool_call_update', toolCallId, kind, status: ok ? 'completed' : 'failed' });
    }
  }

  refuse(params: Fields, kind: 'execute' | 'edit' | 'other' = 'other') {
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
      _meta: { 'factory/denied': true },
    });
  }
}

export function connectCodex(app: ClientApp, child: ChildProcessWithoutNullStreams, cwd: string, path: string) {
  const server = new AppServer(child);
  let sessionId: string | undefined;
  let turn: Turn | undefined;
  server.onNotification = (method, params) => {
    // turn/start returns Turn metadata only. Refuse any subsequent settings
    // change that does not match the verified start/resume policy.
    if (method === 'thread/settings/updated' && sessionId && params.threadId === sessionId) {
      const settings = fields(params.threadSettings);
      if (!confirmed(settings, fields(settings.sandboxPolicy), cwd)) {
        turn?.interrupt();
        throw new Error('Codex safeguards changed.');
      }
    }
    turn?.notify(method, params);
  };
  server.onDisconnect = () => turn?.fail();
  server.onRequest = async (method, params) => {
    const kind = method === 'item/commandExecution/requestApproval' ? 'execute'
      : method === 'item/fileChange/requestApproval' ? 'edit' : 'other';
    turn?.refuse(params, kind);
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
  const open = async (dir: string, threadId?: string) => {
    if (dir !== cwd || sessionId) throw new Error('Wrong workspace or session.');
    const reply = await server.request(threadId ? 'thread/resume' : 'thread/start', {
      cwd, ...approvals, sandbox: 'workspace-write', threadId, ...(threadId && { excludeTurns: true }),
      config: {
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
    sessionId = identifier(thread.id);
    return { sessionId };
  };
  const bridge = new AgentApp()
    .onRequest('initialize', async () => {
      // The CLI gates granular approvalPolicy on this protocol capability.
      await server.initialize({ experimentalApi: true, requestAttestation: false });
      return { protocolVersion: 1, agentCapabilities: { sessionCapabilities: { resume: {}, close: {} } } };
    })
    .onRequest('session/new', ({ params }) => open(params.cwd))
    .onRequest('session/resume', async ({ params }) => {
      await open(params.cwd, identifier(params.sessionId));
      return {};
    })
    .onRequest('session/prompt', async ({ params, client }) => {
      const block = params.prompt[0];
      if (!sessionId || sessionId !== params.sessionId || turn || params.prompt.length !== 1 || block?.type !== 'text') {
        throw new Error('Unsupported prompt or session.');
      }
      turn = new Turn(server, client, sessionId, cwd);
      try {
        return await turn.start(block.text);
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
