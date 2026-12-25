import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { constants, existsSync } from 'node:fs';
import { access, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { ClientApp, ndJsonStream, RequestError, type NewSessionRequest } from '@agentclientprotocol/sdk/unstable';
import { test } from 'e2e';
import { configure, launchArgs, matchesSettings } from '../src/acp/settings.js';
import { grokPath } from '../src/adapters/grok-path.js';
import { createDefaultRegistry, type SUPPORTED_VERSIONS } from '../src/adapters/registry.js';
import type { HarnessAdapter, HarnessRunOptions } from '../src/adapters/types.js';
import { listProviderModels } from '../src/discovery/index.js';
import { capturePostRunGitAudit, capturePreRunGitSnapshot } from '../src/git-guard/audit.js';
import { withGitGuard } from '../src/git-guard/shim.js';
import { assertCodexLifecycle } from './codex-pilot-lifecycle.js';

type Provider = keyof typeof SUPPORTED_VERSIONS;
type Settings = { model: string; effort?: string };
type Confirmed = { sessionId: string; settings: Settings; response: string };
const registry = createDefaultRegistry();
const pairs: Record<Provider, [Settings, Settings]> = {
  antigravity: [{ model: 'gemini-4-neon', effort: 'high' }, { model: 'gemini-4-carbon', effort: 'low' }],
  grok: [{ model: 'grok-4.7' }, { model: 'grok-4.6' }],
  codex: [{ model: 'gpt-6.3-astra', effort: 'medium' }, { model: 'gpt-6-astra', effort: 'low' }],
  claude: [{ model: 'sonnet' }, { model: 'opus' }],
};

class PilotFailure extends Error {}
function requireCheck(value: unknown, reason: string): asserts value {
  if (!value) throw new PilotFailure(reason);
}

function matches(actual: Pick<HarnessRunOptions, 'model' | 'effort'>, expected: Settings) {
  return actual.model === expected.model && actual.effort === expected.effort;
}

// The normal turn result exposes confirmed values, not the native controls as
// first restored. Observe them here before applying the production configurator.
async function nativeTurn(
  adapter: HarnessAdapter, binary: string, options: HarnessRunOptions & Settings, path: string,
): Promise<Confirmed> {
  const { cwd, conversationId } = options;
  const { HOME, USER, SHELL, LANG, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS } = process.env;
  const child = spawn(binary, launchArgs(adapter, options), {
    cwd, detached: true,
    env: { HOME, USER, SHELL, LANG, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS, PATH: path, PWD: cwd,
      ...(adapter.id === 'antigravity' && { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' }) },
  });
  child.stderr.resume();
  child.on('error', () => {});
  const closed = new Promise<void>(done => child.once('close', () => done()));
  let reaped = true;
  function stop(signal: NodeJS.Signals) {
    if (!child.pid) return;
    if (child.exitCode !== null || child.signalCode !== null) {
      try {
        process.kill(child.pid, 0);
        return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') return;
      }
    }
    try {
      process.kill(-child.pid, signal);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') reaped = false;
    }
  }
  child.once('exit', () => stop('SIGKILL'));
  const controller = new AbortController();
  const timeout = setTimeout(() => stop('SIGKILL'), 60_000);
  let sessionId = conversationId;
  let phase = 'initialize';
  let response = '';
  let unexpected = false;
  let acknowledged = false;
  const app = new ClientApp()
    .onRequest('session/request_permission', async ({ params }) => {
      unexpected = true;
      const reject = params.options.find(option => option.kind === 'reject_once');
      return reject
        ? { outcome: { outcome: 'selected', optionId: reject.optionId } }
        : { outcome: { outcome: 'cancelled' } };
    })
    .onNotification('session/update', ({ params }) => {
      const update = params.update;
      if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') unexpected = true;
      if (phase !== 'prompt') return;
      if (params.sessionId !== sessionId ||
          (update.sessionUpdate === 'config_option_update' && !matchesSettings(update.configOptions, options))) {
        unexpected = true;
      }
      if (unexpected) controller.abort();
      if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text') response += update.content.text;
    });
  const connection = app.connect(ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)));
  const { agent } = connection;
  try {
    const init = await agent.request('initialize', { protocolVersion: 1, clientCapabilities: {} });
    const caps = init.agentCapabilities?.sessionCapabilities;
    requireCheck(init.protocolVersion === 1 && caps?.resume && caps.close, 'Missing ACP resume or close capability');
    if (adapter.id === 'grok' && init.authMethods?.length) {
      phase = 'existing authorization';
      requireCheck(init.authMethods.some(m => m.id === 'cached_token'), 'No supported existing authorization');
      await agent.request('authenticate', { methodId: 'cached_token', _meta: { headless: true } });
    }
    phase = conversationId ? 'resume' : 'new';
    const request: NewSessionRequest = { cwd, mcpServers: [] };
    const session = conversationId
      ? await agent.request('session/resume', { ...request, sessionId: conversationId })
      : await agent.request('session/new', request);
    const restored = 'sessionId' in session ? session.sessionId : conversationId;
    requireCheck(typeof restored === 'string' && restored.trim() && (!conversationId || restored === conversationId),
      'Unverified ACP session identity');
    sessionId = restored;
    try {
      phase = 'selection';
      const config = session.configOptions ?? [];
      const restoredModel = matchesSettings(config, { model: options.model });
      const restoredEffort = options.effort && matchesSettings(config, { effort: options.effort });
      const settings = await configure(adapter.id, agent, sessionId, config, options, controller.signal);
      requireCheck(matches(settings, options) && settings.model && !unexpected, 'Unverified pre-prompt settings or action');
      console.log('confirmed before prompt', {
        model: restoredModel ? 'already selected' : 'applied',
        effort: options.effort ? (restoredEffort ? 'already selected' : 'applied') : 'not requested',
      });
      phase = 'prompt';
      const result = await agent.request('session/prompt', {
        sessionId, prompt: [{ type: 'text', text: options.prompt }],
      }, { cancellationSignal: controller.signal, stopWaitingOnCancel: true });
      requireCheck(result.stopReason === 'end_turn' && !unexpected, 'Unexpected tool, permission, drift or nonterminal turn');
      return { sessionId, settings: { model: settings.model, effort: settings.effort }, response };
    } finally {
      await agent.request('session/close', { sessionId }, {
        cancellationSignal: AbortSignal.timeout(3000), stopWaitingOnCancel: true,
      }).catch(() => { throw new PilotFailure('Native close was not acknowledged'); });
      acknowledged = true;
    }
  } catch (error) {
    if (error instanceof PilotFailure) throw error;
    throw new PilotFailure(`Native ${phase} failed${error instanceof RequestError ? ` (${error.code})` : ''}`);
  } finally {
    child.stdin.end();
    const terminate = setTimeout(() => stop('SIGTERM'), 5000);
    const force = setTimeout(() => stop('SIGKILL'), 8000);
    await closed;
    clearTimeout(timeout);
    clearTimeout(terminate);
    clearTimeout(force);
    connection.close();
    const clean = child.exitCode === 0 && child.signalCode === null && reaped;
    console.log('native cleanup', { acknowledged, clean, unexpected, reaped, exit: child.exitCode, signal: child.signalCode });
    requireCheck(clean && !unexpected, 'Unclean native exit, settings drift or unexpected action');
  }
}

async function bridgeTurn(provider: 'codex' | 'claude', options: HarnessRunOptions & Settings, path: string): Promise<Confirmed> {
  const controller = new AbortController();
  let confirmed = false;
  const result = await registry.run(provider, {
    ...options, timeoutSeconds: 60, signal: controller.signal, extraEnv: { PATH: path },
  }, event => {
    if (event.type === 'init') {
      confirmed = !!event.conversationId && (!options.conversationId || event.conversationId === options.conversationId) &&
        event.cwd === options.cwd && matches(event, options);
      if (!confirmed) controller.abort();
    }
    if (event.type === 'tool_start') controller.abort();
  });
  const inactive = !result.toolCalls.length && !result.deniedActions.length;
  console.log(provider, { confirmedBeforePrompt: confirmed, cleanExit: result.exitCode === 0, inactive, status: result.status });
  requireCheck(confirmed && inactive && result.status === 'success' && result.conversationId &&
    matches(result, options) && result.model, 'Unverified bridge turn or action');
  if (provider === 'codex') assertCodexLifecycle(result, options.conversationId ? 'resume' : 'new');
  else requireCheck(result.exitCode === 0, 'Unclean SDK exit');
  return { sessionId: result.conversationId, settings: { model: result.model, effort: result.effort }, response: result.response };
}

async function guardedTurn(provider: Provider, options: HarnessRunOptions & Settings) {
  const { cwd } = options;
  const before = await capturePreRunGitSnapshot(cwd);
  requireCheck(before.isGitRepo && before.repoRoot === cwd && before.refsBefore && !before.dirtyBefore, 'Missing clean Git baseline');
  let shim: string | undefined;
  try {
    return await withGitGuard(async guard => {
      shim = guard.binDir;
      try {
        await access(guard.shimPath, constants.X_OK);
        const guarded = guard.buildEnv().PATH!;
        const path = provider === 'grok' ? grokPath(guarded, cwd) : guarded;
        const entries = path.split(delimiter);
        requireCheck(entries[0] === guard.binDir, 'Guard precedence lost');
        const adapter = registry.get(provider);
        const info = await adapter.checkAvailability({ path, cwd });
        requireCheck(info.available && info.status === 'available' && info.protocol === 'acp' && info.version?.trim() &&
          info.resolvedPath && isAbsolute(info.resolvedPath), 'Unverified CLI version or launch');
        console.log('verified launch', provider, info.version);
        if (provider === 'codex') {
          requireCheck(info.acpBridge === 'local-app-server', 'No supported Codex bridge');
          return await bridgeTurn(provider, options, path);
        }
        if (provider === 'claude') {
          requireCheck(info.acpBridge === 'local-agent-sdk', 'No supported SDK bridge');
          return await bridgeTurn(provider, options, path);
        }
        if (provider === 'grok' && process.env.HOME) {
          const dispatcher = join(process.env.HOME, '.local/state/omarchy/agent-accounts/bin');
          const user = entries.indexOf(join(process.env.HOME, '.local/bin'));
          if (entries.includes(dispatcher)) requireCheck(info.resolvedPath === join(dispatcher, 'grok') &&
            user > entries.indexOf(dispatcher) && (entries.indexOf('/usr/bin') < 0 || user < entries.indexOf('/usr/bin')),
          'Unverified Grok account launcher order');
        }
        return await nativeTurn(adapter, info.resolvedPath, options, path);
      } finally {
        const audit = await capturePostRunGitAudit(cwd, before, await guard.readBlockedAttempts(cwd));
        const empty = (await readdir(cwd)).every(name => name === '.git');
        requireCheck(empty && audit.isGitRepo && !audit.policyViolation && !audit.refsChanged && !audit.changedFiles.length &&
          !audit.blockedGitCommands.length && !audit.attributionFindings.length, 'Workspace, Git or guard audit failed');
      }
    });
  } finally {
    if (shim) requireCheck(!existsSync(shim), 'Guard directory not removed');
  }
}

for (const provider of (Object.keys(pairs) as Provider[]).filter(id => registry.has(id))) {
  test(`${registry.get(provider).agentLabel} populated ACP thread: change model, then reuse confirmed settings`,
    { timeout: 240_000 }, async () => {
      const cwd = await mkdtemp(join(tmpdir(), 'fbe-switch-'));
      try {
        execFileSync('git', ['init', '-q'], { cwd, stdio: 'ignore' });
        const { models } = await listProviderModels(registry, provider);
        const [seed, change] = pairs[provider];
        for (const { model, effort } of [seed, change]) {
          const id = provider === 'antigravity' ? `${model}-${effort}` : model;
          const rows = models.filter(m => m.provider === provider && m.id === id);
          requireCheck(rows.length === 1 && (provider !== 'codex' || (effort && rows[0]?.supportedEfforts?.includes(effort))),
            'Pilot selection unavailable or ambiguous');
        }
        const marker = randomBytes(10).toString('hex');
        let previous: Confirmed | undefined;
        for (const stage of ['seed', 'switch', 'follow-up'] as const) {
          const settings: Settings = stage === 'seed' ? seed : stage === 'switch' ? change : previous!.settings;
          const prompt = 'Use no tools, files, commands, network or subagents. ' + (stage === 'seed'
            ? `Remember the marker ${marker} in this conversation. Reply only ACK.`
            : 'Reply only with the exact marker from my first message, without punctuation.');
          requireCheck(stage === 'seed' || !prompt.includes(marker), 'Marker leaked into follow-up');
          console.log(provider, stage, settings.model, settings.effort ?? 'model only');
          const current: Confirmed = await guardedTurn(provider, {
            cwd, prompt, ...settings, conversationId: previous?.sessionId,
          });
          requireCheck(!previous || current.sessionId === previous.sessionId, 'Conversation identity changed');
          requireCheck(matches(current.settings, stage === 'seed' ? seed : change), 'Incorrect confirmed selection');
          requireCheck(stage === 'seed' ? current.response.trim().length > 0 : current.response.includes(marker),
            'Missing initial response or marker recall');
          console.log(stage, 'confirmed; identity, response, Git audit and cleanup passed');
          previous = current;
        }
      } catch (error) {
        if (error instanceof PilotFailure) throw error;
        throw new PilotFailure('Pilot failed during discovery, lifecycle or workspace verification');
      } finally {
        await rm(cwd, { recursive: true, force: true });
      }
    });
}
