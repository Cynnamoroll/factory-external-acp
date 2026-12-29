import assert from 'node:assert/strict';
import { link, readFile, rename, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'e2e';
import { assertClosed, events, type Turn, withWorkspace } from './bundled-mcp.js';
import { command, commandFixture, script } from './grok-command.js';
import { conversation, disposable, projection } from './workflow-fixture.js';

const grok = { provider: 'grok', model: 'grok-4.7' } as const;

test('workflow helpers refuse non-fixture provider paths before starting a turn', async () => {
  await withWorkspace('fixture', async workspace => {
    const invalid = { ...workspace, env: { ...workspace.env, PATH: join(workspace.root, 'not-the-fake-bin') } };
    await assert.rejects(conversation(invalid, grok, async () => {}, 'command'), /Isolated fake providers required/);
    await assert.rejects(readFile(join(workspace.cwd, 'result.txt')), { code: 'ENOENT' });
  });
});

for (const mode of ['extra', 'missing', 'split']) {
  test(`Grok strict command follow-up recall: ${mode}`, async () => {
    const report: string[] = [];
    const log = async (line: string) => { report.push(line); };
    await disposable('command', log, async workspace => {
      await writeFile(join(workspace.root, 'scenario'), 'routing-script-' + mode);
      assert.equal(await conversation(workspace, grok, log, 'command'), mode === 'split');
      assert.equal(await readFile(join(workspace.cwd, 'result.txt'), 'utf8'), 'SECOND\n');
      assert.ok(report.includes('grok resume settings=confirmed edit=true audit=yes cleanup=yes'));
      assert.equal(report.filter(line => line.includes('verified model=')).length, mode === 'split' ? 2 : 1);
      if (mode !== 'split') {
        assert.ok(report.includes('grok resume stopped=recall-' + (mode === 'extra' ? 'extra-text' : 'missing')));
      }
      const wire = await events(workspace);
      assert.equal(wire.filter(line => line === 'session/prompt').length, 2);
      assert.equal(wire.filter(line => line === 'allow-once').length, 2);
      await assertClosed(workspace);
    });
    assert.ok(report.includes('command final-audit=true') && report.includes('command workspace-removed=true'));
    assert.doesNotMatch(report.join(' '), /PRIVATE|[a-f0-9-]{36}/);
  });
}

test('command gate refuses swaps, links, extra args, stale decisions and incorrect bindings', async () => {
  await withWorkspace('fixture', async workspace => {
    const { cwd } = workspace;
    const file = join(cwd, 'result.txt');
    await writeFile(file, 'original\n');
    const fixture = await commandFixture(workspace);
    const permission = { requestId: 'request', toolCallId: 'tool', conversationId: 'session', command,
      cwd, kind: 'execute', paths: [], expiresAt: new Date(Date.now() + 60_000).toISOString() };
    const turn = { status: 'permission_required', runId: 'run', provider: 'grok', agentLabel: '[Grok]', cwd,
      workstreamSync: { enabled: false, errors: [] }, conversationId: 'session', permission } as unknown as Turn;
    for (const changes of [{ command: command + ' second.cjs' }, { paths: ['file'] }, { kind: 'edit' },
      { cwd: '/' }, { conversationId: 'other' }, { expiresAt: new Date(0).toISOString() }]) {
      await assert.rejects(fixture.authorize({ ...turn, permission: { ...permission, ...changes } }, 'run'));
    }
    await assert.rejects(fixture.authorize(turn, 'other'));
    await assert.rejects(fixture.authorize({ ...turn, provider: 'antigravity' }, 'run'));
    await writeFile(file, 'unexpected\n');
    await assert.rejects(fixture.authorize(turn, 'run'));
    await writeFile(file, 'original\n');
    await fixture.authorize(turn, 'run');
    await assert.rejects(fixture.authorize(turn, 'run'));
    await writeFile(file, 'FIRST\n');
    const prior = { ...turn, status: 'success' };
    const next = { ...turn, runId: 'next' };
    await assert.rejects(fixture.authorize(next, 'next', prior));
    await assert.rejects(fixture.authorize({ ...next, permission: { ...permission, requestId: 'new' } },
      'next', { ...prior, conversationId: 'other' }));
  });
  for (const file of ['check.cjs', 'result.txt']) {
    for (const tamper of ['symlink', 'copy', 'link']) {
      await withWorkspace('fixture', async workspace => {
        await writeFile(join(workspace.cwd, 'result.txt'), 'original\n');
        const fixture = await commandFixture(workspace);
        const path = join(workspace.cwd, file);
        const other = join(workspace.root, file);
        if (tamper === 'link') await link(path, other);
        else {
          await rename(path, other);
          if (tamper === 'symlink') await symlink(other, path);
          else await writeFile(path, file === 'check.cjs' ? script : 'original\n', { mode: file === 'check.cjs' ? 0o400 : 0o644 });
        }
        await assert.rejects(fixture.verify('original\n'));
      });
    }
  }
});

for (const mode of ['auto', 'duplicate']) {
  test(`command ${mode} does not initiate another turn`, async () => {
    const report: string[] = [];
    await disposable('command', async line => { report.push(line); }, async workspace => {
      await writeFile(join(workspace.root, 'scenario'), 'routing-script-' + mode);
      const outcome = conversation(workspace, grok, async line => { report.push(line); }, 'command');
      if (mode === 'duplicate') await assert.rejects(outcome, /Unexpected permission request/);
      else assert.equal(await outcome, false);
      const wire = await events(workspace);
      assert.equal(wire.filter(line => line === 'allow-once').length, mode === 'auto' ? 0 : 1);
      assert.equal(wire.filter(line => line === 'session/prompt').length, 1);
      assert.ok(!wire.includes('session/load'));
      await assertClosed(workspace);
    });
    assert.ok(report.includes('command workspace-removed=true'));
  });
}

test('projection equality checks the complete saved list and discloses only fixed categories', () => {
  const failed = { name: 'Tool action', status: 'error' } as const;
  assert.deepEqual(projection([failed], [{ ...failed }]), { category: 'generic', equal: true });
  assert.deepEqual(projection([failed], [{ ...failed, stepIndex: 2 }]), { category: 'generic', equal: false });
  assert.deepEqual(projection([{ ...failed, name: 'PRIVATE' }], []), { category: 'other', equal: false });
  assert.deepEqual(projection(undefined, undefined), { category: 'missing', equal: false });
});

test('failed fixture still gets final repository and removal checks', async () => {
  const report: string[] = [];
  await assert.rejects(disposable('command', async line => { report.push(line); }, async () => {
    throw new Error('Synthetic failure');
  }), /Synthetic failure/);
  assert.deepEqual(report, ['command final-audit=true', 'command workspace-removed=true']);
});
