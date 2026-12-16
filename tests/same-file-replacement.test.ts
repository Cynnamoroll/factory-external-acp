import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { PassThrough, Readable, Writable } from 'node:stream';
import { describe, it, type TestContext } from 'node:test';
import { promisify } from 'node:util';
import {
  ClientApp,
  ndJsonStream,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type ToolCallUpdate,
} from '@agentclientprotocol/sdk/unstable';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { checkPreviewFields } from '../src/acp/antigravity-input.js';
import type { FileContentEvidence, PermissionDenialDetail, PermissionDenialReason } from '../src/acp/diagnostics.js';
import { decidePermission } from '../src/acp/permissions.js';
import { AntigravityAdapter, HarnessRegistry } from '../src/adapters/index.js';
import type { HarnessPermissionRequest, HarnessRunOptions } from '../src/adapters/types.js';
import { decideReview, inspectReview, publishReview } from '../src/approval/broker.js';
import { createHarnessMcpServer } from '../src/mcp/server.js';
import { Turn } from '../src/mcp/turn.js';
import { RunStore } from '../src/runner/index.js';
import { ready } from './discovery-fixture.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DEFAULT_OPTIONS: RequestPermissionRequest['options'] = [
  { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'reject-once', name: 'Reject once', kind: 'reject_once' },
];

interface DenialRecord {
  reason: PermissionDenialReason;
  fileGate?: FileContentEvidence['gate'];
  detail?: PermissionDenialDetail;
}

async function workspace(t: TestContext) {
  const rawRoot = await mkdtemp(join(tmpdir(), 'fbe-same-file-replace-'));
  const root = await realpath(rawRoot);
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo');
  const nested = join(cwd, 'nested');
  await mkdir(nested, { recursive: true });
  const existing = join(cwd, 'notes.txt');
  const nestedFile = join(nested, 'entry.txt');
  const outside = join(root, 'outside.txt');
  await writeFile(existing, 'header\nalpha\nbeta\nfooter\n');
  await writeFile(nestedFile, 'line-one\nline-two\n');
  await writeFile(outside, 'outside\n');
  return { root, cwd, nested, existing, nestedFile, outside };
}

let seq = 0;

function replacementRequest(
  rawInput: unknown,
  toolOverrides: Partial<ToolCallUpdate> = {},
  requestOverrides: Partial<Omit<RequestPermissionRequest, 'toolCall'>> = {},
): RequestPermissionRequest {
  return {
    sessionId: 'session-replace-1',
    options: DEFAULT_OPTIONS,
    ...requestOverrides,
    toolCall: {
      toolCallId: `WIRE_CALL_ID_${++seq}`,
      kind: 'edit',
      title: 'WIRE_TITLE_SYNTHETIC',
      rawInput,
      ...toolOverrides,
    },
  };
}

async function runDirect(
  params: RequestPermissionRequest,
  cwd: string,
  extra: {
    onPermission?: HarnessRunOptions['onPermission'];
    signal?: AbortSignal;
    seen?: Set<string>;
  } = {},
) {
  const seenRequests: HarnessPermissionRequest[] = [];
  const denials: DenialRecord[] = [];
  const controller = new AbortController();
  const onPermission: HarnessRunOptions['onPermission'] = 'onPermission' in extra
    ? extra.onPermission
    : async (req, sig) => {
        seenRequests.push(req);
        assert.equal(sig.aborted, false);
        return 'allow_once';
      };
  const reply = await decidePermission(
    params,
    { prompt: 'Synthetic task', cwd, onPermission },
    extra.signal ?? controller.signal,
    extra.seen ?? new Set<string>(),
    undefined,
    'antigravity',
    (reason, fileGate, detail) => {
      denials.push({ reason, fileGate, detail });
    },
  );
  return { reply, seenRequests, denials };
}

describe('Safe same-file replacement review', () => {
  it('supports relative and absolute workspace targets, empty replacement, single destination, local request ID and text privacy', async (t) => {
    const { cwd, existing, nestedFile, outside } = await workspace(t);
    const targetText = 'SENTINEL_TARGET_TEXT';
    const replacementText = 'SENTINEL_REPLACEMENT_TEXT';
    const wireTitle = 'SENTINEL_WIRE_TITLE';
    const wireCallId = 'SENTINEL_WIRE_CALL_ID';

    const validTargets: Array<[string, string, string]> = [
      ['absolute top-level file', existing, replacementText],
      ['relative top-level file', 'notes.txt', replacementText],
      ['absolute nested file', nestedFile, replacementText],
      ['relative nested file', join('nested', 'entry.txt'), replacementText],
      ['empty replacement deletes snippet', existing, ''],
    ];

    for (const [label, pathValue, replacement] of validTargets) {
      const params = replacementRequest(
        { Path: pathValue, Target: targetText, Replacement: replacement },
        {
          toolCallId: `${wireCallId}_${label}`,
          title: wireTitle,
          content: [{ type: 'diff', path: pathValue, oldText: `ctx\n${targetText}\n`, newText: `ctx\n${replacement}\n` }],
          locations: [{ path: pathValue, line: 2 }],
        },
      );
      const { reply, seenRequests, denials } = await runDirect(params, cwd);
      assert.deepEqual(reply, { outcome: { outcome: 'selected', optionId: 'allow-once' } }, label);
      assert.deepEqual(denials, [], label);
      assert.equal(seenRequests.length, 1, label);
      const [req] = seenRequests;
      assert.equal(req!.kind, 'edit', label);
      assert.equal(req!.command, undefined, label);
      assert.deepEqual(req!.paths, [pathValue], `${label}: single destination only`);
      assert.equal(req!.cwd, cwd, label);
      assert.equal(req!.conversationId, params.sessionId, label);
      assert.equal(req!.title, 'Review workspace action', label);
      assert.match(req!.toolCallId, UUID_PATTERN, `${label}: local UUID request ID`);
      assert.notEqual(req!.toolCallId, params.toolCall.toolCallId, `${label}: never echoes wire ID`);
      assert.doesNotMatch(
        JSON.stringify(req),
        /SENTINEL_TARGET_TEXT|SENTINEL_REPLACEMENT_TEXT|SENTINEL_WIRE_TITLE|SENTINEL_WIRE_CALL_ID/,
        label,
      );
    }

    // Empty Target is rejected as unrecognized file fields (s4) without leaking text.
    const emptyTarget = await runDirect(
      replacementRequest({ Path: existing, Target: '', Replacement: replacementText }, { title: wireTitle }),
      cwd,
    );
    assert.deepEqual(emptyTarget.reply, { outcome: { outcome: 'selected', optionId: 'reject-once' } });
    assert.equal(emptyTarget.seenRequests.length, 0);
    assert.deepEqual(emptyTarget.denials, [{
      reason: 'request_unrecognized',
      fileGate: 'file_shape',
      detail: { check: 'unrecognized_file_fields', editShape: 's4' },
    }]);
    assert.doesNotMatch(JSON.stringify(emptyTarget.denials), /SENTINEL_/);

    // Outside-workspace and workspace-root targets are rejected as ineligible_path_safety.
    for (const [label, badPath] of [
      ['outside absolute path', outside],
      ['relative escape path', '../outside.txt'],
      ['workspace root', '.'],
    ] as const) {
      const res = await runDirect(
        replacementRequest({ Path: badPath, Target: 'alpha', Replacement: 'ALPHA' }),
        cwd,
      );
      assert.deepEqual(res.reply, { outcome: { outcome: 'selected', optionId: 'reject-once' } }, label);
      assert.equal(res.seenRequests.length, 0, label);
      assert.deepEqual(res.denials, [{
        reason: 'request_ineligible',
        fileGate: undefined,
        detail: { check: 'ineligible_path_safety' },
      }], label);
    }
  });

  it('validates replacement previews and locations directly and through ACP SDK checkPreviewFields', async (t) => {
    const { cwd, existing } = await workspace(t);

    // Direct accepted preview & location forms.
    for (const [label, toolOverrides] of [
      ['absent content and locations', {}],
      ['empty content and locations', { content: [], locations: [] }],
      ['context diff and line null', {
        content: [{ type: 'diff' as const, path: existing, oldText: 'header\nalpha\n', newText: 'header\nALPHA\n' }],
        locations: [{ path: existing, line: null }],
      }],
      ['single location without line', { locations: [{ path: existing }] }],
    ] as Array<[string, Partial<ToolCallUpdate>]>) {
      const res = await runDirect(
        replacementRequest({ Path: existing, Target: 'alpha', Replacement: 'ALPHA' }, toolOverrides),
        cwd,
      );
      assert.deepEqual(res.reply, { outcome: { outcome: 'selected', optionId: 'allow-once' } }, label);
      assert.deepEqual(res.denials, [], label);
    }

    // Direct rejected preview & location forms.
    const rejectedCases: Array<[string, Partial<ToolCallUpdate>, FileContentEvidence['gate'] | undefined, string]> = [
      ['non-array content', { content: 'bad' as unknown as ToolCallUpdate['content'] }, 'file_content', 'unrecognized_preview'],
      ['multiple diffs', {
        content: [
          { type: 'diff', path: existing, oldText: 'alpha', newText: 'ALPHA' },
          { type: 'diff', path: existing, oldText: 'beta', newText: 'BETA' },
        ],
      }, 'file_content', 'unrecognized_preview'],
      ['non-diff content item', { content: [{ type: 'terminal', terminalId: 't1' }] }, 'file_content', 'unrecognized_preview'],
      ['mismatched diff path', {
        content: [{ type: 'diff', path: join(cwd, 'other.txt'), oldText: 'alpha', newText: 'ALPHA' }],
      }, 'file_content', 'unrecognized_preview'],
      ['diff _meta', {
        content: [{ type: 'diff', path: existing, oldText: 'alpha', newText: 'ALPHA', _meta: { k: 1 } }],
      }, 'file_content', 'unrecognized_preview'],
      ['tool _meta with diff', {
        content: [{ type: 'diff', path: existing, oldText: 'alpha', newText: 'ALPHA' }],
        _meta: { k: 1 },
      }, 'file_content', 'unrecognized_metadata'],
      ['rawOutput with diff', {
        content: [{ type: 'diff', path: existing, oldText: 'alpha', newText: 'ALPHA' }],
        rawOutput: 'preview',
      }, 'file_content', 'unrecognized_output'],
      ['multiple locations', {
        locations: [{ path: existing, line: 1 }, { path: existing, line: 2 }],
      }, undefined, 'unrecognized_location_count'],
      ['mismatched location path', {
        locations: [{ path: join(cwd, 'other.txt'), line: 1 }],
      }, 'file_location', 'unrecognized_location_path'],
      ['zero location line', {
        locations: [{ path: existing, line: 0 }],
      }, 'file_location', 'unrecognized_location_line'],
      ['present undefined location line', {
        locations: [{ path: existing, line: undefined }],
      }, 'file_location', 'unrecognized_location_line'],
      ['extra location key', {
        locations: [{ path: existing, line: 1, extra: true } as unknown as { path: string; line: number }],
      }, 'file_location', 'unrecognized_location_shape'],
    ];

    for (const [label, toolOverrides, expectedGate, expectedCheck] of rejectedCases) {
      const res = await runDirect(
        replacementRequest({ Path: existing, Target: 'alpha', Replacement: 'ALPHA' }, toolOverrides),
        cwd,
      );
      assert.deepEqual(res.reply, { outcome: { outcome: 'selected', optionId: 'reject-once' } }, label);
      assert.equal(res.seenRequests.length, 0, label);
      assert.deepEqual(res.denials, [{
        reason: 'request_unrecognized',
        fileGate: expectedGate,
        detail: { check: expectedCheck },
      }], label);
    }

    // End-to-end ACP SDK ClientApp + ndJsonStream + checkPreviewFields:
    // clean replacement diff is allowed, while a diff carrying an unknown wire key stripped by the SDK is still denied.
    const agentToClient = new PassThrough();
    const clientToAgent = new PassThrough();
    const sdkDenials: DenialRecord[] = [];
    const sdkReviewed: HarnessPermissionRequest[] = [];
    const seen = new Set<string>();
    const signal = new AbortController().signal;
    const stream = checkPreviewFields(
      ndJsonStream(Writable.toWeb(clientToAgent), Readable.toWeb(agentToClient)),
    );
    const app = new ClientApp().onRequest('session/request_permission', async ({ params }) =>
      decidePermission(
        params,
        {
          prompt: 'SDK task',
          cwd,
          onPermission: async (req) => {
            sdkReviewed.push(req);
            return 'allow_once';
          },
        },
        signal,
        seen,
        undefined,
        'antigravity',
        (reason, fileGate, detail) => {
          sdkDenials.push({ reason, fileGate, detail });
        },
      ),
    );
    const connection = app.connect(stream);
    const lines = createInterface({ input: clientToAgent });
    const responses: Array<{ id: unknown; result?: RequestPermissionResponse }> = [];
    const waiters: Array<() => void> = [];
    lines.on('line', (line) => {
      if (!line.trim()) return;
      responses.push(JSON.parse(line) as { id: unknown; result?: RequestPermissionResponse });
      waiters.shift()?.();
    });
    t.after(() => {
      lines.close();
      connection.close();
      agentToClient.end();
      clientToAgent.end();
    });

    const sendWire = async (id: number, params: unknown) => {
      const wait = new Promise<void>((resolve) => { waiters.push(resolve); });
      agentToClient.write(`${JSON.stringify({ jsonrpc: '2.0', id, method: 'session/request_permission', params })}\n`);
      await wait;
      return responses.shift()!;
    };

    const cleanWire = await sendWire(1, {
      sessionId: 'sdk-session',
      options: DEFAULT_OPTIONS,
      toolCall: {
        toolCallId: 'sdk-clean',
        kind: 'edit',
        title: 'SDK_SENTINEL_TITLE',
        rawInput: { Path: existing, Target: 'alpha', Replacement: 'ALPHA' },
        content: [{ type: 'diff', path: existing, oldText: 'alpha', newText: 'ALPHA' }],
        locations: [{ path: existing, line: 2 }],
      },
    });
    assert.deepEqual(cleanWire.result, { outcome: { outcome: 'selected', optionId: 'allow-once' } });
    assert.equal(sdkReviewed.length, 1);
    assert.equal(sdkDenials.length, 0);

    const strippedWire = await sendWire(2, {
      sessionId: 'sdk-session',
      options: DEFAULT_OPTIONS,
      toolCall: {
        toolCallId: 'sdk-extra-diff-key',
        kind: 'edit',
        title: 'SDK_SENTINEL_TITLE',
        rawInput: { Path: existing, Target: 'alpha', Replacement: 'ALPHA' },
        content: [{ type: 'diff', path: existing, oldText: 'alpha', newText: 'ALPHA', unexpectedWireKey: true }],
        locations: [{ path: existing, line: 2 }],
      },
    });
    assert.deepEqual(strippedWire.result, { outcome: { outcome: 'selected', optionId: 'reject-once' } });
    assert.equal(sdkReviewed.length, 1);
    assert.deepEqual(sdkDenials, [{
      reason: 'request_unrecognized',
      fileGate: 'file_content',
      detail: { check: 'unrecognized_preview' },
    }]);
  });

  it('enforces file identity before review and rechecks identity after approval', async (t) => {
    const { cwd, nested, existing } = await workspace(t);
    const missing = join(cwd, 'absent.txt');
    const sym = join(cwd, 'link.txt');
    await symlink(existing, sym);

    const hardOriginal = join(cwd, 'hard-a.txt');
    const hardAlias = join(cwd, 'hard-b.txt');
    await writeFile(hardOriginal, 'shared\n');
    await link(hardOriginal, hardAlias);

    for (const [label, targetPath] of [
      ['missing target', missing],
      ['directory target', nested],
      ['symlink target', sym],
      ['hard-linked target (nlink > 1)', hardOriginal],
    ] as const) {
      const res = await runDirect(
        replacementRequest({ Path: targetPath, Target: 'alpha', Replacement: 'ALPHA' }),
        cwd,
      );
      assert.deepEqual(res.reply, { outcome: { outcome: 'selected', optionId: 'reject-once' } }, label);
      assert.equal(res.seenRequests.length, 0, label);
      assert.deepEqual(res.denials, [{
        reason: 'request_ineligible',
        fileGate: undefined,
        detail: { check: 'ineligible_path_safety' },
      }], label);
    }

    // Post-approval recheck catches inode replacement (rename), unlink (rm) and added hard link (link).
    const driftCases: Array<[string, (filePath: string) => Promise<void>]> = [
      ['replaced inode via rename', async (filePath) => {
        const next = `${filePath}.next`;
        await writeFile(next, 'replacement-inode\n');
        await rename(next, filePath);
      }],
      ['unlinked during review', async (filePath) => {
        await rm(filePath);
      }],
      ['hard-linked during review', async (filePath) => {
        await link(filePath, `${filePath}.alias`);
      }],
    ];

    for (const [label, mutate] of driftCases) {
      const candidate = join(cwd, `drift-${++seq}.txt`);
      await writeFile(candidate, 'alpha\n');
      const res = await runDirect(
        replacementRequest({ Path: candidate, Target: 'alpha', Replacement: 'ALPHA' }),
        cwd,
        {
          onPermission: async () => {
            await mutate(candidate);
            return 'allow_once';
          },
        },
      );
      assert.deepEqual(res.reply, { outcome: { outcome: 'selected', optionId: 'reject-once' } }, label);
      assert.deepEqual(res.denials, [{
        reason: 'request_ineligible',
        fileGate: undefined,
        detail: { check: 'ineligible_path_safety' },
      }], label);
    }
  });

  it('enforces the review lifecycle for replacement edits without leaking details on non-recognition outcomes', async (t) => {
    const { cwd, existing } = await workspace(t);
    const make = (toolCallId?: string) => replacementRequest(
      { Path: existing, Target: 'alpha', Replacement: 'ALPHA' },
      toolCallId ? { toolCallId } : {},
    );

    const disabled = await runDirect(make(), cwd, { onPermission: undefined });
    assert.deepEqual(disabled.reply, { outcome: { outcome: 'selected', optionId: 'reject-once' } });
    assert.deepEqual(disabled.denials, [{ reason: 'review_disabled', fileGate: undefined, detail: undefined }]);

    const declined = await runDirect(make(), cwd, { onPermission: async () => 'deny' });
    assert.deepEqual(declined.reply, { outcome: { outcome: 'selected', optionId: 'reject-once' } });
    assert.deepEqual(declined.denials, [{ reason: 'review_not_approved', fileGate: undefined, detail: undefined }]);

    const failed = await runDirect(make(), cwd, {
      onPermission: async () => { throw new Error('reviewer offline'); },
    });
    assert.deepEqual(failed.reply, { outcome: { outcome: 'selected', optionId: 'reject-once' } });
    assert.deepEqual(failed.denials, [{ reason: 'review_failed', fileGate: undefined, detail: undefined }]);

    const abortDuring = new AbortController();
    const cancelled = await runDirect(make(), cwd, {
      signal: abortDuring.signal,
      onPermission: async () => {
        abortDuring.abort();
        return 'allow_once';
      },
    });
    assert.deepEqual(cancelled.reply, { outcome: { outcome: 'cancelled' } });
    assert.deepEqual(cancelled.denials, [{ reason: 'request_cancelled', fileGate: undefined, detail: undefined }]);

    // Replayed wire toolCallId is rejected without invoking onPermission a second time.
    const seen = new Set<string>();
    let reviewCount = 0;
    const first = await runDirect(make('replay-wire-id'), cwd, {
      seen,
      onPermission: async () => { reviewCount++; return 'allow_once'; },
    });
    const second = await runDirect(make('replay-wire-id'), cwd, {
      seen,
      onPermission: async () => { reviewCount++; return 'allow_once'; },
    });
    assert.deepEqual(first.reply, { outcome: { outcome: 'selected', optionId: 'allow-once' } });
    assert.deepEqual(second.reply, { outcome: { outcome: 'selected', optionId: 'reject-once' } });
    assert.equal(reviewCount, 1);
    assert.deepEqual(second.denials, [{ reason: 'request_repeated', fileGate: undefined, detail: undefined }]);
  });

  async function mcpReplacementFixture(t: TestContext, params: RequestPermissionRequest) {
    const ws = await workspace(t);
    await promisify(execFile)('/usr/bin/git', ['init', '-b', 'main'], { cwd: ws.cwd });
    const runStore = new RunStore({ baseDir: join(ws.root, 'store') });
    const adapter = new AntigravityAdapter();
    ready(adapter);
    const registry = new HarnessRegistry([adapter]);
    const replies: RequestPermissionResponse[] = [];
    const seen = new Set<string>();
    registry.run = async (provider, options, emit) => {
      const conversationId = params.sessionId;
      emit?.({ type: 'init', provider, timestamp: new Date().toISOString(), conversationId });
      let deniedReason: PermissionDenialReason | undefined;
      let deniedDetail: PermissionDenialDetail | undefined;
      const reply = await decidePermission(
        params,
        { ...options, cwd: ws.cwd },
        options.signal ?? new AbortController().signal,
        seen,
        undefined,
        'antigravity',
        (reason, _gate, detail) => {
          deniedReason ??= reason;
          deniedDetail ??= detail;
        },
      );
      replies.push(reply);
      const allowed = reply.outcome.outcome === 'selected' && reply.outcome.optionId === 'allow-once';
      if (!allowed && deniedReason) {
        emit?.({ type: 'status', provider, timestamp: new Date().toISOString(), permissionDiagnostic: deniedReason });
      }
      return {
        provider,
        conversationId,
        status: allowed ? 'success' : 'denied',
        exitCode: 0,
        durationSeconds: 0.1,
        toolCalls: [],
        warnings: [],
        deniedActions: allowed ? [] : [{
          action: 'edit',
          ...(deniedReason && { reason: deniedReason }),
          ...deniedDetail,
        }],
        rawEventsCount: 1,
        response: '',
        stderr: '',
      };
    };
    const server = createHarnessMcpServer({
      registry,
      runStore,
      probe: async () => ({ installed: true, source: 'path' }),
    });
    const [local, remote] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'same-file-replacement-mcp', version: '1' });
    await server.connect(remote);
    await client.connect(local);
    t.after(async () => {
      await client.close();
      await server.close();
    });
    const call = async (name: string, args: Record<string, unknown>) => {
      const res = await client.callTool({ name, arguments: args });
      return JSON.parse((res.content as Array<{ text: string }>)[0]!.text) as Record<string, unknown>;
    };
    return { ...ws, call, replies };
  }

  it('rejects mismatched review bindings across harness_decide, live Turn verification and orchestrator broker for same-file replacement', async (t) => {
    const initialContent = 'header\nalpha\nbeta\nfooter\n';

    // 1. Human review (harness_decide) rejects mismatched toolCallId, conversationId, requestId and runId.
    const { root, cwd, existing, call, replies } = await mcpReplacementFixture(
      t,
      replacementRequest(
        { Path: 'notes.txt', Target: 'alpha', Replacement: 'SENTINEL_NEW_TEXT' },
        { title: 'SENTINEL_WIRE_TITLE' },
      ),
    );
    const pending = await call('harness_run', {
      provider: 'antigravity', cwd, prompt: 'Replace alpha', interactive: true,
    });
    assert.equal(pending.status, 'permission_required');
    const perm = pending.permission as Record<string, unknown>;
    assert.equal(perm.kind, 'edit');
    assert.deepEqual(perm.paths, ['notes.txt']);
    assert.equal(perm.cwd, cwd);
    assert.doesNotMatch(JSON.stringify(pending), /SENTINEL_NEW_TEXT|SENTINEL_WIRE_TITLE/);

    const baseDecision = {
      runId: pending.runId,
      conversationId: perm.conversationId,
      requestId: perm.requestId,
      toolCallId: perm.toolCallId,
      decision: 'allow_once',
    };
    for (const mismatch of [
      { toolCallId: randomUUID() },
      { conversationId: 'wrong-session' },
      { requestId: randomUUID() },
      { runId: randomUUID() },
    ]) {
      const rejected = await call('harness_decide', { ...baseDecision, ...mismatch });
      assert.ok(rejected.error, `expected error for mismatch ${JSON.stringify(mismatch)}`);
    }
    assert.equal(replies.length, 0);

    const declined = await call('harness_decide', { ...baseDecision, decision: 'deny' });
    assert.equal(declined.status, 'denied');
    assert.deepEqual(declined.deniedActions, [{ action: 'edit', reason: 'review_not_approved' }]);
    assert.deepEqual(replies, [{ outcome: { outcome: 'selected', optionId: 'reject-once' } }]);
    assert.equal(await readFile(existing, 'utf8'), initialContent);

    // 2. Live Turn rejects session/cwd binding mismatches and link-change verifyHuman failure.
    const turnMismatch = new Turn<void>({
      provider: 'antigravity', cwd, conversationId: 'session-replace-1', interactive: true,
    });
    t.after(() => turnMismatch.cancel());
    const wrongSession = await decidePermission(
      replacementRequest({ Path: existing, Target: 'alpha', Replacement: 'ALPHA' }, {}, { sessionId: 'other-session' }),
      { prompt: 'Synthetic', cwd, onPermission: turnMismatch.onPermission },
      new AbortController().signal,
      new Set<string>(),
      undefined,
      'antigravity',
    );
    assert.deepEqual(wrongSession, { outcome: { outcome: 'selected', optionId: 'reject-once' } });
    assert.ok(turnMismatch.permissionDiagnostics.includes('request_not_reviewable'));

    const wrongCwdDecision = await turnMismatch.onPermission({
      conversationId: 'session-replace-1',
      toolCallId: randomUUID(),
      title: 'Review workspace action',
      kind: 'edit',
      paths: [existing],
      cwd: root,
    }, new AbortController().signal);
    assert.equal(wrongCwdDecision, 'deny');

    const turnLinkChanged = new Turn<void>({
      provider: 'antigravity',
      cwd,
      conversationId: 'session-replace-1',
      interactive: true,
      verifyHuman: async () => false,
    });
    t.after(() => turnLinkChanged.cancel());
    const linkDecisionPromise = decidePermission(
      replacementRequest({ Path: existing, Target: 'alpha', Replacement: 'ALPHA' }),
      { prompt: 'Synthetic', cwd, onPermission: turnLinkChanged.onPermission },
      new AbortController().signal,
      new Set<string>(),
      undefined,
      'antigravity',
    );
    const snap = turnLinkChanged.snapshot();
    assert.equal(snap.status, 'permission_required');
    const snapPerm = snap.permission!;
    assert.equal(turnLinkChanged.decide({
      requestId: snapPerm.requestId,
      conversationId: snapPerm.conversationId,
      toolCallId: snapPerm.toolCallId,
      decision: 'allow_once',
    }), true);
    assert.deepEqual(await linkDecisionPromise, { outcome: { outcome: 'selected', optionId: 'reject-once' } });
    assert.ok(turnLinkChanged.permissionDiagnostics.includes('review_link_changed'));
    assert.ok(turnLinkChanged.permissionDiagnostics.includes('review_not_allowed'));

    // 3. Orchestrator broker rejects mismatched space/orchestrator/task/agent/review bindings on inspect and decide.
    const brokerRoot = join(root, 'broker');
    await mkdir(brokerRoot, { mode: 0o700 });
    const binding = {
      workstreamSpaceId: 'space-1',
      orchestratorSessionId: 'owner-1',
      workstreamTaskId: 'TASK-1',
      agentSessionId: 'wrapper-1',
      reviewId: randomUUID(),
    };
    let markReady!: () => void;
    const readyPromise = new Promise<void>((resolve) => { markReady = resolve; });
    const brokerSignal = new AbortController();
    t.after(() => brokerSignal.abort());
    const brokerOutcome = decidePermission(
      replacementRequest({ Path: existing, Target: 'alpha', Replacement: 'SENTINEL_BROKER_TEXT' }),
      {
        prompt: 'Synthetic',
        cwd,
        onPermission: (req, sig) => publishReview(
          brokerRoot,
          binding,
          {
            provider: 'antigravity',
            cwd: req.cwd,
            kind: req.kind,
            paths: req.paths,
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
          },
          sig,
          markReady,
        ),
      },
      brokerSignal.signal,
      new Set<string>(),
      undefined,
      'antigravity',
    );
    await readyPromise;

    for (const badBinding of [
      { ...binding, workstreamSpaceId: 'space-other' },
      { ...binding, orchestratorSessionId: 'owner-other' },
      { ...binding, workstreamTaskId: 'TASK-OTHER' },
      { ...binding, agentSessionId: 'wrapper-other' },
      { ...binding, reviewId: randomUUID() },
    ]) {
      await assert.rejects(inspectReview(brokerRoot, badBinding, brokerSignal.signal));
    }
    await assert.rejects(decideReview(brokerRoot, binding, 'allow_once', brokerSignal.signal));

    const inspected = await inspectReview(brokerRoot, binding, brokerSignal.signal);
    assert.equal(inspected.provider, 'antigravity');
    assert.equal(inspected.kind, 'edit');
    assert.deepEqual(inspected.paths, [existing]);
    assert.doesNotMatch(JSON.stringify(inspected), /SENTINEL_BROKER_TEXT/);

    for (const badBinding of [
      { ...binding, workstreamTaskId: 'TASK-OTHER' },
      { ...binding, agentSessionId: 'wrapper-other' },
      { ...binding, reviewId: randomUUID() },
    ]) {
      await assert.rejects(decideReview(brokerRoot, badBinding, 'allow_once', brokerSignal.signal));
    }

    await decideReview(brokerRoot, binding, 'deny', brokerSignal.signal);
    assert.deepEqual(await brokerOutcome, { outcome: { outcome: 'selected', optionId: 'reject-once' } });
    assert.equal(await readFile(existing, 'utf8'), initialContent);
  });

  it('denies an expired same-file replacement review cleanly and rejects late approval', async (t) => {
    const { cwd, existing, call, replies } = await mcpReplacementFixture(
      t,
      replacementRequest({ Path: 'notes.txt', Target: 'alpha', Replacement: 'ALPHA' }),
    );
    const initialContent = await readFile(existing, 'utf8');

    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
    const pending = await call('harness_run', {
      provider: 'antigravity', cwd, prompt: 'Replace alpha', interactive: true,
    });
    assert.equal(pending.status, 'permission_required');
    const perm = pending.permission as Record<string, unknown>;
    assert.equal(perm.kind, 'edit');
    assert.deepEqual(perm.paths, ['notes.txt']);

    t.mock.timers.tick(120_000);
    const final = await call('harness_wait', { runId: pending.runId });
    assert.equal(final.status, 'denied');
    assert.equal(final.permissionExpired, true);
    assert.match(String(final.permissionReason), /expired and was denied/);
    assert.deepEqual(final.deniedActions, [{ action: 'edit', reason: 'review_not_approved' }]);
    assert.ok(Array.isArray(final.permissionDiagnostics));
    assert.ok((final.permissionDiagnostics as string[]).includes('permission_expired'));
    assert.ok((final.permissionDiagnostics as string[]).includes('review_not_approved'));
    assert.deepEqual(replies, [{ outcome: { outcome: 'selected', optionId: 'reject-once' } }]);

    const late = await call('harness_decide', {
      runId: pending.runId,
      conversationId: perm.conversationId,
      requestId: perm.requestId,
      toolCallId: perm.toolCallId,
      decision: 'allow_once',
    });
    assert.ok(late.error);
    assert.equal(await readFile(existing, 'utf8'), initialContent);
  });
});
