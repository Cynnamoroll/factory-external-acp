import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'e2e';
import { assertClosed, audit, events, neon, plugin, providers, withWorkspace } from './bundled-mcp.js';
import { conversation, preflight, selection } from './workflow-fixture.js';

test('workflow stops after a denied partial edit or an unexpected file, without a follow-up', async () => {
  for (const scenario of ['partial', 'unexpected']) {
    await withWorkspace('fixture', async workspace => {
      await writeFile(join(workspace.root, 'scenario'), 'routing-workflow-' + scenario);
      const report: string[] = [];
      const run = conversation(workspace, neon, async line => { report.push(line); });
      if (scenario === 'partial') {
        expect(await run).toBe(false);
        expect(report).toContain('antigravity blocked=partial');
        expect(await events(workspace)).toContain('reject_once');
      } else await assert.rejects(run, /Unexpected workspace files/);
      expect(report.filter(line => line.includes('attempt='))).toHaveLength(1);
      expect(await events(workspace)).not.toContain('session/load');
      await assertClosed(workspace);
    });
  }
});

test('candidate workflow preflight is single-pass, exact and rejects conflicting or missing models', async () => {
  await withWorkspace('fixture', async workspace => {
    const report: string[] = [];
    const selected = await preflight(workspace, async line => { report.push(line); });
    expect(selected).toEqual([neon, { provider: 'grok', model: 'grok-4.7' }]);
    expect(report.filter(line => line.endsWith(' catalog'))).toHaveLength(2);
    expect(await events(workspace)).toEqual(['catalog:agy', 'catalog:grok']);
    for (const provider of providers) {
      const row = { provider, id: provider === 'antigravity' ? 'gemini-4-neon-high' : 'grok-4.7',
        isDefault: true, displayName: 'Selected' };
      expect(selection(provider, [])).toBeUndefined();
      expect(selection(provider, [row, row])).toBeUndefined();
      expect(selection(provider, [{ ...row, id: 'other', isDefault: false }])).toBeUndefined();
    }
  });
});

for (const selected of [neon, { provider: 'grok', model: 'grok-4.7' }] as const) {
  test(`${selected.provider} direct candidate: vendor edit without a permission request, resume and audit`, async () => {
    await withWorkspace('fixture', async workspace => {
      await writeFile(join(workspace.root, 'scenario'), 'routing-workflow');
      const report: string[] = [];
      expect(await conversation(workspace, selected, async line => { report.push(line); })).toBe(true);
      expect(report.filter(line => line.includes('attempt='))).toHaveLength(2);
      expect(report.filter(line => line.includes('verified model=') && line.includes('audit=yes'))).toHaveLength(2);
      expect(await readFile(join(workspace.cwd, 'result.txt'), 'utf8')).toBe('SECOND\n');
      const steps = await events(workspace);
      expect(steps.some(line => line.endsWith('once'))).toBe(false);
      expect(steps.filter(line => ['session/new', 'session/load', 'session/prompt'].includes(line)))
        .toEqual(['session/new', 'session/prompt', 'session/load', 'session/prompt']);
      await assertClosed(workspace);
    });
  });
}

test('Grok blocked file and noninteractive command have distinct, safe reasons and no follow-up', async () => {
  for (const [scenario, reason] of [['file', 'request_unrecognized'], ['command', 'review_disabled']]) {
    await withWorkspace('fixture', async workspace => {
      await writeFile(join(workspace.root, 'scenario'), 'routing-workflow-' + scenario);
      const report: string[] = [];
      const result = await conversation(workspace, { provider: 'grok', model: 'grok-4.7' },
        async line => { report.push(line); });
      expect(result).toBe(false);
      expect(report).toContain('grok blocked=denied');
      expect(report).toContain('grok new saved=denied changed=false denials=1');
      expect(await readFile(join(workspace.cwd, 'result.txt'), 'utf8')).toBe('original\n');
      expect(await events(workspace)).not.toContain('session/load');
      expect(report.some(line => line.includes('permission=' + reason))).toBe(true);
      expect(report.join(' ')).not.toMatch(/PRIVATE|result\.txt|ls \.|fixture/);
      expect((await events(workspace)).filter(line => line.endsWith('once'))).toEqual(['reject-once']);
      await assertClosed(workspace);
    });
  }
});

test('bundled CLI discovery, models, run, status, continue and audit share isolated records', async () => {
  await withWorkspace('fixture', async workspace => {
    const { cwd, env, root } = workspace;
    await writeFile(join(root, 'scenario'), 'replay');
    await writeFile(join(root, 'space.json'), JSON.stringify({ sessions: [] }));
    function cli(...args: string[]) {
      const child = spawnSync(process.execPath, [join(plugin, 'bin', 'cli.mjs'), ...args, '--json'],
        { cwd, env, encoding: 'utf8', timeout: 10_000 });
      expect(child.status, args[0]).toBe(0);
      return JSON.parse(child.stdout);
    }
    expect(cli('doctor').providers.map((p: { provider: string }) => p.provider).sort()).toEqual([...providers].sort());
    for (const provider of providers) expect(cli('models', '--provider', provider).count).toBeGreaterThan(0);
    const first = cli('run', '--provider', 'antigravity', 'PROMPT_CANARY');
    expect(first.status).toBe('success');
    const saved = cli('status', first.runId);
    expect(JSON.stringify(saved)).not.toMatch(/PROMPT_CANARY|CURRENT_REPLY/);
    expect(saved.conversationId).toBe(first.record.conversationId);
    const next = cli('continue', '--provider', 'antigravity', '-c', saved.conversationId, 'FOLLOW_UP');
    expect(next.record.conversationId).toBe(saved.conversationId);
    expect(next.status).toBe('success');
    expect(next.runId === first.runId).toBe(false);
    expect(JSON.stringify(next)).not.toMatch(/OLD_REPLAY/);
    expect(cli('audit').allChecksPassed).toBe(true);
    await assertClosed(workspace);
  });
});
