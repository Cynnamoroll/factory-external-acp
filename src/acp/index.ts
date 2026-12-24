import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { Socket } from 'node:net';
import { resolve } from 'node:path';
import { Readable, Writable } from 'node:stream';
import {
  AgentApp, ClientApp, ndJsonStream, RequestError, type ClientContext, type SessionConfigOption,
  type NewSessionRequest, type ResumeSessionRequest,
} from '@agentclientprotocol/sdk/unstable';
import type { HarnessAdapter, HarnessEvent, HarnessRunOptions, HarnessRunResult } from '../adapters/types.js';
import { codexEnv, connectCodex } from '../codex/index.js';
import type { PermissionDenialDetail, PermissionDenialReason } from './diagnostics.js';
import { TurnEvents } from './events.js';
import { checkPreviewFields } from './antigravity-input.js';
import { decidePermission, inspectFileContent } from './permissions.js';
import { configure, launchArgs, matchesSettings, TurnError } from './settings.js';

export { isEligiblePermission } from './permissions.js';

function workerEnv(provider: string, { cwd, extraEnv }: HarnessRunOptions): NodeJS.ProcessEnv {
  if (provider === 'codex') return codexEnv(cwd, extraEnv);
  if (provider === 'antigravity') return { ...process.env, ...extraEnv, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' };
  // Use the user's launcher and guarded PATH without inheriting API-key overrides.
  const env: NodeJS.ProcessEnv = { PWD: cwd };
  for (const key of ['HOME', 'PATH', 'USER', 'SHELL', 'LANG', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS']) {
    env[key] = extraEnv && Object.hasOwn(extraEnv, key) ? extraEnv[key] : process.env[key];
  }
  return env;
}

function reapTools(pid: number): boolean {
  // Tools can hold stdio open after the group leader exits. Never target a
  // new process group if the kernel has already reassigned the leader PID.
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') return false;
  }
  try {
    return process.kill(-pid, 'SIGKILL');
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

async function shutdown(child: ChildProcessWithoutNullStreams, closed: Promise<void>, grace: number) {
  let sent: NodeJS.Signals | undefined;
  const kill = (signal: NodeJS.Signals) => {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
    try {
      const delivered = process.platform === 'win32' ? child.kill(signal) : process.kill(-child.pid, signal);
      if (delivered) sent = signal;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
  };
  child.stdin.end();
  const terminate = setTimeout(() => kill('SIGTERM'), grace);
  const force = setTimeout(() => kill('SIGKILL'), grace * 2);
  try {
    await closed;
    return sent;
  } finally {
    clearTimeout(terminate);
    clearTimeout(force);
  }
}

async function session(
  agent: ClientContext,
  options: HarnessRunOptions,
  events: TurnEvents,
  signal: AbortSignal,
) {
  const init = await agent.request('initialize', { protocolVersion: 1, clientCapabilities: {} });
  if (init.protocolVersion !== 1) {
    events.result.adapterIssue = 'protocol_version';
    throw new TurnError('The harness did not negotiate ACP v1.');
  }
  if (events.result.provider === 'grok' && init.authMethods?.length) {
    if (!init.authMethods.some(method => method.id === 'cached_token')) throw RequestError.authRequired();
    signal.throwIfAborted();
    await agent.request('authenticate', { methodId: 'cached_token', _meta: { headless: true } });
  }
  const caps = init.agentCapabilities;
  const params: NewSessionRequest = { cwd: options.cwd, mcpServers: [] };
  if (events.result.provider === 'codex' && options.model !== undefined) {
    if (!caps?.sessionCapabilities?.options) throw new TurnError('Codex did not advertise initial session settings.');
    params.configOptions = [{ configId: 'model', value: options.model }];
    if (options.effort !== undefined) params.configOptions.push({ configId: 'thought_level', value: options.effort });
  }
  let sessionId = options.conversationId;
  let config: SessionConfigOption[];
  signal.throwIfAborted();
  if (sessionId === undefined) {
    const created = await agent.request('session/new', params);
    sessionId = created.sessionId;
    config = created.configOptions ?? [];
  } else {
    const resume: ResumeSessionRequest = { ...params, sessionId };
    let restored;
    if (caps?.sessionCapabilities?.resume) {
      try {
        restored = await agent.request('session/resume', resume);
      } catch (err) {
        if (err instanceof RequestError && err.code === -32601 && caps?.loadSession) {
          signal.throwIfAborted();
          restored = await agent.request('session/load', { ...params, sessionId });
        } else {
          throw err;
        }
      }
    } else if (caps?.loadSession) {
      restored = await agent.request('session/load', { ...params, sessionId });
    }
    if (!restored || ('sessionId' in restored && restored.sessionId !== sessionId)) {
      throw new TurnError('Cannot restore this ACP session. Start a new conversation explicitly.');
    }
    config = restored.configOptions ?? [];
  }
  if (!sessionId?.trim()) {
    events.result.adapterIssue = 'session_missing';
    throw new TurnError('The ACP server returned no session ID.');
  }
  events.result.conversationId = sessionId;
  return { sessionId, config, canClose: !!caps?.sessionCapabilities?.close };
}

async function execute(
  adapter: HarnessAdapter,
  options: HarnessRunOptions,
  events: TurnEvents,
  signal: AbortSignal,
  grace: number,
  onDrift: () => void,
) {
  const args = launchArgs(adapter, options);
  const result = events.result;
  const disclosure = adapter.id === 'codex'
    ? 'Codex workspace edits and commands, including builds and tests, may run without prompting. All permission requests are denied. No escalation approvals are available.'
    : adapter.id === 'claude'
      ? 'Claude Agent SDK: workspace reads, searches, and edits may run without prompting; other eligible requests are sent via ACP for review. No shell or bypass.'
      : `${adapter.displayName} rules may allow or deny actions without prompting. Only requests sent via ACP can be reviewed.`;
  result.warnings.push(disclosure);
  events.emit({ type: 'status', state: 'starting', message: disclosure });
  const decisions = new AbortController();
  const seen = new Set<string>();
  let live = false;
  let configured = false;
  const app = new ClientApp()
    .onNotification('session/update', ({ params }) => {
      // session/load replays history before responding. Only the prompt owns live output.
      if (!configured || signal.aborted || params.sessionId !== result.conversationId) return;
      if (params.update.sessionUpdate === 'config_option_update' &&
          !matchesSettings(params.update.configOptions, { model: result.model, effort: result.effort, mode: options.mode })) {
        onDrift();
        return;
      }
      if (live) events.update(params.update);
    })
    .onRequest('session/request_permission', async ({ params }) => {
      if (!live || params.sessionId !== result.conversationId || signal.aborted) {
        return { outcome: { outcome: 'cancelled' } };
      }
      if (adapter.id === 'codex') {
        events.deny(params.toolCall.toolCallId, params.toolCall.kind, undefined, 'no_escalation');
        return { outcome: { outcome: 'cancelled' } };
      }
      let blockedLabel: string | undefined;
      let reason: PermissionDenialReason | undefined;
      let detail: PermissionDenialDetail | undefined;
      const reply = await decidePermission(params, options, decisions.signal, seen, label => {
        blockedLabel = label;
      }, adapter.id, (code, check, denialDetail) => {
        reason ??= code;
        detail ??= denialDetail;
        if (check) result.fileContent = inspectFileContent(params.toolCall, options.cwd, check);
      });
      const selected = reply.outcome;
      if (live && !signal.aborted && (selected.outcome !== 'selected' ||
          !params.options.some(x => x.kind === 'allow_once' && x.optionId === selected.optionId))) {
        events.deny(params.toolCall.toolCallId, params.toolCall.kind, blockedLabel, reason, detail);
      }
      return reply;
    });
  signal.throwIfAborted();
  const env = workerEnv(adapter.id, options);
  if (adapter.id === 'claude') {
    if (!env.PATH) throw new TurnError('Claude requires the guarded worker PATH.');
    const { connectClaude } = await import('../claude/index.js');
    signal.throwIfAborted();
    const sdk = connectClaude(app, adapter.binary, options.cwd, env.PATH, signal,
      options.conversationId, options.model, options.effort, onDrift, reapTools,
      { AgentApp, invalidParams: message => RequestError.invalidParams(undefined, message) });
    try {
      await drive(sdk.connection);
    } finally {
      sdk.connection.close();
      result.exitCode = await sdk.shutdown() ?? null;
    }
    if (result.exitCode !== 0 && result.status === 'success') throw new TurnError('Claude SDK worker exited abnormally.');
    return;
  }
  if (adapter.id === 'codex' && !env.PATH) throw new TurnError('Codex requires the guarded worker PATH.');
  const child = spawn(adapter.binary, args, {
    cwd: options.cwd, env, detached: process.platform !== 'win32',
  });
  const pid = child.pid;
  let closing = 0;
  let stdoutClosed = -1;
  let stdinFinished = -1;
  let exited = -1;
  child.stdout.once('close', () => { if (closing) stdoutClosed = Date.now() - closing; });
  child.stdin.once('finish', () => { if (closing) stdinFinished = Date.now() - closing; });
  child.once('exit', () => { if (closing) exited = Date.now() - closing; });
  let toolsReaped = true;
  if (pid && process.platform !== 'win32') child.once('exit', () => { toolsReaped = reapTools(pid); });
  const closed = new Promise<void>(done => child.once('close', (code, childSignal) => {
    result.exitCode = code;
    result.signal = childSignal;
    done();
  }));
  child.stderr.resume();
  let spawnError: Error | undefined;
  child.once('error', error => { spawnError = error; });
  const nativeStream = () => {
    const stream = ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout));
    return adapter.id === 'antigravity' ? checkPreviewFields(stream) : stream;
  };
  const connection = adapter.id === 'codex'
    ? connectCodex(app, child, options.cwd, env.PATH!, onDrift)
    : app.connect(nativeStream());
  let cleanupSignal: NodeJS.Signals | undefined;
  let closeAcknowledged = false;
  try {
    closeAcknowledged = await drive(connection);
  } catch (error) {
    if (spawnError) throw new TurnError(`Could not launch the ${adapter.displayName} ACP worker.`);
    throw error;
  } finally {
    closing = Date.now();
    const output = child.stdout instanceof Socket ? child.stdout : undefined;
    const before = output?.bytesRead ?? 0;
    try {
      cleanupSignal = await shutdown(child, closed, grace);
    } finally {
      connection.close();
    }
    if (process.env.FBE_ACP_DIAGNOSTICS === '1' || (result.status === 'success' && result.exitCode !== 0)) {
      const drained = output ? output.bytesRead - before : -1;
      result.warnings.push(`ACP exit=${result.exitCode} signal=${result.signal ?? 'none'} sent=${cleanupSignal ?? 'none'} ack=${closeAcknowledged} stdinMs=${stdinFinished} stdoutMs=${stdoutClosed} exitMs=${exited} drained=${drained}`);
    }
    if (!toolsReaped) result.warnings.push('Could not confirm ACP tool process cleanup.');
  }
  if (!toolsReaped && result.status === 'success') throw new TurnError('ACP tool cleanup failed. Review partial work.');
  if (result.exitCode !== 0 && result.status === 'success') {
    if (!closeAcknowledged || result.exitCode !== null || !cleanupSignal || result.signal !== cleanupSignal) {
      throw new TurnError('The ACP worker exited abnormally. Review partial work.');
    }
    result.warnings.push(`The ACP session closed successfully, but the worker required ${cleanupSignal} during cleanup.`);
  }

  async function drive(connection: ReturnType<ClientApp['connect']>) {
    const { agent } = connection;
    let closeAcknowledged = false;
    let stopTimer: NodeJS.Timeout | undefined;
    const stop = () => {
      decisions.abort();
      if (live && result.conversationId) {
        void agent.notify('session/cancel', { sessionId: result.conversationId }).catch(() => {});
        stopTimer = setTimeout(() => connection.close(), grace);
      } else {
        connection.close();
      }
    };
    signal.addEventListener('abort', stop, { once: true });
    try {
      const { sessionId, config, canClose } = await session(agent, options, events, signal);
      try {
        try {
          Object.assign(result, await configure(adapter.id, agent, sessionId, config, options, signal));
          configured = true;
          // Watch for drift while the runner commits the verified selection.
          // Output and permission requests still belong to no live prompt.
          signal.throwIfAborted();
          if (options.beforePrompt) {
            try {
              await options.beforePrompt({
                provider: adapter.id, conversationId: sessionId, model: result.model, effort: result.effort,
              });
            } catch {
              delete result.model;
              delete result.effort;
              throw new TurnError('Could not verify and save the ACP configuration. No prompt sent.');
            }
          }
        } finally {
          // Preserve the conversation binding even when a setting is rejected.
          events.emit({
            type: 'init', conversationId: sessionId, cwd: options.cwd,
            model: signal.aborted ? undefined : result.model, effort: signal.aborted ? undefined : result.effort,
          });
        }
        signal.throwIfAborted();
        live = true;
        const reply = await agent.request('session/prompt', {
          sessionId, prompt: [{ type: 'text', text: options.prompt }],
        });
        events.complete(reply);
      } finally {
        live = false;
        configured = false;
        decisions.abort();
        if (canClose && !signal.aborted) {
          try {
            await agent.request('session/close', { sessionId }, {
              cancellationSignal: AbortSignal.timeout(grace), stopWaitingOnCancel: true,
            });
            closeAcknowledged = true;
          } catch {
            result.warnings.push('Could not confirm session close. The worker was stopped.');
          }
        }
      }
      return closeAcknowledged;
    } finally {
      signal.removeEventListener('abort', stop);
      clearTimeout(stopTimer);
    }
  }
}

export async function runAcpTurn(
  adapter: HarnessAdapter & { defaultTimeoutSeconds?: number; killGraceMs?: number },
  options: HarnessRunOptions,
  onEvent?: (event: HarnessEvent) => void,
): Promise<HarnessRunResult> {
  const start = Date.now();
  const events = new TurnEvents(adapter.id, onEvent);
  const result = events.result;
  const timeout = options.timeoutSeconds ?? adapter.defaultTimeoutSeconds ?? 600;
  const grace = adapter.killGraceMs ?? 1500;
  const deadline = new AbortController();
  const drift = new AbortController();
  const signal = options.signal ? AbortSignal.any([deadline.signal, options.signal]) : deadline.signal;
  let timer: NodeJS.Timeout | undefined;
  try {
    if (!Number.isFinite(timeout) || timeout <= 0 || timeout > 2_147_483) {
      throw new TurnError('Invalid ACP timeoutSeconds.');
    }
    timer = setTimeout(() => deadline.abort(), timeout * 1000);
    await execute(adapter, { ...options, cwd: resolve(options.cwd) }, events,
      AbortSignal.any([signal, drift.signal]), grace, () => drift.abort());
  } catch (error) {
    result.status = 'error';
    if (error instanceof RequestError && error.code === -32000) {
      result.status = 'auth_required';
      result.authRequired = true;
      result.error = `${adapter.displayName} requires an existing authorized CLI session.`;
    } else if (error instanceof RequestError && error.code === -32602) {
      result.error = `${adapter.displayName} rejected the ACP request parameters. Review settings and partial work.`;
    } else if (error instanceof RequestError && error.code === -32601) {
      result.error = `${adapter.displayName} does not support the required ACP method.`;
    } else if (error instanceof TurnError) {
      result.error = error.message;
    } else if (options.conversationId && !result.conversationId) {
      result.error = 'Could not resume this ACP conversation. Retry or explicitly start a new one.';
    } else {
      result.error = `${adapter.displayName} ACP request failed or the worker disconnected. Review partial work.`;
    }
  } finally {
    clearTimeout(timer);
  }
  if (drift.signal.aborted) {
    delete result.model;
    delete result.effort;
    result.status = 'error';
    result.error = 'The ACP session settings changed. The turn was stopped. Review partial work.';
  } else if (signal.aborted) {
    result.status = options.signal?.aborted ? 'cancelled' : 'timeout';
    result.error = result.status === 'cancelled' ? 'Turn stopped.' : 'ACP turn timed out.';
  }
  return events.finish(start);
}
