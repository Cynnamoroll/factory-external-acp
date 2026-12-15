import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'e2e';
import { assertClosed, audit, call, events, neon, plugin, providers, settle, withServer, withWorkspace,
  type Turn, type Workspace } from './bundled-mcp.js';
import { writeCodexPeer } from './fixtures/codex-peer.js';
import { conversation, preflight, selection } from './workflow-fixture.js';

async function peer(workspace: Workspace, scenario: string) {
  const bin = join(workspace.root, 'bin');
  if (workspace.env.PATH !== bin || workspace.env.HOME !== workspace.root) throw new Error('Not isolated');
  await writeCodexPeer(bin, scenario);
  return async () => (await readFile(join(bin, 'trace'), 'utf8')).trim().split('\n');
}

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
    const trace = await peer(workspace, 'workflow');
    const report: string[] = [];
    const selected = await preflight(workspace, async line => { report.push(line); });
    expect(selected).toEqual([neon, { provider: 'grok', model: 'grok-4.7' }, { provider: 'codex', model: 'a' }]);
    expect(report.filter(line => line.endsWith(' catalog'))).toHaveLength(3);
    expect(await events(workspace)).toEqual(['catalog:agy', 'catalog:grok']);
    expect((await trace()).slice(1)).toEqual(['initialize', 'initialized', 'model/list', 'model/list']);
    for (const provider of providers) {
      const row = { provider, id: provider === 'antigravity' ? 'gemini-4-neon-high' : 'grok-4.7',
        isDefault: true, displayName: 'Selected' };
      expect(selection(provider, [])).toBeUndefined();
      expect(selection(provider, [row, row])).toBeUndefined();
      expect(selection(provider, [{ ...row, id: 'other', isDefault: false }])).toBeUndefined();
      if (provider === 'codex') expect(selection(provider, [row, { ...row, id: 'other' }])).toBeUndefined();
    }
  });
});

for (const selected of [neon, { provider: 'grok', model: 'grok-4.7' }, { provider: 'codex', model: 'a' }] as const) {
  test(`${selected.provider} direct candidate: vendor edit without a permission request, resume and audit`, async () => {
    await withWorkspace('fixture', async workspace => {
      const trace = await peer(workspace, 'workflow');
      await writeFile(join(workspace.root, 'scenario'), 'routing-workflow');
      const report: string[] = [];
      expect(await conversation(workspace, selected, async line => { report.push(line); })).toBe(true);
      expect(report.filter(line => line.includes('attempt='))).toHaveLength(2);
      expect(report.filter(line => line.includes('verified model=') && line.includes('audit=yes'))).toHaveLength(2);
      expect(await readFile(join(workspace.cwd, 'result.txt'), 'utf8')).toBe('SECOND\n');
      if (selected.provider === 'codex') {
        const lines = await trace();
        expect(lines.filter(line => line.startsWith('thread/'))).toEqual([
          'thread/start', 'thread/unsubscribe', 'thread/resume', 'thread/unsubscribe',
        ]);
        await writeFile(join(workspace.root, 'pid'), lines.filter(line => /^\d+$/.test(line)).join('\n'));
      } else {
        const steps = await events(workspace);
        expect(steps.some(line => line.endsWith('once'))).toBe(false);
        expect(steps.filter(line => ['session/new', 'session/load', 'session/prompt'].includes(line)))
          .toEqual(['session/new', 'session/prompt', 'session/load', 'session/prompt']);
      }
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

for (const [scenario, first, second] of [['effort', 'absent', 'medium'], ['none', 'none', 'none'],
  ['stable', 'medium', 'medium']]) {
  test(`Codex keeps effort unrequested: ${first} to ${second}`, async () => {
    await withWorkspace('fixture', async workspace => {
      const trace = await peer(workspace, 'workflow-' + scenario);
      const report: string[] = [];
      expect(await conversation(workspace, { provider: 'codex', model: 'a' },
        async line => { report.push(line); })).toBe(true);
      expect(report).toContain('codex new requested=absent pin=absent reported=' + first);
      expect(report).toContain('codex resume requested=absent pin=' + first + ' reported=' + second);
      expect(await readFile(join(workspace.cwd, 'result.txt'), 'utf8')).toBe('SECOND\n');
      expect((await trace()).filter(line => line === 'turn/start')).toHaveLength(2);
    });
  });
}

for (const scenario of ['changed', 'removed', 'unsupported']) {
  test(`Codex refuses ${scenario} default before sending follow-up work`, async () => {
    await withWorkspace('fixture', async workspace => {
      const trace = await peer(workspace, 'workflow-' + scenario);
      const report: string[] = [];
      await assert.rejects(conversation(workspace, { provider: 'codex', model: 'a' }, async line => { report.push(line); }));
      expect(report).toContain('codex resume saved=error changed=false denials=0');
      expect(await readFile(join(workspace.cwd, 'result.txt'), 'utf8')).toBe('FIRST\n');
      const lines = await trace();
      expect(lines).toContain('thread/resume');
      expect(lines.filter(line => line === 'turn/start')).toHaveLength(1);
    });
  });
}

for (const [scenario, stage] of [['recall', 'recall-missing'], ['extra', 'recall-extra-text'],
  ['edit', 'fixture-content'], ['cleanup', 'cleanup']] as const) {
  test(`Codex successful saved resume: identify ${scenario} at ${stage} without reply or marker disclosure`, async () => {
    await withWorkspace('fixture', async workspace => {
      const trace = await peer(workspace, 'workflow-' + scenario);
      const report: string[] = [];
      await assert.rejects(conversation(workspace, { provider: 'codex', model: 'a' }, async line => { report.push(line); }));
      expect(report).toContain('codex resume saved=success changed=true denials=0');
      expect(report).toContain('codex resume stopped=' + stage);
      expect(report.join(' ')).not.toMatch(/PRIVATE|[a-f0-9-]{36}/);
      expect((await trace()).filter(line => line === 'turn/start')).toHaveLength(2);
    });
  });
}

for (const scenario of ['denied', 'weak', 'drift', 'cancel']) {
  test(`Codex bridge through bundled MCP: ${scenario} cannot escalate or appear successful`, async () => {
    await withWorkspace('fixture', async workspace => {
      const trace = await peer(workspace, scenario);
      await withServer(workspace, async client => {
        const started = await call<Turn>(client, 'harness_run', { provider: 'codex', cwd: workspace.cwd,
          prompt: 'PROMPT_CANARY', interactive: false, timeoutSeconds: 12, waitSeconds: 0 });
        let turn = started;
        if (scenario === 'cancel') {
          await expect.poll(async () => (await trace().catch((): string[] => [])).includes('turn/start')).toBe(true);
          turn = await call<Turn>(client, 'harness_cancel', { runId: started.runId }, 'terminal');
        }
        const result = await settle(client, turn, 'codex', true);
        expect(result.status).toBe(scenario === 'denied' ? 'denied' : scenario === 'cancel' ? 'cancelled' : 'error');
        expect(result.permission).toBeUndefined();
        const saved = await audit(client, workspace.cwd, result, []);
        expect(JSON.stringify({ saved, result })).not.toMatch(/PRIVATE|PROMPT_CANARY/);
        if (scenario === 'denied') expect(saved.deniedActions?.[0]?.reason).toBe('no_escalation');
      });
      const lines = await trace();
      expect(lines.filter(line => line === 'turn/start')).toHaveLength(scenario === 'weak' ? 0 : 1);
      if (scenario === 'denied') expect(lines).toContain('cancel');
      if (scenario === 'cancel') expect(lines).toContain('turn/interrupt');
      await writeFile(join(workspace.root, 'pid'), lines.filter(line => /^\d+$/.test(line)).join('\n'));
      await assertClosed(workspace);
    });
  });
}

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
