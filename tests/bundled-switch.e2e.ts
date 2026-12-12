import { spawnSync } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { describe, expect, test } from 'e2e';
import {
  assertClosed, audit, call, checkSettings, checkToolCatalog, events, linkedSessions, neon, plugin, preToolUse,
  route, type Selection, settle, type Turn, type Workspace, withServer, withWorkspace,
} from './bundled-mcp.js';

const tool = 'harness_switch';
const carbon = { model: 'gemini-4-carbon', effort: 'low' };
const high = { model: 'gemini-4-neon', effort: 'high' };
const prompt = 'PROMPT_CANARY';
type Pair = Omit<Selection, 'provider'>;
type State = {
  confirmed: Pair;
  pending: Pair | null;
  busy?: boolean;
  uncertain?: boolean;
  recovery?: boolean;
};

async function thread(workspace: Workspace, scenario = 'routing', provider: 'antigravity' | 'grok' = 'antigravity') {
  const { owner, first, second, orchestrator, wrapper } = await linkedSessions(workspace, scenario);
  const link = provider === 'antigravity' ? first : second;
  const scope = { ...owner, ...link };
  const original = provider === 'antigravity' ? carbon : { model: 'grok-4.7' };
  const selection = { provider, ...original };
  const handoff = await orchestrator(async client => {
    await route(client, owner, 'set', selection, selection);
    return (await route(client, owner, 'resolve', { workstreamTaskId: link.workstreamTaskId }, selection)).handoff;
  });
  const base = { cwd: workspace.cwd, ...link, provider, prompt, interactive: true, waitSeconds: 0, timeoutSeconds: 40 };
  const agent = <T>(fn: (client: Client) => Promise<T>) => wrapper(link, fn);

  async function control(client: Client, operation: object, expected?: State) {
    const args = { ...scope, ...operation };
    preToolUse(workspace, owner.orchestratorSessionId, tool, args);
    const reply = await call<{ revision: string; status: string }>(client, tool, args, !expected);
    if (!expected) {
      expect(reply.status).toBe('error');
      return;
    }
    const revision = reply.revision;
    expect(/^[0-9a-f]{64}$/.test(revision)).toBe(true);
    const status = !('action' in operation) || operation.action === 'show' ? 'current' :
      operation.action === 'clear' && !expected.recovery ? 'cleared' : 'queued';
    expect(reply).toEqual({ status, provider, busy: false, applying: null, uncertain: false, ...expected, revision });
    return revision;
  }
  const show = (expected: State) => orchestrator(client => control(client, { action: 'show' }, expected));

  async function verify(client: Client, turn: Turn, expected: Pair, status = 'success') {
    expect(turn.status).toBe(status);
    expect(turn.workstreamSync.errors).toHaveLength(0);
    const run = await audit(client, workspace.cwd, turn, []);
    expect(run.spaceId === owner.workstreamSpaceId && run.taskId === link.workstreamTaskId &&
      run.agentSessionId === link.agentSessionId, 'Original binding was lost').toBe(true);
    expect('selection' in run || 'selection' in turn).toBe(false);
    if (status === 'error') {
      expect(turn.requestedModel).toBe(expected.model);
      expect(turn.requestedEffort).toBe(expected.effort);
      expect(turn.model ?? null).toBe(null);
    } else checkSettings(turn, run, { provider, ...expected });
    if (status === 'success') {
      expect(turn.response).toBe('CURRENT_REPLY');
      expect(run.toolCalls).toEqual([]);
    }
    await assertClosed(workspace);
    return turn;
  }

  async function start(whileBusy?: (turn: Turn) => Promise<void>) {
    return agent(async client => {
      const args = { ...base, ...original, handoff };
      preToolUse(workspace, link.agentSessionId, 'harness_run', args);
      let turn = await settle(client, await call<Turn>(client, 'harness_run', args), provider);
      if (whileBusy) {
        expect(turn.status).toBe('permission_required');
        expect(turn.approvalMode).toBe('orchestrator');
        await whileBusy(turn);
        turn = await settle(client, await call<Turn>(client, 'harness_wait', { runId: turn.runId, waitSeconds: 10 }), provider);
      }
      return verify(client, turn, original, whileBusy ? 'denied' : 'success');
    });
  }

  const follow = (turn: Turn) => ({ ...base, conversationId: turn.conversationId });
  async function resume(previous: Turn, expected: Pair, status = 'success') {
    return agent(async client => {
      const args = follow(previous);
      preToolUse(workspace, link.agentSessionId, 'harness_continue', args);
      const turn = await settle(client, await call<Turn>(client, 'harness_continue', args, 'terminal'), provider, true);
      expect(turn.conversationId === previous.conversationId && turn.runId !== previous.runId).toBe(true);
      return verify(client, turn, expected, status);
    });
  }
  return { owner, scope, agent, orchestrator, control, show, start, follow, resume };
}

async function refuse(client: Client, args: object) {
  const result = await call<Turn>(client, 'harness_continue', { ...args, waitSeconds: 10 }, 'terminal');
  expect(result.status).toBe('error');
}

const idle = { confirmed: carbon, pending: null };
const queued = { confirmed: carbon, pending: high };

describe('bundled next-turn switches with simulated Workstream and ACP', () => {
  test('queue while the original review is live, then apply and inherit on two fresh wrapper processes', async () => {
    await withWorkspace('fixture', async workspace => {
      const { scope, owner, orchestrator, control, show, start, resume } = await thread(workspace, 'routing-permission');
      const first = await start(turn => orchestrator(async client => {
        const review = { ...scope, reviewId: turn.reviewId };
        const inspect = { ...review, action: 'inspect' };
        preToolUse(workspace, owner.orchestratorSessionId, 'harness_permissions', inspect);
        expect(await call(client, 'harness_permissions', inspect)).toEqual({
          status: 'pending', mode: 'orchestrator', reviewId: turn.reviewId, provider: 'antigravity',
          cwd: workspace.cwd, kind: 'execute', command: 'echo ONCE > result.txt', paths: [], expiresAt: turn.expiresAt,
        });
        const expectedRevision = await control(client, { action: 'show' }, { ...idle, busy: true });
        await control(client, { action: 'set', expectedRevision, ...high }, { ...queued, busy: true });
        const decide = { ...review, action: 'decide', decision: 'deny' };
        preToolUse(workspace, owner.orchestratorSessionId, 'harness_permissions', decide);
        expect(await call(client, 'harness_permissions', decide)).toEqual({
          status: 'submitted', mode: 'orchestrator', decision: 'deny', reviewId: turn.reviewId,
        });
      }));
      const revision = await show(queued);
      const path = join(workspace.root, 'data', 'logs', `${first.runId}.jsonl`);
      const originalLog = await readFile(path, 'utf8');
      await writeFile(join(workspace.root, 'scenario'), 'routing');
      const second = await resume(first, high);
      const current = { confirmed: high, pending: null };
      expect(await show(current) === revision).toBe(false);
      const third = await resume(second, high);
      expect(new Set([first.runId, second.runId, third.runId]).size).toBe(3);
      await show(current);
      await orchestrator(client => route(client, owner, 'show', {}, { provider: 'antigravity', ...carbon }));
      const switched = ['session/load', 'set:model:gemini-4-neon', 'set:thought_level:high', 'session/prompt'];
      expect((await events(workspace)).filter(e => /^(?:set:|session\/(?:new|load|prompt|cancel)$|.*once$)/.test(e)))
        .toEqual(['session/new', 'set:model:gemini-4-carbon', 'session/prompt', 'reject_once', ...switched, ...switched]);
      expect(await readFile(path, 'utf8') === originalLog).toBe(true);
      const docs = (await readdir(workspace.root)).filter(file => file.startsWith('doc-'));
      expect(docs).toHaveLength(2);
      const bodies = await Promise.all(docs.map(async file => JSON.parse(await readFile(join(workspace.root, file), 'utf8')).body as string));
      const ledger = bodies.find(body => body.includes('Prior activity.'))!;
      expect(ledger.split('ACP confirmed model `gemini-4-neon` and effort `high`.')).toHaveLength(3);
      expect(ledger.includes('ACP confirmed model `gemini-4-carbon` and effort `low`.')).toBe(true);
      for (const detail of [revision!, first.conversationId!, prompt, 'CURRENT_REPLY', 'OLD_REPLAY', 'reviewId', 'selection']) {
        expect(bodies.some(body => body.includes(detail)), 'Private switch details leaked into task or activity').toBe(false);
      }
    });
  });

  test('advertise the owner operation, require fresh exact proof, replace only unclaimed choices and reject stale clears', async () => {
    await withWorkspace('fixture', async workspace => {
      const { owner, scope, start, orchestrator, control, show, resume } = await thread(workspace);
      const first = await start();
      const read = { ...scope, action: 'show' };
      preToolUse(workspace, scope.agentSessionId, tool, read, true);
      await orchestrator(async client => {
        await checkToolCatalog(client);
        await call(client, tool, read, true);
        const before = await control(client, read, idle);
        await call(client, tool, read, true);
        const set = { ...scope, action: 'set', expectedRevision: before, model: high.model };
        preToolUse(workspace, owner.orchestratorSessionId, tool, set);
        await call(client, tool, { ...set, effort: 'high' }, true);
        const pending = { confirmed: carbon, pending: { model: high.model } };
        const result = await call<{ revision: string; status: string }>(client, tool, set);
        expect(result.status).toBe('queued');
        const revision = await control(client, read, pending);
        expect(revision === result.revision).toBe(true);
        await control(client, { action: 'set', expectedRevision: revision, effort: 'high' }, queued);
        await control(client, { action: 'clear', expectedRevision: revision });
        const next = await control(client, read, queued);
        await control(client, { action: 'set', expectedRevision: next, model: 'grok-4.7' });
        await control(client, { action: 'clear', expectedRevision: next }, idle);
        await control(client, set);
      });
      await show(idle);
      await resume(first, carbon);
    });
  });

  test('no standalone, proofless or stale-catalog bypass of a queued choice', async () => {
    await withWorkspace('fixture', async workspace => {
      const { start, orchestrator, agent, scope, control, show, follow } = await thread(workspace);
      const first = await start();
      const expectedRevision = await show(idle);
      await orchestrator(client => control(client, { action: 'set', expectedRevision, ...high }, queued));
      const args = follow(first);
      const standalone = { cwd: workspace.cwd, provider: first.provider, conversationId: first.conversationId, prompt };
      await withServer(workspace, client => refuse(client, standalone));
      const cli = spawnSync(process.execPath, [join(plugin, 'bin', 'cli.mjs'), 'continue', '--provider', first.provider,
        '--cwd', workspace.cwd, '-c', first.conversationId!, prompt], { cwd: workspace.root, env: workspace.env, timeout: 10_000 });
      expect(cli.status).toBe(1);
      expect(/pending switch/i.test(cli.stderr.toString())).toBe(true);
      await agent(async client => {
        await refuse(client, args);
        preToolUse(workspace, scope.agentSessionId, 'harness_continue', args);
        await refuse(client, { ...args, ...carbon });
        await refuse(client, args);
        await writeFile(join(workspace.root, 'no-high'), '');
        preToolUse(workspace, scope.agentSessionId, 'harness_continue', args);
        await refuse(client, args);
      });
      await show(queued);
      expect((await events(workspace)).filter(e => e === 'acp' || e === 'session/prompt')).toEqual(['acp', 'session/prompt']);
      expect(await readdir(join(workspace.root, 'data', 'runs'))).toHaveLength(1);
    });
  });

  for (const scenario of ['routing-drift', 'routing-no-effort']) {
    test(`${scenario}: no prompt or silent retry after failed application; explicit recovery verifies the previous choice`, async () => {
      await withWorkspace('fixture', async workspace => {
        const { start, orchestrator, agent, scope, control, show, follow, resume } = await thread(workspace);
        const first = await start();
        const expectedRevision = await show(idle);
        await orchestrator(client => control(client, { action: 'set', expectedRevision, ...high }, queued));
        await writeFile(join(workspace.root, 'scenario'), scenario);
        await resume(first, high, 'error');
        const current = await show({ ...idle, uncertain: true });
        await writeFile(join(workspace.root, 'scenario'), 'routing');
        await agent(async client => {
          const args = follow(first);
          preToolUse(workspace, scope.agentSessionId, 'harness_continue', args);
          await refuse(client, args);
        });
        await orchestrator(async client => {
          await control(client, { action: 'set', expectedRevision: current, effort: 'low' });
          await control(client, { action: 'clear', expectedRevision: current },
            { ...idle, uncertain: true, pending: carbon, recovery: true });
        });
        await resume(first, carbon);
        await show(idle);
        const trace = (await events(workspace)).filter(e => e.startsWith('set:') || ['session/new', 'session/load', 'session/prompt'].includes(e));
        expect(trace).toEqual(['session/new', 'set:model:gemini-4-carbon', 'session/prompt', 'session/load',
          'set:model:gemini-4-neon', ...(scenario === 'routing-drift' ? ['set:thought_level:high'] : []),
          'session/load', 'set:model:gemini-4-carbon', 'session/prompt']);
      });
    });
  }

  test('Grok changes only the model, refuses unsupported effort and retains the new pin', async () => {
    await withWorkspace('fixture', async workspace => {
      const { start, orchestrator, control, show, resume } = await thread(workspace, 'routing', 'grok');
      const first = await start();
      const confirmed = { model: 'grok-4.7' };
      const pending = { model: 'grok-4.6' };
      const expectedRevision = await show({ confirmed, pending: null });
      await orchestrator(async client => {
        await control(client, { action: 'set', expectedRevision, ...pending, effort: 'high' });
        await control(client, { action: 'set', expectedRevision, ...pending }, { confirmed, pending });
      });
      const next = await resume(first, pending);
      await resume(next, pending);
      await show({ confirmed: pending, pending: null });
    });
  });
});
