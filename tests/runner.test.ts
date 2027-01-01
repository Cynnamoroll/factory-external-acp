import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { promisify } from 'node:util';
import { createDefaultRegistry, type HarnessRunResult } from '../src/adapters/index.js';
import { gitChange } from '../src/runner/progress.js';
import { readSwitchPending, writeSwitch } from '../src/routing/switch-store.js';
import { createWorkstreamTaskSync } from '../src/workstream/index.js';
import {
  EDIT_ONLY_PROMPT_PREFIX,
  RunStore,
  executeHarnessRun,
  type RunRecord,
  type RunnerExecutionResult,
  type SwitchHooks,
} from '../src/runner/index.js';
import { canonicalTempDir } from './temp-dir.js';

const exec = promisify(execFile);
const provider = 'antigravity';
const conversationId = 'opaque:session/id';
const base = { provider, timestamp: '2026-12-10T01:02:03Z' };
const success: HarnessRunResult = {
  provider, status: 'success', exitCode: 0, conversationId, durationSeconds: 1,
  response: 'CANARY_PRIVATE_RESPONSE', stderr: '', toolCalls: [], deniedActions: [],
  warnings: [], rawEventsCount: 0,
};

async function fixture(t: TestContext) {
  const root = await canonicalTempDir('fbe-turn-');
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo');
  await exec('git', ['init', '-b', 'main', cwd]);
  const request = { provider, cwd, prompt: 'CANARY_PRIVATE_PROMPT' };
  const runStore = new RunStore({ baseDir: join(root, 'store') });
  const registry = createDefaultRegistry();
  registry.run = async (_provider, options, emit) => {
    emit?.({ ...base, type: 'init', conversationId });
    return { ...success, warnings: [], conversationId: options.conversationId ?? conversationId };
  };
  return { root, cwd, registry, request, runStore, deps: { registry, runStore } };
}

describe('guarded ACP turns', () => {
  it('distinguishes branch changes from HEAD hash changes in review messages', () => {
    const branch = { branchBefore: 'main', branchAfter: 'other' };
    assert.equal(gitChange({ ...branch, headChanged: false }), 'branch changed (HEAD unchanged)');
    assert.equal(gitChange({ ...branch, headChanged: true }), 'HEAD and branch changed');
    assert.equal(gitChange({ ...branch, branchAfter: 'main', headChanged: true }), 'HEAD changed');
    assert.equal(gitChange({ ...branch, branchAfter: 'main', headChanged: false, refsChanged: true }), 'refs changed (HEAD unchanged)');
    assert.equal(gitChange({ ...branch, branchAfter: 'main', headChanged: false, refsChanged: false }), 'HEAD unchanged');
  });

  it('records only observed changes, protects existing work and emits ordered private summaries', async (t) => {
    const { cwd, request, deps, registry, runStore } = await fixture(t);
    await writeFile(join(cwd, 'untouched.txt'), 'existing work');
    await writeFile(join(cwd, 'already dirty.txt'), 'original');
    await exec('git', ['add', 'already dirty.txt'], { cwd });
    const events: string[] = [];
    let guard = '';
    registry.run = async (id, opts, emit) => {
      assert.equal(id, provider);
      assert.ok(opts.prompt.startsWith(EDIT_ONLY_PROMPT_PREFIX));
      assert.match(opts.prompt, /CANARY_PRIVATE_PROMPT/);
      guard = opts.extraEnv!.PATH!.split(delimiter)[0]!;
      assert.match(guard, /fbe-git-guard-/);
      await access(join(guard, 'git'));
      emit?.({ ...base, type: 'init', conversationId, raw: 'CANARY_PRIVATE_FRAME' });
      emit?.({ ...base, type: 'stderr', line: 'CANARY_PRIVATE_STDERR' });
      emit?.({ ...base, type: 'text_delta', text: 'CANARY_PRIVATE_THOUGHT' });
      emit?.({ ...base, type: 'tool_start', toolName: 'edit_file', parameters: { path: 'CANARY_PRIVATE_ARG' } });
      await writeFile(join(cwd, 'already dirty.txt'), 'modified');
      await mkdir(join(cwd, 'sub'));
      await writeFile(join(cwd, 'sub', 'new file'), 'new');
      emit?.({ ...base, type: 'tool_end', toolName: 'edit_file', output: 'CANARY_PRIVATE_TOOL_OUTPUT' });
      emit?.({ ...base, type: 'result', status: 'success', response: 'CANARY_PRIVATE_TEXT' });
      return { ...success, toolCalls: [{ name: 'CANARY_PRIVATE_TOOL', status: 'done', output: 'CANARY_PRIVATE_TOOL_OUTPUT' }] };
    };
    const result = await executeHarnessRun({ ...request, extraEnv: { PATH: process.env.PATH } }, {
      ...deps,
      taskSync: {
        onStart() { events.push('start'); },
        onProgress(_ctx, event) { events.push(event.type); },
        onComplete() { events.push('complete'); },
      },
    });
    assert.equal(result.status, 'success');
    assert.equal(result.record.changesVerified, true);
    assert.deepEqual(result.gitAudit.changedFiles, ['already dirty.txt', 'sub/new file']);
    assert.equal(await readFile(join(cwd, 'untouched.txt'), 'utf8'), 'existing work');
    assert.equal(result.gitAudit.headChanged, false);
    assert.equal(result.adapterResult.response, 'CANARY_PRIVATE_RESPONSE');
    assert.equal(events[0], 'start');
    assert.equal(events.at(-1), 'complete');
    await assert.rejects(access(guard), { code: 'ENOENT' });
    const record = await runStore.getRun(result.runId);
    const log = await runStore.readEventLog(result.runId);
    assert.equal(record?.protocol, 'acp');
    assert.match(result.gitAudit.diffStat, /already dirty\.txt/);
    assert.doesNotMatch(result.gitAudit.diffStat, /untouched\.txt/);
    assert.deepEqual(log.map((e) => e.type), ['init', 'tool_start', 'tool_end', 'result']);
    assert.doesNotMatch(JSON.stringify({ record, log }), /CANARY_PRIVATE_/);
    for (const path of [result.logPath, runStore.getRunPath(result.runId)]) {
      assert.equal((await stat(path)).mode & 0o077, 0);
    }
  });

  it('retains the Git audit, session and partial edits after an adapter throws', async (t) => {
    const { cwd, request, deps, registry, runStore } = await fixture(t);
    let partial: RunnerExecutionResult | undefined;
    registry.run = async (_provider, opts, emit) => {
      emit?.({ ...base, type: 'init', conversationId });
      await writeFile(join(cwd, 'partial'), 'leave intact');
      const env = { ...process.env, ...opts.extraEnv };
      await assert.rejects(exec('git', ['commit', '--dry-run', '-m', 'CANARY_PRIVATE_MESSAGE'], { cwd, env }), { code: 126 });
      throw new Error('CANARY_PRIVATE_CRASH');
    };
    await assert.rejects(executeHarnessRun(request, {
      ...deps,
      runIdGenerator: () => 'error-turn',
      taskSync: {
        onProgress() { throw new Error('observer failed'); },
        onError(_ctx, _error, result) { partial = result; },
      },
    }), /CANARY_PRIVATE_CRASH/);
    assert.equal(partial?.status, 'error');
    const record = await runStore.getRun('error-turn');
    assert.equal(record?.status, 'error');
    assert.equal(record?.conversationId, conversationId);
    assert.equal(record?.gitAudit?.headChanged, false);
    assert.deepEqual(record?.gitAudit?.changedFiles, ['partial']);
    assert.equal(record?.gitAudit?.blockedGitCommands[0]?.subcommand, 'commit');
    assert.doesNotMatch(JSON.stringify(record), /CANARY_PRIVATE_/);
    assert.equal(await readFile(join(cwd, 'partial'), 'utf8'), 'leave intact');
  });

  it('never launches a pre-stopped run, and distinguishes cancellation and timeout from success', async (t) => {
    const { request, deps, registry, runStore, cwd } = await fixture(t);
    const controller = new AbortController();
    let calls = 0;
    registry.run = async (_provider, opts, emit) => {
      calls++;
      assert.equal(opts.signal, controller.signal);
      emit?.({ ...base, type: 'init', conversationId });
      await writeFile(join(cwd, 'interrupted'), 'retain');
      controller.abort();
      opts.signal!.throwIfAborted();
      throw new Error('unreachable');
    };
    const stopped = await executeHarnessRun({ ...request, signal: controller.signal }, deps);
    assert.equal(stopped.status, 'cancelled');
    assert.equal((await runStore.getRun(stopped.runId))?.conversationId, conversationId);
    assert.deepEqual(stopped.gitAudit.changedFiles, ['interrupted']);
    const beforeStart = await executeHarnessRun({ ...request, signal: controller.signal }, deps);
    assert.equal(beforeStart.status, 'cancelled');
    assert.equal(beforeStart.gitAudit.headChanged, false);
    assert.equal(calls, 1);
    registry.run = async () => ({ ...success, status: 'timeout' });
    const timed = await executeHarnessRun({ ...request, conversationId }, deps);
    assert.equal(timed.status, 'timeout');
    assert.deepEqual(timed.gitAudit.changedFiles, []);
  });

  it('binds permission decisions to the live session, workspace and signal and fails closed', async (t) => {
    const { cwd, deps, registry, request } = await fixture(t);
    const controller = new AbortController();
    const action = { cwd, conversationId, toolCallId: 'check', kind: 'execute', title: 'Run tests', paths: [] };
    const decisions: string[] = [];
    let callbacks = 0;
    registry.run = async (_provider, opts, emit) => {
      emit?.({ ...base, type: 'init', conversationId });
      for (const candidate of [{ ...action, cwd: '/' }, { ...action, conversationId: 'other' }, action, action]) {
        decisions.push(await opts.onPermission!(candidate, controller.signal));
      }
      return { ...success, status: 'partial', deniedActions: [{ action: 'CANARY_PRIVATE_ACTION', displayName: 'CANARY_PRIVATE_LABEL' }] };
    };
    const result = await executeHarnessRun({
      ...request,
      onPermission: async (candidate, signal) => {
        assert.deepEqual(candidate, action);
        assert.equal(signal, controller.signal);
        if (++callbacks === 1) return 'allow_once';
        throw new Error('decision unavailable');
      },
    }, deps);
    assert.equal(callbacks, 2);
    assert.deepEqual(decisions, ['deny', 'deny', 'allow_once', 'deny']);
    assert.equal(result.status, 'partial');
    const disk = await deps.runStore.getRun(result.runId);
    const events = await deps.runStore.readEventLog(result.runId);
    assert.doesNotMatch(JSON.stringify({ disk, events, record: result.record }), /CANARY_PRIVATE_/);
  });

  it('persists redacted real adapter errors, aligned check names, and reconciles dead ownerPid on disk', async (t) => {
    const { request, deps, registry, runStore } = await fixture(t);
    registry.run = async () => ({
      ...success,
      status: 'timeout',
      error: 'Auth failed with OPENAI_API_KEY=sk-secretvalue123456 {"password": "my-db-password"} Bearer eyJhbGciOiJIUzI1NiJ9',
      toolCalls: [
        { name: 'execute', status: 'done', parameters: { command: 'cargo test --workspace' } },
        { name: 'execute', status: 'done', parameters: { command: 'pytest tests/unit' } },
        { name: 'execute', status: 'done', parameters: { command: 'go test ./...' } },
        { name: 'execute', status: 'done', parameters: { command: 'bun test' } },
        { name: 'execute', status: 'done', parameters: { command: 'tsc --noEmit' } },
        { name: 'execute', status: 'done', parameters: { command: 'bash -n scripts/run.sh' } },
        { name: 'execute', status: 'done', parameters: { command: 'shellcheck scripts/run.sh' } },
      ],
    });
    const res = await executeHarnessRun(request, deps);
    const saved = await runStore.getRun(res.runId);
    assert.ok(saved?.error);
    assert.match(saved!.error!, /Auth failed/);
    assert.doesNotMatch(saved!.error!, /sk-secretvalue123456|my-db-password|eyJhbGciOiJIUzI1NiJ9/);
    assert.deepEqual(
      saved?.toolCalls.map(c => c.name),
      ['cargo test', 'pytest', 'go test', 'bun test', 'tsc', 'bash -n', 'shellcheck'],
    );

    // Dead ownerPid record is reconciled to status='error' on disk when inspected.
    await runStore.saveRun({
      ...saved!,
      runId: 'dead-owner-reconcile',
      status: 'running',
      ownerPid: 0,
      finishedAt: undefined,
    });
    const reconciled = await runStore.getRun('dead-owner-reconcile');
    assert.equal(reconciled?.status, 'error');
    const rawOnDisk = JSON.parse(await readFile(runStore.getRunPath('dead-owner-reconcile'), 'utf8')) as RunRecord;
    assert.equal(rawOnDisk.status, 'error');
    assert.equal(rawOnDisk.ownerPid, undefined);
    assert.ok(rawOnDisk.finishedAt);
  });
});

describe('conversation model and effort', () => {
  const neon = { model: 'gemini-4-neon', effort: 'high' };

  it('persists only the request on interruption, then reuses it in a fresh process before confirming it', async (t) => {
    const { request, registry, deps, runStore } = await fixture(t);
    registry.run = async (_id, _opts, emit) => {
      emit?.({ ...base, type: 'init', conversationId });
      throw new Error('interrupted');
    };
    await assert.rejects(executeHarnessRun({ ...request, ...neon, sandbox: true }, deps), /interrupted/);
    const [first] = await runStore.listRuns();
    assert.equal(first?.requestedModel, neon.model);
    assert.equal(first?.requestedEffort, neon.effort);
    assert.equal(first?.model, undefined);
    assert.equal(first?.effort, undefined);

    const code = `
      import { executeHarnessRun, RunStore } from ${JSON.stringify(new URL('../src/runner/index.ts', import.meta.url).href)};
      import { createDefaultRegistry } from ${JSON.stringify(new URL('../src/adapters/index.ts', import.meta.url).href)};
      const registry = createDefaultRegistry();
      registry.run = async (provider, opts) => {
        const { model, effort, sandbox, onPermission } = opts;
        console.log(JSON.stringify({ model, effort, sandbox, interactive: !!onPermission }));
        return { ...${JSON.stringify(success)}, provider, model, effort };
      };
      const [baseDir, cwd, conversationId] = process.argv.slice(1);
      await executeHarnessRun({ provider: 'antigravity', cwd, conversationId, prompt: 'Follow up' },
        { registry, runStore: new RunStore({ baseDir }) });
    `;
    const { stdout } = await exec(process.execPath, [
      '--import', 'tsx', '--input-type=module', '-e', code, runStore.baseDir, request.cwd, conversationId,
    ]);
    assert.deepEqual(JSON.parse(stdout), { ...neon, sandbox: true, interactive: false });
    const [next] = await runStore.listRuns();
    assert.equal(next?.model, neon.model);
    assert.equal(next?.effort, neon.effort);
    assert.equal(next?.requestedEffort, neon.effort);
  });

  it('keeps distinct Antigravity variants and rejects conflicting settings before task or provider work', async (t) => {
    const { request, registry, deps, runStore } = await fixture(t);
    let dispatched = 0;
    registry.run = async (_id, opts) => {
      dispatched++;
      assert.equal(opts.model, neon.model);
      assert.equal(opts.effort, neon.effort);
      assert.ok(!opts.prompt.includes(neon.model));
      return { ...success, ...neon };
    };
    await executeHarnessRun({ ...request, model: 'gemini-4-neon-high' }, deps);
    await executeHarnessRun({ ...request, conversationId, ...neon }, deps);
    let starts = 0;
    for (const change of [
      { model: 'gemini-4-orchestrator-neon' }, { effort: 'xhigh' }, { model: 'gemini-4-neon-xhigh' },
      { model: 'gemini-4-neon-high', effort: 'low' },
    ]) {
      await assert.rejects(executeHarnessRun({ ...request, conversationId, ...change }, {
        ...deps, taskSync: { onStart: () => { starts++; } },
      }), /model|effort/i);
    }
    assert.equal(starts, 0);
    assert.equal(dispatched, 2);
    assert.equal((await runStore.listRuns()).length, 2);
  });

  it('keeps a model-only choice without inventing an effort, and isolates providers with the same session ID', async (t) => {
    const { request, registry, deps } = await fixture(t);
    const models = { grok: 'grok-4.7', antigravity: 'gemini-pro-orchestrator-neon' };
    registry.run = async (id, opts) => {
      assert.equal(opts.model, models[id as keyof typeof models]);
      assert.equal(opts.effort, undefined);
      assert.equal(opts.onPermission, undefined);
      return { ...success, provider: id, model: opts.model };
    };
    for (const [id, model] of Object.entries(models)) {
      await executeHarnessRun({ ...request, provider: id, model }, deps);
    }
    for (const [id, model] of Object.entries(models)) {
      const result = await executeHarnessRun({ ...request, provider: id, conversationId }, deps);
      assert.equal(result.record.model, model);
      assert.equal(result.record.requestedModel, model);
      assert.equal(result.record.effort, undefined);
      await assert.rejects(executeHarnessRun({ ...request, provider: id, conversationId, effort: 'low' }, deps), /effort/i);
    }
  });

  it('does not reclassify an older ACP model hint as confirmed', async (t) => {
    const { request, registry, runStore, deps } = await fixture(t);
    await runStore.saveRun({
      ...request, protocol: 'acp', sandbox: false, runId: 'old-acp', conversationId,
      model: 'gemini-4-neon-high', status: 'success', startedAt: base.timestamp, toolCalls: [],
      logPath: runStore.getLogPath('old-acp'),
    });
    assert.equal((await runStore.getRun('old-acp'))?.model, undefined);
    registry.run = async (_id, opts) => {
      assert.equal(opts.model, neon.model);
      assert.equal(opts.effort, neon.effort);
      return { ...success, ...neon };
    };
    await executeHarnessRun({ ...request, conversationId }, deps);
  });

  it('retains confirmed defaults across unverified turns and never substitutes a later mismatch', async (t) => {
    const { request, registry, runStore, deps } = await fixture(t);
    registry.run = async () => ({ ...success, ...neon });
    const initial = await executeHarnessRun(request, deps);
    assert.equal(initial.record.requestedModel, undefined);
    assert.equal(initial.record.requestedEffort, undefined);
    assert.equal((await runStore.getRun(initial.runId))?.model, neon.model);
    for (const confirmation of [{}, { ...neon, effort: 'xhigh' }, { ...neon, model: 'gemini-4-other' }]) {
      registry.run = async (_id, opts) => {
        assert.equal(opts.model, neon.model);
        assert.equal(opts.effort, neon.effort);
        return { ...success, ...confirmation };
      };
      const result = await executeHarnessRun({ ...request, conversationId }, deps);
      assert.equal(result.status, 'error');
      assert.equal(result.record.requestedModel, neon.model);
      assert.equal(result.record.requestedEffort, neon.effort);
      assert.equal(result.record.model, undefined);
      assert.equal(result.record.effort, undefined);
    }
    await assert.rejects(executeHarnessRun({ ...request, conversationId, effort: 'xhigh' }, deps), /effort/i);
  });

  it('refuses contradictory stored settings even when the most recent turn matches', async (t) => {
    const { request, registry, runStore, deps } = await fixture(t);
    registry.run = async () => ({ ...success, ...neon });
    const { record } = await executeHarnessRun({ ...request, ...neon }, deps);
    await runStore.saveRun({
      ...record, runId: 'older', startedAt: '2020-01-01T01:02:03Z',
      requestedEffort: 'xhigh', effort: undefined, status: 'running', ownerPid: undefined,
    });
    await assert.rejects(executeHarnessRun({ ...request, conversationId, ...neon }, deps), /effort/i);
  });

  it('saves verified init settings live, keeps them pinned but does not claim them after drift or interruption', async (t) => {
    const { request, registry, runStore, deps } = await fixture(t);
    const save = runStore.saveRun.bind(runStore);
    let live: RunRecord | null | undefined;
    runStore.saveRun = async (record) => {
      await save(record);
      if (record.status === 'running' && record.conversationId) live = await runStore.getRun(record.runId);
    };
    registry.run = async (_id, _opts, emit) => {
      emit?.({ ...base, type: 'init', conversationId, ...neon });
      return { ...success, status: 'error', error: 'ACP settings changed.' };
    };
    const drift = await executeHarnessRun(request, deps);
    assert.ok(live);
    assert.equal(live.model, neon.model);
    assert.equal(live.effort, neon.effort);
    assert.equal(drift.record.model, undefined);
    assert.equal(drift.record.effort, undefined);
    assert.equal(drift.record.requestedEffort, undefined);
    await assert.rejects(executeHarnessRun({ ...request, conversationId, effort: 'low' }, deps), /effort/i);
    registry.run = async (_id, opts) => {
      assert.equal(opts.model, neon.model);
      assert.equal(opts.effort, neon.effort);
      return { ...success, ...neon, conversationId: opts.conversationId };
    };
    await executeHarnessRun({ ...request, conversationId }, deps);
    const interrupted = { ...live, ownerPid: undefined, runId: 'lost', conversationId: 'lost-id' };
    await save(interrupted);
    const recovered = await runStore.getRun(interrupted.runId);
    assert.equal(recovered?.status, 'error');
    assert.equal(recovered?.model, undefined);
    assert.equal(recovered?.effort, undefined);
    await executeHarnessRun({ ...request, conversationId: interrupted.conversationId }, deps);
  });

  it('rejects unsafe request identifiers and strips unsafe confirmations from results and history', async (t) => {
    const { request, registry, runStore, deps } = await fixture(t);
    const unsafe = { model: 'unsafe\nmodel', effort: 'unsafe `effort`' };
    for (const change of [{ model: unsafe.model }, { effort: unsafe.effort }, { effort: 'ultra' }]) {
      await assert.rejects(executeHarnessRun({ ...request, ...change }, deps), /model|effort/i);
    }
    assert.equal((await runStore.listRuns()).length, 0);
    registry.run = async () => ({ ...success, ...unsafe, status: 'error' });
    const result = await executeHarnessRun({ ...request, ...neon }, deps);
    assert.equal(result.record.model, undefined);
    assert.equal(result.record.effort, undefined);
    assert.doesNotMatch(JSON.stringify([result, await runStore.listRuns()]), /unsafe/);
  });

  it('isolates an old unsafe model hint to its own conversation', async (t) => {
    const { request, runStore, deps } = await fixture(t);
    const { record } = await executeHarnessRun(request, deps);
    await runStore.saveRun({
      ...record, runId: 'old-hint', initialSettings: undefined,
      conversationId: 'other', model: 'unsafe hint',
    });
    await assert.rejects(executeHarnessRun({ ...request, conversationId: 'other' }, deps), /history|model/);
    const next = await executeHarnessRun({ ...request, conversationId }, deps);
    assert.equal(next.status, 'success');
    assert.doesNotMatch(JSON.stringify(await runStore.listRuns()), /unsafe hint/);
  });
});

describe('linked next-turn selections', () => {
  const scope = {
    orchestratorSessionId: 'owner', agentSessionId: 'wrapper', workstreamSpaceId: 'space', workstreamTaskId: 'TASK-1',
  };
  const link = { spaceId: 'space', taskId: 'TASK-1', agentSessionId: 'wrapper' };
  const original = { model: 'alpha', effort: 'high' };
  const next = { model: 'beta', effort: 'low' };

  async function linked(t: TestContext) {
    const { runStore, request, registry, deps } = await fixture(t);
    const peer = new RunStore({ baseDir: runStore.baseDir });
    const inspect = () => peer.withSwitchTarget(scope, async target => target);
    const queue = (settings: { model: string; effort?: string } | null) =>
      peer.withSwitchTarget(scope, target => writeSwitch(peer.baseDir, target, scope, settings));
    const switches: SwitchHooks = {
      scope,
      read: target => readSwitchPending(runStore.baseDir, target, scope),
      validate: async () => {},
    };
    const calls: unknown[] = [];
    registry.run = async (provider, opts) => {
      const { model, effort, mode, sandbox } = opts;
      calls.push({ model, effort, mode, sandbox });
      const effective = { provider, conversationId, model, effort: effort ?? 'medium' };
      await opts.beforePrompt!(effective);
      return { ...success, ...effective };
    };
    const turn = { ...request, ...link };
    const start = () => executeHarnessRun({ ...turn, ...original, mode: 'plan', sandbox: true }, deps);
    const resume = { ...turn, conversationId };
    const follow = () => executeHarnessRun(resume, { ...deps, switches });
    return { start, resume, follow, queue, inspect, peer, switches, calls, ...deps };
  }

  it('queues on the first busy prompt, reuses confirmed defaults, and keeps old logs across switches', async t => {
    const f = await linked(t);
    const proceed = f.registry.run;
    f.registry.run = async (...args) => {
      const result = await proceed(...args);
      const busy = await f.inspect();
      assert.equal(busy.busy, true);
      assert.deepEqual(busy.confirmed, original);
      await f.queue({ model: next.model });
      await assert.rejects(f.follow(), /already running/);
      return result;
    };
    const first = await f.start();
    const old = await readFile(f.runStore.getRunPath(first.runId), 'utf8');
    assert.equal(first.record.model, original.model);
    const epoch = (await f.inspect()).epoch;
    f.registry.run = proceed;
    const switched = await f.follow();
    const state = await f.inspect();
    assert.notEqual(state.epoch, epoch);
    assert.equal(switched.record.requestedEffort, undefined);
    assert.equal(switched.record.effort, 'medium');
    assert.deepEqual(state.confirmed, { model: 'beta', effort: 'medium' });
    await executeHarnessRun(f.resume, { registry: f.registry, runStore: f.peer });
    assert.equal((await f.inspect()).consumedRevision, state.consumedRevision);
    await f.queue(next);
    await f.follow();
    assert.deepEqual((await f.inspect()).confirmed, next);
    await f.queue(original);
    await f.follow();
    assert.deepEqual((await f.inspect()).confirmed, original);
    assert.deepEqual(f.calls, [original, { model: 'beta', effort: undefined }, { model: 'beta', effort: 'medium' },
      next, original].map(settings => ({ ...settings, mode: 'plan', sandbox: true })));
    assert.equal(await readFile(f.runStore.getRunPath(first.runId), 'utf8'), old);
  });

  it('rejects bypass, invalid proof, explicit override and replacement or clear during validation', async t => {
    const f = await linked(t);
    await f.start();
    await f.queue(next);
    await assert.rejects(executeHarnessRun(f.resume, { registry: f.registry, runStore: f.peer }), /verified wrapper/);
    await assert.rejects(executeHarnessRun({ ...f.resume, ...original }, { ...f, switches: f.switches }), /override/);
    f.switches.validate = async () => { throw new Error('unverified'); };
    await assert.rejects(f.follow(), /unverified/);
    for (const changed of [next, null]) {
      f.switches.validate = () => f.queue(changed);
      await assert.rejects(f.follow(), /changed/);
    }
    assert.equal(f.calls.length, 1);
    assert.equal((await f.runStore.listRuns()).length, 1);
    assert.equal((await f.inspect()).consumedRevision, undefined);
  });

  for (const race of ['replace', 'clear', 'cancel']) {
    it(`leaves linked task and activity untouched on ${race} before switch claim`, async t => {
      const f = await linked(t);
      await f.start();
      await f.queue(next);
      const stop = new AbortController();
      const initial = new Map([
        ['tasks/TASK-1/task.json', JSON.stringify({
          id: 'TASK-1', title: 'Parser', status: 'in_review', stage: 'antigravity-completed',
          fields: { last_run_status: 'success', ...original },
        })],
        ['tasks/TASK-1/harness-run.md', 'Previous turn completed.'],
      ]);
      const docs = new Map(initial);
      const sync = createWorkstreamTaskSync({ ...link, spaceOptions: {
        execCommand: async (_cmd, args) => {
          const path = args[2] === 'get' ? args[args.indexOf('--path') + 1]! : args[4]!;
          if (args[2] === 'write') docs.set(path, await readFile(args[args.indexOf('--file') + 1]!, 'utf8'));
          const reply = args[2] === 'get' ? { id: path, version: '1', path, body: docs.get(path) }
            : { documentId: path, version: '2' };
          return { exitCode: 0, stderr: '', stdout: JSON.stringify(reply) };
        },
      } });
      f.switches.validate = async () => {
        if (race === 'cancel') stop.abort();
        else await f.queue(race === 'clear' ? null : original);
      };
      await assert.rejects(executeHarnessRun({ ...f.resume, signal: stop.signal }, { ...f, taskSync: sync.hooks }),
        race === 'cancel' ? /aborted/i : /changed/);
      assert.deepEqual(docs, initial);
      assert.equal(f.calls.length, 1);
      assert.equal((await f.runStore.listRuns()).length, 1);
      const pending = await f.switches.read(await f.inspect());
      assert.equal(pending?.model, race === 'cancel' ? next.model : race === 'replace' ? original.model : undefined);
    });
  }

  it('releases the switch lock before sync and closes a claimed attempt on task binding failure', async t => {
    const f = await linked(t);
    await f.start();
    await f.queue(next);
    let failed: RunnerExecutionResult | undefined;
    await assert.rejects(executeHarnessRun(f.resume, { ...f, taskSync: {
      async onStart() {
        assert.deepEqual((await f.inspect()).applying, next);
        await f.queue(original);
        throw new Error('Task unavailable.');
      },
      onError(_ctx, _error, result) { failed = result; },
    } }), /Task unavailable/);
    assert.equal(failed?.status, 'error');
    assert.equal((await f.inspect()).busy, false);
    assert.equal((await f.inspect()).uncertain, true);
    assert.equal(f.calls.length, 1);
  });

  it('keeps a later request queued during application and after a verified cancellation', async t => {
    const f = await linked(t);
    await f.start();
    await f.queue(next);
    const proceed = f.registry.run;
    f.registry.run = async (...args) => {
      const applying = await f.inspect();
      assert.deepEqual(applying.confirmed, original);
      assert.deepEqual(applying.applying, next);
      await f.queue(original);
      const result = await proceed(...args);
      const ready = await f.inspect();
      assert.equal(ready.epoch, applying.epoch);
      assert.equal(ready.applying, undefined);
      assert.deepEqual(ready.confirmed, next);
      return { ...result, status: 'cancelled' };
    };
    assert.equal((await f.follow()).status, 'cancelled');
    assert.equal((await f.inspect()).uncertain, false);
    f.registry.run = proceed;
    assert.equal((await f.follow()).record.model, original.model);
  });

  it('never applies a choice queued after the current follow-up snapshot or replays a spent revision', async t => {
    const f = await linked(t);
    await f.start();
    const current = await executeHarnessRun(f.resume, { ...f, taskSync: { onStart: () => f.queue(next) } });
    assert.equal(current.record.model, original.model);
    const pending = await f.switches.read(await f.inspect());
    assert.ok(pending);
    assert.equal((await f.follow()).record.model, next.model);
    await f.queue(original);
    await f.follow();
    f.switches.read = async () => pending;
    await assert.rejects(f.follow(), /pending switch/);
    assert.equal(f.calls.length, 4);
  });

  it('recovers a dead applying worker without retry, and rejects an uncommitted confirmation', async t => {
    const f = await linked(t);
    await f.start();
    await f.queue(next);
    let attempt: RunRecord | null = null;
    const save = f.runStore.saveRun.bind(f.runStore);
    f.runStore.saveRun = async record => {
      if (record.status === 'running' && record.model === next.model) throw new Error('storage unavailable');
      await save(record);
      if (record.status === 'running') attempt = await f.peer.getRun(record.runId);
    };
    await assert.rejects(f.follow(), /storage unavailable/);
    assert.deepEqual((await f.inspect()).confirmed, original);
    const interrupted = attempt as RunRecord | null;
    assert.ok(interrupted?.selection?.revision);
    await save({ ...interrupted, ownerPid: 0 });
    const state = await f.inspect();
    assert.equal(state.uncertain, true);
    assert.equal(state.busy, false);
    assert.deepEqual(state.confirmed, original);
    await assert.rejects(f.follow(), /uncertain/i);
    await f.queue(original);
    assert.equal((await f.follow()).record.model, original.model);
  });

  it('does not promote a failed attempt, partial init or mere result, and requires explicit recovery', async t => {
    const f = await linked(t);
    await f.start();
    const proceed = f.registry.run;
    for (const scenario of ['before-init', 'partial', 'unverified-result', 'drift']) {
      await f.queue(next);
      f.registry.run = async (provider, opts, emit) => {
        if (scenario === 'before-init') throw new Error('interrupted');
        if (scenario === 'partial') await opts.beforePrompt!({ provider, conversationId, model: 'beta' });
        emit?.({ ...base, type: 'init', conversationId, ...next });
        if (scenario === 'unverified-result') return { ...success, ...next };
        await opts.beforePrompt!({ provider, conversationId, ...next });
        await f.queue({ model: 'stale' });
        return { ...success, status: 'error', error: 'settings changed' };
      };
      if (scenario === 'before-init' || scenario === 'partial') await assert.rejects(f.follow(), /interrupted|verify/);
      else assert.equal((await f.follow()).status, 'error');
      const state = await f.inspect();
      assert.equal(state.uncertain, true);
      assert.deepEqual(state.confirmed, scenario === 'drift' ? next : original);
      await assert.rejects(f.follow(), /uncertain/i);
      f.registry.run = proceed;
      await f.queue(original);
      await f.follow();
      assert.equal((await f.inspect()).uncertain, false);
    }
  });

  it('rejects ambiguous, missing, cross-linked and forked histories rather than using the latest request', async t => {
    const f = await linked(t);
    await assert.rejects(f.inspect(), /one linked/);
    const { record } = await f.start();
    await f.queue(next);
    const switched = await f.follow();
    const duplicate = { ...switched.record, runId: 'duplicate' };
    await f.runStore.saveRun(duplicate);
    await assert.rejects(f.inspect(), /switch history/);
    await assert.rejects(f.follow(), /switch history/);
    await f.runStore.saveRun({ ...record, runId: 'duplicate', conversationId: 'second' });
    await assert.rejects(f.inspect(), /one linked/);
    await f.runStore.saveRun({ ...record, runId: 'duplicate', taskId: 'other' });
    await assert.rejects(f.inspect(), /history|Workstream/);
    await f.runStore.saveRun({ ...record, runId: 'duplicate', conversationId: undefined, status: 'running', ownerPid: process.pid });
    await assert.rejects(f.inspect(), /one linked/);
  });
});

describe('continuation ownership', () => {
  it('preserves the plan mode and sandbox without regranting access to extra directories', async (t) => {
    const { request, root, registry, deps, runStore } = await fixture(t);
    const first = await executeHarnessRun({ ...request, sandbox: true, mode: 'plan', addDirs: [root] }, deps);
    assert.ok(!('addDirs' in (await runStore.getRun(first.runId))!));
    registry.run = async (_provider, opts) => {
      assert.equal(opts.mode, 'plan');
      assert.equal(opts.sandbox, true);
      assert.equal(opts.addDirs, undefined);
      return { ...success };
    };
    await executeHarnessRun({ ...request, conversationId }, deps);
  });

  it('refuses to resume on unreadable history without breaking status inspection', async (t) => {
    const { request, runStore, deps } = await fixture(t);
    await executeHarnessRun(request, deps);
    await writeFile(runStore.getRunPath('unreadable'), '{');
    assert.equal((await runStore.listRuns()).length, 1);
    await assert.rejects(executeHarnessRun({ ...request, conversationId }, deps), /Incomplete local turn history/);
  });

  it('keeps the sandbox on every continuation, including after a failed or interrupted upgrade', async (t) => {
    const { request, deps, registry, runStore } = await fixture(t);
    const launched: Array<boolean | undefined> = [];
    registry.run = async (_provider, options) => {
      launched.push(options.sandbox);
      return { ...success, status: launched.length === 2 ? 'error' : 'success' };
    };
    const first = await executeHarnessRun(request, deps);
    const resume = { ...request, conversationId };
    const upgrade = await executeHarnessRun({ ...resume, sandbox: true }, deps);
    const peer = new RunStore({ baseDir: runStore.baseDir });
    const next = await executeHarnessRun(resume, { registry, runStore: peer });
    assert.deepEqual(launched, [undefined, true, true]);
    assert.equal(first.record.sandbox, false);
    assert.equal(upgrade.status, 'error');
    assert.equal(next.record.sandbox, true);
    await peer.saveRun({
      ...next.record, status: 'running', ownerPid: 0, startedAt: '2099-01-01T00:00:00Z',
      runId: 'interrupted', finishedAt: undefined,
    });
    await assert.rejects(executeHarnessRun({ ...resume, sandbox: false }, deps), /sandbox/);
    assert.equal(launched.length, 3);
    await executeHarnessRun(resume, deps);
    assert.equal(launched[3], true);
  });

  it('requires an explicit sandbox for older ACP sessions without a recorded restriction', async (t) => {
    const { request, deps, runStore } = await fixture(t);
    const resume = { ...request, conversationId };
    await runStore.saveRun({
      ...resume, protocol: 'acp', runId: 'previous', status: 'success',
      startedAt: base.timestamp, toolCalls: [], logPath: runStore.getLogPath('previous'),
    });
    await assert.rejects(executeHarnessRun(resume, deps), /sandbox/);
    await assert.rejects(executeHarnessRun({ ...resume, sandbox: false }, deps), /sandbox/);
    await executeHarnessRun({ ...resume, sandbox: true }, deps);
    const resumed = await executeHarnessRun(resume, deps);
    assert.equal(resumed.record.sandbox, true);
  });

  it('does not supply sandbox options to Grok when resuming', async (t) => {
    const { request, deps, registry } = await fixture(t);
    const grok = { ...request, provider: 'grok' };
    registry.run = async (id, opts) => {
      assert.equal(opts.sandbox, undefined);
      return { ...success, provider: id };
    };
    await executeHarnessRun(grok, deps);
    const next = await executeHarnessRun({ ...grok, conversationId }, deps);
    assert.equal(next.record.sandbox, undefined);
  });

  it('resumes the same real workspace and rejects cross-provider, task, space or agent use', async (t) => {
    const { root, cwd, request, deps, registry, runStore } = await fixture(t);
    const link = { taskId: 'TASK-1', spaceId: 'space', agentSessionId: 'wrapper' };
    await executeHarnessRun({ ...request, ...link }, deps);
    const alias = join(root, 'alias');
    await symlink(cwd, alias);
    let resumed = 0;
    registry.run = async (_provider, options) => {
      resumed++;
      assert.equal(options.cwd, cwd);
      assert.equal(options.conversationId, conversationId);
      return { ...success };
    };
    const next = await executeHarnessRun({ ...request, cwd: alias, conversationId }, deps);
    assert.equal(next.record.taskId, link.taskId);
    assert.equal(next.record.spaceId, link.spaceId);
    assert.equal(next.record.agentSessionId, link.agentSessionId);
    for (const target of [{ cwd: root }, { taskId: 'other' }, { spaceId: 'other' }, { agentSessionId: 'other' }]) {
      await assert.rejects(executeHarnessRun({ ...request, conversationId, ...target }, deps), /workspace|Workstream/);
    }
    await assert.rejects(runStore.resolveConversation({ provider: 'other', cwd, conversationId }), /provider/);
    await assert.rejects(executeHarnessRun({ ...request, conversationId: 'unknown' }, deps), /new one/);
    assert.equal(resumed, 1);
  });

  it('keeps legacy files readable, never launches replacement turns and rejects invalid IDs', async (t) => {
    const { request, deps, runStore } = await fixture(t);
    await runStore.saveRun({
      ...request, runId: 'old', conversationId, status: 'success',
      startedAt: base.timestamp, toolCalls: [], logPath: runStore.getLogPath('old'),
    });
    await runStore.appendEventLog('old', { ...base, type: 'init', conversationId });
    await assert.rejects(executeHarnessRun({ ...request, conversationId }, deps), /Legacy.*new conversation/);
    await assert.rejects(executeHarnessRun(request, { ...deps, runIdGenerator: () => 'old' }), /already exists/);
    assert.equal((await runStore.listRuns()).length, 1);
    assert.equal((await runStore.readEventLog('old')).length, 1);
    await assert.rejects(runStore.getRun('../old'), /Invalid/);
  });

  it('recovers interrupted sessions without treating a dead owner as active or inventing an audit', async (t) => {
    const { request, deps, runStore } = await fixture(t);
    const started = await executeHarnessRun(request, deps);
    const interrupted = {
      ...started.record, runId: 'interrupted', status: 'running' as const,
      ownerPid: 0, finishedAt: undefined, gitAudit: undefined,
    };
    await runStore.saveRun(interrupted);
    const record = await runStore.getRun(interrupted.runId);
    assert.equal(record?.status, 'error');
    assert.equal(record?.changesVerified, false);
    assert.match(record?.error ?? '', /interrupted/);
    const resumed = await executeHarnessRun({ ...request, conversationId }, deps);
    assert.equal(resumed.status, 'success');
    assert.equal(resumed.record.conversationId, conversationId);
  });

  it('rejects simultaneous continuations across stores and releases ownership on failure', async (t) => {
    const { request, deps, registry, runStore } = await fixture(t);
    await executeHarnessRun(request, deps);
    const peer = new RunStore({ baseDir: runStore.baseDir });
    const release = await runStore.claimConversation(provider, conversationId);
    await assert.rejects(peer.claimConversation(provider, conversationId), /already running/);
    await release();
    registry.run = async () => ({ ...success, conversationId: 'unexpected' });
    await assert.rejects(executeHarnessRun({ ...request, conversationId }, deps), /different conversation/);
    await assert.rejects(peer.resolveConversation({ ...request, conversationId: 'unexpected' }), /No local/);
    registry.run = async () => ({ ...success });
    const next = await executeHarnessRun({ ...request, conversationId }, { registry, runStore: peer });
    assert.equal(next.status, 'success');
  });
});
