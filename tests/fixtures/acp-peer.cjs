#!/usr/bin/env node
const { spawnSync } = require('node:child_process');
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require('node:fs');
const { join, basename } = require('node:path');
const { createInterface } = require('node:readline');

const root = process.env.HOME;
if (!basename(root).startsWith('fbe-e2e-')) process.exit(2);
const binary = basename(process.argv[1]);
const grok = binary === 'grok';
const args = process.argv.slice(2).join(' ');
const record = event => appendFileSync(join(root, 'events'), `${event}\n`);
if (args === (grok ? '--no-auto-update --version' : '--version')) {
  const version = readFileSync(join(root, `${binary}-version`), 'utf8');
  const prefix = grok ? 'grok ' : binary === 'codex' ? 'codex-cli ' : '';
  // The unified banner also names its legacy public version. Only the leading release counts.
  const suffix = grok && version.startsWith('2.') ? ' (f5c6f2a85b5a, public 1.0.106) [unified]' : '';
  console.log(prefix + version + suffix);
  process.exit(0);
}
if (binary === 'codex') {
  // Discovery only. Codex is not a native ACP peer.
  if (args === 'app-server --help') {
    console.log('Usage: codex app-server [OPTIONS] [COMMAND]');
    if (!existsSync(join(root, 'no-stdio'))) console.log('  --stdio');
  } else {
    record('unexpected codex invocation');
    process.exit(2);
  }
  process.exit(0);
}
const launch = grok ? '--no-auto-update agent stdio' : 'acp';
if (grok && args === '--no-auto-update models --help') {
  console.log('Usage: grok models [OPTIONS]');
  process.exit(0);
}
if (args === `${launch} --help`) {
  const usage = grok ? 'Usage: grok agent stdio [OPTIONS]' : 'Usage: agy acp [flags]';
  console.log(existsSync(join(root, 'no-acp')) ? 'Usage: agy [flags]' : usage);
  process.exit(0);
}
record(args);
if (args !== launch || process.cwd() !== join(root, 'repo')) process.exit(2);
const scenario = readFileSync(join(root, 'scenario'), 'utf8');
writeFileSync(join(root, 'pid'), String(process.pid));
const sessionId = 'fixture-acp';
const send = message => console.log(JSON.stringify({ jsonrpc: '2.0', ...message }));
const reply = (id, result) => send({ id, result });
const update = update => send({ method: 'session/update', params: { sessionId, update } });
const message = text => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
let prompt;
let request = 0;
const toolCallId = () => grok ? `fixture\ncall-${request}` : `action-${request}`;

function ask(command) {
  request++;
  const toolCall = { toolCallId: toolCallId(), kind: 'execute', title: 'Write fixture' };
  if (grok) {
    const input = { command, description: 'Write fixture' };
    toolCall.rawInput = { ...input, variant: 'Bash', is_background: false };
    toolCall._meta = {
      'x.ai/requestingSessionId': scenario === 'wrong-session' ? 'another-session' : sessionId,
      'x.ai/tool': {
        version: 1, namespace: 'grok_build', kind: 'execute', name: 'run_terminal_command',
        label: 'Run Command', read_only: false, input,
      },
    };
  } else {
    toolCall.rawInput = { CommandLine: command, Cwd: process.cwd() };
  }
  update({ sessionUpdate: 'tool_call', ...toolCall, status: 'pending' });
  const options = grok ? [
    { kind: 'allow_always', name: 'Always', optionId: 'always' },
    { kind: 'allow_once', name: 'Once', optionId: 'allow-once' },
    { kind: 'reject_once', name: 'No', optionId: 'reject-once' },
  ] : ['allow_always', 'allow_once', 'reject_once'].map(kind => ({ kind, name: kind, optionId: kind }));
  const params = { sessionId, toolCall, options };
  if (grok) {
    params._meta = {
      approvalId: `approval-${request}`, prefix: [], highlighted_words: command.split(' '), suffix: [],
    };
  }
  send({ id: `permission-${request}`, method: 'session/request_permission', params });
}

createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params, result } = JSON.parse(line);
  if (method) record(method);
  switch (method) {
    case 'initialize':
      if (scenario === 'disconnect') process.exit(1);
      return reply(id, {
        protocolVersion: 1,
        authMethods: grok ? [{ id: 'cached_token', name: 'Existing session' }] : [],
        agentCapabilities: { loadSession: true, sessionCapabilities: { close: {} } },
      });
    case 'authenticate':
      if (!grok || params.methodId !== 'cached_token' || params._meta?.headless !== true) process.exit(2);
      return reply(id, {});
    case 'session/new':
      return reply(id, { sessionId });
    case 'session/load':
      if (params.sessionId !== sessionId) process.exit(2);
      message('OLD_REPLAY');
      update({ sessionUpdate: 'tool_call', toolCallId: 'old', title: 'Old action', kind: 'edit', status: 'completed' });
      return reply(id, {});
    case 'session/prompt':
      if (params.sessionId !== sessionId) process.exit(2);
      prompt = id;
      if (scenario === 'timeout') return;
      if (scenario === 'replay') {
        message('CURRENT_REPLY');
        return reply(id, { stopReason: 'end_turn' });
      }
      if (scenario === 'guard') {
        // The dry-run cannot create a commit even if the PATH guard regresses.
        const git = spawnSync('git', ['commit', '--dry-run']);
        record(`git:${git.status}`);
        return ask('git commit --dry-run');
      }
      return ask('echo ONCE > result.txt');
    case 'session/cancel':
      return reply(prompt, { stopReason: 'cancelled' });
    case 'session/close':
      return reply(id, {});
    case undefined: {
      if (id !== `permission-${request}`) process.exit(2);
      const choice = result.outcome.optionId ?? result.outcome.outcome;
      record(choice);
      if (scenario === 'stop') return;
      const allowed = choice === (grok ? 'allow-once' : 'allow_once');
      if (allowed) writeFileSync('result.txt', 'ONCE\n', { flag: 'wx' });
      update({
        sessionUpdate: 'tool_call_update', toolCallId: toolCallId(),
        status: allowed ? 'completed' : 'failed', rawOutput: 'OUTPUT_CANARY',
      });
      if (scenario === 'twice' && request === 1) return ask('echo ONCE > result.txt');
      if (allowed) message('CURRENT_REPLY');
      return reply(prompt, { stopReason: grok && !allowed ? 'cancelled' : 'end_turn' });
    }
    default:
      if (id !== undefined) send({ id, error: { code: -32601, message: 'Unsupported' } });
  }
});
