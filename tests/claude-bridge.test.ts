import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { runAcpTurn } from '../src/acp/index.js';
import { launchArgs } from '../src/acp/settings.js';
import { ClaudeAdapter } from '../src/adapters/claude.js';
import { createDefaultRegistry } from '../src/adapters/registry.js';
import { isClaudeSettingsPath } from '../src/acp/protected-paths.js';
import { catalog, confirmedModel } from '../src/claude/models.js';
import { installPeer } from './fixtures/claude-sdk.js';

async function fixture(t: TestContext, scenario: string) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'sdk-fixture-')));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const binaryPath = join(dir, 'claude');
  const log = join(dir, 'calls');
  await installPeer(binaryPath, log, scenario);
  const adapter = new ClaudeAdapter({binaryPath, killGraceMs: 100});
  return { adapter, log, calls: () => readFile(log, 'utf8'),
    options: {cwd:dir, prompt:'synthetic', model:'test', timeoutSeconds:4} };
}

test('Claude stays disabled by default and requires an exact opt-in', t => {
  const original = process.env.FBE_EXPERIMENTAL_CLAUDE;
  t.after(() => {
    if (original === undefined) delete process.env.FBE_EXPERIMENTAL_CLAUDE;
    else process.env.FBE_EXPERIMENTAL_CLAUDE = original;
  });
  delete process.env.FBE_EXPERIMENTAL_CLAUDE;
  assert.equal(createDefaultRegistry().has('claude'), false);
  for (const value of ['', '0', 'true']) {
    process.env.FBE_EXPERIMENTAL_CLAUDE = value;
    assert.equal(createDefaultRegistry().has('claude'), false, value);
  }
  process.env.FBE_EXPERIMENTAL_CLAUDE = '1';
  assert.equal(createDefaultRegistry().has('claude'), true);
});

test('Claude registry options stay fourth and the retired third position never enables Claude', t => {
  const original = process.env.FBE_EXPERIMENTAL_CLAUDE;
  t.after(() => {
    if (original === undefined) delete process.env.FBE_EXPERIMENTAL_CLAUDE;
    else process.env.FBE_EXPERIMENTAL_CLAUDE = original;
  });
  const options = { binaryPath: '/opt/fixture/claude', defaultTimeoutSeconds: 42 };
  for (const flag of [undefined, '1']) {
    if (flag === undefined) delete process.env.FBE_EXPERIMENTAL_CLAUDE;
    else process.env.FBE_EXPERIMENTAL_CLAUDE = flag;
    const adapter = createDefaultRegistry(undefined, undefined, undefined, options).get('claude') as ClaudeAdapter;
    assert.equal(adapter.binary, options.binaryPath, flag);
    assert.equal(adapter.defaultTimeoutSeconds, 42, flag);
  }
  delete process.env.FBE_EXPERIMENTAL_CLAUDE;
  const legacy = [undefined, undefined, { binaryPath: '/opt/fixture/retired' }] as unknown as
    Parameters<typeof createDefaultRegistry>;
  assert.equal(createDefaultRegistry(...legacy).has('claude'), false);
});

test('Claude registry accepts only the SDK launch and rejects unverifiable settings', () => {
  const registry = createDefaultRegistry(undefined, undefined, undefined, {});
  const a = registry.get('claude');
  assert.equal(a.agentLabel, '[Claude]');
  for (const bad of [{agentLabel:'[Other]'}, {launch:{command:'claude',args:['--print']}}]) {
    assert.throws(() => registry.register(Object.assign(new ClaudeAdapter(), bad)));
  }
  for (const bad of [{mode:'plan'}, {sandbox:false}, {addDirs:['/tmp']}, {model:undefined,effort:'low'}, {effort:'none'}, {conversationId:'name'}]) {
    assert.throws(() => launchArgs(a, {cwd:'/tmp',prompt:'test',model:'test',...bad}));
  }
});

test('SDK catalog comes only from the probed launcher without prompts', async t => {
  const {adapter,calls}=await fixture(t,'catalog');
  const info=await adapter.checkAvailability();
  assert.equal(info.acpBridge,'local-agent-sdk');
  assert.equal(await calls(),'');
  const models=await adapter.listModels(info);
  assert.deepEqual(models.map(m=>m.id),['test']);
  assert.equal(models[0]?.displayName,'Test 1');
  assert.equal(models[0]?.resolvedModel,'claude-test-1');
  assert.deepEqual(models[0]?.supportedEfforts,['low','medium','high','xhigh','max']);
  assert.doesNotMatch(await calls(),/prompt/);
});

test('verified SDK session accepts the resolved model ID unambiguously', async t => {
  const { adapter, options } = await fixture(t, 'ok');
  const result = await runAcpTurn(adapter, { ...options, model: 'claude-test-1' });
  assert.equal(result.status, 'success', result.error);
  assert.equal(result.model, 'claude-test-1');
});

test('SDK confirms an advertised model ID before another alias that resolves to it', () => {
  const rows = catalog([
    { value: 'model-x', displayName: 'X', description: '', resolvedModel: 'model-y',
      supportsEffort: true, supportedEffortLevels: ['low'] },
    { value: 'another-alias', displayName: 'Alias', description: '', resolvedModel: 'model-x',
      supportsEffort: true, supportedEffortLevels: ['high'] },
  ]);
  const confirm = (wire: string, requested?: string, effort?: string) =>
    confirmedModel(rows, wire, requested, effort, message => new Error(message))
      .map(option => 'currentValue' in option && option.currentValue);
  assert.deepEqual(confirm('model-y', 'model-x', 'low'), ['model-x', 'low']);
  assert.throws(() => confirm('model-y', 'model-x', 'high'), /effort/);
  assert.throws(() => confirm('model-x', 'model-x'), /model/);
  assert.deepEqual(confirm('model-x', 'another-alias', 'high'), ['another-alias', 'high']);
  assert.deepEqual(confirm('model-y', 'model-y', 'low'), ['model-y', 'low']);
  assert.deepEqual(confirm('model-x'), ['another-alias']);
});

test('SDK rejects a default model that the catalog does not advertise', async t => {
  const { adapter, options, calls } = await fixture(t, 'ok');
  const result = await runAcpTurn(adapter, { ...options, model: undefined });
  assert.equal(result.status, 'error');
  assert.equal(result.model, undefined);
  assert.doesNotMatch(await calls(), /prompt/);
});

test('SDK worker accepts a symlinked workspace', async t => {
  const { adapter, options } = await fixture(t, 'ok');
  const link = join(options.cwd, 'link');
  await mkdir(join(options.cwd, 'repo'));
  await symlink(join(options.cwd, 'repo'), link);
  const result = await runAcpTurn(adapter, { ...options, cwd: link });
  assert.equal(result.status, 'success', result.error);
});

test('SDK worker receives allowed overrides and removals, never API-key overrides', async t => {
  const { adapter, options, log } = await fixture(t, 'ok');
  for (const HOME of [join(options.cwd, 'home'), undefined]) {
    // The fixture exits if either key reaches it.
    const result = await runAcpTurn(adapter, { ...options, extraEnv: {
      HOME, ANTHROPIC_API_KEY: 'fixture', ANTHROPIC_AUTH_TOKEN: 'fixture',
    } });
    assert.equal(result.status, 'success', result.error);
    assert.equal(await readFile(`${log}.home`, 'utf8'), HOME ?? '');
  }
});

test('verified SDK session starts and resumes with a real SDK and a fixture CLI', async t => {
  const {adapter,options,calls}=await fixture(t,'ok');
  const result=await runAcpTurn(adapter,{...options,beforePrompt:async () => {
    assert.doesNotMatch(await calls(),/prompt/);
  }});
  assert.equal(result.status,'success',JSON.stringify([result.error,result.exitCode,await calls()]));
  assert.equal(result.response,'OK');
  assert.equal(result.model,'test');
  assert.equal(result.effort,undefined);
  assert.equal(result.usage?.totalTokens,10);
  assert.ok(result.conversationId);
  const again=await runAcpTurn(adapter,{...options,conversationId:result.conversationId});
  assert.equal(again.status,'success');
  assert.equal(again.conversationId,result.conversationId);
  assert.match(await calls(),/resume/);
});

test('SDK streams text exactly once and cancels an active query', async t => {
  for (const scenario of ['stream', 'stop']) {
    const { adapter, options } = await fixture(t, scenario);
    const controller = new AbortController();
    const chunks: string[] = [];
    const result = await runAcpTurn(adapter, { ...options, signal: controller.signal }, event => {
      if (event.type === 'text_delta') {
        chunks.push(event.text);
        if (scenario === 'stop') controller.abort();
      }
    });
    assert.equal(result.status, scenario === 'stop' ? 'cancelled' : 'success');
    if (scenario === 'stream') assert.deepEqual(chunks, ['O', 'K']);
  }
});

test('SDK reconciles streamed and snapshot blocks without echoes or child events', async t => {
  const { adapter, options } = await fixture(t, 'mixed');
  const result = await runAcpTurn(adapter, options);
  assert.equal(result.status, 'success');
  assert.equal(result.response, 'OK!OK');
  assert.deepEqual(result.toolCalls, []);
});

test('SDK confirms reasoning effort before the prompt and detects later drift with hooks', async t => {
  for (const level of ['low', 'max']) {
    const { adapter, options, calls } = await fixture(t, 'ok');
    const result = await runAcpTurn(adapter, { ...options, effort: level });
    assert.equal(result.status, 'success', JSON.stringify([level, result.error, await calls()]));
    assert.equal(result.effort, level);
    assert.match(await calls(), new RegExp('effort:' + level));
  }
  for (const [scenario, effort, expectPrompt] of [
    ['effort-unsupported', 'high', false],
    ['effort-capped', 'high', false],
    ['effort-unreported', 'high', false],
    ['effort-downgrade', 'high', true],
    ['effort-pre-downgrade', 'high', true],
    ['effort-missing-stop', 'high', true],
    ['permission-deny-downgrade', 'high', true],
  ] as const) {
    const { adapter, options, calls } = await fixture(t, scenario);
    const result = await runAcpTurn(adapter, { ...options, effort });
    assert.equal((await calls()).includes('prompt'), expectPrompt, scenario);
    assert.equal(result.status, 'error', scenario + ': ' + result.error);
    assert.equal(result.effort, undefined, scenario);
    if (scenario === 'effort-pre-downgrade') assert.match(await calls(), /block/);
  }
  const { adapter, options } = await fixture(t, 'permission-deny');
  const denied = await runAcpTurn(adapter, { ...options, effort: 'high', onPermission: async () => 'deny' });
  assert.equal(denied.status, 'denied', denied.error);
  assert.equal(denied.effort, 'high');
});

test('SDK forwards eligible canUseTool requests through ACP review once without granting always', async t => {
  {
    const { adapter, options, calls } = await fixture(t, 'permission-allow');
    const seen: Array<{ kind: string; paths: string[] }> = [];
    const result = await runAcpTurn(adapter, { ...options, onPermission: async req => {
      seen.push({ kind: req.kind, paths: req.paths });
      return 'allow_once';
    } });
    assert.equal(result.status, 'success', result.error);
    assert.equal(result.deniedActions.length, 0);
    assert.deepEqual(seen, [{ kind: 'edit', paths: [join(options.cwd, 'ok.txt')] }]);
    const trace = await calls();
    assert.match(trace, /\nallow\n/);
    assert.doesNotMatch(trace, /updatedPermissions/);
  }
  {
    const { adapter, options, calls } = await fixture(t, 'permission-deny');
    let asked = 0;
    const result = await runAcpTurn(adapter, { ...options, onPermission: async () => { asked++; return 'deny'; } });
    assert.equal(asked, 1);
    assert.equal(result.status, 'denied');
    assert.equal(result.deniedActions.length, 1);
    assert.equal(result.deniedActions[0]?.reason, 'review_not_approved');
    assert.equal(result.signals, undefined);
    assert.match(await calls(), /\ndeny\n/);
  }
  {
    const { adapter, options } = await fixture(t, 'permission-search');
    const seen: Array<{ kind: string; paths: string[] }> = [];
    const result = await runAcpTurn(adapter, { ...options, onPermission: async req => {
      seen.push({ kind: req.kind, paths: req.paths });
      return 'allow_once';
    } });
    assert.equal(result.status, 'success', result.error);
    assert.deepEqual(seen, [{ kind: 'read', paths: [options.cwd] }]);
  }
  {
    const { adapter, options, calls } = await fixture(t, 'permission-ineligible');
    let asked = 0;
    const result = await runAcpTurn(adapter, { ...options, onPermission: async () => { asked++; return 'allow_once'; } });
    assert.equal(asked, 0);
    assert.equal(result.status, 'denied');
    assert.equal(result.deniedActions.length, 1);
    assert.equal(result.deniedActions[0]?.reason, 'request_ineligible');
    assert.match(await calls(), /\ndeny\n/);
  }
});

test('Claude settings writes are blocked before review, directly and through links', async t => {
  for (const [scenario, answer] of [['settings', /\nblock\n/], ['permission-settings', /\ndeny\n/]] as const) {
    const { adapter, options, calls } = await fixture(t, scenario);
    let asked = 0;
    const result = await runAcpTurn(adapter, { ...options, onPermission: async () => { asked++; return 'allow_once'; } });
    assert.equal(asked, 0, scenario);
    assert.equal(result.status, 'denied', scenario);
    assert.deepEqual(result.deniedActions, [{ action: 'edit', reason: 'request_ineligible' }], scenario);
    assert.match(await calls(), answer);
  }
  const { options: { cwd } } = await fixture(t, 'ok');
  await mkdir(join(cwd, '.claude'));
  await mkdir(join(cwd, 'real/.claude/child'), { recursive: true });
  await symlink('.claude', join(cwd, 'alias'));
  await symlink('real/.claude/child', join(cwd, 'child'));
  await symlink('.claude/settings.json', join(cwd, 'dangling'));
  for (const path of ['.claude/settings.json', '.claude/x/../settings.local.json', '.CLAUDE/Settings.json',
    'nested/.claude/settings.json', 'alias/settings.json', 'dangling',
    'child/../settings.json', join(cwd, 'new') + '/../child/./../settings.local.json']) {
    assert.equal(isClaudeSettingsPath(cwd, path), true, path);
  }
  for (const path of ['settings.json', '.claude/notes.md', '.claude/settings.json.md', 'new/settings.json',
    'child/../notes.md', 'child/../../settings.json']) {
    assert.equal(isClaudeSettingsPath(cwd, path), false, path);
  }
});

test('PreToolUse blocks a settings write through a link and its parent', async t => {
  const { adapter, options, calls } = await fixture(t, 'settings-link');
  await mkdir(join(options.cwd, 'real/.claude/child'), { recursive: true });
  await symlink('real/.claude/child', join(options.cwd, 'alias'));
  const result = await runAcpTurn(adapter, options);
  assert.equal(result.status, 'denied', result.error);
  assert.deepEqual(result.deniedActions, [{ action: 'edit', reason: 'request_ineligible' }]);
  assert.match(await calls(), /\nblock\n/);
});

test('PreToolUse lets an ordinary workspace edit run without review', async t => {
  const { adapter, options, calls } = await fixture(t, 'edit');
  const result = await runAcpTurn(adapter, { ...options, onPermission: async () => assert.fail('No review expected') });
  assert.equal(result.status, 'success', result.error);
  assert.deepEqual(result.toolCalls.map(call => call.status), ['done']);
  assert.deepEqual(result.deniedActions, []);
  assert.equal(await readFile(join(options.cwd, 'sample.txt'), 'utf8'), 'fixture');
  assert.match(await calls(), /\nok\nedited\n/);
});

test('a denied action never hides a terminal SDK error', async t => {
  for (const [scenario, effort, reason] of [
    ['denied-error', undefined, 'request_ineligible'],
    ['denied-error', 'high', 'request_ineligible'],
    ['permission-deny-error', undefined, 'review_not_approved'],
  ] as const) {
    const { adapter, options } = await fixture(t, scenario);
    const result = await runAcpTurn(adapter, { ...options, effort, onPermission: async () => 'deny' });
    assert.equal(result.status, 'error', scenario);
    assert.match(result.error ?? '', /request failed/, scenario);
    assert.deepEqual(result.deniedActions.map(action => action.reason), [reason], scenario);
    assert.equal(result.signals?.includes('provider_refused') ?? false, false, scenario);
  }
});

test('SDK withdraws one review and still reviews the next request', async t => {
  const { adapter, options, log, calls } = await fixture(t, 'permission-withdraw');
  const seen: Array<{ paths: string[]; signal: AbortSignal }> = [];
  let abortedAtSecond: [boolean, boolean] | undefined;
  const result = await runAcpTurn(adapter, { ...options, onPermission: (request, signal) => {
    seen.push({ paths: request.paths, signal });
    if (seen.length === 1) return writeFile(`${log}.withdraw`, '').then(() => new Promise<never>(() => {}));
    abortedAtSecond = [seen[0]!.signal.aborted, signal.aborted];
    return Promise.resolve('allow_once');
  } });
  assert.deepEqual(seen.map(({ paths }) => paths), [[join(options.cwd, 'first.txt')], [join(options.cwd, 'second.txt')]]);
  assert.deepEqual(abortedAtSecond, [true, false]);
  assert.match(await calls(), /\ndeny\nallow\n/);
  assert.equal(result.status, 'denied', result.error);
  assert.deepEqual(result.deniedActions, [{ action: 'edit', reason: 'request_cancelled' }]);
});

test('only a provider refusal is reported as one', async t => {
  const { adapter, options } = await fixture(t, 'refusal');
  const result = await runAcpTurn(adapter, options);
  assert.equal(result.status, 'partial');
  assert.deepEqual(result.signals, ['provider_refused']);
  assert.deepEqual(result.deniedActions, []);
});

for (const scenario of ['missing','wrong','hooks','foreign','stale','drift','denied','hook','permission','os','broken','wait']) {
  test('SDK contract: '+scenario,async t=>{
    const {adapter,options,calls}=await fixture(t,scenario);
    const result=await runAcpTurn(adapter,{...options,timeoutSeconds:scenario==='wait'?1:4});
    const before=['missing','wrong','hooks'].includes(scenario);
    assert.equal((await calls()).includes('prompt'),!before,await calls());
    const denial=['denied','hook','permission'].includes(scenario);
    if(scenario==='hook')assert.match(await calls(),/block/);
    if(scenario==='permission')assert.match(await calls(),/deny/);
    const status=scenario==='wait'?'timeout':['hook','permission'].includes(scenario)?'denied':['denied','os'].includes(scenario)?'partial':'error';
    assert.equal(result.status,status,JSON.stringify([result.error,result.exitCode,await calls()]));
    assert.equal(result.deniedActions.length,denial?1:0);
    if(denial)assert.equal(result.signals?.includes('provider_refused')??false,false);
    if(scenario==='foreign')assert.equal(result.response,'');
  });
}
