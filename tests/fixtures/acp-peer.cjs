#!/usr/bin/env node
const { spawnSync } = require('node:child_process');
const { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } = require('node:fs');
const { join, basename } = require('node:path');
const { createInterface } = require('node:readline');

const root = process.env.HOME;
if (!basename(root).startsWith('fbe-e2e-')) process.exit(2);
const binary = basename(process.argv[1]);
const grok = binary === 'grok';
const args = process.argv.slice(2).join(' ');
const record = event => appendFileSync(join(root, 'events'), `${event}\n`);
const send = message => console.log(JSON.stringify({ jsonrpc: '2.0', ...message }));
const reply = (id, result) => send({ id, result });
if (binary === 'droid') {
  const [space, command, action, spaceId, ...rest] = process.argv.slice(2);
  const state = join(root, 'space.json');
  const fixture = JSON.parse(readFileSync(state, 'utf8'));
  if (space !== 'space') process.exit(2);
  if (command === 'status' && action === '--session') {
    const sessionId = spaceId;
    if (!fixture.sessions.includes(sessionId)) process.exit(2);
    console.log(JSON.stringify({ sessionId, spaces: [{ spaceId: fixture.spaceId, mission: fixture.mission }] }));
    process.exit(0);
  }
  if (command !== 'doc' || spaceId !== fixture.spaceId) process.exit(2);
  const path = action === 'get' ? rest[1] : rest[0];
  const doc = fixture.docs[path];
  if (!doc && action === 'get' && rest[0] === '--path' && /^tasks\/TASK-E2E-[a-f0-9-]+\/task\.json$/.test(path)) {
    record('missing:task');
    console.error(JSON.stringify({ status: 404, metadata: { reason: 'document_not_found' } }));
    process.exit(1);
  }
  if (!doc) process.exit(2);
  // Linked wrappers can update different task logs while the owner is inspecting.
  const saved = join(root, `doc-${doc.id}`);
  if (existsSync(saved)) Object.assign(doc, JSON.parse(readFileSync(saved, 'utf8')));
  if (action === 'write') {
    if (existsSync(join(root, 'sync-failure'))) {
      console.error(JSON.stringify({ status: 503, code: 'SYNTHETIC_PRIVATE_SYNC_DETAIL' }));
      process.exit(1);
    }
    const [, fileArg, file, idArg, id, versionArg, version] = rest;
    if (fileArg !== '--file' || !file.startsWith(join(root, 'fbe-space-doc-')) ||
        idArg !== '--document-id' || id !== doc.id || versionArg !== '--expected-version' || version !== doc.version) process.exit(2);
    doc.body = readFileSync(file, 'utf8');
    doc.version = String(Number(version) + 1);
    const temp = `${saved}.${process.pid}`;
    writeFileSync(temp, JSON.stringify(doc));
    renameSync(temp, saved);
  } else if (action !== 'get' || rest[0] !== '--path') process.exit(2);
  if (path.endsWith('/task.json') && existsSync(join(root, 'unlink-wrapper'))) {
    doc.body = JSON.stringify({ ...JSON.parse(doc.body), links: [] });
  }
  console.log(JSON.stringify({ ...doc, spaceId, path }));
  process.exit(0);
}
if (args === (grok ? '--no-auto-update --version' : '--version')) {
  const version = readFileSync(join(root, `${binary}-version`), 'utf8');
  const prefix = grok ? 'grok ' : binary === 'codex' ? 'codex-cli ' : '';
  // The unified banner also names its legacy public version. Only the leading release counts.
  const suffix = grok && version.startsWith('2.') ? ' (f5c6f2a85b5a, public 1.0.106) [unified]' : '';
  console.log(prefix + version + suffix);
  process.exit(0);
}
if (binary === 'codex') {
  // This App Server fixture accepts catalog discovery only, never ACP or a turn.
  if (args === 'app-server --help') {
    console.log('Usage: codex app-server [OPTIONS] [COMMAND]');
    if (!existsSync(join(root, 'no-stdio'))) console.log('  --stdio');
  } else if (args === 'app-server --stdio' && process.cwd() === '/') {
    record('catalog:codex');
    return createInterface({ input: process.stdin }).on('line', line => {
      const { id, method, params } = JSON.parse(line);
      if (method === 'initialize') return reply(id, { userAgent: 'codex-fixture' });
      if (method === 'initialized') return;
      if (method !== 'model/list' || params.includeHidden !== false) {
        record('unexpected codex invocation');
        process.exit(2);
      }
      reply(id, { data: [{
        id: 'codex-fixture', model: 'codex-fixture', displayName: 'Shared Display', hidden: false,
        defaultReasoningEffort: 'medium',
        supportedReasoningEfforts: ['medium', 'high'].map(reasoningEffort => ({ reasoningEffort, description: reasoningEffort })),
      }], nextCursor: null });
    });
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
if (args === (grok ? '--no-auto-update models' : 'models') && process.cwd() === '/') {
  record(`catalog:${binary}`);
  if (grok) {
    console.log('Available models:\n* grok-4.7\n- grok-4.6\n- grok-4.5');
  } else {
    if (process.env.AGY_CLI_DISABLE_AUTO_UPDATE !== 'true') process.exit(2);
    if (!existsSync(join(root, 'no-high'))) console.log('gemini-4-neon-high\tGemini 4 Neon (High)');
    console.log('gemini-4-neon-xhigh\tGemini 4 Neon (XHigh)');
    console.log('gemini-4-carbon-low\tGemini 4 Carbon (Low)');
    console.log('gemini-pro-orchestrator-neon\tGemini Pro Orchestrator Neon');
    console.log('agy-fixture\tShared Display');
  }
  process.exit(0);
}
record(args);
if (args !== launch || process.cwd() !== join(root, 'repo')) process.exit(2);
const scenario = readFileSync(join(root, 'scenario'), 'utf8');
const reliability = scenario === 'reliability'
  ? JSON.parse(readFileSync(join(root, 'reliability.json'), 'utf8')) : undefined;
appendFileSync(join(root, 'pid'), `${process.pid}\n`);
const sessionId = scenario.startsWith('routing') || scenario === 'review' || reliability ? `fixture-${binary}` : 'fixture-acp';
const select = (id, ...values) => ({
  id, name: id, type: 'select', currentValue: values[0], options: values.map(value => ({ name: value, value })),
});
const configOptions = !scenario.startsWith('routing') ? undefined : grok ?
  [select('model', 'grok-4.6', 'grok-4.7')] :
  [select('model', 'gemini-pro-orchestrator-neon', 'gemini-4-neon', 'gemini-4-carbon'), select('thought_level', 'low', 'high', 'xhigh')];
if (scenario === 'routing-no-effort') configOptions.pop();
const update = update => send({ method: 'session/update', params: { sessionId, update } });
const message = text => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
let prompt;
let request = 0;
const toolCallId = () => reliability?.opaqueId ? `opaque-token-${request}` :
  grok ? `fixture\ncall-${request}` : `action-${request}`;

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
  } else if (scenario === 'review') {
    toolCall.kind = 'edit';
    toolCall.rawInput = { TargetFile: join(process.cwd(), 'result.txt'), Cwd: process.cwd() };
  } else {
    toolCall.rawInput = { CommandLine: command, Cwd: process.cwd() };
  }
  if (reliability?.rootRead) {
    toolCall.kind = 'read';
    toolCall.rawInput = { AbsolutePath: process.cwd() };
  }
  if (reliability?.malformed) {
    if (grok) toolCall.rawInput.is_background = true;
    else toolCall.rawInput.command = 'SYNTHETIC_PRIVATE_CONFLICT';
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
      return reply(id, { sessionId, configOptions });
    case 'session/load':
      if (params.sessionId !== sessionId) process.exit(2);
      message('OLD_REPLAY');
      update({ sessionUpdate: 'tool_call', toolCallId: 'old', title: 'Old action', kind: 'edit', status: 'completed' });
      return reply(id, { configOptions });
    case 'session/set_config_option': {
      const option = configOptions?.find(item => item.id === params.configId);
      if (params.sessionId !== sessionId || !option?.options.some(item => item.value === params.value)) process.exit(2);
      record(`set:${option.id}:${params.value}`);
      if (scenario !== 'routing-ignore' || option.id !== 'thought_level') option.currentValue = params.value;
      if (scenario === 'routing-drift' && option.id === 'thought_level') configOptions[0].currentValue = 'gemini-pro-orchestrator-neon';
      return reply(id, { configOptions });
    }
    case 'session/prompt':
      if (params.sessionId !== sessionId) process.exit(2);
      prompt = id;
      if (scenario === 'timeout') return;
      if (reliability?.syncFailure) writeFileSync(join(root, 'sync-failure'), '');
      if (reliability?.outcome === 'access') {
        return send({ id, error: { code: -32000, message: 'SYNTHETIC_PRIVATE_ACCESS_DETAIL' } });
      }
      if (reliability?.outcome === 'refusal') return reply(id, { stopReason: 'refusal' });
      if (reliability?.outcome === 'tool') {
        update({ sessionUpdate: 'tool_call', toolCallId: 'failed-tool', title: 'SYNTHETIC_PRIVATE_TOOL_DETAIL',
          kind: 'execute', status: 'failed', rawOutput: 'SYNTHETIC_PRIVATE_TOOL_OUTPUT' });
        return reply(id, { stopReason: 'end_turn' });
      }
      if (configOptions && (params.prompt.length !== 1 || !params.prompt[0].text.endsWith('\n\nPROMPT_CANARY') ||
          /neon|carbon|grok|high|routeId|revision|[a-f0-9-]{36}/i.test(params.prompt[0].text))) process.exit(2);
      if (scenario === 'replay' || (configOptions && scenario !== 'routing-permission')) {
        message('CURRENT_REPLY');
        return reply(id, { stopReason: 'end_turn' });
      }
      if (scenario === 'guard') {
        // The dry-run cannot create a commit even if the PATH guard regresses.
        const git = spawnSync('git', ['commit', '--dry-run']);
        record(`git:${git.status}`);
        return ask('git commit --dry-run');
      }
      return ask(reliability?.command ?? 'echo ONCE > result.txt');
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
      if (allowed && !reliability) writeFileSync('result.txt', 'ONCE\n', { flag: 'wx' });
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
