import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { test } from 'e2e';
import { plugin, withServer, withWorkspace, type Workspace } from './bundled-mcp.js';
import { installPeer } from './fixtures/claude-sdk.js';

interface Peer extends Workspace {
  binary: string;
  log: string;
}

async function withPeer(scenario: string, run: (peer: Peer) => Promise<void>) {
  await withWorkspace('fixture', async workspace => {
    const { root, env } = workspace;
    const binary = join(root, 'bin', 'claude');
    const log = join(root, 'sdk-calls');
    await installPeer(binary, log, scenario);
    await run({ ...workspace, env: { ...env, FBE_EXPERIMENTAL_CLAUDE: '1' }, binary, log });
  });
}

function caller(client: Client, cwd: string) {
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    return JSON.parse((result.content as Array<{ text: string }>)[0]!.text);
  };
  const turn = (name: string, extra: Record<string, unknown>) => call(name, {
    cwd, provider: 'claude', prompt: 'synthetic', skills: [], interactive: false, waitSeconds: 10, ...extra,
  });
  return { call, turn };
}

test('SDK via bundled MCP and CLI: catalog, edit, same-session continuation and refusal', async () => {
  await withPeer('edit', async workspace => {
    const { cwd, env, binary, log } = workspace;
    const list = JSON.parse(execFileSync(process.execPath, [join(plugin, 'bin', 'cli.mjs'),
      'models', '--provider', 'claude', '--json'], { cwd, env, encoding: 'utf8' }));
    assert.match(JSON.stringify(list), /"test"/);
    await withServer(workspace, async client => {
      const { turn } = caller(client, cwd);
      const first = await turn('harness_run', { model: 'test', effort: 'low' });
      assert.equal(first.status, 'success', first.error);
      assert.ok(first.conversationId);
      assert.equal(first.model, 'test');
      assert.equal(first.effort, 'low');
      assert.equal(first.toolCalls[0].status, 'done');
      assert.equal(await readFile(join(cwd, 'sample.txt'), 'utf8'), 'fixture');
      assert.ok(first.gitAudit.changedFiles.includes('sample.txt'));
      assert.match(await readFile(log, 'utf8'), /\nok\nedited\n/);
      const second = await turn('harness_continue', { conversationId: first.conversationId });
      assert.equal(second.status, 'success');
      assert.equal(second.conversationId, first.conversationId);
      assert.equal(second.effort, 'low');
      assert.match(await readFile(log, 'utf8'), /resume/);
      for (const [scenario, effort] of [['wrong', undefined], ['effort-unsupported', 'high'], ['effort-capped', 'high']] as const) {
        await installPeer(binary, log, scenario);
        const bad = await turn('harness_run', { model: 'test', effort });
        assert.equal(bad.status, 'error', scenario);
        assert.match(bad.error ?? '', /rejected the ACP request parameters/, scenario);
        assert.doesNotMatch(await readFile(log, 'utf8'), /prompt/, scenario);
      }
    });
  });
});

test('SDK bridge stays unavailable without the opt-in', async () => {
  await withPeer('ok', async ({ cwd, env, log }) => {
    const { FBE_EXPERIMENTAL_CLAUDE: _, ...plain } = env;
    const result = spawnSync(process.execPath, [join(plugin, 'bin', 'cli.mjs'), 'models', '--provider', 'claude', '--json'],
      { cwd, env: plain, encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.equal(await readFile(log, 'utf8'), '');
  });
});

test('SDK bridge forwards skill content inside the prompt', async () => {
  await withPeer('ok', async workspace => {
    const { root, cwd, log } = workspace;
    const skill = join(root, '.factory', 'skills', 'fixture-skill');
    await mkdir(skill, { recursive: true });
    await writeFile(join(skill, 'SKILL.md'), '---\nname: fixture-skill\ndescription: Fixture\n---\nFIXTURE_SKILL_BODY\n');
    await withServer(workspace, async client => {
      const result = await caller(client, cwd).turn('harness_run', { model: 'test', skills: ['fixture-skill'] });
      assert.equal(result.status, 'success', result.error);
      assert.deepEqual(result.appliedSkills, ['fixture-skill']);
      const prompt = await readFile(`${log}.prompt`, 'utf8');
      assert.match(prompt, /FIXTURE_SKILL_BODY/);
      assert.match(prompt, /synthetic/);
    });
  });
});

test('SDK bridge withdraws one review, accepts the next and reports each denial once', async () => {
  await withPeer('permission-withdraw', async workspace => {
    const { cwd, binary, log } = workspace;
    await withServer(workspace, async client => {
      const { call, turn } = caller(client, cwd);
      let reply = await turn('harness_run', { model: 'test', interactive: true });
      const { runId } = reply;
      assert.deepEqual(reply.permission?.paths, [join(cwd, 'first.txt')], reply.error);
      await writeFile(`${log}.withdraw`, '');
      while (reply.status === 'running' || reply.permission?.paths[0] === join(cwd, 'first.txt')) {
        reply = await call('harness_wait', { runId, waitSeconds: 1 });
      }
      assert.deepEqual(reply.permission?.paths, [join(cwd, 'second.txt')], reply.error);
      const { conversationId, requestId, toolCallId } = reply.permission;
      reply = await call('harness_decide', {
        runId, conversationId, requestId, toolCallId, decision: 'allow_once', waitSeconds: 10,
      });
      while (reply.status === 'running') reply = await call('harness_wait', { runId, waitSeconds: 10 });
      assert.match(await readFile(log, 'utf8'), /\ndeny\nallow\n/);
      assert.deepEqual(reply.deniedActions.map((x: { reason: string }) => x.reason), ['request_cancelled']);

      // The peer repeats this denial in its result's permission_denials.
      await installPeer(binary, log, 'permission-deny');
      const denied = await turn('harness_run', { model: 'test' });
      assert.equal(denied.status, 'denied', denied.error);
      assert.equal(denied.deniedActions.length, 1);
      assert.equal(denied.runSignals?.includes('provider_refused') ?? false, false);
    });
  });
});

test('compiled dist loads the SDK, isolates HOME and accepts symlinked workspace and temp paths', async () => {
  await withPeer('ok', async workspace => {
    const { root, env, binary, log } = workspace;
    const home = join(root, 'home');
    const link = join(root, 'link');
    await mkdir(home);
    await mkdir(join(root, 'real', 'repo'), { recursive: true });
    await symlink(join(root, 'real'), link);
    const linked = { ...env, TMPDIR: link };
    const dist = new URL('../dist/index.js', import.meta.url).href;
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
      const [dist, binaryPath, cwd, HOME] = process.argv.slice(1);
      const { createDefaultRegistry } = await import(dist);
      const registry = createDefaultRegistry(undefined, undefined, undefined, { binaryPath });
      const models = await registry.get('claude').listModels();
      const result = await registry.run('claude', { cwd, prompt: 'synthetic', model: 'test', extraEnv: { HOME } });
      console.log(JSON.stringify({ models, result }));
    `, dist, binary, join(link, 'repo'), home], { cwd: root, env: linked, encoding: 'utf8' });
    const { models, result } = JSON.parse(output);
    assert.equal(models[0].resolvedModel, 'claude-test-1');
    assert.equal(result.status, 'success', result.error);
    assert.equal(await readFile(`${log}.home`, 'utf8'), home);
    await withServer({ ...workspace, env: linked }, async client => {
      const turn = await caller(client, join(link, 'repo')).turn('harness_run', { model: 'test' });
      assert.equal(turn.status, 'success', turn.error);
      assert.equal(await readFile(`${log}.home`, 'utf8'), root);
    });
  });
});
