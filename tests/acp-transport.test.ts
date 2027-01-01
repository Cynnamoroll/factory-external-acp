import assert from 'node:assert/strict';
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { isEligiblePermission } from '../src/acp/index.js';
import { isSafeDeniedLabel } from '../src/acp/permissions.js';
import { SUPPORTED_VERSIONS } from '../src/adapters/versions.js';
import { isSafeModelId, isSafeEffort, normalizeModelSelection } from '../src/adapters/types.js';
import { launchArgs } from '../src/acp/settings.js';
import { createDefaultRegistry, type HarnessEvent, type HarnessRunOptions } from '../src/adapters/index.js';
import { canonicalTempDir } from './temp-dir.js';

// An independent line-oriented server exercises the real SDK and subprocess lifecycle.
const server = String.raw`#!/usr/bin/env node
const { appendFileSync, readFileSync } = require('node:fs');
const { createInterface } = require('node:readline');
const grok = process.argv[1].endsWith('/grok');
const args = process.argv.slice(2).join(' ');
if (args === '--version') { console.log('${SUPPORTED_VERSIONS.antigravity}'); process.exit(0); }
if (args === 'acp --help') { console.log('Usage: agy acp [flags]'); process.exit(0); }
if (args === '--no-auto-update --version') { console.log('grok ${SUPPORTED_VERSIONS.grok} (f5c6f2a85b5a, public 1.0.106) [unified]'); process.exit(0); }
if (args === '--no-auto-update agent stdio --help') { console.log('Usage: grok agent stdio [OPTIONS]'); process.exit(0); }
const scenario = grok ? readFileSync('scenario', 'utf8') : process.env.SCENARIO;
if (!grok && process.env.AGY_CLI_DISABLE_AUTO_UPDATE !== 'true') process.exit(9);
const log = (value) => appendFileSync('trace', JSON.stringify(value) + '\n');
log(process.argv.slice(2));
log(process.pid);
if (scenario === 'stuck') process.on('SIGTERM', () => {});
const send = (obj) => console.log(JSON.stringify({ jsonrpc: '2.0', ...obj }));
const reply = (id, result) => send({ id, result });
const sessionId = 'opaque-1';
const update = (update, id = sessionId) => send({ method: 'session/update', params: { sessionId: id, update } });
const message = (text, target) => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } }, target);
const select = (id, ...values) => ({ id, name: id, type: 'select', currentValue: values[0], options: values.map(value => ({ name: value, value })) });
const configOptions = grok ? [
  { ...select('model-id', 'a', 'b'), category: 'model' },
  { ...select('reasoning-id', 'high', 'low'), category: 'thought_level' },
] : [select('model', 'a', 'b'), select('thought_level', 'high', 'low'), select('mode', 'default', 'plan')];
if (scenario === 'model-only') configOptions.splice(1, 1);
if (scenario === 'ambiguous') configOptions.push({ ...select('extra', 'a', 'b'), category: 'model' });
if (scenario === 'same-id') configOptions[1].id = configOptions[0].id;
if (scenario === 'neon') {
  configOptions[0] = select('model', 'gemini-pro-orchestrator-neon', 'gemini-4-neon');
  configOptions[1] = select('thought_level', 'low');
}
const sendError = (id, code) => send({ id, error: { code, message: 'PRIVATE' } });
const input = { command: 'node --test check.cjs', description: 'Run check' };
const tool = { toolCallId: grok ? 'tool\n1' : 'tool-1', title: 'Run check', kind: 'execute',
  rawInput: grok ? { ...input, variant: 'Bash', is_background: false } : { CommandLine: 'pnpm test' } };
if (grok) tool._meta = {
  'x.ai/requestingSessionId': scenario === 'different-requester' ? 'other-session' : sessionId,
  'x.ai/tool': { version: 1, name: 'run_terminal_command', kind: 'execute', namespace: 'grok_build',
    label: 'Run Command', read_only: false, input },
};
let prompt;
let asked = 0;
function ask() {
  const kinds = ['allow_always', 'allow_once', 'reject_once'];
  if (scenario === 'git') tool.rawInput.CommandLine = 'git commit -m unsafe';
  if (scenario === 'unknown') tool.kind = 'other';
  if (scenario === 'always') kinds.splice(1, 1);
  if (scenario === 'private') tool.rawInput.CommandLine = 'echo PRIVATE > private.txt';
  if (scenario === 'control') tool.rawInput.CommandLine += '\n';
  if (scenario === 'other-dir') tool.rawInput.Cwd = '..';
  send({ id: 'ask-' + (++asked), method: 'session/request_permission', params: {
    sessionId: scenario === 'wrong' ? 'other-session' : sessionId,
    _meta: grok ? { prefix: [], suffix: [], highlighted_words: input.command.split(' '), approvalId: 'ask-1' } : undefined,
    toolCall: tool, options: kinds.map(kind => ({ kind, name: kind, optionId: grok ? kind.replace('_', '-') : 'option-' + kind })),
  } });
}
createInterface({ input: process.stdin }).on('line', line => {
  const { method, params, id, result } = JSON.parse(line);
  if (method) log(method);
  switch (method) {
    case 'initialize':
      if (grok) {
        if (process.env.PWD !== process.cwd() || process.env.SCENARIO || !process.env.PATH.startsWith(process.cwd() + ':')) process.exit(4);
        return reply(id, { protocolVersion: 1, agentCapabilities: {
          loadSession: true, sessionCapabilities: { close: {}, resume: {} },
        }, authMethods: [{ id: scenario === 'unsupported' ? 'other' : 'cached_token', name: 'CLI' }] });
      }
      if (scenario === 'auth') return sendError(id, -32000);
      if (scenario === 'disconnect') return process.exit(1);
      if (scenario === 'invalid') return console.log('not a frame');
      return reply(id, { protocolVersion: scenario === 'v2' ? 2 : 1, agentCapabilities: {
        loadSession: true, sessionCapabilities: { close: {}, resume: scenario === 'load' ? undefined : {} },
      } });
    case 'authenticate':
      if (params.methodId !== 'cached_token' || params._meta?.headless !== true) process.exit(5);
      return scenario === 'auth' ? sendError(id, -32000) : reply(id, {});
    case 'session/new':
      if (process.env.CWD_REPORT) appendFileSync(process.env.CWD_REPORT, JSON.stringify({ method, peerCwd: process.cwd(), wireCwd: params.cwd }) + '\n');
      return reply(id, { sessionId, configOptions });
    case 'session/load':
    case 'session/resume':
      if (process.env.CWD_REPORT) appendFileSync(process.env.CWD_REPORT, JSON.stringify({ method, peerCwd: process.cwd(), wireCwd: params.cwd }) + '\n');
      if (params.sessionId !== sessionId) return sendError(id, -32002);
      message('OLD');
      return reply(id, { configOptions });
    case 'session/set_config_option':
      if (scenario !== 'ignored') configOptions.find(x => x.id === params.configId).currentValue = params.value;
      if (scenario === 'neon' && params.configId === 'model') configOptions[1] = select('thought_level', 'xhigh', 'high');
      if (scenario === 'reset-model' && params.configId === configOptions[1].id) configOptions[0].currentValue = 'a';
      log([params.configId, params.value]);
      if (scenario === 'before-prompt-drift') {
        setTimeout(() => {
          message('PRIVATE');
          ask();
          configOptions[0].currentValue = 'a';
          update({ sessionUpdate: 'config_option_update', configOptions });
        }, 10);
      }
      return reply(id, { configOptions });
    case 'session/prompt':
      if (params.sessionId !== sessionId || params.prompt[0].text !== 'fixture') process.exit(3);
      prompt = id;
      console.error('PRIVATE');
      if (scenario.startsWith('config-drift')) {
        if (scenario === 'config-drift-model') configOptions[0].currentValue = 'a';
        else if (scenario === 'config-drift-effort') configOptions[1].currentValue = 'high';
        else configOptions.splice(1, 1);
        update({ sessionUpdate: 'config_option_update', configOptions });
        message('PRIVATE');
        return;
      }
      if (scenario === 'model-only' || scenario === 'neon') {
        update({ sessionUpdate: 'config_option_update', configOptions: [] }, 'other');
        update({ sessionUpdate: 'config_option_update', configOptions });
        return reply(id, { stopReason: 'end_turn' });
      }
      if (grok) {
        if (scenario === 'cancelled') return reply(id, { stopReason: 'cancelled' });
        message('Checking');
        update({ sessionUpdate: 'tool_call', ...tool, status: 'pending' });
        return ask();
      }
      if (scenario === 'stuck' || scenario === 'timeout') return;
      if (scenario === 'ok' || scenario === 'load') {
        message('PRIVATE', 'other-session');
        update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'PRIVATE' } });
        update({ sessionUpdate: 'tool_call', ...tool, status: 'in_progress' });
        update({ sessionUpdate: 'tool_call_update', toolCallId: tool.toolCallId, rawOutput: 'PRIVATE', status: 'completed' });
        message('hello '); message('world');
        return reply(id, { stopReason: 'end_turn', usage: { inputTokens: 2, outputTokens: 1, totalTokens: 3 } });
      }
      if (scenario === 'partial') message('partial');
      return ask();
    case 'session/cancel': return reply(prompt, { stopReason: 'cancelled' });
    case 'session/close':
      if (scenario === 'flush') {
        process.stdout.on('error', error => {
          log(error.code === 'EPIPE' ? 'EPIPE' : 'write error');
          process.exit(1);
        });
        process.stdin.once('end', () => {
          log('EOF');
          message('LATE');
          tool.toolCallId = 'late-action';
          update({ sessionUpdate: 'tool_call', ...tool, status: 'pending' });
          ask();
        });
      }
      if (scenario === 'open-pipes') {
        require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 2000)'],
          { stdio: ['ignore', 1, 2] }).unref();
      }
      if (scenario.startsWith('linger')) setInterval(() => {}, 1000);
      if (scenario === 'linger-rejected') return sendError(id, -32603);
      if (scenario === 'linger-force') process.on('SIGTERM', () => {});
      if (scenario === 'linger-different') process.on('SIGTERM', () => process.kill(process.pid, 'SIGINT'));
      if (scenario === 'linger-nonzero') process.on('SIGTERM', () => process.exit(7));
      if (scenario === 'external') setTimeout(() => process.kill(process.pid, 'SIGTERM'), 10);
      if (scenario === 'abnormal') process.exitCode = 7;
      return reply(id, {});
    case undefined:
      log(result.outcome.optionId ?? result.outcome.outcome);
      if (scenario === 'before-prompt-drift') return;
      if (grok) {
        if (scenario === 'cancel' || scenario === 'timeout') return;
        const allowed = result.outcome.optionId === 'allow-once';
        update({ sessionUpdate: 'tool_call_update', toolCallId: tool.toolCallId, status: allowed ? 'completed' : 'failed' });
        return reply(prompt, { stopReason: allowed ? 'end_turn' : 'cancelled' });
      }
      if (scenario === 'duplicate' && asked === 1) return ask();
      if (scenario === 'cancel') return;
      if (scenario === 'denied') update({ sessionUpdate: 'tool_call_update', toolCallId: tool.toolCallId, status: 'completed' });
      return reply(prompt, { stopReason: 'end_turn' });
  }
});
if (scenario === 'stuck') setInterval(() => {}, 1000);
`;

async function fixture(t: TestContext, scenario = 'ok') {
  const cwd = await canonicalTempDir('fbe-transport-');
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const binaryPath = join(cwd, 'agy');
  await writeFile(binaryPath, server, { mode: 0o755 });
  const registry = createDefaultRegistry({ binaryPath, killGraceMs: 100, defaultTimeoutSeconds: 3 });
  const events: HarnessEvent[] = [];
  const run = (options: Partial<HarnessRunOptions> = {}) => registry.run('antigravity', {
    prompt: 'fixture', cwd, extraEnv: { SCENARIO: scenario, AGY_CLI_DISABLE_AUTO_UPDATE: 'false' }, ...options,
  }, event => events.push(event));
  const trace = async () => (await readFile(join(cwd, 'trace'), 'utf8')).trim().split('\n').map(s => JSON.parse(s));
  return { run, events, trace, cwd };
}

async function grokFixture(t: TestContext, scenario: string) {
  const cwd = await canonicalTempDir('fbe-grok-transport-');
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const binary = join(cwd, 'grok');
  await writeFile(binary, server, { mode: 0o755 });
  await writeFile(join(cwd, 'scenario'), scenario);
  const registry = createDefaultRegistry(undefined, { binaryPath: binary, defaultTimeoutSeconds: 3, killGraceMs: 100 });
  const adapter = registry.get('grok');
  const run = (options: Partial<HarnessRunOptions> = {}) => registry.run('grok', {
    prompt: 'fixture', cwd, extraEnv: { PATH: `${cwd}:${process.env.PATH}`, SCENARIO: 'must-not-leak' }, ...options,
  });
  const trace = async () => (await readFile(join(cwd, 'trace'), 'utf8')).trim().split('\n').map(s => JSON.parse(s));
  return { run, adapter, trace, cwd };
}

describe('verified ACP settings', () => {
  it('runs new and continued ACP turns on a newer client without weakening settings', async t => {
    const { run, cwd, trace } = await fixture(t);
    await writeFile(join(cwd, 'agy'), server.replace(SUPPORTED_VERSIONS.antigravity, '1.5.30'), { mode: 0o755 });
    for (const conversationId of [undefined, 'opaque-1']) {
      const result = await run({ conversationId, model: 'b', effort: 'low' });
      assert.equal(result.status, 'success', result.error);
      assert.equal(result.model, 'b');
      assert.equal(result.effort, 'low');
    }
    assert.equal((await trace()).filter(x => x === 'session/prompt').length, 2);
  });

  it('waits for durable configuration on new and resumed turns, with no prompt on failed persistence', async t => {
    const { run, trace } = await fixture(t, 'ok');
    let commits = 0;
    const beforePrompt: HarnessRunOptions['beforePrompt'] = async info => {
      assert.deepEqual(info, { provider: 'antigravity', conversationId: 'opaque-1', model: 'b', effort: 'low' });
      assert.equal((await trace()).filter(x => x === 'session/prompt').length, commits);
      if (++commits === 2) throw new Error('PRIVATE');
    };
    const args = { model: 'b', effort: 'low', beforePrompt };
    assert.equal((await run(args)).status, 'success');
    const halted = await run({ ...args, conversationId: 'opaque-1' });
    assert.equal(commits, 2);
    assert.equal(halted.status, 'error');
    assert.equal(halted.model, undefined);
    assert.match(halted.error!, /No prompt sent/);
    assert.doesNotMatch(JSON.stringify(halted), /PRIVATE/);
    assert.equal((await trace()).filter(x => x === 'session/prompt').length, 1);
  });

  it('watches for drift but never forwards output or permission requests during the commit', async t => {
    const { run, trace, events } = await fixture(t, 'before-prompt-drift');
    let approvals = 0;
    const result = await run({
      conversationId: 'opaque-1', model: 'b',
      beforePrompt: () => new Promise(resolve => setTimeout(resolve, 120)),
      onPermission: async () => { approvals++; return 'allow_once'; },
    });
    assert.equal(approvals, 0);
    assert.equal(result.status, 'error');
    assert.equal(result.model, undefined);
    assert.match(result.error!, /settings changed/);
    assert.ok(!events.some(event => event.type === 'init' && event.model));
    assert.doesNotMatch(JSON.stringify([result, events]), /PRIVATE/);
    assert.ok(!(await trace()).includes('session/prompt'));
  });

  it('accepts canonical safe IDs only and splits compound variants only for Antigravity', () => {
    assert.deepEqual(normalizeModelSelection('antigravity', 'gemini-4-neon-xhigh'),
      { model: 'gemini-4-neon', effort: 'xhigh' });
    assert.deepEqual(normalizeModelSelection('antigravity', 'gemini-pro-orchestrator-neon'),
      { model: 'gemini-pro-orchestrator-neon' });
    assert.deepEqual(normalizeModelSelection('grok', 'grok-4.7-high'), { model: 'grok-4.7-high' });
    assert.deepEqual(normalizeModelSelection('claude', 'sample-low'), { model: 'sample-low' });
    assert.throws(() => normalizeModelSelection('antigravity', 'gemini-4-neon-high', 'xhigh'));
    for (const level of ['none', 'minimal', 'low', 'medium', 'high', 'extra', 'xhigh', 'max']) assert.ok(isSafeEffort(level));
    for (const level of ['ultra', 'High', 'high\n', 'high-max', '', null]) assert.ok(!isSafeEffort(level));
    for (const model of ['-flag', 'a\n', 'x y', 'a'.repeat(129), '', null]) assert.ok(!isSafeModelId(model));
  });

  it('selects Neon then high from the updated options on both new and resumed turns', async t => {
    const { run, trace, events } = await fixture(t, 'neon');
    for (const conversationId of [undefined, 'opaque-1']) {
      const result = await run({ conversationId, model: 'gemini-4-neon', effort: 'high' });
      assert.equal(result.status, 'success', result.error);
      assert.equal(result.model, 'gemini-4-neon');
      assert.equal(result.effort, 'high');
      const last = events.at(-1);
      assert.ok(last?.type === 'result' && last.model === result.model && last.effort === 'high');
    }
    assert.deepEqual((await trace()).filter(x => Array.isArray(x) && x.length === 2),
      [['model', 'gemini-4-neon'], ['thought_level', 'high'], ['model', 'gemini-4-neon'], ['thought_level', 'high']]);
  });

  for (const [name, make] of [['Antigravity', fixture], ['Grok', grokFixture]] as const) {
    it(`${name} accepts a model-only selection without claiming effort`, async t => {
      const { run, trace } = await make(t, 'model-only');
      const result = await run({ model: 'b' });
      assert.equal(result.status, 'success', result.error);
      assert.equal(result.model, 'b');
      assert.equal(result.effort, undefined);
      const missing = await run({ conversationId: 'opaque-1', model: 'b', effort: 'high' });
      assert.equal(missing.status, 'error');
      assert.equal(missing.model, undefined);
      assert.equal(missing.effort, undefined);
      assert.equal((await trace()).filter(x => x === 'session/prompt').length, 1);
    });

    it(`${name} refuses ambiguous and reset controls before any prompt`, async t => {
      for (const scenario of ['same-id', 'ambiguous', 'reset-model']) {
        const { run, trace } = await make(t, scenario);
        const result = await run({ model: 'b', effort: 'low' });
        assert.equal(result.status, 'error', scenario);
        assert.ok(!(await trace()).includes('session/prompt'));
      }
    });

    it(`${name} stops on changed or missing settings in the active session`, async t => {
      for (const scenario of ['config-drift-model', 'config-drift-effort', 'config-drift-missing']) {
        const { run, trace } = await make(t, scenario);
        const result = await run({ conversationId: 'opaque-1', model: 'b', effort: 'low' });
        assert.equal(result.status, 'error', scenario);
        assert.match(result.error!, /settings changed/);
        assert.equal(result.model, undefined);
        assert.equal(result.effort, undefined);
        assert.ok((await trace()).includes('session/cancel'));
        assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
      }
    });
  }
});

describe('Grok ACP transport', () => {
  it('drains final output after stdin EOF without replaying it as an agent reply', async t => {
    const { run, trace } = await grokFixture(t, 'flush');
    const approvals: string[] = [];
    const result = await run({ conversationId: 'opaque-1', onPermission: async action => {
      approvals.push(action.toolCallId);
      return 'allow_once';
    } });
    assert.deepEqual((await trace()).slice(-2), ['session/close', 'EOF']);
    assert.equal(approvals.length, 1);
    assert.match(approvals[0]!, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(result.toolCalls.length, 1);
    assert.equal(result.response, 'Checking');
    assert.equal(result.status, 'success', result.error);
    assert.equal(result.exitCode, 0);
    assert.equal(result.signal, null);
  });

  it('reaps a tool holding inherited pipes when its worker exits first', async t => {
    const { run } = await grokFixture(t, 'open-pipes');
    const result = await run({ timeoutSeconds: 1, onPermission: async () => 'allow_once' });
    assert.equal(result.status, 'success', result.error);
    assert.equal(result.exitCode, 0);
    assert.equal(result.signal, null);
  });

  for (const [scenario, expectedStatus, code, signal] of [
    ['linger', 'success', null, 'SIGTERM'],
    ['linger-force', 'success', null, 'SIGKILL'],
    ['linger-rejected', 'error', null, 'SIGTERM'],
    ['linger-different', 'error', null, 'SIGINT'],
    ['linger-nonzero', 'error', 7, null],
    ['external', 'error', null, 'SIGTERM'],
    ['abnormal', 'error', 7, null],
  ] as const) {
    it(`distinguishes acknowledged worker cleanup from a fault: ${scenario}`, async t => {
      const { run, trace } = await grokFixture(t, scenario);
      const result = await run({ conversationId: 'opaque-1', onPermission: async () => 'allow_once' });
      const [, pid, ...methods] = await trace();
      assert.equal(methods.at(-1), 'session/close');
      assert.equal(result.response, 'Checking');
      assert.equal(result.toolCalls[0]?.status, 'done');
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
      assert.equal(result.exitCode, code);
      assert.equal(result.signal, signal);
      assert.equal(result.status, expectedStatus, result.error);
      if (expectedStatus === 'success') {
        assert.equal(result.error, undefined);
        assert.ok(result.warnings.some(warning => warning.includes(signal!)));
      } else {
        assert.match(result.error!, /exited abnormally/);
      }
    });
  }

  it('uses only the guarded official launch and cached sign-in, resuming without replay', async t => {
    const { run, trace } = await grokFixture(t, 'ok');
    const result = await run({
      conversationId: 'opaque-1', model: 'b', effort: 'low',
      onPermission: async action => action.command === 'node --test check.cjs' ? 'allow_once' : 'deny',
    });
    assert.equal(result.status, 'success', result.error);
    assert.equal(result.provider, 'grok');
    assert.equal(result.model, 'b');
    assert.equal(result.response, 'Checking');
    assert.equal(result.toolCalls[0]?.parameters?.command, 'node --test');
    assert.doesNotMatch(JSON.stringify(result), /Antigravity|PRIVATE|OLD/);
    const [args, pid, ...methods] = await trace();
    assert.deepEqual(args, ['--no-auto-update', 'agent', 'stdio']);
    assert.deepEqual(methods, ['initialize', 'authenticate', 'session/resume',
      'session/set_config_option', ['model-id', 'b'], 'session/set_config_option', ['reasoning-id', 'low'],
      'session/prompt', 'allow-once', 'session/close']);
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  });

  it('classifies a Grok rejection as denied despite text and cancelled stopReason', async t => {
    const { run, trace } = await grokFixture(t, 'deny');
    const result = await run({ onPermission: async () => 'deny' });
    assert.equal(result.status, 'denied');
    assert.equal(result.response, 'Checking');
    assert.equal(result.deniedActions.length, 1);
    assert.ok((await trace()).includes('reject-once'));
  });

  it('does not offer a Grok command from another requesting session', async t => {
    const { run, trace } = await grokFixture(t, 'different-requester');
    let offered = false;
    const result = await run({ onPermission: async () => { offered = true; return 'allow_once'; } });
    assert.equal(offered, false);
    assert.equal(result.status, 'denied');
    assert.ok((await trace()).includes('reject-once'));
  });

  it('distinguishes an explicit stop, a server stop and a deadline from denial', async t => {
    for (const scenario of ['cancelled', 'cancel', 'timeout']) {
      const { run, trace } = await grokFixture(t, scenario);
      const controller = new AbortController();
      const result = await run({
        signal: controller.signal, timeoutSeconds: 0.5,
        onPermission: async () => {
          if (scenario === 'cancel') setTimeout(() => controller.abort(), 25);
          return 'deny';
        },
      });
      assert.equal(result.status, scenario === 'timeout' ? 'timeout' : 'cancelled');
      if (scenario !== 'cancelled') {
        assert.equal(result.deniedActions.length, 1);
        assert.ok((await trace()).includes('session/cancel'));
      }
    }
  });

  it('never uses another authentication method or prompts after sign-in failure', async t => {
    for (const scenario of ['unsupported', 'auth']) {
      const { run, trace } = await grokFixture(t, scenario);
      const result = await run();
      assert.equal(result.status, 'auth_required');
      assert.deepEqual((await trace()).slice(2), scenario === 'auth' ? ['initialize', 'authenticate'] : ['initialize']);
    }
  });

  it('blocks unsupported settings, modified launches and Antigravity compound IDs', async t => {
    const { adapter, cwd, run, trace } = await grokFixture(t, 'ok');
    for (const args of [['agent', 'stdio'], ['--no-auto-update', 'agent', 'stdio', '--extra']]) {
      assert.throws(() => launchArgs({ ...adapter, launch: { command: 'grok', args } }, { cwd, prompt: 'fixture' }));
    }
    for (const option of [{ mode: 'default' }, { sandbox: true }, { addDirs: ['extra'] }, { allowShell: true }, { jsonSchema: {} }]) {
      assert.equal((await run(option)).status, 'error');
    }
    await assert.rejects(trace(), { code: 'ENOENT' });
    assert.equal((await run({ model: 'b-low' })).status, 'error');
    assert.ok(!(await trace()).includes('session/prompt'));
  });
});

describe('ACP transport', () => {
  it('provides an exact noninteractive retry hint without exposing it in events', async t => {
    const { run, events } = await fixture(t, 'denied');
    const result = await run();
    assert.deepEqual(result.deniedActions, [{ action: 'execute', displayName: 'pnpm test', reason: 'review_disabled' }]);
    const terminal = events.find(event => event.type === 'result');
    assert.deepEqual(terminal?.deniedActions, [{ action: 'execute', reason: 'review_disabled' }]);
    const interactive = await run({ onPermission: async () => 'deny' });
    assert.deepEqual(interactive.deniedActions, [{ action: 'execute', reason: 'review_not_approved' }]);
  });

  it('withholds unsafe, private, ambiguous and unanswerable denial details', async t => {
    for (const scenario of ['private', 'control', 'other-dir', 'git', 'always', 'unknown']) {
      const { run } = await fixture(t, scenario);
      const result = await run();
      assert.equal(result.deniedActions.length, 1);
      assert.equal(result.deniedActions[0]?.displayName, undefined, scenario);
    }
    for (const displayName of ['pnpm test\n', 'git push', 'echo input', 'node --test private.cjs', 'pnpm test && pwd', {}, null]) {
      assert.equal(isSafeDeniedLabel(displayName), false);
    }
    assert.equal(isSafeDeniedLabel('npm run lint'), true);
  });

  it('negotiates settings, streams only live events and shuts down before returning', async t => {
    const { run, events, trace, cwd } = await fixture(t);
    const result = await run({ model: 'b-low', mode: 'plan', sandbox: true, addDirs: ['extra'] });
    assert.equal(result.status, 'success', result.error);
    assert.equal(result.model, 'b');
    assert.equal(result.response, 'hello world');
    assert.equal(result.effort, 'low');
    assert.equal(result.usage?.totalTokens, 3);
    assert.deepEqual(result.toolCalls[0]?.parameters, { command: 'pnpm test' });
    assert.deepEqual(events.map(x => x.type), [
      'status', 'init', 'tool_start', 'tool_end', 'text_delta', 'text_delta', 'checkpoint', 'result',
    ]);
    assert.doesNotMatch(JSON.stringify({ events, result }), /PRIVATE/);
    const [args, pid, ...methods] = await trace();
    assert.deepEqual(args, ['acp', '--sandbox', '--add-dir', join(cwd, 'extra')]);
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    assert.deepEqual(methods, ['initialize', 'session/new', 'session/set_config_option', ['model', 'b'],
      'session/set_config_option', ['thought_level', 'low'], 'session/set_config_option', ['mode', 'plan'],
      'session/prompt', 'session/close']);
  });

  it('restores natively without replay or silently creating a replacement', async t => {
    for (const scenario of ['ok', 'load']) {
      const { run, trace } = await fixture(t, scenario);
      const result = await run({ conversationId: 'opaque-1' });
      assert.equal(result.response, 'hello world');
      assert.equal(result.conversationId, 'opaque-1');
      assert.equal((await trace())[3], scenario === 'ok' ? 'session/resume' : 'session/load');
      assert.match((await run({ conversationId: 'missing' })).error!, /resume/);
      assert.ok(!(await trace()).includes('session/new'));
    }
  });

  it('rejects unenforceable options before launch and unavailable settings before prompting', async t => {
    const { run, trace } = await fixture(t, 'ignored');
    for (const option of [
      { mode: 'read-only' }, { mode: 'ask' }, { mode: 'auto' }, { mode: 'edit-and-run' },
      { jsonSchema: {} }, { allowShell: false }, { dangerouslySkipPermissions: true }, { conversationId: '' },
    ]) assert.equal((await run(option)).status, 'error');
    await assert.rejects(trace(), { code: 'ENOENT' });
    for (const option of [{ model: 'not-listed' }, { model: 'b' }, { effort: 'max' }]) {
      assert.equal((await run(option)).status, 'error');
    }
    assert.ok(!(await trace()).includes('session/prompt'));
  });

  it('binds one decision to the exact action, session and turn', async t => {
    let approvals = 0;
    for (const scenario of ['duplicate', 'wrong', 'git', 'always', 'unknown']) {
      const { run, trace, cwd } = await fixture(t, scenario);
      const result = await run({ onPermission: async request => {
        assert.equal(request.command, 'pnpm test');
        assert.equal(request.cwd, cwd);
        assert.equal(request.conversationId, 'opaque-1');
        approvals++;
        return 'allow_once';
      } });
      const choices = (await trace()).filter(x => typeof x === 'string' && /option-|cancelled/.test(x));
      assert.deepEqual(choices, scenario === 'duplicate' ? ['option-allow_once', 'option-reject_once']
        : scenario === 'wrong' || scenario === 'always' ? ['cancelled'] : ['option-reject_once']);
      if (scenario !== 'wrong') assert.equal(result.status, 'denied');
      const reason = { duplicate: 'request_repeated', git: 'request_ineligible',
        always: 'options_invalid', unknown: 'request_ineligible' }[scenario];
      if (scenario === 'wrong') assert.deepEqual(result.deniedActions, []);
      else assert.equal(result.deniedActions[0]?.reason, reason);
    }
    assert.equal(approvals, 1);
  });

  it('reports denied and partial even for end_turn and defaults to deny', async t => {
    for (const scenario of ['denied', 'partial']) {
      const { run, trace } = await fixture(t, scenario);
      const result = await run(scenario === 'partial' ? { onPermission: async () => { throw Error(); } } : {});
      assert.equal(result.status, scenario);
      assert.equal(result.deniedActions.length, 1);
      if (scenario === 'denied') assert.equal(result.toolCalls[0]?.status, 'error');
      assert.ok((await trace()).includes('option-reject_once'));
    }
  });

  it('cancels a pending approval and rejects a late answer', async t => {
    const { run, trace } = await fixture(t, 'cancel');
    const controller = new AbortController();
    const result = await run({ signal: controller.signal, onPermission: async () => {
      controller.abort();
      return 'allow_once';
    } });
    assert.equal(result.status, 'cancelled');
    assert.ok((await trace()).includes('session/cancel'));
    assert.ok(!(await trace()).includes('option-allow_once'));
  });

  it('handles disconnects, malformed frames, auth and non-cooperative shutdown', async t => {
    for (const scenario of ['disconnect', 'auth', 'v2', 'timeout', 'invalid', 'stuck']) {
      const { run, trace } = await fixture(t, scenario);
      const result = await run({ timeoutSeconds: 0.5 });
      assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
      if (scenario === 'invalid') assert.ok(['error', 'timeout'].includes(result.status));
      else assert.equal(result.status, scenario === 'auth' ? 'auth_required'
        : ['stuck', 'timeout'].includes(scenario) ? 'timeout' : 'error', scenario);
      const [, pid, ...methods] = await trace();
      if (scenario === 'timeout' || scenario === 'stuck') assert.ok(methods.includes('session/cancel'));
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    }
  });

  it('handles missing CLI and already aborted calls without hanging', async t => {
    const { cwd, run, trace } = await fixture(t);
    const registry = createDefaultRegistry({ binaryPath: join(cwd, 'missing', 'agy') });
    const missing = await registry.run('antigravity', { prompt: 'fixture', cwd, timeoutSeconds: 1 });
    assert.equal(missing.status, 'error');
    assert.match(missing.error!, /launch/);
    assert.equal((await run({ signal: AbortSignal.abort() })).status, 'cancelled');
    await assert.rejects(trace(), { code: 'ENOENT' });
  });

  it('does not offer Git, chained, sensitive, or out-of-scope commands', async t => {
    const { cwd } = await fixture(t);
    await symlink(tmpdir(), join(cwd, 'outside'));
    const base = { conversationId: 'opaque', toolCallId: '1', cwd, kind: 'execute', paths: [], title: 'Run check' };
    for (const command of ['git push', '/usr/bin/git commit', 'echo ok; git push', 'pnpm test && git push',
      'echo $(git push)', 'touch ../a', 'touch outside/a', 'echo secret > .env', 'echo a > .git/HEAD']) {
      assert.equal(isEligiblePermission({ ...base, command }), false, command);
    }
    assert.ok(isEligiblePermission({ ...base, command: 'echo APPROVED > pilot.txt' }));
    assert.ok(isEligiblePermission({ ...base, kind: 'edit', paths: ['pilot.txt'] }));
    assert.ok(!isEligiblePermission({ ...base, kind: 'edit', paths: ['.git/config'] }));
  });

  it('canonicalizes symlinked workspace cwd consistently across wire, peer, and permission callbacks while preserving lexical ..', async t => {
    const { cwd, run } = await fixture(t, 'duplicate');
    const linksRoot = await canonicalTempDir('fbe-transport-links-');
    const physicalRoot = await canonicalTempDir('fbe-transport-physical-');
    t.after(async () => {
      await rm(linksRoot, { recursive: true, force: true });
      await rm(physicalRoot, { recursive: true, force: true });
    });

    const physicalChild = join(physicalRoot, 'child');
    await mkdir(physicalChild);
    const workspaceAlias = join(linksRoot, 'ws-alias');
    await symlink(cwd, workspaceAlias);
    // lexical/alias -> physical/child: resolving lexical/alias/.. must stay in lexical (cwd), not physicalRoot.
    await symlink(physicalChild, join(cwd, 'alias'));

    const reportPath = join(linksRoot, 'cwd-report.jsonl');
    const seenPermissionCwds: string[] = [];
    const baseEnv = { SCENARIO: 'duplicate', AGY_CLI_DISABLE_AUTO_UPDATE: 'false', CWD_REPORT: reportPath };

    const first = await run({
      cwd: workspaceAlias,
      extraEnv: baseEnv,
      onPermission: async request => {
        seenPermissionCwds.push(request.cwd);
        return 'allow_once';
      },
    });
    assert.equal(first.status, 'denied', first.error);
    assert.equal(first.deniedActions.length, 1);

    const resumed = await run({
      cwd: join(workspaceAlias, 'alias', '..'),
      conversationId: first.conversationId,
      extraEnv: baseEnv,
      onPermission: async request => {
        seenPermissionCwds.push(request.cwd);
        return 'allow_once';
      },
    });
    assert.equal(resumed.status, 'denied', resumed.error);
    assert.equal(resumed.deniedActions.length, 1);

    const directDotDot = await run({
      cwd: join(cwd, 'alias', '..'),
      extraEnv: baseEnv,
      onPermission: async request => {
        seenPermissionCwds.push(request.cwd);
        return 'allow_once';
      },
    });
    assert.equal(directDotDot.status, 'denied', directDotDot.error);
    assert.equal(directDotDot.deniedActions.length, 1);

    const reports = (await readFile(reportPath, 'utf8'))
      .trim()
      .split('\n')
      .map(line => JSON.parse(line) as { method: string; peerCwd: string; wireCwd: string });
    assert.deepEqual(reports, [
      { method: 'session/new', peerCwd: cwd, wireCwd: cwd },
      { method: 'session/resume', peerCwd: cwd, wireCwd: cwd },
      { method: 'session/new', peerCwd: cwd, wireCwd: cwd },
    ]);
    assert.deepEqual(seenPermissionCwds, [cwd, cwd, cwd]);
  });
});
