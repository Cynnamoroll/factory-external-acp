import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { createDefaultRegistry } from '../src/adapters/registry.js';
import type { HarnessEvent, HarnessRunOptions } from '../src/adapters/types.js';
import { SUPPORTED_VERSIONS } from '../src/adapters/versions.js';
import { assertCodexLifecycle } from './codex-pilot-lifecycle.js';
import { writeCodexPeer } from './fixtures/codex-peer.js';

async function fixture(t: TestContext, scenario: string) {
  const cwd = await mkdtemp(join(tmpdir(), 'fbe-mock-codex-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const binaryPath = await writeCodexPeer(cwd, scenario);
  const registry = createDefaultRegistry(undefined, undefined, { binaryPath, killGraceMs: 150, defaultTimeoutSeconds: 2 });
  const adapter = registry.get('codex');
  assert.equal(adapter.binary, binaryPath);
  const events: HarnessEvent[] = [];
  const run = (options: Partial<HarnessRunOptions> = {}, onEvent?: (e: HarnessEvent) => void) => registry.run('codex', {
    prompt: 'fixture', cwd, extraEnv: { PATH: `${cwd}:/usr/bin` }, ...options,
  }, event => { events.push(event); onEvent?.(event); });
  const trace = async () => (await readFile(join(cwd, 'trace'), 'utf8')).trim().split('\n');
  return { adapter, run, events, trace, cwd };
}

describe('local Codex ACP bridge', () => {
  it('streams an ordinary workspace command, discloses the policy and reopens without history', async t => {
    const { run, events, trace, cwd } = await fixture(t, 'workspace');
    for (const conversationId of [undefined, 'thread-1']) {
      const path = await mkdtemp(join(tmpdir(), conversationId ? 'fresh-guard-' : 'initial-guard-'));
      t.after(() => rm(path, { recursive: true, force: true }));
      const result = await run({ conversationId, extraEnv: { PATH: `${path}:/usr/bin` } });
      assert.equal(result.status, 'success', result.error);
      assert.equal(result.conversationId, 'thread-1');
      assert.equal(result.response, 'Ready now');
      assert.equal(result.toolCalls[0]?.status, 'done');
      assertCodexLifecycle(result, conversationId ? 'resume' : 'new');
      assert.doesNotMatch(JSON.stringify({ result, events }), /PRIVATE|OLD/);
    }
    const lines = await trace();
    for (const [i, method] of ['thread/start', 'thread/resume'].entries()) {
      const [pid, ...methods] = lines.slice(i * 6, i * 6 + 6);
      assert.deepEqual(methods, ['initialize', 'initialized', method, 'turn/start', 'thread/unsubscribe']);
      assert.throws(() => process.kill(Number(pid), 0), { code: 'ESRCH' });
    }
    assert.equal(events.filter(e => e.type === 'text_delta').length, 4);
    assert.ok(events[0]?.type === 'status' && events[0].message?.includes('without prompting'));
  });

  it('rejects unexpected pilot warnings, missing or malformed diagnostics and abnormal exits', async t => {
    const { run } = await fixture(t, 'workspace');
    const result = await run();
    assert.equal(result.status, 'success');
    const notice = result.warnings[0]!;
    const clean = 'ACP exit=0 signal=none sent=none ack=true stdinMs=0 stdoutMs=7 exitMs=7 drained=0';
    const stopped = clean.replace('ack=true', 'ack=false');
    const normal = { ...result, warnings: [notice, clean] };
    assertCodexLifecycle(normal, 'new', true);
    assertCodexLifecycle({ ...result, warnings: [notice, stopped] }, 'stop', true);
    assertCodexLifecycle({ ...result, warnings: [notice] }, 'resume', false);
    assert.throws(() => assertCodexLifecycle(normal, 'new', false));
    assert.throws(() => assertCodexLifecycle(normal, 'stop', true));
    for (const warnings of [
      [notice], [clean, notice], [notice, notice], [notice, clean, clean], [notice, clean, 'unexpected'],
      [notice + ' unexpected', clean], [notice, 'Could not confirm ACP tool process cleanup.'],
      [notice, 'Could not confirm session close. The worker was stopped.'], [notice, stopped],
      [notice, clean + ' unexpected'], [notice, clean.replace('exit=0', 'exit=1')],
      [notice, clean.replace('signal=none', 'signal=SIGKILL')], [notice, clean.replace('sent=none', 'sent=SIGTERM')],
      [notice, clean.replace('stdinMs=0', 'stdinMs=-1')], [notice, clean.replace(' drained=0', '')],
    ]) {
      assert.throws(() => assertCodexLifecycle({ ...result, warnings }, 'resume', true));
    }
    for (const exitCode of [1, null]) {
      assert.throws(() => assertCodexLifecycle({ ...normal, exitCode }, 'new', true));
    }
    assert.throws(() => assertCodexLifecycle({ ...normal, signal: 'SIGTERM' }, 'new', true));
  });

  it('rejects every command approval without invoking a callback, even for repeated requests', async t => {
    const denied = await fixture(t, 'denied');
    const result = await denied.run();
    assert.equal(result.status, 'denied');
    assert.equal(result.deniedActions.length, 1);
    assert.ok((await denied.trace()).includes('cancel'));
    const decline = await fixture(t, 'decline');
    assert.equal((await decline.run()).status, 'partial');
    assert.ok((await decline.trace()).includes('decline'));
    const duplicate = await fixture(t, 'duplicate');
    let calls = 0;
    const rejected = await duplicate.run({ onPermission: async () => { calls++; return 'allow_once'; } });
    assert.equal(calls, 0);
    assert.equal(rejected.deniedActions.length, 1);
    assert.deepEqual((await duplicate.trace()).slice(-3), ['cancel', 'cancel', 'thread/unsubscribe']);
  });

  it('never offers escalations, network, foreign IDs, mismatched commands or forbidden Git', async t => {
    let calls = 0;
    for (const scenario of ['git', 'scope', 'location', 'network', 'changed', 'reason', 'foreign', 'file', 'permissions',
      'persistent', 'unspecified', 'remote', 'stdin', 'subcommand', 'login', 'elicitation', 'legacy', 'unknown']) {
      const { run, trace } = await fixture(t, scenario);
      const result = await run({ onPermission: async () => { calls++; return 'allow_once'; } });
      assert.notEqual(result.status, 'success', scenario);
      const refusals: Record<string, string> = {
        permissions: 'restricted', persistent: 'decline', elicitation: 'decline', legacy: 'abort', unknown: 'unsupported',
      };
      const expected = refusals[scenario] ?? 'cancel';
      assert.ok((await trace()).includes(expected), scenario);
      assert.equal(result.deniedActions.length, 1, scenario);
      assert.doesNotMatch(JSON.stringify(result), /PRIVATE|git push/);
    }
    assert.equal(calls, 0);
  });

  it('reports a declined tool even without a request, but does not call ordinary failures denials', async t => {
    for (const scenario of ['declined', 'toolFailed', 'deniedFailed', 'noItem']) {
      const result = await (await fixture(t, scenario)).run();
      assert.equal(result.status, scenario === 'deniedFailed' ? 'error' : 'partial', scenario);
      assert.equal(result.deniedActions.length, scenario === 'toolFailed' ? 0 : 1, scenario);
    }
  });

  it('keeps non-shell failures and declines generic even when the turn completes normally', async t => {
    for (const [outcome, status] of [
      ['mcpToolCall:failed', 'error'], ['mcpToolCall:failed:text', 'partial'],
      ['dynamicToolCall:completed', 'error'], ['collabAgentToolCall:interrupted', 'error'],
      ['otherTool:declined', 'denied'], ['otherTool:declined:text', 'partial'],
    ] as const) {
      const { run, events } = await fixture(t, `nonShell:${outcome}`);
      const result = await run();
      assert.equal(result.status, status, outcome);
      assert.equal(result.deniedActions.length, outcome.includes('declined') ? 1 : 0);
      assert.deepEqual(result.toolCalls.map(t => [t.name, t.status]), [['other', 'error']]);
      assert.equal(events.filter(e => e.type === 'tool_end' && e.error).length, 1);
      assert.doesNotMatch(JSON.stringify({ result, events }), /PRIVATE|mcpToolCall|dynamicToolCall|collabAgentToolCall/);
    }
  });

  it('requires confirmed controls on start and resume; never falls back to another thread', async t => {
    for (const scenario of ['weak', 'online', 'broaden', 'cwd', 'auto', 'downgrade', 'wrong', 'failed', 'invalid', 'disconnect',
      'tmp', 'tmpdir', 'missing', 'extra', 'sandbox_approval', 'rules', 'skill_approval', 'request_permissions', 'mcp_elicitations']) {
      const { run, trace } = await fixture(t, scenario);
      const resume = ['wrong', 'downgrade', 'failed', 'tmp', 'rules', 'request_permissions', 'missing'].includes(scenario);
      const result = await run(resume ? { conversationId: 'thread-1' } : {});
      assert.equal(result.status, 'error', scenario);
      assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
      const methods = await trace();
      assert.ok(!methods.includes('turn/start'));
      if (resume) assert.ok(!methods.includes('thread/start'));
    }
  });

  it('interrupts a turn if reported settings change after negotiation', async t => {
    const { run, trace } = await fixture(t, 'drift');
    const result = await run();
    assert.equal(result.status, 'error');
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
    assert.ok((await trace()).includes('turn/interrupt'));
  });

  it('interrupts a stopped or timed-out vendor turn, reaping both workers', async t => {
    for (const scenario of ['cancel', 'stall']) {
      const { run, trace } = await fixture(t, scenario);
      const controller = new AbortController();
      const result = await run({ timeoutSeconds: 0.5, signal: controller.signal }, event => {
        if (event.type === 'text_delta') controller.abort();
      });
      assert.equal(result.status, scenario === 'cancel' ? 'cancelled' : 'timeout');
      if (scenario === 'cancel') assertCodexLifecycle(result, 'stop');
      const [pid, ...methods] = await trace();
      assert.ok(methods.includes('turn/interrupt'), scenario);
      assert.ok(!methods.includes('accept'));
      assert.throws(() => process.kill(Number(pid), 0), { code: 'ESRCH' });
    }
  });

  it('rejects settings before dispatch, lists only visible models and avoids starting a thread', async t => {
    const { run, trace, adapter } = await fixture(t, 'simple');
    for (const option of [{ mode: 'default' }, { sandbox: false }, { sandbox: true }, { addDirs: ['/'] },
      { model: 'alternate' }, { effort: 'low' }, { jsonSchema: {} }, { allowShell: true }]) {
      assert.equal((await run(option)).status, 'error');
    }
    await assert.rejects(trace(), { code: 'ENOENT' });
    assert.deepEqual((await adapter.listModels()).map(m => m.id), ['a', 'b']);
    assert.deepEqual((await trace()).slice(1), ['initialize', 'initialized', 'model/list', 'model/list']);
  });

  it('uses the same absolute launcher and PATH for verification and model listing', async t => {
    const { adapter, cwd } = await fixture(t, 'models');
    const path = `${cwd}:/usr/bin`;
    const info = await adapter.checkAvailability({ path });
    assert.equal(info.available, true);
    assert.equal(info.version, SUPPORTED_VERSIONS.codex);
    assert.equal(info.resolvedPath, adapter.binary);
    const models = await adapter.listModels(info);
    assert.deepEqual(models.map(m => m.id), ['a', 'b']);
  });
});
