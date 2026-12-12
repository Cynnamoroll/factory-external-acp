import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { promisify } from 'node:util';
import {
  ClientApp, ndJsonStream, RequestError, type ClientContext, type NewSessionRequest, type SessionConfigOption,
} from '@agentclientprotocol/sdk/unstable';
import { describe, expect, test } from 'e2e';
import { AntigravityAdapter } from '../src/adapters/antigravity.js';
import { GrokAdapter } from '../src/adapters/grok.js';
import { grokPath } from '../src/adapters/grok-path.js';
import { SUPPORTED_VERSIONS } from '../src/adapters/versions.js';
import { capturePostRunGitAudit, capturePreRunGitSnapshot } from '../src/git-guard/audit.js';
import { withGitGuard } from '../src/git-guard/shim.js';

type Native = AntigravityAdapter | GrokAdapter;
type Selection = { sessionId: string; model: string; high: boolean };
type Category = 'model' | 'thought_level';
const publicModel = /^(?:grok-4\.[567]|gemini-(?:[0-9](?:\.[0-9])?-)?(?:flash|lite|pro|orchestrator|neon|preview)(?:-(?:flash|lite|pro|orchestrator|neon|preview|high|xhigh)){0,4})$/;
const publicEffort = /^(?:none|minimal|low|medium|high|extra|xhigh|max)$/;

function selector(config: SessionConfigOption[], category: Category) {
  const matches = config.filter(option => (option.category ?? option.id) === category);
  const option = matches[0];
  if (!option) return;
  if (matches.length !== 1 || option.type !== 'select') throw new Error(`Ambiguous ${category} control.`);
  const values = option.options.flatMap(item => 'options' in item ? item.options : [item]).map(item => item.value);
  return { id: option.id, current: option.currentValue, values };
}

function report(stage: string, config: SessionConfigOption[]) {
  for (const category of ['model', 'thought_level'] as const) {
    const control = selector(config, category);
    if (!control) {
      console.log(stage, category, 'absent');
      continue;
    }
    const safe = category === 'model' ? publicModel : publicEffort;
    console.log(stage, category, {
      selector: /^(?:model|thought_level|reasoning_effort|effort)$/.test(control.id) ? control.id : 'other',
      current: safe.test(control.current) ? control.current : 'other',
      options: control.values.filter(value => safe.test(value)).slice(0, 20),
      total: control.values.length,
    });
  }
}

async function negotiate(
  agent: ClientContext, sessionId: string, config: SessionConfigOption[], adapter: Native, previous?: Selection,
): Promise<Selection> {
  report(previous ? 'restored' : 'initial', config);
  const model = previous?.model ?? (adapter.id === 'antigravity' ? 'gemini-4-neon' : 'grok-4.7');
  const initial = selector(config, 'model');
  if (!initial?.values.includes(model)) throw new Error('Target model not advertised.');

  async function set(category: Category, value: string) {
    const control = selector(config, category);
    if (!control || control.values.filter(item => item === value).length !== 1) {
      throw new Error(`No unique ${category} selection.`);
    }
    const result = await agent.request('session/set_config_option', { sessionId, configId: control.id, value });
    config = result.configOptions;
    report(`set ${value}`, config);
    expect(selector(config, category)?.current === value).toBe(true);
  }

  if (!previous && initial.current === model) {
    const alternate = initial.values.find(value => value !== model && publicModel.test(value) &&
      value.startsWith(adapter.id === 'grok' ? 'grok-' : 'gemini-'));
    if (!alternate) throw new Error('No distinct advertised pilot model.');
    await set('model', alternate);
  }
  if (selector(config, 'model')?.current !== model) await set('model', model);
  const effort = selector(config, 'thought_level');
  const high = previous ? previous.high : adapter.id === 'antigravity' || !!effort?.values.includes('high');
  if (high && (!previous || effort?.current !== 'high')) await set('thought_level', 'high');
  expect(selector(config, 'model')?.current === model).toBe(true);
  if (high) expect(selector(config, 'thought_level')?.current === 'high').toBe(true);
  console.log(previous ? 'resume confirmed' : 'new confirmed', { model, high });
  return { sessionId, model, high };
}

async function pilot(adapter: Native, cwd: string, previous?: Selection) {
  const before = await capturePreRunGitSnapshot(cwd);
  expect(before.isGitRepo && before.repoRoot === cwd && !!before.refsBefore && !before.dirtyBefore).toBe(true);
  return withGitGuard(async guard => {
    const { HOME, USER, PATH, LANG, SHELL, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS } = process.env;
    const env = guard.buildEnv({ HOME, USER, PATH, LANG, SHELL, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS, PWD: cwd });
    if (adapter.id === 'grok') env.PATH = grokPath(env.PATH, cwd);
    else env.AGY_CLI_DISABLE_AUTO_UPDATE = 'true';
    try {
      expect(env.PATH?.split(delimiter)[0] === guard.binDir).toBe(true);
      const info = await adapter.checkAvailability({ path: env.PATH, cwd });
      if (!info.available || info.status !== 'available' || info.protocol !== 'acp' ||
          info.version !== SUPPORTED_VERSIONS[adapter.id] || !info.resolvedPath || !isAbsolute(info.resolvedPath)) {
        throw new Error('Unverified native ACP launch.');
      }
      console.log(adapter.agentLabel, info.version, previous ? 'resume' : 'new');
      const child = spawn(info.resolvedPath, adapter.launch.args, { cwd, env, detached: true });
      child.stderr.resume();
      child.on('error', () => {});
      const closed = new Promise<void>(done => child.once('close', () => done()));
      function killGroup(signal: NodeJS.Signals) {
        if (!child.pid) return;
        if (child.exitCode !== null || child.signalCode !== null) {
          try {
            process.kill(child.pid, 0);
            return;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
          }
        }
        try {
          process.kill(-child.pid, signal);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
        }
      }
      child.once('exit', () => killGroup('SIGKILL'));
      const timeout = setTimeout(() => killGroup('SIGKILL'), 55_000);
      let unexpectedAction = false;
      const app = new ClientApp()
        .onNotification('session/update', ({ params }) => {
          if (['tool_call', 'tool_call_update', 'agent_message_chunk', 'agent_thought_chunk'].includes(params.update.sessionUpdate)) {
            unexpectedAction = true;
          }
        })
        .onRequest('session/request_permission', async () => {
          unexpectedAction = true;
          return { outcome: { outcome: 'cancelled' } };
        });
      const connection = app.connect(ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)));
      const { agent } = connection;
      let stage = 'initialize';
      try {
        const init = await agent.request('initialize', { protocolVersion: 1, clientCapabilities: {} });
        expect(init.protocolVersion).toBe(1);
        const capabilities = init.agentCapabilities?.sessionCapabilities;
        expect(!!capabilities?.resume && !!capabilities.close).toBe(true);
        if (adapter.id === 'grok' && init.authMethods?.length) {
          stage = 'existing authorization';
          expect(init.authMethods.some(method => method.id === 'cached_token')).toBe(true);
          await agent.request('authenticate', { methodId: 'cached_token', _meta: { headless: true } });
        }
        stage = previous ? 'resume' : 'new';
        const params: NewSessionRequest = { cwd, mcpServers: [] };
        const session = previous
          ? await agent.request('session/resume', { ...params, sessionId: previous.sessionId })
          : await agent.request('session/new', params);
        const sessionId = 'sessionId' in session ? session.sessionId : previous?.sessionId;
        if (typeof sessionId !== 'string' || !sessionId.trim() || (previous && previous.sessionId !== sessionId)) {
          throw new Error('Session identity mismatch.');
        }
        stage = 'selection';
        try {
          return await negotiate(agent, sessionId, session.configOptions ?? [], adapter, previous);
        } finally {
          await agent.request('session/close', { sessionId }, {
            cancellationSignal: AbortSignal.timeout(3000), stopWaitingOnCancel: true,
          });
          console.log('close acknowledged');
        }
      } catch (error) {
        if (error instanceof RequestError) {
          // A provider may not save a session until the first turn. Never send one here.
          if (stage === 'resume' && (error.code === -32002 || /session.*(?:not found|does not exist)/i.test(error.message))) {
            console.log('empty session not persisted; resume unverified', error.code);
            return;
          }
          throw new Error(`Native ACP ${stage} failed: ${error.code}`);
        }
        throw new Error(`Native ACP ${stage} failed; see sanitized checks.`);
      } finally {
        // Drain stdout until EOF before closing the SDK, particularly on Grok.
        child.stdin.end();
        const terminate = setTimeout(() => killGroup('SIGTERM'), 2000);
        const force = setTimeout(() => killGroup('SIGKILL'), 4000);
        await closed;
        clearTimeout(terminate);
        clearTimeout(force);
        clearTimeout(timeout);
        connection.close();
        console.log('cleanup', { cleanExit: child.exitCode === 0, unexpectedAction });
        expect(child.exitCode === 0 && !unexpectedAction).toBe(true);
      }
    } finally {
      const audit = await capturePostRunGitAudit(cwd, before, await guard.readBlockedAttempts(cwd));
      const empty = (await readdir(cwd)).every(entry => entry === '.git');
      console.log('audit', { empty, changed: audit.policyViolation, logged: audit.blockedGitCommands.length });
      expect(empty && !audit.policyViolation && !audit.changedFiles.length && !audit.blockedGitCommands.length).toBe(true);
    }
  });
}

describe('Native ACP routing without prompts', () => {
  for (const adapter of [new AntigravityAdapter(), new GrokAdapter()]) {
    test(`${adapter.agentLabel} switch model, check High and probe empty-session resume`, async () => {
      const cwd = await mkdtemp(join(tmpdir(), 'fbe-routing-'));
      try {
        await promisify(execFile)('git', ['init', '--quiet'], { cwd });
        const selected = await pilot(adapter, cwd);
        if (!selected) throw new Error('No verified new session.');
        await pilot(adapter, cwd, selected);
      } finally {
        await rm(cwd, { recursive: true, force: true });
      }
    });
  }
});
