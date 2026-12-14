import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { describe, expect, test } from 'e2e';
import {
  assertClosed, audit, call, events, linkedSessions, nativeProviders, preToolUse,
  settle, type Turn, type Workspace, withWorkspace,
} from './bundled-mcp.js';

type DiagnosticTurn = Turn & { permissionDiagnostics?: string[]; runSignals?: string[] };
type Options = { command?: string; rootRead?: boolean; malformed?: boolean; opaqueId?: boolean; syncFailure?: boolean;
  outcome?: 'access' | 'refusal' | 'tool' };

async function fixture(workspace: Workspace, provider: typeof nativeProviders[number], options: Options) {
  await writeFile(join(workspace.root, 'reliability.json'), JSON.stringify(options));
  const { owner, first, second, wrapper, orchestrator } = await linkedSessions(workspace, 'reliability');
  const link = provider === 'antigravity' ? first : second;
  const base = { ...link, cwd: workspace.cwd, provider, prompt: 'PROMPT_CANARY', interactive: true,
    timeoutSeconds: 30, waitSeconds: 0 };
  const agent = <T>(fn: (client: Client) => Promise<T>) => wrapper(link, fn);

  async function start(client: Client, previous?: Turn, extra: Record<string, unknown> = {}) {
    const name = previous ? 'harness_continue' : 'harness_run';
    const args = { ...base, ...(previous && { conversationId: previous.conversationId }), ...extra };
    preToolUse(workspace, link.agentSessionId, name, args);
    return settle(client, await call<DiagnosticTurn>(client, name, args, 'terminal'), provider, true) as Promise<DiagnosticTurn>;
  }

  async function request(client: Client, operation: object, error = false) {
    const args = { ...owner, ...operation };
    preToolUse(workspace, owner.orchestratorSessionId, 'harness_permissions', args);
    return call<Record<string, unknown>>(client, 'harness_permissions', args, error);
  }

  async function review(client: Client, pending: DiagnosticTurn, expected: Options, decision = 'allow_once') {
    expect(pending.status).toBe('permission_required');
    expect(pending.approvalMode).toBe('orchestrator');
    expect(pending.permission).toBeUndefined();
    expect(Boolean(pending.reviewId)).toBe(true);
    const again = await call<DiagnosticTurn>(client, 'harness_wait', { runId: pending.runId, waitSeconds: 0 });
    expect(again.reviewId === pending.reviewId && again.expiresAt === pending.expiresAt).toBe(true);
    const binding = { ...link, reviewId: pending.reviewId };
    await orchestrator(async ownerClient => {
      const inspected = await request(ownerClient, { ...binding, action: 'inspect' });
      expect(inspected).toEqual({ status: 'pending', mode: 'orchestrator', reviewId: pending.reviewId,
        provider, cwd: workspace.cwd, expiresAt: pending.expiresAt,
        ...(expected.rootRead ? { kind: 'read', paths: [workspace.cwd] } :
          { kind: 'execute', command: expected.command, paths: [] }) });
      expect(await request(ownerClient, { ...binding, action: 'decide', decision })).toEqual({
        status: 'submitted', mode: 'orchestrator', reviewId: pending.reviewId, decision,
      });
      await request(ownerClient, { ...binding, action: 'decide', decision }, true);
    });
    return settle(client, await call<DiagnosticTurn>(client, 'harness_wait',
      { runId: pending.runId, waitSeconds: 10 }, 'terminal'), provider, true) as Promise<DiagnosticTurn>;
  }

  async function verify(client: Client, result: DiagnosticTurn, status: string, syncFailure = false) {
    expect(result.status).toBe(status);
    const saved = await audit(client, workspace.cwd, result, []);
    const projection = saved as typeof saved & { permissionDiagnostics?: string[]; runSignals?: string[] };
    expect(projection.permissionDiagnostics).toEqual(result.permissionDiagnostics);
    expect(projection.runSignals).toEqual(result.runSignals);
    for (const codes of [result.permissionDiagnostics, result.runSignals]) {
      if (codes !== undefined) {
        expect(codes.length > 0).toBe(true);
        expect(new Set(codes).size).toBe(codes.length);
      }
    }
    expect(saved.taskId === link.workstreamTaskId && saved.agentSessionId === link.agentSessionId).toBe(true);
    expect(result.workstreamSync.errors.length > 0).toBe(syncFailure);
    const serialized = JSON.stringify({ result: { ...result, response: undefined }, saved });
    expect(serialized).not.toMatch(/SYNTHETIC_PRIVATE|PROMPT_CANARY|OLD_REPLAY|OUTPUT_CANARY|opaque-token/);
    expect(result.reviewId).toBeUndefined();
    const poll = await call<{ run: unknown }>(client, 'harness_status', { runId: result.runId });
    expect(poll.run).toEqual(saved);
    await assertClosed(workspace);
    return saved;
  }
  return { agent, start, review, verify, link };
}

describe('rebuilt MCP reliability with isolated fake providers and Workstream', () => {
  for (const provider of nativeProviders) {
    test(`${provider}: routine commands get one exact review on fresh and resumed turns with opaque IDs`, async () => {
      await withWorkspace('fixture', async workspace => {
        await mkdir(join(workspace.cwd, 'tests'));
        await writeFile(join(workspace.cwd, 'tests', 'check.test.js'), '// Synthetic test target.\n');
        const commands = ['ls .', 'rg --no-config pattern keep.txt', 'node --test tests/check.test.js'];
        const context = await fixture(workspace, provider, { command: commands[0], opaqueId: true });
        let previous: DiagnosticTurn | undefined;
        const reviews = new Set<string>();
        for (const command of commands) {
          await writeFile(join(workspace.root, 'reliability.json'), JSON.stringify({ command, opaqueId: true }));
          await context.agent(async client => {
            const pending = await context.start(client, previous);
            expect(reviews.has(pending.reviewId!)).toBe(false);
            reviews.add(pending.reviewId!);
            const result = await context.review(client, pending, { command });
            await context.verify(client, result, 'success');
            expect(result.permissionDiagnostics).toBeUndefined();
            expect(result.runSignals).toBeUndefined();
            if (previous) expect(result.conversationId).toBe(previous.conversationId);
            expect(result.response).toBe('CURRENT_REPLY');
            previous = result;
          });
        }
        expect(reviews.size).toBe(3);
        const trace = await events(workspace);
        expect(trace.filter(e => e === 'session/new')).toHaveLength(1);
        expect(trace.filter(e => e === 'session/load')).toHaveLength(2);
        expect(trace.filter(e => e === (provider === 'grok' ? 'allow-once' : 'allow_once'))).toHaveLength(3);
        const docs = (await readdir(workspace.root)).filter(file => file.startsWith('doc-'));
        for (const file of docs) {
          const text = await readFile(join(workspace.root, file), 'utf8');
          for (const privateValue of [...commands, ...reviews, 'opaque-token', 'PROMPT_CANARY', 'OUTPUT_CANARY']) {
            expect(text.includes(privateValue), 'Private operation leaked into activity').toBe(false);
          }
        }
      });
    });

    test(`${provider}: malformed operation is denied without a review and retains a safe reason`, async () => {
      await withWorkspace('fixture', async workspace => {
        const context = await fixture(workspace, provider, { command: 'ls .', malformed: true });
        await context.agent(async client => {
          const result = await context.start(client);
          await context.verify(client, result, 'denied');
          expect(result.deniedActions).toHaveLength(1);
          expect((result.deniedActions[0] as { reason: string }).reason).toBe('request_unrecognized');
        });
        expect((await events(workspace)).filter(e => /once$/.test(e))).toEqual([
          provider === 'grok' ? 'reject-once' : 'reject_once',
        ]);
      });
    });
  }

  test('Antigravity native workspace root listing is reviewable but not automatically granted', async () => {
    await withWorkspace('fixture', async workspace => {
      const context = await fixture(workspace, 'antigravity', { rootRead: true });
      await context.agent(async client => {
        const pending = await context.start(client);
        const result = await context.review(client, pending, { rootRead: true }, 'deny');
        await context.verify(client, result, 'denied');
        expect(result.permissionDiagnostics?.includes('review_not_allowed')).toBe(true);
        expect(result.permissionDiagnostics?.includes('review_declined')).toBe(true);
        expect((result.deniedActions[0] as { reason: string }).reason).toBe('review_not_approved');
      });
    });
  });

  for (const outcome of ['refusal', 'access', 'tool'] as const) {
    test(`observable provider ${outcome} is distinct from a plugin permission denial`, async () => {
      await withWorkspace('fixture', async workspace => {
        const context = await fixture(workspace, 'antigravity', { outcome });
        await context.agent(async client => {
          const result = await context.start(client);
          await context.verify(client, result, outcome === 'access' ? 'auth_required' : outcome === 'refusal' ? 'denied' : 'error');
          expect(result.deniedActions).toHaveLength(0);
          expect(result.permissionDiagnostics).toBeUndefined();
          expect(result.runSignals).toEqual([{
            refusal: 'provider_refused', access: 'access_required', tool: 'tool_failed',
          }[outcome]]);
        });
        expect((await events(workspace)).some(e => /once$/.test(e))).toBe(false);
      });
    });
  }

  test('sync infrastructure failure cannot fabricate a permission denial or leak its exception', async () => {
    await withWorkspace('fixture', async workspace => {
      const context = await fixture(workspace, 'antigravity', { outcome: 'refusal', syncFailure: true });
      await context.agent(async client => {
        const result = await context.start(client);
        await context.verify(client, result, 'denied', true);
        expect(result.deniedActions).toHaveLength(0);
        expect(result.permissionDiagnostics).toBeUndefined();
        expect(result.runSignals).toEqual(['provider_refused', 'sync_failed']);
      });
    });
  });

  test('initial sync verification failure stops before launch without creating a run record', async () => {
    await withWorkspace('fixture', async workspace => {
      const context = await fixture(workspace, 'antigravity', {});
      await writeFile(join(workspace.root, 'sync-failure'), '');
      await context.agent(async client => {
        const result = await context.start(client);
        expect(result.status).toBe('error');
        expect(result.workstreamSync.errors.length > 0).toBe(true);
        expect(JSON.stringify(result)).not.toMatch(/SYNTHETIC_PRIVATE|PROMPT_CANARY/);
        expect(existsSync(join(workspace.root, 'pid'))).toBe(false);
        expect((await call<{ found: boolean }>(client, 'harness_status', { runId: result.runId }, true)).found).toBe(false);
        expect(result.reviewId).toBeUndefined();
        expect(result.deniedActions).toBeUndefined();
        expect(result.permissionDiagnostics).toBeUndefined();
        expect(result.runSignals).toEqual(['sync_failed']);
      });
    });
  });

  test('interruption denies a live routine review without replay and records cancellation', async () => {
    await withWorkspace('fixture', async workspace => {
      const context = await fixture(workspace, 'grok', { command: 'ls .' });
      await context.agent(async client => {
        const pending = await context.start(client);
        expect(pending.status).toBe('permission_required');
        const result = await settle(client, await call<DiagnosticTurn>(client, 'harness_cancel',
          { runId: pending.runId }, 'terminal'), 'grok', true) as DiagnosticTurn;
        await context.verify(client, result, 'cancelled');
        expect(result.permissionDiagnostics?.includes('permission_cancelled')).toBe(true);
      });
      const trace = await events(workspace);
      expect(trace.filter(e => e === 'session/prompt')).toHaveLength(1);
      expect(trace).not.toContain('allow-once');
    });
  });
});
