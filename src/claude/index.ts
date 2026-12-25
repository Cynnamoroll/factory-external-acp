import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { createInterface } from 'node:readline';
import type {
  AgentApp as AgentAppType, AgentContext, ClientApp, PromptResponse,
  RequestPermissionRequest, RequestPermissionResponse, SessionUpdate,
} from '@agentclientprotocol/sdk/unstable';
import { query, type EffortLevel, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk/core';
import { isClaudeSettingsPath } from '../acp/protected-paths.js';
import { isClaudeEffort, type HarnessModelInfo } from '../adapters/types.js';
import { catalog, confirmedModel } from './models.js';

const allowed = ['Read', 'Edit', 'Write', 'Glob', 'Grep'];
const fileTools = new Set(['Read', 'Edit', 'Write']);
const searchTools = new Set(['Glob', 'Grep']);
const kind = (name: string): 'read' | 'edit' | 'other' => fileTools.has(name)
  ? (name === 'Read' ? 'read' : 'edit')
  : searchTools.has(name) ? 'read' : 'other';

function permissionToolCall(name: string, input: Record<string, unknown>, cwd: string, toolCallId: string) {
  const base = { toolCallId, kind: kind(name), title: 'Workspace tool', status: 'pending' as const };
  if (fileTools.has(name)) {
    const filePath = typeof input.file_path === 'string' && input.file_path.trim() ? input.file_path : undefined;
    return filePath
      ? { ...base, rawInput: { file_path: filePath }, locations: [{ path: filePath }] }
      : { ...base, rawInput: {} };
  }
  if (searchTools.has(name)) {
    const path = typeof input.path === 'string' && input.path.trim() ? input.path : cwd;
    return { ...base, rawInput: { path }, locations: [{ path }] };
  }
  return { ...base, rawInput: {} };
}

// The SDK ships getSettings() but omits it from its public types, which only report effort after a prompt.
// Part of the proposed exception in docs/adding-adapters.md. A missing or changed reply fails closed.
async function appliedEffort(sdk: object): Promise<unknown> {
  const { applied } = await (sdk as { getSettings(): Promise<{ applied?: { effort?: unknown } }> }).getSettings();
  return applied?.effort;
}

function worker(binary: string, cwd: string, env: NodeJS.ProcessEnv, signal: AbortSignal, request?: {
  id: string; resume: boolean; model?: string; effort?: EffortLevel; drift: () => void; reapTools: (pid: number) => boolean;
  review: (params: RequestPermissionRequest, signal: AbortSignal) => Promise<RequestPermissionResponse>;
}) {
  signal.throwIfAborted();
  if (!isAbsolute(binary) || !env.PATH) throw new Error('Missing verified launcher.');
  let submit!: (message?: SDKUserMessage) => void;
  let finish!: () => void;
  const input = new Promise<SDKUserMessage | undefined>(resolve => { submit = resolve; });
  const done = new Promise<void>(resolve => { finish = resolve; });
  const controller = new AbortController();
  let child: ChildProcessWithoutNullStreams | undefined;
  let active = false;
  let malformed = false;
  let reaped = true;
  let effortVerified = false;
  const denied = new Map<string, string>();
  const reviewed = new Set<string>();
  const abort = () => controller.abort();
  async function* messages() {
    const message = await input;
    if (message && !controller.signal.aborted) yield message;
    await done;
  }
  const sdk = query({ prompt: messages(), options: {
    cwd, pathToClaudeCodeExecutable: binary, abortController: controller,
    env: { ...env, PWD: cwd, DISABLE_AUTOUPDATER: '1' },
    ...(request ? request.resume ? { resume: request.id } : { sessionId: request.id } : { persistSession: false }),
    model: request?.model, effort: request?.effort, permissionMode: 'acceptEdits', tools: request ? [...allowed] : [],
    settingSources: [], strictMcpConfig: true, mcpServers: {}, includePartialMessages: true,
    promptSuggestions: false, systemPrompt: { type: 'preset', preset: 'claude_code' },
    extraArgs: { restricted: null, 'safe-mode': null, 'no-chrome': null, 'disable-slash-commands': null },
    canUseTool: async (name, input, context) => {
      if (!active || signal.aborted || !request) {
        denied.set(context.toolUseID, name);
        return { behavior: 'deny', message: 'Action denied.' };
      }
      const combined = AbortSignal.any([signal, context.signal]);
      reviewed.add(context.toolUseID);
      try {
        const reply = await request.review({
          sessionId: request.id,
          toolCall: permissionToolCall(name, input, cwd, context.toolUseID),
          options: [
            { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'reject-once', name: 'Reject once', kind: 'reject_once' },
          ],
        }, combined);
        if (!combined.aborted && !signal.aborted &&
            reply?.outcome?.outcome === 'selected' && reply.outcome.optionId === 'allow-once') {
          return { behavior: 'allow', updatedInput: input, toolUseID: context.toolUseID };
        }
      } catch {
        // Any transport, cancellation or policy error fails closed.
      }
      denied.set(context.toolUseID, name);
      return { behavior: 'deny', message: 'Action denied.' };
    },
    hooks: {
      PreToolUse: [{ onFailure: 'block', hooks: [async (event, id) => {
        if (event.hook_event_name === 'PreToolUse' && active && !signal.aborted &&
            event.session_id === request?.id && event.cwd === cwd && allowed.includes(event.tool_name)) {
          if (request?.effort && event.effort?.level !== request.effort) {
            setImmediate(request.drift);
            return { decision: 'block', reason: 'Effort mismatch.' };
          }
          const target = (event.tool_input as { file_path?: unknown } | undefined)?.file_path;
          if (kind(event.tool_name) === 'edit' && typeof target === 'string' && isClaudeSettingsPath(cwd, target)) {
            denied.set(id ?? event.tool_use_id, event.tool_name);
            return { decision: 'block', reason: 'Claude settings are protected.' };
          }
          return {};
        }
        if (id) denied.set(id, 'other');
        return { decision: 'block', reason: 'Outside the verified turn.' };
      }] }],
      ...(request?.effort ? {
        Stop: [{ hooks: [async event => {
          if (event.hook_event_name === 'Stop' && active && !signal.aborted &&
              event.session_id === request.id && event.cwd === cwd) {
            if (event.effort?.level === request.effort) effortVerified = true;
            else request.drift();
          }
          return {};
        }] }],
      } : {}),
    },
    spawnClaudeCodeProcess(options) {
      signal.throwIfAborted();
      if (child || options.command !== binary || options.cwd !== cwd || options.env.PATH !== env.PATH) {
        throw new Error('Unexpected SDK launch.');
      }
      child = spawn(binary, options.args, { cwd, env: options.env, detached: !!request });
      child.stderr.resume();
      // The SDK skips invalid stdout lines. Do not accept a later success after a lost event.
      createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', line => {
        if (!line.trim()) return;
        try {
          if (typeof JSON.parse(line)?.type === 'string') return;
        } catch {}
        malformed = true;
        abort();
      });
      child.once('exit', () => {
        if (request && child?.pid) reaped = request.reapTools(child.pid);
      });
      return child;
    },
  } });
  signal.addEventListener('abort', abort, { once: true });
  return {
    sdk, denied, reviewed,
    effortVerified: () => effortVerified,
    verify() {
      signal.throwIfAborted();
      if (malformed) throw new Error('Malformed SDK frame.');
    },
    send(message: SDKUserMessage) {
      signal.throwIfAborted();
      active = true;
      submit(message);
    },
    async close() {
      active = false;
      signal.removeEventListener('abort', abort);
      submit();
      finish();
      const proc = child;
      if (!proc || proc.exitCode !== null || proc.signalCode !== null) {
        sdk.close();
        return reaped && !malformed ? proc?.exitCode : null;
      }
      const ended = new Promise<void>(resolve => proc.once('close', () => resolve()));
      // Fixed, not killGraceMs: a shorter adapter grace could kill a healthy exit and fail a finished turn.
      const timer = setTimeout(() => {
        if (proc.pid && proc.exitCode === null && !proc.signalCode) {
          proc.kill('SIGKILL');
        }
      }, 2000);
      try { await ended; } finally { clearTimeout(timer); sdk.close(); }
      return reaped && !malformed ? proc.exitCode : null;
    },
  };
}

export async function listClaudeModels(binary: string, env: NodeJS.ProcessEnv, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(10_000);
  const w = worker(binary, '/', env, signal ? AbortSignal.any([timeout, signal]) : timeout);
  let models: HarnessModelInfo[];
  try {
    const rows = catalog(await w.sdk.supportedModels());
    w.verify();
    models = [...rows.values()].map(row => row.info);
  } catch {
    throw new Error('Unable to verify the Claude SDK catalog.');
  } finally {
    await w.close();
  }
  signal?.throwIfAborted();
  return models;
}

async function stream(w: ReturnType<typeof worker>, client: AgentContext, sessionId: string, cwd: string,
  model: string, effort: EffortLevel | undefined, promptId: string, drift: () => void): Promise<PromptResponse> {
  const update = (update: SessionUpdate) => client.notify('session/update', { sessionId, update });
  const tools = new Map<string, string>();
  let initialized = false;
  const snapshots = new Set<string>();
  const messages = new Map<string, { texts: string[]; next: number }>();
  const blocks = new Map<number, number>();
  let current: string | undefined;
  const emit = (text: string) => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
  const mismatch = (): never => { drift(); throw new Error('Claude session changed.'); };
  for await (const msg of w.sdk) {
    w.verify();
    if (msg.session_id !== sessionId) mismatch();
    if ('parent_tool_use_id' in msg && msg.parent_tool_use_id != null) continue;
    if ('isReplay' in msg && msg.isReplay) continue;
    if (msg.type === 'system' && msg.subtype === 'init') {
      if (initialized || msg.cwd !== cwd || msg.model !== model || msg.permissionMode !== 'acceptEdits' ||
          (effort && msg.effort !== undefined && msg.effort !== effort)) mismatch();
      initialized = true;
      continue;
    }
    if (msg.type === 'system') {
      if (msg.subtype === 'status' && msg.permissionMode !== undefined && msg.permissionMode !== 'acceptEdits') mismatch();
      continue;
    }
    const type = (msg as { type: string }).type;
    if (type === 'command_lifecycle' || type === 'rate_limit_event') continue;
    if (!initialized) mismatch();
    if (msg.type === 'stream_event') {
      const e = msg.event;
      if (e.type === 'message_start') {
        blocks.clear();
        current = undefined;
        if (e.message.model === '<synthetic>') continue;
        if (e.message.model !== model || !e.message.id || messages.has(e.message.id)) mismatch();
        current = e.message.id;
        messages.set(current, { texts: [], next: 0 });
      } else if (e.type === 'message_stop') {
        current = undefined;
      } else if (current && e.type === 'content_block_start' && e.content_block.type === 'text') {
        const { texts } = messages.get(current)!;
        blocks.set(e.index, texts.length);
        texts.push(e.content_block.text);
        if (e.content_block.text) await emit(e.content_block.text);
      } else if (current && e.type === 'content_block_delta' && e.delta.type === 'text_delta') {
        const index = blocks.get(e.index);
        if (index === undefined) throw new Error('Missing Claude text block.');
        messages.get(current)!.texts[index] += e.delta.text;
        await emit(e.delta.text);
      }
    } else if (msg.type === 'assistant') {
      if (msg.error) throw new Error('Claude assistant error.');
      if (msg.message.model === '<synthetic>' || ('isSynthetic' in msg && msg.isSynthetic)) continue;
      if (msg.message.model !== model) mismatch();
      if (msg.uuid) {
        if (snapshots.has(msg.uuid)) continue;
        snapshots.add(msg.uuid);
      }
      const state = messages.get(msg.message.id);
      for (const block of msg.message.content) {
        if (block.type === 'text') {
          // Snapshots count text blocks only, while stream indexes also count thinking and tools.
          const prefix = state?.texts[state.next++] ?? '';
          if (!block.text.startsWith(prefix)) throw new Error('Conflicting Claude text.');
          if (block.text.length > prefix.length) await emit(block.text.slice(prefix.length));
        } else if (block.type === 'tool_use' && !tools.has(block.id)) {
          tools.set(block.id, block.name);
          await update({ sessionUpdate: 'tool_call', toolCallId: block.id, kind: kind(block.name), title: 'Workspace tool', status: 'pending' });
        }
      }
    } else if (msg.type === 'user' && Array.isArray(msg.message.content)) {
      for (const b of msg.message.content) {
        if (b.type !== 'tool_result') continue;
        await update({ sessionUpdate: 'tool_call_update', toolCallId: b.tool_use_id,
          kind: kind(tools.get(b.tool_use_id) ?? ''), status: b.is_error ? 'failed' : 'completed' });
      }
    } else if (msg.type === 'result') {
      if ((msg.user_message_uuid !== undefined && msg.user_message_uuid !== promptId) ||
          (msg.user_message_uuids !== undefined && !msg.user_message_uuids.includes(promptId))) mismatch();
      for (const denial of msg.permission_denials) w.denied.set(denial.tool_use_id, denial.tool_name);
      for (const [toolCallId, name] of w.denied) {
        if (w.reviewed.has(toolCallId)) continue;
        await update({ sessionUpdate: 'tool_call_update', toolCallId, kind: kind(name), status: 'failed',
          _meta: { 'factory/denied': true } });
      }
      const refused = msg.stop_reason === 'refusal';
      // A failed turn may never reach the Stop hook. Report the failure, not drift or an earlier local denial.
      if (!refused && (msg.subtype !== 'success' || msg.is_error !== false)) throw new Error('Claude turn failed.');
      if (effort && !w.effortVerified()) mismatch();
      if (refused) return { stopReason: 'refusal' };
      const u = msg.usage;
      const inputTokens = u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
      return { stopReason: 'end_turn', usage: { inputTokens, outputTokens: u.output_tokens,
        totalTokens: inputTokens + u.output_tokens, cachedReadTokens: u.cache_read_input_tokens ?? 0 } };
    }
  }
  throw new Error('Missing Claude result.');
}

export function connectClaude(app: ClientApp, binary: string, cwd: string, env: NodeJS.ProcessEnv,
  signal: AbortSignal, resume: string | undefined, requested: string | undefined, requestedEffort: string | undefined,
  drift: () => void, reapTools: (pid: number) => boolean,
  acp: { AgentApp: typeof AgentAppType; invalidParams: (message: string) => Error }) {
  if (requestedEffort !== undefined && !isClaudeEffort(requestedEffort)) {
    throw new Error('Unsupported Claude effort.');
  }
  const effort = requestedEffort;
  const id = resume ?? randomUUID();
  let activeClient: AgentContext | undefined;
  const review = async (params: RequestPermissionRequest, reviewSignal: AbortSignal): Promise<RequestPermissionResponse> => {
    if (!activeClient || reviewSignal.aborted) return { outcome: { outcome: 'cancelled' } };
    return activeClient.request('session/request_permission', params, {
      cancellationSignal: reviewSignal,
      stopWaitingOnCancel: true,
    });
  };
  const w = worker(binary, cwd, env, signal, { id, resume: !!resume, model: requested, effort, drift, reapTools, review });
  let model: string | undefined;
  let sent = false;
  async function open(dir: string, previous?: string) {
    if (dir !== cwd || previous !== resume || model) throw new Error('Wrong SDK session.');
    const init = await w.sdk.initializationResult();
    if (init.hooks_applied !== true || init.hook_on_failure_supported !== true || init.resumes_deferred_tool) {
      throw new Error('Unverified SDK controls.');
    }
    const rows = catalog(init.models);
    const mode = await w.sdk.setPermissionMode('acceptEdits');
    if (mode?.mode !== 'acceptEdits') throw new Error('Unverified SDK permission mode.');
    model = (await w.sdk.getContextUsage({ detail: 'summary' })).model;
    // Confirm what the CLI will send, not what was requested. The hooks only detect later drift.
    if (effort && await appliedEffort(w.sdk) !== effort) throw acp.invalidParams('Unverified Claude effort.');
    w.verify();
    return { configOptions: confirmedModel(rows, model, requested, effort, acp.invalidParams) };
  }
  const agent = new acp.AgentApp()
    .onRequest('initialize', () => ({ protocolVersion: 1, agentCapabilities: { sessionCapabilities: { resume: {}, close: {} } } }))
    .onRequest('session/new', async ({ params }) => ({ sessionId: id, ...await open(params.cwd) }))
    .onRequest('session/resume', ({ params }) => open(params.cwd, params.sessionId))
    .onRequest('session/prompt', async ({ params, client }) => {
      const block = params.prompt[0];
      if (sent || !model || params.sessionId !== id || params.prompt.length !== 1 || block?.type !== 'text') {
        throw new Error('Invalid Claude prompt.');
      }
      sent = true;
      w.verify();
      activeClient = client;
      const promptId = randomUUID();
      w.send({ type: 'user', uuid: promptId, session_id: id, message: { role: 'user', content: block.text }, parent_tool_use_id: null });
      try {
        return await stream(w, client, id, cwd, model, effort, promptId, drift);
      } finally {
        activeClient = undefined;
      }
    })
    .onNotification('session/cancel', ({ params }) => {
      if (params.sessionId === id) void w.sdk.interrupt().catch(() => {});
    })
    .onRequest('session/close', ({ params }) => {
      if (params.sessionId !== id) throw new Error('Invalid Claude session.');
      return {};
    });
  return { connection: app.connect(agent), shutdown: w.close };
}
