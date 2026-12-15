import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { describe, expect, test } from 'e2e';
import {
  assertClosed, audit, call, checkSettings, events, exactAction, linkedSessions, neon, preToolUse, route,
  settle, type Turn, type Workspace, withWorkspace,
} from './bundled-mcp.js';

type Fixture = Awaited<ReturnType<typeof linkedSessions>>;
type Link = Fixture['first'];
type Binding = Link & { reviewId: string };
const command = 'echo ONCE > result.txt';
const prompt = 'PROMPT_CANARY';
const tool = 'harness_permissions';

async function sessions(workspace: Workspace, scenario = 'review') {
  const { owner, first, second, peer, orchestrator, wrapper } = await linkedSessions(workspace, scenario);

  async function request(client: Client, operation: object, error = false) {
    const args = { ...owner, ...operation };
    preToolUse(workspace, owner.orchestratorSessionId, tool, args);
    const reply = await call<Record<string, unknown>>(client, tool, args, error);
    if (error) expect(reply.status).toBe('error');
    return reply;
  }

  async function start(client: Client, link: Link, options: Record<string, unknown> = {}) {
    const provider = link.workstreamTaskId === first.workstreamTaskId ? 'antigravity' : 'grok';
    const args = { ...link, provider, cwd: workspace.cwd, prompt, interactive: true, timeoutSeconds: 40, waitSeconds: 0, ...options };
    const name = options.conversationId ? 'harness_continue' : 'harness_run';
    preToolUse(workspace, link.agentSessionId, name, args);
    return settle(client, await call<Turn>(client, name, args), provider);
  }

  async function inspect(client: Client, binding: Binding, pending: Turn) {
    const result = await request(client, { action: 'inspect', ...binding });
    const action = pending.provider === 'grok'
      ? { kind: 'execute', command, paths: [] }
      : { kind: 'edit', paths: [join(workspace.cwd, 'result.txt')] };
    expect(result).toEqual({
      status: 'pending', mode: 'orchestrator', reviewId: binding.reviewId, provider: pending.provider,
      cwd: workspace.cwd, ...action, expiresAt: pending.expiresAt,
    });
  }

  async function decide(client: Client, binding: Binding, decision: 'allow_once' | 'deny', error = false) {
    const reply = await request(client, { action: 'decide', ...binding, decision }, error);
    if (!error) expect(reply).toEqual({ status: 'submitted', mode: 'orchestrator', reviewId: binding.reviewId, decision });
  }

  return { owner, first, second, peer, orchestrator, wrapper, request, start, inspect, decide };
}

function review(link: Link, turn: Turn): Binding {
  expect(turn.status).toBe('permission_required');
  expect(turn.approvalMode).toBe('orchestrator');
  expect(turn.permission).toBeUndefined();
  expect(turn.nextStep.includes('harness_wait')).toBe(true);
  expect(Boolean(turn.reviewId)).toBe(true);
  const remaining = Date.parse(turn.expiresAt!) - Date.now();
  expect(remaining > 0 && remaining <= 120_000).toBe(true);
  return { ...link, reviewId: turn.reviewId! };
}

async function finish(client: Client, workspace: Workspace, pending: Turn, status: string, syncErrors: string[] = []) {
  const next = await call<Turn>(client, 'harness_wait', { runId: pending.runId, waitSeconds: 10 });
  const result = await settle(client, next, pending.provider);
  expect(result.runId === pending.runId && result.conversationId === pending.conversationId).toBe(true);
  expect(result.status).toBe(status);
  expect(result.workstreamSync.errors).toEqual(syncErrors);
  await audit(client, workspace.cwd, result, status === 'success' ? ['result.txt'] : []);
}

describe('bundled MCP with synthetic Workstream permission reviews', () => {
  test('owner proof is exact, single use, and cannot be issued by the wrapper', async () => {
    await withWorkspace('fixture', async workspace => {
      const { owner, first, orchestrator, wrapper, request } = await sessions(workspace);
      const show = { ...owner, action: 'show' };
      preToolUse(workspace, first.agentSessionId, tool, show, true);
      await wrapper(first, client => call<void>(client, tool, show, true));
      await orchestrator(async client => {
        await call(client, tool, show, true);
        preToolUse(workspace, owner.orchestratorSessionId, tool, show);
        await call(client, tool, { ...owner, action: 'set', mode: 'human' }, true);
        expect(await call(client, tool, show)).toEqual({ status: 'selected', mode: 'orchestrator' });
        await call(client, tool, show, true);
        await request(client, { action: 'show', workstreamSpaceId: randomUUID() }, true);
      });
      expect(existsSync(join(workspace.root, 'events'))).toBe(false);
    });
  });

  test('two pending reviews stay separate; only the inspecting owner can grant once, and resume needs a fresh decision', async () => {
    await withWorkspace('fixture', async workspace => {
      const { first, second, owner, peer, orchestrator, wrapper, start, inspect, request, decide } = await sessions(workspace);
      const references: string[] = [];
      await orchestrator(async client => {
        await route(client, owner, 'show');
        await wrapper(first, async agy => {
          const edit = await start(agy, first);
          const a = review(first, edit);
          await wrapper(second, async grok => {
            const execute = await start(grok, second);
            const b = review(second, execute);
            references.push(a.reviewId, b.reviewId);
            expect(a.reviewId !== b.reviewId).toBe(true);
            await call(grok, 'harness_decide', {
              runId: execute.runId, conversationId: execute.conversationId, requestId: b.reviewId,
              toolCallId: randomUUID(), decision: 'allow_once',
            }, true);
            for (const mismatch of [{ agentSessionId: peer }, { workstreamTaskId: first.workstreamTaskId },
              { reviewId: a.reviewId }, { reviewId: randomUUID() }]) {
              await request(client, { action: 'inspect', ...b, ...mismatch }, true);
            }
            await decide(client, b, 'allow_once', true);
            await inspect(client, a, edit);
            await inspect(client, b, execute);
            await orchestrator(other => decide(other, b, 'allow_once', true));
            expect(existsSync(join(workspace.cwd, 'result.txt'))).toBe(false);
            await decide(client, a, 'deny');
            await finish(agy, workspace, edit, 'denied');
            await decide(client, b, 'allow_once');
            await finish(grok, workspace, execute, 'success');
            await decide(client, b, 'allow_once', true);
            expect(await readFile(join(workspace.cwd, 'result.txt'), 'utf8')).toBe('ONCE\n');
          });
          const continued = await start(agy, first, { conversationId: edit.conversationId });
          const fresh = review(first, continued);
          references.push(fresh.reviewId);
          expect(fresh.reviewId !== a.reviewId).toBe(true);
          await decide(client, a, 'allow_once', true);
          await inspect(client, fresh, continued);
          await decide(client, fresh, 'deny');
          await finish(agy, workspace, continued, 'denied');
        });
      });
      expect((await events(workspace)).filter(e => e.endsWith('once'))).toEqual(['reject_once', 'allow-once', 'reject_once']);
      for (const name of (await readdir(workspace.root)).filter(name => name.startsWith('doc-'))) {
        const body = await readFile(join(workspace.root, name), 'utf8');
        for (const detail of [...references, command, prompt, workspace.root, 'reviewId', 'Write fixture', 'OUTPUT_CANARY']) {
          expect(body.includes(detail), 'Private detail in task or shared log').toBe(false);
        }
      }
      await assertClosed(workspace);
    });
  });

  test('changed links block submission and an inspecting owner disconnect denies the pending request', async () => {
    await withWorkspace('fixture', async workspace => {
      const { first, wrapper, orchestrator, start, inspect, decide } = await sessions(workspace);
      await wrapper(first, async agent => {
        const pending = await start(agent, first);
        const binding = review(first, pending);
        await orchestrator(async client => {
          await inspect(client, binding, pending);
          await writeFile(join(workspace.root, 'unlink-wrapper'), '');
          await decide(client, binding, 'allow_once', true);
        });
        await finish(agent, workspace, pending, 'denied', ['Could not update the linked task. Check for newer activity.']);
        expect(await events(workspace)).not.toContain('write-after-unlink');
      });
      expect((await events(workspace)).filter(e => e.endsWith('once'))).toEqual(['reject_once']);
      await assertClosed(workspace);
    });
  });

  test('stopping the wrapper invalidates an inspected review without allowing the action', async () => {
    await withWorkspace('fixture', async workspace => {
      const { second, wrapper, orchestrator, start, inspect, decide } = await sessions(workspace, 'stop');
      await orchestrator(async client => {
        await wrapper(second, async agent => {
          const pending = await start(agent, second);
          const binding = review(second, pending);
          await inspect(client, binding, pending);
          const result = await settle(agent, await call<Turn>(agent, 'harness_cancel', { runId: pending.runId }), 'grok');
          expect(result.status).toBe('cancelled');
          await audit(agent, workspace.cwd, result, []);
          await decide(client, binding, 'allow_once', true);
        });
      });
      expect(await events(workspace)).toContain('session/cancel');
      expect(await events(workspace)).not.toContain('allow-once');
      await assertClosed(workspace);
    });
  });

  test('a known wrapper cannot omit linkage or obtain review in non-interactive mode', async () => {
    await withWorkspace('fixture', async workspace => {
      const { first, wrapper, start } = await sessions(workspace);
      await wrapper(first, async agent => {
        const refused = await call<Turn>(agent, 'harness_run', {
          cwd: workspace.cwd, provider: 'antigravity', prompt, interactive: true,
        }, true);
        expect(refused.status).toBe('error');
        expect(existsSync(join(workspace.root, 'events'))).toBe(false);
        const denied = await start(agent, first, { interactive: false });
        expect(denied.status).toBe('denied');
        expect(denied.reviewId).toBeUndefined();
        expect(denied.permission).toBeUndefined();
        await audit(agent, workspace.cwd, denied, []);
      });
      expect((await events(workspace)).filter(e => e.endsWith('once'))).toEqual(['reject_once']);
      await assertClosed(workspace);
    });
  });

  test('opting into human review preserves the model preference and the linked wrapper decision path', async () => {
    await withWorkspace('fixture', async workspace => {
      const { owner, first, orchestrator, wrapper, request, start } = await sessions(workspace, 'routing-permission');
      const handoff = await orchestrator(async client => {
        await route(client, owner, 'set', { model: 'neon high' }, neon);
        expect(await request(client, { action: 'set', mode: 'human' })).toEqual({ status: 'selected', mode: 'human' });
        return (await route(client, owner, 'resolve', { workstreamTaskId: first.workstreamTaskId }, neon)).handoff;
      });
      await wrapper(first, async agent => {
        const turn = await start(agent, first, { ...neon, handoff });
        expect(turn.reviewId).toBeUndefined();
        const ids = exactAction(turn, workspace.cwd, command);
        const denied = await settle(agent, await call<Turn>(agent, 'harness_decide', { ...ids, decision: 'deny' }));
        expect(denied.status).toBe('denied');
        checkSettings(denied, await audit(agent, workspace.cwd, denied, []), neon);
      });
      await orchestrator(async client => {
        await route(client, owner, 'clear', {}, 'cleared');
        expect(await request(client, { action: 'show' })).toEqual({ status: 'selected', mode: 'human' });
      });
      await assertClosed(workspace);
    });
  });
});
