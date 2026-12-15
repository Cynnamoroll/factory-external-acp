import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, symlink, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { describe, expect, test } from 'e2e';
import { SUPPORTED_VERSIONS } from '../src/adapters/versions.js';
import {
  type ApprovalInfo, assertClosed, audit, call, checkApprovalPolicy, checkSettings, events, exactAction, labels, launches,
  nativeProviders, neon, type Provider, providers, route, routingFixture, settle, type Turn, type Workspace, withServer, withWorkspace,
} from './bundled-mcp.js';

const provider = 'antigravity';
const grok = { provider: 'grok', model: 'grok-4.7' } as const;
const command = 'echo ONCE > result.txt';
const prompt = 'PROMPT_CANARY';

async function start(client: Client, workspace: Workspace, scenario: string,
  { interactive = true, provider = 'antigravity' }: { interactive?: boolean; provider?: Provider } = {}) {
  await writeFile(join(workspace.root, 'scenario'), scenario);
  const turn = await call<Turn>(client, 'harness_run', {
    cwd: workspace.cwd, provider, prompt, interactive, waitSeconds: 0,
    timeoutSeconds: scenario === 'timeout' ? 1 : 15,
  });
  expect(turn.status).toBe('running');
  return settle(client, turn, provider, scenario === 'timeout' || scenario === 'disconnect');
}

describe('bundled MCP with simulated ACP peer', () => {
  test('private model defaults survive fresh processes but not a change of owner or Workstream', async () => {
    await withWorkspace('fixture', async workspace => {
      const { root } = workspace;
      const { owner, peer, attach } = await routingFixture(workspace);
      await withServer(workspace, async client => {
        await call(client, 'harness_list');
        await route(client, owner, 'show');
        await route(client, owner, 'resolve');
        expect(existsSync(join(root, 'events'))).toBe(false);
        await route(client, owner, 'set', { model: 'neon high' }, neon);
        expect(await events(workspace)).toEqual(['catalog:agy']);
      });
      await withServer({ ...workspace, root: workspace.cwd }, async client => {
        await route(client, owner, 'show', {}, neon);
        const unrelated = { ...owner, orchestratorSessionId: peer };
        await route(client, unrelated, 'show', {}, 'error');
        await attach(owner.workstreamSpaceId, peer);
        await route(client, unrelated, 'show');
        await attach(owner.workstreamSpaceId);
        const other = { ...owner, workstreamSpaceId: randomUUID() };
        await route(client, other, 'show', {}, 'error');
        await attach(other.workstreamSpaceId);
        await route(client, other, 'show');
        await attach(owner.workstreamSpaceId);
        const ambiguous = await route(client, owner, 'set', { model: 'Shared Display' }, 'ambiguous');
        expect(ambiguous.choices).toHaveLength(2);
        await route(client, owner, 'resolve', { model: 'gemini-4-neon-xhigh' }, { ...neon, effort: 'xhigh' });
        const orchestrator = { provider, model: 'gemini-pro-orchestrator-neon' } as const;
        await route(client, owner, 'resolve', { model: orchestrator.model }, orchestrator);
        const codex = { provider: 'codex', model: 'codex-fixture', effort: 'high' } as const;
        await route(client, owner, 'resolve', codex, codex);
        for (const request of [{ model: 'neo' }, { ...grok, effort: 'high' }, { ...codex, effort: 'xhigh' }]) {
          await route(client, owner, 'set', request, 'error');
        }
        await route(client, owner, 'resolve', {}, neon);
        await writeFile(join(root, 'no-high'), '');
        await route(client, owner, 'resolve', {}, 'error');
        await route(client, owner, 'clear', {}, 'cleared');
      });
      await withServer(workspace, async client => { await route(client, owner, 'resolve'); });
      const trace = await events(workspace);
      expect(trace.every(line => line.startsWith('catalog:'))).toBe(true);
      expect([...new Set(trace)].sort()).toEqual(['catalog:agy', 'catalog:codex', 'catalog:grok']);
    });
  });

  test('parallel task handoffs bind the right wrapper once and a changed default cannot redirect resume', async () => {
    await withWorkspace('fixture', async workspace => {
      const { owner, first, second } = await routingFixture(workspace);
      const args = { cwd: workspace.cwd, prompt, waitSeconds: 0, timeoutSeconds: 15 };
      await withServer(workspace, async client => {
        await route(client, owner, 'set', { model: 'neon high' }, neon);
      });
      async function resolve(workstreamTaskId: string, override = false) {
        return withServer(workspace, async client => {
          const result = await route(client, owner, 'resolve', {
            workstreamTaskId, ...(override ? grok : {}),
          }, override ? grok : neon);
          return result.handoff;
        });
      }
      const [primary, override] = await Promise.all([resolve(first.workstreamTaskId), resolve(second.workstreamTaskId, true)]);
      expect(primary?.routeId !== override?.routeId, 'Reused handoff ID').toBe(true);
      const conversationId = await withServer(workspace, async client => {
        const request = { ...args, ...first, ...neon, handoff: primary };
        for (const mismatch of [{ agentSessionId: second.agentSessionId }, { handoff: override }, { effort: 'xhigh' }]) {
          await call(client, 'harness_run', { ...request, ...mismatch }, true);
        }
        expect((await events(workspace)).every(line => line.startsWith('catalog:'))).toBe(true);
        const turn = await settle(client, await call<Turn>(client, 'harness_run', request));
        expect(turn.status).toBe('success');
        expect(turn.workstreamSync.errors).toHaveLength(0);
        checkSettings(turn, await audit(client, workspace.cwd, turn, []), neon);
        await call(client, 'harness_run', request, true);
        await assertClosed(workspace);
        return turn.conversationId;
      });
      await withServer(workspace, async client => {
        const turn = await settle(client, await call<Turn>(client, 'harness_run', {
          ...args, ...second, ...grok, handoff: override,
        }), 'grok');
        expect(turn.status).toBe('success');
        expect(turn.workstreamSync.errors).toHaveLength(0);
        checkSettings(turn, await audit(client, workspace.cwd, turn, []), grok);
        await assertClosed(workspace);
        await route(client, owner, 'resolve', {}, neon);
        await route(client, owner, 'set', grok, grok);
      });
      await withServer(workspace, async client => {
        const request = { ...args, ...first, provider, conversationId };
        await call(client, 'harness_continue', { ...request, effort: 'xhigh' }, true);
        const turn = await settle(client, await call<Turn>(client, 'harness_continue', request));
        expect(turn.status).toBe('success');
        expect(turn.conversationId === conversationId).toBe(true);
        checkSettings(turn, await audit(client, workspace.cwd, turn, []), neon);
        await assertClosed(workspace);
      });
      const sequence = ['set:model:gemini-4-neon', 'set:thought_level:high', 'session/prompt'];
      expect((await events(workspace)).filter(event => event.startsWith('set:') || event === 'session/prompt'))
        .toEqual([...sequence, 'set:model:grok-4.7', 'session/prompt', ...sequence]);
    });
  });

  for (const scenario of ['routing-ignore', 'routing-drift']) {
    test(`${scenario}: do not prompt when ACP fails to retain both selections`, async () => {
      await withWorkspace('fixture', workspace => withServer(workspace, async client => {
        await writeFile(join(workspace.root, 'scenario'), scenario);
        const started = await call<Turn>(client, 'harness_run', {
          ...neon, cwd: workspace.cwd, prompt, waitSeconds: 0, timeoutSeconds: 15,
        });
        const turn = await settle(client, started, provider, true);
        expect(turn.status).toBe('error');
        expect(turn.effort ?? null).toBe(null);
        const trace = await events(workspace);
        expect(trace).toContain('set:thought_level:high');
        expect(trace).not.toContain('session/prompt');
        await audit(client, workspace.cwd, turn, []);
        await assertClosed(workspace);
      }));
    });
  }

  test('refresh lists only ACP-ready peers and never substitutes a missing provider', async () => {
    await withWorkspace('fixture', workspace => withServer(workspace, async client => {
      const { cwd, root } = workspace;
      const bin = join(root, 'bin');
      const agy = join(bin, 'agy');
      const grok = join(bin, 'grok');
      const empty = 'No supported ACP harnesses are available.';
      const versions: Record<Provider, string> = { ...SUPPORTED_VERSIONS };
      async function list(...ready: Provider[]) {
        const result = await call<{
          providers: (ApprovalInfo & { provider: Provider; agentLabel: string; version: string; acpBridge?: string })[];
          defaultProvider: string | null; message?: string;
        }>(client, 'harness_list');
        expect(result.defaultProvider).toBe(ready.includes('antigravity') ? 'antigravity' : null);
        expect(result.providers.map(p => p.provider).sort()).toEqual([...ready].sort());
        if (!ready.length) expect(result.message).toBe(empty);
        for (const p of result.providers) {
          checkApprovalPolicy(p);
          expect(p.agentLabel).toBe(labels[p.provider]);
          expect(p.version).toBe(versions[p.provider]);
          expect(p.acpBridge).toBe(p.provider === 'codex' ? 'local-app-server' : undefined);
        }
        expect(JSON.stringify(result)).not.toMatch(/setup|install command|sign in|login|\?/i);
      }
      async function unavailable(requested: string | undefined, expected: string) {
        for (const [tool, args] of [
          ['harness_run', { cwd, prompt }], ['harness_models', {}],
          ['harness_continue', { cwd, prompt, conversationId: randomUUID() }],
        ] as const) {
          const result = await call<{ error: string }>(client, tool, { ...args, provider: requested }, true);
          expect(result.error).toBe(expected);
          expect(JSON.stringify(result)).not.toMatch(/setup|install|sign in|login|\?/i);
        }
      }
      await list(...providers);
      await unavailable('unknown', 'Available ACP harnesses: [Antigravity], [Grok], [Codex].');
      const legacy = { antigravity: '1.5.27', grok: '2.0.14', codex: '0.175.0' };
      for (const id of providers) {
        const versionFile = join(root, `${launches[id].command}-version`);
        const stable = SUPPORTED_VERSIONS[id];
        const newer = stable.replace(/\d+$/, patch => String(Number(patch) + 1));
        for (const version of [legacy[id], newer, `${stable}-rc.1`]) {
          await writeFile(versionFile, version);
          versions[id] = version;
          await list(...providers);
        }
        await writeFile(versionFile, stable);
        versions[id] = stable;
        await list(...providers);
      }
      await writeFile(join(root, 'grok-version'), '1.0.106');
      await list('antigravity', 'codex');
      await unavailable('grok', 'Available ACP harnesses: [Antigravity], [Codex].');
      await writeFile(join(root, 'grok-version'), SUPPORTED_VERSIONS.grok);
      await list(...providers);
      await writeFile(join(root, 'no-stdio'), '');
      await list(...nativeProviders);
      await unavailable('codex', 'Available ACP harnesses: [Antigravity], [Grok].');
      await rename(join(bin, 'codex'), join(root, 'removed-codex'));
      await unavailable('codex', 'Available ACP harnesses: [Antigravity], [Grok].');
      await rename(agy, join(root, 'removed-agy'));
      await unavailable(undefined, 'Available ACP harnesses: [Grok].');
      await list('grok');
      await rename(join(root, 'removed-agy'), agy);
      const accounts = join(root, 'omarchy', 'agent-accounts', 'bin');
      await mkdir(accounts, { recursive: true });
      await rename(grok, join(accounts, 'grok'));
      await symlink(join(accounts, 'grok'), grok);
      await list('antigravity');
      await unavailable('grok', 'Available ACP harnesses: [Antigravity].');
      // Version output alone cannot establish ACP support.
      await writeFile(join(root, 'no-acp'), '');
      await list();
      await unavailable('antigravity', empty);
      await unavailable('grok', empty);
      await unavailable('codex', empty);
      await rename(agy, join(root, 'removed-agy'));
      await rename(grok, join(root, 'removed-grok'));
      await list();
      await unavailable(undefined, empty);
      await unlink(join(root, 'no-stdio'));
      await rename(join(root, 'removed-codex'), join(bin, 'codex'));
      await list('codex');
      await unavailable(undefined, 'Available ACP harnesses: [Codex].');
      expect(existsSync(join(root, 'events'))).toBe(false);
    }));
  });

  test('allow once binds all IDs, expires after use, and does not grant the next identical action', async () => {
    await withWorkspace('fixture', workspace => withServer(workspace, async client => {
      const { cwd, root } = workspace;
      const held = await start(client, workspace, 'twice');
      const ids = exactAction(held, cwd, command);
      for (const key of ['runId', 'conversationId', 'requestId', 'toolCallId']) {
        await call(client, 'harness_decide', { ...ids, [key]: randomUUID(), decision: 'deny' }, true);
      }
      expect(existsSync(join(cwd, 'result.txt'))).toBe(false);
      const pending = await settle(client, await call<Turn>(client, 'harness_decide', {
        ...ids, decision: 'allow_once', waitSeconds: 0,
      }));
      const next = exactAction(pending, cwd, command);
      expect(next.requestId).not.toBe(ids.requestId);
      expect(next.toolCallId).not.toBe(ids.toolCallId);
      expect(next.runId).toBe(ids.runId);
      await call(client, 'harness_decide', { ...ids, decision: 'deny' }, true);
      const result = await settle(client, await call<Turn>(client, 'harness_decide', { ...next, decision: 'deny' }));
      expect(result.status).toBe('partial');
      expect(result.deniedActions).toHaveLength(1);
      expect(await readFile(join(cwd, 'result.txt'), 'utf8')).toBe('ONCE\n');
      expect((await events(workspace)).filter(e => e.endsWith('_once'))).toEqual(['allow_once', 'reject_once']);
      await audit(client, cwd, result, ['result.txt']);
      const data = join(root, 'data');
      const saved = await readFile(join(data, 'runs', `${ids.runId}.json`), 'utf8');
      const log = await readFile(join(data, 'logs', `${ids.runId}.jsonl`), 'utf8');
      for (const raw of [command, prompt, 'OUTPUT_CANARY', ids.requestId, ids.toolCallId, 'session/update']) {
        expect((saved + log).includes(raw)).toBe(false);
      }
      await assertClosed(workspace);
    }));
  });

  test('partial task linkage fails before allocating a run', async () => {
    await withWorkspace('fixture', workspace => withServer(workspace, async client => {
      const workstreamSpaceId = randomUUID();
      const workstreamTaskId = `TASK-E2E-${randomUUID()}`;
      const agentSessionId = randomUUID();
      for (const partial of [{ workstreamSpaceId, workstreamTaskId }, { agentSessionId, workstreamTaskId },
        { agentSessionId, workstreamSpaceId }]) {
        const turn = await call<Turn>(client, 'harness_run', { cwd: workspace.cwd, provider, prompt, ...partial }, true);
        expect(turn.status).toBe('error');
        expect(turn.error).toContain('real wrapper, Workstream, existing task');
        expect(turn.runId).toBeUndefined();
      }
      expect(existsSync(join(workspace.root, 'events'))).toBe(false);
    }));
  });

  test('a verified simulated owner cannot start any provider on a nonexistent task', async () => {
    await withWorkspace('fixture', async workspace => {
      const { owner } = await routingFixture(workspace);
      workspace.env.FACTORY_SESSION_ID = owner.orchestratorSessionId;
      await withServer(workspace, async client => {
        await route(client, owner, 'show');
        for (const provider of providers) {
          const turn = await call<Turn>(client, 'harness_run', {
            cwd: workspace.cwd, provider, prompt,
            workstreamSpaceId: owner.workstreamSpaceId, workstreamTaskId: `TASK-E2E-${randomUUID()}`,
          }, true);
          expect(turn.status).toBe('error');
          expect(turn.error).toContain('active Workstream task');
          expect(turn.runId).toBeUndefined();
        }
        expect(await events(workspace)).toEqual(providers.map(() => 'missing:task'));
      });
    });
  });

  test('non-interactive denial survives end_turn; load suppresses replay and preserves the first log', async () => {
    await withWorkspace('fixture', async workspace => {
      const { cwd, root } = workspace;
      let previous: Turn;
      await withServer(workspace, async client => {
        previous = await start(client, workspace, 'deny', { interactive: false });
        expect(previous.status).toBe('denied');
        expect(previous.deniedActions).toHaveLength(1);
        expect((await events(workspace))).toContain('reject_once');
        expect(existsSync(join(cwd, 'result.txt'))).toBe(false);
        await audit(client, cwd, previous, []);
        await assertClosed(workspace);
      });
      const log = join(root, 'data', 'logs', `${previous!.runId}.jsonl`);
      const oldLog = await readFile(log, 'utf8');
      await writeFile(join(root, 'scenario'), 'replay');
      await withServer(workspace, async client => {
        const args = { prompt, provider, cwd, conversationId: previous.conversationId };
        await call(client, 'harness_continue', { ...args, cwd: root }, true);
        for (const other of providers.filter(id => id !== provider)) {
          await call(client, 'harness_continue', { ...args, provider: other }, true);
        }
        const next = await settle(client, await call<Turn>(client, 'harness_continue', args));
        expect(next.status).toBe('success');
        expect(next.conversationId).toBe(previous.conversationId);
        expect(next.response).toBe('CURRENT_REPLY');
        const record = await audit(client, cwd, next, []);
        expect(record.toolCalls).toEqual([]);
        expect(await readFile(log, 'utf8')).toBe(oldLog);
        expect((await events(workspace)).filter(e => ['session/new', 'session/load'].includes(e)))
          .toEqual(['session/new', 'session/load']);
        await assertClosed(workspace);
      });
    });
  });

  test('forbidden Git never reaches the decision surface and the PATH guard blocks a dry run', async () => {
    await withWorkspace('fixture', workspace => withServer(workspace, async client => {
      const result = await start(client, workspace, 'guard');
      expect(result.status).toBe('denied');
      expect(result.deniedActions).toHaveLength(1);
      expect(result.gitAudit.blockedGitCommands.map(b => b.subcommand)).toEqual(['commit']);
      const trace = await events(workspace);
      expect(trace).toContain('git:126');
      expect(trace).toContain('reject_once');
      await audit(client, workspace.cwd, result, []);
      await assertClosed(workspace);
    }));
  });

  test('[Grok] mismatched requesting session is rejected before offering a decision', async () => {
    await withWorkspace('fixture', workspace => withServer(workspace, async client => {
      const result = await start(client, workspace, 'wrong-session', { provider: 'grok' });
      expect(result.status).toBe('denied');
      expect(result.deniedActions).toHaveLength(1);
      expect((await events(workspace)).filter(e => e.endsWith('-once'))).toEqual(['reject-once']);
      expect(existsSync(join(workspace.cwd, 'result.txt'))).toBe(false);
      await audit(client, workspace.cwd, result, []);
      await assertClosed(workspace);
    }));
  });

  test('[Grok] one exact approval selects the allow-once wire option', async () => {
    await withWorkspace('fixture', workspace => withServer(workspace, async client => {
      const held = await start(client, workspace, 'once', { provider: 'grok' });
      const ids = exactAction(held, workspace.cwd, command);
      expect(/^[a-f0-9-]{36}$/.test(ids.toolCallId), 'Expected a local Grok decision binding').toBe(true);
      const result = await settle(client, await call<Turn>(client, 'harness_decide', {
        ...ids, decision: 'allow_once',
      }), 'grok');
      expect(result.status).toBe('success');
      expect((await events(workspace)).filter(e => e.endsWith('-once'))).toEqual(['allow-once']);
      expect(await readFile(join(workspace.cwd, 'result.txt'), 'utf8')).toBe('ONCE\n');
      await audit(client, workspace.cwd, result, ['result.txt']);
      await assertClosed(workspace);
    }));
  });

  test('[Grok] rejecting an action is a denial even if the vendor ends with cancelled', async () => {
    await withWorkspace('fixture', workspace => withServer(workspace, async client => {
      const held = await start(client, workspace, 'deny', { provider: 'grok' });
      const ids = exactAction(held, workspace.cwd, command);
      const result = await settle(client, await call<Turn>(client, 'harness_decide', {
        ...ids, decision: 'deny',
      }), 'grok');
      expect(result.status).toBe('denied');
      expect(result.deniedActions).toHaveLength(1);
      const trace = await events(workspace);
      expect(trace).toContain('authenticate');
      expect(trace.filter(e => e.endsWith('-once'))).toEqual(['reject-once']);
      expect(trace).not.toContain('session/cancel');
      expect(existsSync(join(workspace.cwd, 'result.txt'))).toBe(false);
      await audit(client, workspace.cwd, result, []);
      await assertClosed(workspace);
    }));
  });

  for (const provider of nativeProviders) {
    test(`${labels[provider]} stop a pending decision, reject stale replies and audit cancellation`, async () => {
      await withWorkspace('fixture', workspace => withServer(workspace, async client => {
        const held = await start(client, workspace, 'stop', { provider });
        const ids = exactAction(held, workspace.cwd, command);
        await withServer(workspace, other =>
          call<void>(other, 'harness_cancel', { runId: ids.runId }, true));
        const result = await settle(client, await call<Turn>(client, 'harness_cancel', { runId: ids.runId }), provider);
        expect(result.status).toBe('cancelled');
        await call(client, 'harness_decide', { ...ids, decision: 'deny' }, true);
        expect(await events(workspace)).toContain('session/cancel');
        expect(existsSync(join(workspace.cwd, 'result.txt'))).toBe(false);
        await audit(client, workspace.cwd, result, []);
        await assertClosed(workspace);
      }));
    });
  }

  test('closing the MCP connection stops the waiting child without approving the action', async () => {
    await withWorkspace('fixture', async workspace => {
      await withServer(workspace, async client => {
        const held = await start(client, workspace, 'stop');
        expect(held.status).toBe('permission_required');
      });
      await assertClosed(workspace);
      expect(await events(workspace)).toContain('session/cancel');
      expect(existsSync(join(workspace.cwd, 'result.txt'))).toBe(false);
    });
  });

  for (const scenario of ['timeout', 'disconnect']) {
    test(`audit and close after ACP ${scenario} without a fallback launch`, async () => {
      await withWorkspace('fixture', workspace => withServer(workspace, async client => {
        const result = await start(client, workspace, scenario);
        expect(result.status).toBe(scenario === 'timeout' ? 'timeout' : 'error');
        await audit(client, workspace.cwd, result, []);
        const trace = await events(workspace);
        expect(trace.filter(e => !e.includes('/') && e !== 'initialize')).toEqual(['acp']);
        if (scenario === 'timeout') expect(trace).toContain('session/cancel');
        await assertClosed(workspace);
      }));
    });
  }

  test('unavailable restrictions and legacy continuations cannot start an agent', async () => {
    await withWorkspace('fixture', workspace => withServer(workspace, async client => {
      const { cwd, root } = workspace;
      const runs = join(root, 'data', 'runs');
      await mkdir(runs, { recursive: true });
      const conversationId = randomUUID();
      const legacy = JSON.stringify({ provider, cwd, conversationId, startedAt: new Date().toISOString() });
      const path = join(runs, 'legacy.json');
      await writeFile(path, legacy);
      await writeFile(join(root, 'scenario'), 'deny');
      const rejection = await call<{ error: string }>(client, 'harness_continue', { cwd, prompt, conversationId }, true);
      expect(rejection.error).toContain('Legacy');
      expect(await readFile(path, 'utf8')).toBe(legacy);
      for (const option of [{ mode: 'read-only' }, { mode: 'ask' }, { mode: 'auto' },
        { mode: 'edit-and-run' }, { jsonSchema: {} }, { provider: 'grok', mode: 'default' },
        { provider: 'grok', mode: 'plan' }, { provider: 'grok', sandbox: true }]) {
        const result = await call<Turn>(client, 'harness_run', { cwd, prompt, ...option }, true);
        expect(result.status).toBe('error');
      }
      expect(existsSync(join(root, 'events'))).toBe(false);
    }));
  });
});
