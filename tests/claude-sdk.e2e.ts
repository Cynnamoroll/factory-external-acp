import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'e2e';
import { plugin, withServer, withWorkspace } from './bundled-mcp.js';
import { installPeer } from './fixtures/claude-sdk.js';

test('SDK via bundled MCP and CLI: catalog, edit, same-session continuation and refusal', async () => {
  await withWorkspace('fixture', async workspace => {
    const { root, cwd, env } = workspace;
    const binary = join(root, 'bin', 'claude');
    const log = join(root, 'sdk-calls');
    await installPeer(binary, log, 'edit');
    const list = JSON.parse(execFileSync(process.execPath, [join(plugin, 'bin', 'cli.mjs'),
      'models', '--provider', 'claude', '--json'], { cwd, env, encoding: 'utf8' }));
    assert.match(JSON.stringify(list), /"test"/);
    await withServer(workspace, async client => {
      const args = { cwd, provider: 'claude', prompt: 'synthetic', skills: [], interactive: false, waitSeconds: 10 };
      const call = async (name: string, extra: Record<string, unknown>) => {
        const result = await client.callTool({ name, arguments: { ...args, ...extra } });
        return JSON.parse((result.content as Array<{ text: string }>)[0]!.text);
      };
      const first = await call('harness_run', { model: 'test', effort: 'low' });
      assert.equal(first.status, 'success', first.error);
      assert.ok(first.conversationId);
      assert.equal(first.model, 'test');
      assert.equal(first.effort, 'low');
      assert.equal(first.toolCalls[0].status, 'done');
      assert.equal(await readFile(join(cwd, 'sample.txt'), 'utf8'), 'fixture');
      assert.ok(first.gitAudit.changedFiles.includes('sample.txt'));
      const second = await call('harness_continue', { conversationId: first.conversationId });
      assert.equal(second.status, 'success');
      assert.equal(second.conversationId, first.conversationId);
      assert.equal(second.effort, 'low');
      assert.match(await readFile(log, 'utf8'), /resume/);
      await installPeer(binary, log, 'wrong');
      const bad = await call('harness_run', { model: 'test' });
      assert.equal(bad.status, 'error');
      assert.match(bad.error ?? '', /rejected the ACP request parameters/);
      assert.doesNotMatch(await readFile(log, 'utf8'), /prompt/);
      await installPeer(binary, log, 'effort-unsupported');
      const badEffort = await call('harness_run', { model: 'test', effort: 'high' });
      assert.equal(badEffort.status, 'error');
      assert.match(badEffort.error ?? '', /rejected the ACP request parameters/);
      assert.doesNotMatch(await readFile(log, 'utf8'), /prompt/);
    });
  });
});
