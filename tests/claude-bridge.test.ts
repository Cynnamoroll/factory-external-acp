import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { runAcpTurn } from '../src/acp/index.js';
import { launchArgs } from '../src/acp/settings.js';
import { ClaudeAdapter } from '../src/adapters/claude.js';
import { createDefaultRegistry } from '../src/adapters/registry.js';
import { installPeer } from './fixtures/claude-sdk.js';

async function fixture(t: TestContext, scenario: string) {
  const dir = await mkdtemp(join(tmpdir(), 'sdk-fixture-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const binaryPath = join(dir, 'claude');
  const log = join(dir, 'calls');
  await installPeer(binaryPath, log, scenario);
  const adapter = new ClaudeAdapter({binaryPath, killGraceMs: 100});
  return { adapter, calls: () => readFile(log, 'utf8'),
    options: {cwd:dir, prompt:'synthetic', model:'test', timeoutSeconds:4} };
}

test('Claude registry accepts only the SDK launch and rejects unverifiable settings', () => {
  const registry = createDefaultRegistry();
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
  assert.deepEqual(models[0]?.supportedEfforts,['low','medium','high','xhigh','max']);
  assert.doesNotMatch(await calls(),/prompt/);
});

test('verified SDK session accepts the resolved model ID unambiguously', async t => {
  const { adapter, options } = await fixture(t, 'ok');
  const result = await runAcpTurn(adapter, { ...options, model: 'claude-test-1' });
  assert.equal(result.status, 'success', result.error);
  assert.equal(result.model, 'claude-test-1');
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

test('SDK verifies requested reasoning effort via PreToolUse and Stop hooks', async t => {
  for (const level of ['low', 'max']) {
    const { adapter, options, calls } = await fixture(t, 'ok');
    const result = await runAcpTurn(adapter, { ...options, effort: level });
    assert.equal(result.status, 'success', JSON.stringify([level, result.error, await calls()]));
    assert.equal(result.effort, level);
    assert.match(await calls(), new RegExp('effort:' + level));
  }
  for (const [scenario, effort, expectPrompt] of [
    ['effort-unsupported', 'high', false],
    ['effort-downgrade', 'high', true],
    ['effort-pre-downgrade', 'high', true],
    ['effort-missing-stop', 'high', true],
  ] as const) {
    const { adapter, options, calls } = await fixture(t, scenario);
    const result = await runAcpTurn(adapter, { ...options, effort });
    assert.equal((await calls()).includes('prompt'), expectPrompt, scenario);
    assert.equal(result.status, 'error', scenario + ': ' + result.error);
    assert.equal(result.effort, undefined, scenario);
    if (scenario === 'effort-pre-downgrade') assert.match(await calls(), /block/);
  }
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
    if(scenario==='foreign')assert.equal(result.response,'');
  });
}
