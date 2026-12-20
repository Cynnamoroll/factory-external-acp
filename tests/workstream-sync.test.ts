import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { promisify } from 'node:util';
import { createDefaultRegistry, type HarnessRunResult } from '../src/adapters/index.js';
import { RunStore, executeHarnessRun } from '../src/runner/index.js';
import {
  RevisionConflictError,
  createWorkstreamTaskSync,
  discoverActiveSpaceId,
  getSpaceDoc,
  updateJsonSpaceDoc,
  writeSpaceDoc,
  type ExecCommandFn,
  type WorkstreamTaskDocument,
} from '../src/workstream/index.js';

const execFileAsync = promisify(execFile);

interface MockDocEntry {
  documentId: string;
  version: number;
  body: string;
}

function createMockDroidSpaceRunner(opts: {
  attachedSpaceId?: string | null;
  initialDocs?: Record<string, { documentId?: string; version?: number; body: string }>;
  conflictOnceOnPath?: string;
  alwaysConflictOnPath?: string;
  failWriteOnPath?: string;
} = {}) {
  const docs = new Map<string, MockDocEntry>();
  let docCounter = 1;
  for (const [path, entry] of Object.entries(opts.initialDocs ?? {})) {
    docs.set(path, {
      documentId: entry.documentId ?? `doc-${docCounter++}`,
      version: entry.version ?? 1,
      body: entry.body,
    });
  }

  let conflictTriggeredOnce = false;
  const calls: Array<{ command: string; args: readonly string[] }> = [];
  const tempFilesSeen: string[] = [];

  const execCommand: ExecCommandFn = async (command, args) => {
    calls.push({ command, args: [...args] });
    assert.equal(command, 'droid');
    assert.equal(args[0], 'space');

    if (args[1] === 'status') {
      if (!opts.attachedSpaceId) {
        return {
          exitCode: 1,
          stdout: JSON.stringify({
            ok: false,
            error: 'Run this from a Droid session, or pass --session <sessionId>',
            metadata: { reason: 'session_unknown' },
          }),
          stderr: '',
        };
      }
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          sessionId: args[3] ?? 'sess-mock-1',
          spaces: [{ spaceId: opts.attachedSpaceId }],
        }),
        stderr: '',
      };
    }

    if (args[1] === 'doc' && args[2] === 'get') {
      const pathIdx = args.indexOf('--path');
      const docPath = pathIdx !== -1 ? args[pathIdx + 1]! : '';
      const entry = docs.get(docPath);
      if (!entry) {
        return {
          exitCode: 1,
          stdout: JSON.stringify({
            ok: false,
            error: `Document not found at path ${docPath}`,
            metadata: { reason: 'document_not_found' },
          }),
          stderr: '',
        };
      }
      // Match real `droid space doc get` response shape ("id" instead of "documentId").
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          id: entry.documentId,
          version: String(entry.version),
          path: docPath,
          body: entry.body,
        }),
        stderr: '',
      };
    }

    if (args[1] === 'doc' && args[2] === 'write') {
      const docPath = args[4]!;
      const fileIdx = args.indexOf('--file');
      const filePath = fileIdx !== -1 ? args[fileIdx + 1]! : '';
      tempFilesSeen.push(filePath);
      const body = await readFile(filePath, 'utf8');

      if (opts.failWriteOnPath && docPath === opts.failWriteOnPath) {
        return {
          exitCode: 1,
          stdout: JSON.stringify({
            ok: false,
            error: 'Simulated server write outage',
            metadata: { reason: 'server_error' },
          }),
          stderr: '',
        };
      }

      const docIdIdx = args.indexOf('--document-id');
      const expectedVerIdx = args.indexOf('--expected-version');
      const expectedVersion =
        expectedVerIdx !== -1 ? args[expectedVerIdx + 1] : undefined;
      const passedDocId = docIdIdx !== -1 ? args[docIdIdx + 1] : undefined;

      const existing = docs.get(docPath);

      if (
        opts.alwaysConflictOnPath === docPath ||
        (opts.conflictOnceOnPath === docPath && !conflictTriggeredOnce)
      ) {
        conflictTriggeredOnce = true;
        if (existing) {
          // Simulate concurrent writer bumping version between get and write.
          existing.version += 1;
        }
        return {
          exitCode: 1,
          stdout: JSON.stringify({
            ok: false,
            error: 'Revision conflict',
            metadata: {
              reason: 'revision_conflict',
              documentId: existing?.documentId ?? passedDocId ?? 'doc-x',
              baseVersion: expectedVersion ?? '0',
              currentVersion: String(existing?.version ?? 2),
              savedEditPath: '/tmp/saved-conflict.json',
            },
          }),
          stderr: '',
        };
      }

      if (existing) {
        if (
          expectedVersion !== String(existing.version) ||
          passedDocId !== existing.documentId
        ) {
          return {
            exitCode: 1,
            stdout: JSON.stringify({
              ok: false,
              error: 'Version mismatch',
              metadata: {
                reason: 'revision_conflict',
                documentId: existing.documentId,
                baseVersion: expectedVersion ?? 'none',
                currentVersion: String(existing.version),
              },
            }),
            stderr: '',
          };
        }
        existing.version += 1;
        existing.body = body;
        // Match real `droid space doc write` response shape ("documentId").
        return {
          exitCode: 0,
          stdout: JSON.stringify({
            documentId: existing.documentId,
            version: String(existing.version),
            path: docPath,
          }),
          stderr: '',
        };
      }

      const created: MockDocEntry = {
        documentId: `doc-${docCounter++}`,
        version: 1,
        body,
      };
      docs.set(docPath, created);
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          documentId: created.documentId,
          version: String(created.version),
          path: docPath,
        }),
        stderr: '',
      };
    }

    return { exitCode: 1, stdout: '', stderr: `Unexpected args: ${args.join(' ')}` };
  };

  return { docs, calls, tempFilesSeen, execCommand };
}

describe('Workstream space client (src/workstream/space.ts)', () => {
  it('rejects ambiguous routes, inconsistent session identity and wrong-space documents', async () => {
    for (const status of [
      { spaces: [{ spaceId: 'first' }, { id: 'second' }] },
      { spaceId: 'first', spaces: [{ spaceId: 'second' }] },
      { sessionId: 'someone-else', spaces: [{ spaceId: 'first' }] },
    ]) {
      const execCommand: ExecCommandFn = async () => ({
        exitCode: 0, stdout: JSON.stringify(status), stderr: '',
      });
      assert.equal(await discoverActiveSpaceId(undefined, { env: {}, execCommand, sessionId: 'wrapper' }), null);
      assert.equal(await discoverActiveSpaceId('explicit', { env: {}, execCommand }), 'explicit');
    }
    await assert.rejects(getSpaceDoc('space', 'tasks/T/task.json', {
      execCommand: async () => ({
        exitCode: 0, stderr: '', stdout: JSON.stringify({ id: 'one', spaceId: 'other', version: 1, body: '{}' }),
      }),
    }), /space|target/i);
  });

  it('resolves spaceId in priority order: explicit -> FBE_SPACE_ID -> droid space status -> null', async () => {
    const mock = createMockDroidSpaceRunner({ attachedSpaceId: 'space-from-status' });

    const explicit = await discoverActiveSpaceId('space-explicit', {
      execCommand: mock.execCommand,
      env: { FBE_SPACE_ID: 'space-from-env' },
    });
    assert.equal(explicit, 'space-explicit');
    assert.equal(mock.calls.length, 0);

    const fromEnv = await discoverActiveSpaceId(undefined, {
      execCommand: mock.execCommand,
      env: { FBE_SPACE_ID: 'space-from-env' },
    });
    assert.equal(fromEnv, 'space-from-env');
    assert.equal(mock.calls.length, 0);

    const fromStatus = await discoverActiveSpaceId(undefined, {
      execCommand: mock.execCommand,
      env: {},
    });
    assert.equal(fromStatus, 'space-from-status');
    assert.equal(mock.calls.length, 1);

    const unattachedMock = createMockDroidSpaceRunner({ attachedSpaceId: null });
    const none = await discoverActiveSpaceId(undefined, {
      execCommand: unattachedMock.execCommand,
      env: {},
    });
    assert.equal(none, null);
  });

  it('handles getSpaceDoc not-found as null and cleans up writeSpaceDoc temp files', async () => {
    const mock = createMockDroidSpaceRunner({ attachedSpaceId: 'sp-1' });
    const missing = await getSpaceDoc('sp-1', 'tasks/NOPE/task.json', {
      execCommand: mock.execCommand,
    });
    assert.equal(missing, null);

    const written = await writeSpaceDoc('sp-1', 'tasks/T1/note.md', 'hello\n', undefined, {
      execCommand: mock.execCommand,
    });
    assert.equal(written.version, '1');
    assert.ok(written.documentId);
    assert.equal(mock.tempFilesSeen.length, 1);

    await assert.rejects(
      () => readFile(mock.tempFilesSeen[0]!, 'utf8'),
      (err: NodeJS.ErrnoException) => err.code === 'ENOENT',
    );
  });

  it('retries updateJsonSpaceDoc on revision_conflict and preserves existing fields + status_history', async () => {
    const existingTask: WorkstreamTaskDocument = {
      id: 'TASK-77',
      title: 'Existing task',
      notes: 'Original notes',
      status: 'todo',
      created_at: '2026-12-10T00:00:00.000Z',
      created_by_session_id: 'orig-session',
      links: [{ pr_url: 'https://github.com/org/repo/pull/1' }],
      fields: { owner: 'qa', custom: true },
      status_history: [{ to: 'todo', at: '2026-12-10T00:00:00.000Z' }],
    };

    const mock = createMockDroidSpaceRunner({
      attachedSpaceId: 'sp-1',
      initialDocs: {
        'tasks/TASK-77/task.json': {
          documentId: 'doc-task-77',
          version: 3,
          body: JSON.stringify(existingTask),
        },
      },
      conflictOnceOnPath: 'tasks/TASK-77/task.json',
    });

    const result = await updateJsonSpaceDoc<WorkstreamTaskDocument>(
      'sp-1',
      'tasks/TASK-77/task.json',
      (cur) => {
        assert.ok(cur);
        return {
          ...cur,
          status: 'in_progress',
          status_history: [
            ...(cur.status_history ?? []),
            { from: 'todo', to: 'in_progress', at: '2026-12-10T01:00:00.000Z' },
          ],
        };
      },
      3,
      { execCommand: mock.execCommand },
    );

    assert.equal(result.attempts, 2);
    assert.equal(result.writeResult.version, '5');
    assert.equal(result.value.created_by_session_id, 'orig-session');
    assert.equal(result.value.notes, 'Original notes');
    assert.equal(result.value.status_history?.length, 2);
    assert.deepEqual(result.value.fields, { owner: 'qa', custom: true });
  });

  it('throws RevisionConflictError when maxRetries are exhausted', async () => {
    const mock = createMockDroidSpaceRunner({
      attachedSpaceId: 'sp-1',
      initialDocs: {
        'tasks/TASK-88/task.json': {
          documentId: 'doc-task-88',
          version: 1,
          body: JSON.stringify({ id: 'TASK-88', title: 'X', status: 'todo', created_at: '2026-12-10T00:00:00Z' }),
        },
      },
      alwaysConflictOnPath: 'tasks/TASK-88/task.json',
    });

    await assert.rejects(
      () =>
        updateJsonSpaceDoc(
          'sp-1',
          'tasks/TASK-88/task.json',
          (cur) => ({ ...(cur as Record<string, unknown>), status: 'in_progress' }),
          2,
          { execCommand: mock.execCommand },
        ),
      (err: unknown) => err instanceof RevisionConflictError && err.path === 'tasks/TASK-88/task.json',
    );
  });
});

async function workspace(t: TestContext) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'fbe-ws-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'workspace');
  await execFileAsync('git', ['init', '-b', 'main', cwd]);
  const registry = createDefaultRegistry();
  const runStore = new RunStore({ baseDir: join(root, 'store') });
  const provider = 'antigravity';
  const request = { cwd, provider, prompt: 'private instructions', agentSessionId: 'wrapper' };
  const base = { provider, timestamp: '2026-12-10T01:02:03Z' };
  const success: HarnessRunResult = {
    provider, status: 'success', exitCode: 0, durationSeconds: 1, conversationId: 'local-only-id',
    response: 'private reply', toolCalls: [], deniedActions: [], warnings: [], stderr: '', rawEventsCount: 0,
  };
  registry.run = async () => ({ ...success });
  return { request, cwd, registry, base, success, deps: { registry, runStore } };
}

describe('Workstream task sync hooks', () => {
  for (const timing of ['before start', 'on conflict'] as const) {
    for (const change of ['removed', 'reassigned', 'done', 'canceled'] as const) {
      it(`refuses a switched turn when its task is ${change} ${timing}`, async t => {
        const { request, registry, success, deps } = await workspace(t);
        const taskId = 'TASK-1';
        const spaceId = 'space';
        const linked = { ...request, taskId, spaceId };
        registry.run = async () => ({ ...success, model: 'alpha' });
        await executeHarnessRun(linked, deps);
        const taskPath = `tasks/${taskId}/task.json`;
        const logPath = `tasks/${taskId}/harness-run.md`;
        const task = { id: taskId, status: 'in_review', links: [{ session_id: request.agentSessionId }] };
        const mock = createMockDroidSpaceRunner({ initialDocs: {
          [taskPath]: { body: JSON.stringify(task) }, [logPath]: { body: 'Prior activity' },
        } });
        const changed = JSON.stringify({
          ...task,
          ...(change === 'removed' ? { links: [] } : change === 'reassigned'
            ? { links: [{ session_id: 'replacement' }] } : { status: change }),
        });
        const entry = mock.docs.get(taskPath)!;
        const withdraw = () => { entry.body = changed; entry.version++; };
        const sync = createWorkstreamTaskSync({ taskId, spaceId, spaceOptions: {
          execCommand: (command, args) => {
            if (timing === 'on conflict' && args[2] === 'write' && args[4] === taskPath && entry.version === 1) {
              withdraw();
            }
            return mock.execCommand(command, args);
          },
        } });
        let dispatched = 0;
        registry.run = async () => { dispatched++; return success; };
        await assert.rejects(executeHarnessRun({ ...linked, conversationId: success.conversationId }, {
          ...deps, taskSync: sync.hooks,
          switches: {
            scope: { workstreamTaskId: taskId, workstreamSpaceId: spaceId, orchestratorSessionId: 'owner',
              agentSessionId: request.agentSessionId },
            read: async () => ({ revision: 'a'.repeat(64), model: 'beta' }),
            validate: async () => {
              assert.deepEqual(JSON.parse(entry.body), task);
              if (timing === 'before start') withdraw();
            },
          },
        }), /linked task/i);
        assert.equal(dispatched, 0);
        assert.equal(sync.getSummary().enabled, false);
        assert.equal(entry.body, changed);
        assert.equal(entry.version, 2);
        assert.equal(mock.docs.get(logPath)?.body, 'Prior activity');
        assert.equal(mock.calls.filter(c => c.args[2] === 'get').length, timing === 'on conflict' ? 2 : 1);
        assert.equal(mock.calls.filter(c => c.args[2] === 'write').length, timing === 'on conflict' ? 1 : 0);
      });
    }
  }

  it('does not relink or reopen a task withdrawn before switched turn cleanup', async t => {
    const { request, deps } = await workspace(t);
    const result = await executeHarnessRun(request, deps);
    const ctx = {
      ...request, taskId: 'TASK-1', spaceId: 'space', requireExistingLink: true,
      runId: result.runId, logPath: result.logPath,
    };
    const path = 'tasks/TASK-1/task.json';
    const active = { id: ctx.taskId, status: 'in_review', links: [{ session_id: ctx.agentSessionId }] };
    for (const finish of ['complete', 'error']) {
      const mock = createMockDroidSpaceRunner({ initialDocs: { [path]: { body: JSON.stringify(active) } } });
      const sync = createWorkstreamTaskSync({ spaceOptions: { execCommand: mock.execCommand } });
      await sync.hooks.onStart!(ctx);
      const entry = mock.docs.get(path)!;
      const running = JSON.parse(entry.body);
      assert.equal(running.status, 'in_progress');
      entry.body = JSON.stringify({ ...running, ...(finish === 'complete' ? { status: 'done' } : { links: [] }) });
      entry.version++;
      const withdrawn = structuredClone(mock.docs);
      if (finish === 'complete') await sync.hooks.onComplete!(ctx, result);
      else await sync.hooks.onError!(ctx, new Error('Turn stopped'));
      assert.deepEqual(mock.docs, withdrawn);
      assert.ok(sync.getSummary().errors.length);
    }
  });

  it('shows only ACP-confirmed settings for each turn and clears stale task fields', async (t) => {
    const { request, registry, success, deps } = await workspace(t);
    const mock = createMockDroidSpaceRunner({ attachedSpaceId: 'space' });
    const options = { createTask: true, spaceOptions: { execCommand: mock.execCommand, env: {} } };
    const first = createWorkstreamTaskSync(options);
    const selection = { model: 'gemini-4-neon', effort: 'high' };
    const task = () => JSON.parse(mock.docs.get(first.getSummary().taskPath!)!.body) as WorkstreamTaskDocument;
    const log = () => mock.docs.get(first.getSummary().runLogPath!)!.body;
    registry.run = async () => {
      assert.equal(task().fields?.model, null);
      assert.equal(task().fields?.effort, null);
      assert.doesNotMatch(log(), /neon|high/);
      return { ...success, ...selection };
    };
    await executeHarnessRun({ ...request, ...selection }, { ...deps, taskSync: first.hooks });
    assert.equal(task().fields?.model, selection.model);
    assert.equal(task().fields?.effort, selection.effort);
    assert.match(log(), /ACP confirmed.*gemini-4-neon.*high/);
    const previous = log();

    const next = createWorkstreamTaskSync(options);
    registry.run = async () => {
      assert.equal(task().fields?.model, null);
      assert.equal(task().fields?.effort, null);
      return { ...success, status: 'error', model: 'unsafe\nmodel', effort: 'unsafe `effort`' };
    };
    await executeHarnessRun({ ...request, conversationId: success.conversationId }, { ...deps, taskSync: next.hooks });
    assert.equal(task().fields?.model, null);
    assert.equal(task().fields?.effort, null);
    assert.equal(task().fields?.last_run_status, 'error');
    assert.ok(log().endsWith(previous));
    assert.doesNotMatch(log().slice(0, -previous.length), /gemini|high|unsafe|private/);
    assert.match(log(), /not confirmed/);
  });

  it('reports confirmed model-only turns without implying an effort', async (t) => {
    const { request, registry, success, deps } = await workspace(t);
    const mock = createMockDroidSpaceRunner({ attachedSpaceId: 'space' });
    const sync = createWorkstreamTaskSync({
      createTask: true, spaceOptions: { execCommand: mock.execCommand, env: {} },
    });
    const provider = 'grok';
    const model = 'grok-4.7';
    registry.run = async () => ({ ...success, provider, model });
    await executeHarnessRun({ ...request, provider, model }, { ...deps, taskSync: sync.hooks });
    const log = mock.docs.get(sync.getSummary().runLogPath!)!.body;
    assert.match(log, /ACP confirmed.*grok-4\.7/);
    assert.doesNotMatch(log, /effort|private/i);
  });

  for (const [provider, attempts] of [['codex', 0], ['codex', 1], ['antigravity', 1]] as const) {
    it(`labels ${attempts} recorded blocked Git attempts for ${provider} independently of the HEAD audit`, async (t) => {
      const { request, registry, success, deps } = await workspace(t);
      const mock = createMockDroidSpaceRunner({ attachedSpaceId: 'space' });
      const sync = createWorkstreamTaskSync({
        createTask: true, spaceOptions: { execCommand: mock.execCommand, env: {} },
      });
      registry.run = async (_id, opts) => {
        if (attempts) {
          await assert.rejects(execFileAsync('git', ['commit', '--dry-run'], {
            cwd: opts.cwd, env: { ...process.env, ...opts.extraEnv },
          }), { code: 126 });
        }
        return { ...success, provider };
      };
      const result = await executeHarnessRun({ ...request, provider }, { ...deps, taskSync: sync.hooks });
      assert.equal(result.gitAudit.blockedGitCommands.length, attempts);
      const log = mock.docs.get(sync.getSummary().runLogPath!)!.body;
      assert.match(log, /HEAD unchanged/);
      assert.ok(log.includes(`Recorded blocked Git attempts: ${attempts}.`));
      if (provider === 'codex') {
        assert.match(log, /sandbox.*temporary guard log/i);
        assert.match(log, /empty log.*inconclusive/i);
      } else {
        assert.doesNotMatch(log, /Codex|temporary guard log/);
      }
    });
  }

  it('never creates or overwrites a missing or mismatched supplied task, even when creation is enabled', async (t) => {
    const { request, deps, registry, success } = await workspace(t);
    let dispatched = 0;
    registry.run = async () => { dispatched++; return success; };
    const taskPath = 'tasks/TASK-1/task.json';
    for (const existing of [undefined, { id: 'TASK-2', status: 'todo' }]) {
      const mock = createMockDroidSpaceRunner({
        initialDocs: existing ? { [taskPath]: { body: JSON.stringify(existing) } } : {},
      });
      const sync = createWorkstreamTaskSync({
        taskId: 'TASK-1', spaceId: 'space', createTask: true,
        spaceOptions: { execCommand: mock.execCommand, env: {} },
      });
      await assert.rejects(executeHarnessRun(request, { ...deps, taskSync: sync.hooks }), /task/i);
      assert.equal(sync.getSummary().enabled, false);
      assert.ok(sync.getSummary().errors.length);
      assert.equal(mock.calls.some(({ args }) => args[2] === 'write'), false);
      assert.equal(dispatched, 0);
      assert.equal((await deps.runStore.listRuns()).length, 0);
    }
  });

  it('stops a follow-up before dispatch if its linked task disappeared or its route changed', async (t) => {
    const { request, deps, registry, success } = await workspace(t);
    const mock = createMockDroidSpaceRunner({ attachedSpaceId: 'space' });
    const options = { createTask: true, spaceOptions: { execCommand: mock.execCommand, env: {} } };
    const sync = createWorkstreamTaskSync(options);
    const first = await executeHarnessRun(request, { ...deps, taskSync: sync.hooks });
    const { taskPath } = sync.getSummary();
    mock.docs.delete(taskPath!);
    const previousWrites = mock.calls.filter(({ args }) => args[2] === 'write').length;
    let dispatched = 0;
    registry.run = async () => { dispatched++; return success; };
    for (const change of [{}, { spaceId: 'other' }, { taskId: 'other' }, { agentSessionId: 'other' }]) {
      const next = createWorkstreamTaskSync({ ...options, ...change });
      await assert.rejects(executeHarnessRun({ ...request, conversationId: first.record.conversationId }, {
        ...deps, taskSync: next.hooks,
      }), /task/i);
    }
    assert.equal(dispatched, 0);
    assert.equal(mock.calls.filter(({ args }) => args[2] === 'write').length, previousWrites);
    assert.equal((await deps.runStore.listRuns()).length, 1);
  });

  it('keeps a completed edit reviewable after a successful no-edit follow-up', async (t) => {
    const { request, cwd, registry, success, deps } = await workspace(t);
    const mock = createMockDroidSpaceRunner({ attachedSpaceId: 'space' });
    const options = { createTask: true, spaceOptions: { execCommand: mock.execCommand, env: {} } };
    registry.run = async (_provider, opts) => {
      if (!opts.conversationId) await writeFile(join(cwd, 'review.txt'), 'one change');
      return { ...success };
    };
    const sync = createWorkstreamTaskSync(options);
    const first = await executeHarnessRun(request, { ...deps, taskSync: sync.hooks });
    const { taskPath, runLogPath } = sync.getSummary();
    assert.equal(JSON.parse(mock.docs.get(taskPath!)!.body).status, 'in_review');
    const next = createWorkstreamTaskSync(options);
    await executeHarnessRun({ ...request, conversationId: first.record.conversationId }, {
      ...deps, taskSync: next.hooks,
    });
    const task = JSON.parse(mock.docs.get(taskPath!)!.body) as WorkstreamTaskDocument;
    assert.equal(task.status, 'in_review');
    assert.equal(task.stage, 'antigravity-completed');
    assert.equal(task.fields?.changed_files_count, 0);
    assert.match(mock.docs.get(runLogPath!)!.body, /review\.txt/);
  });

  it('links the wrapper without losing metadata and publishes only verified edits and observed activity', async (t) => {
    const { request, cwd, registry, base, success, deps } = await workspace(t);
    const taskPath = 'tasks/TASK-90/task.json';
    const logPath = 'tasks/TASK-90/harness-run.md';
    const existing: WorkstreamTaskDocument = {
      id: 'TASK-90', title: 'Pre-existing task', status: 'todo', notes: 'Keep notes',
      created_at: '2026-12-08T01:02:03Z', created_by_session_id: 'creator',
      fields: { priority: 'p1' }, links: [{ session_id: 'creator' }],
      status_history: [{ to: 'todo', at: '2026-12-08T01:02:03Z' }],
    };
    const mock = createMockDroidSpaceRunner({
      attachedSpaceId: 'space',
      initialDocs: {
        [taskPath]: { body: JSON.stringify(existing) },
        [logPath]: { body: 'Earlier turn, keep me.\n' },
      },
      conflictOnceOnPath: taskPath,
    });
    const spaceOptions = { execCommand: mock.execCommand, env: {} };
    const sync = createWorkstreamTaskSync({ taskId: 'TASK-90', progressThrottleMs: 0, spaceOptions });
    await writeFile(join(cwd, 'unrelated.txt'), 'existing work');
    registry.run = async (_provider, _opts, emit) => {
      emit?.({ ...base, type: 'init', conversationId: success.conversationId, raw: 'private metadata' });
      emit?.({ ...base, type: 'text_delta', text: 'private output' });
      emit?.({ ...base, type: 'tool_start', toolName: 'execute', stepIndex: 1,
        parameters: { command: 'pnpm test --private' } });
      emit?.({ ...base, type: 'tool_end', toolName: 'execute', stepIndex: 1, output: 'private output' });
      await writeFile(join(cwd, 'app.txt'), 'changed');
      return { ...success };
    };
    const result = await executeHarnessRun(request, { ...deps, taskSync: sync.hooks });
    assert.equal(result.status, 'success');
    assert.equal(result.record.taskId, 'TASK-90');
    assert.equal(result.record.spaceId, 'space');
    assert.equal(sync.getSummary().taskCreated, false);
    assert.deepEqual(sync.getSummary().errors, []);
    assert.equal(sync.getSummary().progressUpdates, 2);
    const task = JSON.parse(mock.docs.get(taskPath)!.body) as WorkstreamTaskDocument;
    assert.equal(task.title, existing.title);
    assert.equal(task.notes, existing.notes);
    assert.equal(task.created_by_session_id, existing.created_by_session_id);
    assert.equal(task.status, 'in_review');
    assert.equal(task.stage, 'antigravity-ready-for-review');
    assert.equal(task.fields?.priority, 'p1');
    assert.equal(task.fields?.changed_files_count, 1);
    assert.equal(task.status_history?.length, 3);
    assert.deepEqual(task.links?.map((link) => link.session_id).filter(Boolean), ['creator', 'wrapper']);
    const log = mock.docs.get(logPath)!.body;
    assert.match(log, /Earlier turn, keep me/);
    assert.match(log, /app\.txt/);
    assert.match(log, /pnpm test \(completed\)/);
    assert.doesNotMatch(log + JSON.stringify(task), /private|local-only-id|unrelated/);
    assert.ok(!log.includes(cwd) && !log.includes(result.runId));
  });

  it('auto-creates one labeled task and preserves turn history when the same agent continues', async (t) => {
    const { request, deps } = await workspace(t);
    const mock = createMockDroidSpaceRunner({ attachedSpaceId: 'space' });
    const options = {
      createTask: true, taskTitle: '[Antigravity] Check parser',
      spaceOptions: { execCommand: mock.execCommand, env: {} },
    };
    const first = createWorkstreamTaskSync(options);
    const initial = await executeHarnessRun(request, {
      ...deps, taskSync: first.hooks, runIdGenerator: () => 'abcdef123456',
    });
    assert.equal(first.getSummary().taskCreated, true);
    const stored = await deps.runStore.getRun(initial.runId);
    assert.equal(stored?.taskId, 'TASK-AGY-ABCDEF');
    assert.equal(stored?.agentSessionId, 'wrapper');
    assert.equal(stored?.spaceId, 'space');
    const second = createWorkstreamTaskSync(options);
    await executeHarnessRun({ ...request, conversationId: stored!.conversationId }, {
      ...deps, taskSync: second.hooks,
    });
    assert.equal(second.getSummary().taskCreated, false);
    assert.equal(second.getSummary().taskId, stored?.taskId);
    assert.equal(mock.docs.size, 2);
    const task = JSON.parse(mock.docs.get('tasks/TASK-AGY-ABCDEF/task.json')!.body) as WorkstreamTaskDocument;
    assert.equal(task.title, '[Antigravity] Check parser');
    assert.equal(task.created_by_session_id, 'wrapper');
    assert.equal(task.links?.length, 2);
    const log = mock.docs.get('tasks/TASK-AGY-ABCDEF/harness-run.md')!.body;
    assert.equal(log.match(/Turn complete/g)?.length, 2);
  });

  it('shows decision stages, denies once without logging the request and distinguishes partial work', async (t) => {
    const { request, cwd, registry, base, success, deps } = await workspace(t);
    const mock = createMockDroidSpaceRunner({ attachedSpaceId: 'space' });
    const sync = createWorkstreamTaskSync({
      createTask: true, spaceOptions: { execCommand: mock.execCommand, env: {} },
    });
    registry.run = async (_provider, opts, emit) => {
      emit?.({ ...base, type: 'init', conversationId: success.conversationId });
      const decision = await opts.onPermission!({
        cwd, kind: 'execute', title: 'private title', toolCallId: 'action',
        command: 'private command', conversationId: success.conversationId!, paths: [],
      }, new AbortController().signal);
      assert.equal(decision, 'deny');
      await writeFile(join(cwd, 'partial.txt'), 'retain');
      return { ...success, status: 'partial', deniedActions: [{ action: 'private action', displayName: 'private label' }] };
    };
    await executeHarnessRun({ ...request, onPermission: async () => 'deny' }, {
      ...deps, taskSync: sync.hooks,
    });
    const summary = sync.getSummary();
    const task = JSON.parse(mock.docs.get(summary.taskPath!)!.body) as WorkstreamTaskDocument;
    assert.equal(task.title, '[Antigravity] Delegated task');
    assert.equal(task.status, 'in_progress');
    assert.equal(task.stage, 'antigravity-partial');
    assert.deepEqual(task.status_history?.map((e) => e.stage), [
      'antigravity-running', 'antigravity-waiting-for-approval', 'antigravity-running', 'antigravity-partial',
    ]);
    const log = mock.docs.get(summary.runLogPath!)!.body;
    assert.match(log, /Denied actions: 1/);
    assert.match(log, /partial\.txt/);
    assert.doesNotMatch(log + JSON.stringify(task), /private/);
  });

  it('reports missing authorization without asking anyone to sign in on the linked task', async t => {
    const { request, registry, success, deps } = await workspace(t);
    for (const provider of ['antigravity', 'grok', 'codex']) {
      const mock = createMockDroidSpaceRunner({ attachedSpaceId: 'space' });
      const sync = createWorkstreamTaskSync({
        createTask: true, spaceOptions: { execCommand: mock.execCommand, env: {} },
      });
      registry.run = async () => ({ ...success, provider, status: 'auth_required', authRequired: true,
        error: 'PRIVATE login instructions' });
      await executeHarnessRun({ ...request, provider }, { ...deps, taskSync: sync.hooks });
      const { taskPath, runLogPath } = sync.getSummary();
      const task = mock.docs.get(taskPath!)!.body;
      const activity = mock.docs.get(runLogPath!)!.body;
      assert.equal(JSON.parse(task).stage, `${provider}-authentication-required`);
      assert.doesNotMatch(task + activity, /PRIVATE|sign[ -]?in\b|log[ -]?in\b/i);
      assert.match(activity, /Requires an authorized local account/);
    }
  });

  for (const [status, stage] of [
    ['cancelled', 'stopped'], ['denied', 'denied'], ['timeout', 'timeout'], ['error', 'error'],
  ] as const) {
    it(`shows ${stage} and keeps partial work for review`, async (t) => {
      const { request, cwd, registry, success, deps } = await workspace(t);
      const mock = createMockDroidSpaceRunner({ attachedSpaceId: 'space' });
      const sync = createWorkstreamTaskSync({
        createTask: true, spaceOptions: { execCommand: mock.execCommand, env: {} },
      });
      registry.run = async () => {
        await writeFile(join(cwd, 'partial.txt'), 'retain');
        if (status === 'error') throw new Error('private crash');
        return { ...success, status };
      };
      const turn = executeHarnessRun(request, { ...deps, taskSync: sync.hooks });
      if (status === 'error') await assert.rejects(turn, /private crash/);
      else assert.equal((await turn).status, status);
      const summary = sync.getSummary();
      const task = JSON.parse(mock.docs.get(summary.taskPath!)!.body) as WorkstreamTaskDocument;
      assert.equal(task.stage, `antigravity-${stage}`);
      assert.equal(task.status, status === 'cancelled' ? 'canceled' : 'in_progress');
      assert.equal(task.fields?.last_run_status, status);
      const log = mock.docs.get(summary.runLogPath!)!.body;
      assert.match(log, /partial\.txt/);
      assert.doesNotMatch(log, /private|Ready for review/);
    });
  }

  it('does not lose results when unattached or when activity writes conflict', async (t) => {
    const { request, deps } = await workspace(t);
    const mock = createMockDroidSpaceRunner({ attachedSpaceId: null });
    const detached = createWorkstreamTaskSync({
      createTask: true, spaceOptions: { execCommand: mock.execCommand, env: {} },
    });
    const initial = await executeHarnessRun(request, { ...deps, taskSync: detached.hooks });
    assert.equal(initial.status, 'success');
    assert.equal(detached.getSummary().reason, 'no_active_space');
    assert.equal(mock.docs.size, 0);
    const logPath = 'tasks/TASK-X/harness-run.md';
    const conflict = createMockDroidSpaceRunner({
      attachedSpaceId: 'space', initialDocs: {
        [logPath]: { body: 'keep this content' },
        'tasks/TASK-X/task.json': { body: JSON.stringify({ id: 'TASK-X', status: 'todo' }) },
      },
      alwaysConflictOnPath: logPath,
    });
    const sync = createWorkstreamTaskSync({
      taskId: 'TASK-X', spaceOptions: { execCommand: conflict.execCommand, env: {} },
    });
    const result = await executeHarnessRun(request, { ...deps, taskSync: sync.hooks });
    assert.equal(result.status, 'success');
    assert.equal(conflict.docs.get(logPath)?.body, 'keep this content');
    assert.equal(sync.getSummary().errors.length, 1);
    assert.equal(JSON.parse(conflict.docs.get('tasks/TASK-X/task.json')!.body).stage, 'antigravity-completed');
  });
});
