import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { promisify } from 'node:util';
import { createDefaultRegistry, type HarnessRunResult } from '../src/adapters/index.js';
import { gitChange } from '../src/runner/progress.js';
import {
  EDIT_ONLY_PROMPT_PREFIX,
  RunStore,
  executeHarnessRun,
  type RunnerExecutionResult,
} from '../src/runner/index.js';

const exec = promisify(execFile);
const provider = 'antigravity';
const conversationId = 'opaque:session/id';
const base = { provider, timestamp: '2026-12-10T01:02:03Z' };
const success: HarnessRunResult = {
  provider, status: 'success', exitCode: 0, conversationId, durationSeconds: 1,
  response: 'private response', stderr: '', toolCalls: [], deniedActions: [],
  warnings: [], rawEventsCount: 0,
};

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'fbe-turn-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo');
  await exec('git', ['init', '-b', 'main', cwd]);
  const request = { provider, cwd, prompt: 'private prompt' };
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
      assert.match(opts.prompt, /private prompt/);
      guard = opts.extraEnv!.PATH!.split(delimiter)[0]!;
      assert.match(guard, /fbe-git-guard-/);
      await access(join(guard, 'git'));
      emit?.({ ...base, type: 'init', conversationId, raw: 'private frame' });
      emit?.({ ...base, type: 'stderr', line: 'private stderr' });
      emit?.({ ...base, type: 'text_delta', text: 'private thought' });
      emit?.({ ...base, type: 'tool_start', toolName: 'edit_file', parameters: { path: 'private arg' } });
      await writeFile(join(cwd, 'already dirty.txt'), 'modified');
      await mkdir(join(cwd, 'sub'));
      await writeFile(join(cwd, 'sub', 'new file'), 'new');
      emit?.({ ...base, type: 'tool_end', toolName: 'edit_file', output: 'private tool output' });
      emit?.({ ...base, type: 'result', status: 'success', response: 'private text' });
      return { ...success, toolCalls: [{ name: 'private tool', status: 'done', output: 'private tool output' }] };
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
    assert.equal(result.adapterResult.response, 'private response');
    assert.equal(events[0], 'start');
    assert.equal(events.at(-1), 'complete');
    await assert.rejects(access(guard), { code: 'ENOENT' });
    const record = await runStore.getRun(result.runId);
    const log = await runStore.readEventLog(result.runId);
    assert.equal(record?.protocol, 'acp');
    assert.deepEqual(log.map((e) => e.type), ['init', 'tool_start', 'tool_end', 'result']);
    assert.doesNotMatch(JSON.stringify({ record, log }), /private/);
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
      await assert.rejects(exec('git', ['commit', '--dry-run', '-m', 'private message'], { cwd, env }), { code: 126 });
      throw new Error('private crash');
    };
    await assert.rejects(executeHarnessRun(request, {
      ...deps,
      runIdGenerator: () => 'error-turn',
      taskSync: {
        onProgress() { throw new Error('observer failed'); },
        onError(_ctx, _error, result) { partial = result; },
      },
    }), /private crash/);
    assert.equal(partial?.status, 'error');
    const record = await runStore.getRun('error-turn');
    assert.equal(record?.status, 'error');
    assert.equal(record?.conversationId, conversationId);
    assert.equal(record?.gitAudit?.headChanged, false);
    assert.deepEqual(record?.gitAudit?.changedFiles, ['partial']);
    assert.equal(record?.gitAudit?.blockedGitCommands[0]?.subcommand, 'commit');
    assert.doesNotMatch(JSON.stringify(record), /private/);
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
      return { ...success, status: 'partial', deniedActions: [{ action: 'private action', displayName: 'private label' }] };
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
    assert.doesNotMatch(JSON.stringify({ disk, events, record: result.record }), /private/);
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
