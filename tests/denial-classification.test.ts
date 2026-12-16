import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { promisify } from 'node:util';
import type { RequestPermissionRequest, ToolCallUpdate } from '@agentclientprotocol/sdk/unstable';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  INELIGIBLE_DENIAL_CHECKS,
  PERMISSION_DENIAL_CHECKS,
  UNRECOGNIZED_DENIAL_CHECKS,
  UNRECOGNIZED_EDIT_SHAPES,
  isCompatibleDenialCheck,
  isPermissionDenialCheck,
  isUnrecognizedEditShape,
  permissionDenialDetailOf,
  type FileContentEvidence,
  type PermissionDenialDetail,
  type PermissionDenialReason,
  type UnrecognizedEditShape,
} from '../src/acp/diagnostics.js';
import { classifyUnrecognizedEditShape, decidePermission } from '../src/acp/permissions.js';
import { AntigravityAdapter, GrokAdapter, HarnessRegistry } from '../src/adapters/index.js';
import type { HarnessDeniedAction, HarnessRunOptions } from '../src/adapters/types.js';
import { publicRecord } from '../src/mcp/delegation.js';
import { createHarnessMcpServer } from '../src/mcp/server.js';
import { RunStore, type RunRecord } from '../src/runner/index.js';
import { ready } from './discovery-fixture.js';

interface DenialReport {
  reason: PermissionDenialReason;
  fileGate?: FileContentEvidence['gate'];
  detail?: PermissionDenialDetail;
  argCount: number;
}

const DEFAULT_OPTIONS: RequestPermissionRequest['options'] = [
  { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'reject-once', name: 'Reject once', kind: 'reject_once' },
];

async function workspace(t: TestContext) {
  const rawRoot = await mkdtemp(join(tmpdir(), 'fbe-denial-classify-'));
  const root = await realpath(rawRoot);
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo');
  const outside = join(root, 'outside.txt');
  const existing = join(cwd, 'sample.txt');
  const missing = join(cwd, 'new.txt');
  await writeFile(outside, 'outside\n');
  await mkdir(cwd, { recursive: true });
  await writeFile(existing, 'alpha\nbeta\ngamma\n');
  return { root, cwd, outside, existing, missing };
}

let nextCallId = 0;

function buildRequest(
  toolCall: Partial<ToolCallUpdate>,
  overrides: Partial<Omit<RequestPermissionRequest, 'toolCall'>> = {},
): RequestPermissionRequest {
  return {
    sessionId: 'session-1',
    options: DEFAULT_OPTIONS,
    ...overrides,
    toolCall: {
      toolCallId: `call-${++nextCallId}`,
      kind: 'edit',
      title: 'Workspace edit',
      ...toolCall,
    },
  };
}

async function runDecision(
  params: RequestPermissionRequest,
  cwd: string,
  extra: {
    provider?: string;
    onPermission?: HarnessRunOptions['onPermission'];
    signal?: AbortSignal;
    seen?: Set<string>;
    throwInOnDenied?: boolean;
  } = {},
) {
  const reports: DenialReport[] = [];
  const controller = new AbortController();
  const options: HarnessRunOptions = {
    prompt: 'Synthetic task',
    cwd,
    onPermission: 'onPermission' in extra ? extra.onPermission : (async () => 'allow_once'),
  };
  const reply = await decidePermission(
    params,
    options,
    extra.signal ?? controller.signal,
    extra.seen ?? new Set<string>(),
    undefined,
    'provider' in extra ? extra.provider : 'antigravity',
    function record(reason, fileGate, detail) {
      reports.push({ reason, fileGate, detail, argCount: arguments.length });
      if (extra.throwInOnDenied) throw new Error('diagnostic observer failed');
    },
  );
  return { reply, reports };
}

describe('Antigravity denial classification', () => {
  it('classifies every Antigravity recognition failure check distinctly', async (t) => {
    const { cwd, existing } = await workspace(t);
    const otherDir = join(cwd, 'sub');

    const cases: Array<[string, RequestPermissionRequest, string, FileContentEvidence['gate']?]> = [
      [
        'request metadata on read',
        buildRequest({ kind: 'read', rawInput: { path: 'sample.txt' } }, { _meta: { origin: 'fixture' } }),
        'unrecognized_request_metadata',
      ],
      [
        'request metadata on edit',
        buildRequest({ kind: 'edit', rawInput: { path: 'sample.txt' } }, { _meta: { origin: 'fixture' } }),
        'unrecognized_request_metadata',
      ],
      [
        'non-object rawInput string',
        buildRequest({ kind: 'edit', rawInput: 'not-an-object' }),
        'unrecognized_input_shape',
      ],
      [
        'array rawInput',
        buildRequest({ kind: 'read', rawInput: ['sample.txt'] }),
        'unrecognized_input_shape',
      ],
      [
        'missing rawInput on edit',
        buildRequest({ kind: 'edit', rawInput: undefined }),
        'unrecognized_input_shape',
      ],
      [
        'missing rawInput on execute',
        buildRequest({ kind: 'execute', rawInput: undefined }),
        'unrecognized_input_shape',
      ],
      [
        'blank sessionId',
        buildRequest({ kind: 'read', rawInput: { path: 'sample.txt' } }, { sessionId: '   ' }),
        'unrecognized_identifier',
      ],
      [
        'control char toolCallId',
        buildRequest({ kind: 'read', toolCallId: 'call\x00id', rawInput: { path: 'sample.txt' } }),
        'unrecognized_identifier',
      ],
      [
        'control char title',
        buildRequest({ kind: 'read', title: 'Read\u0007file', rawInput: { path: 'sample.txt' } }),
        'unrecognized_title',
      ],
      [
        'overlong title',
        buildRequest({ kind: 'read', title: 'x'.repeat(513), rawInput: { path: 'sample.txt' } }),
        'unrecognized_title',
      ],
      [
        'unrecognized file fields on read',
        buildRequest({ kind: 'read', rawInput: { Path: existing, StartLine: 0 } }),
        'unrecognized_file_fields',
      ],
      [
        'unrecognized execute fields',
        buildRequest({ kind: 'execute', rawInput: { CommandLine: 'pwd', UnknownFlag: true } }),
        'unrecognized_execute_fields',
      ],
      [
        'native execute with IsDaemon true falls through to execute fields',
        buildRequest({ kind: 'execute', rawInput: { CommandLine: 'pwd', toolSummary: 'List', IsDaemon: true } }),
        'unrecognized_execute_fields',
      ],
      [
        'conflicting Cwd and cwd on read',
        buildRequest({ kind: 'read', rawInput: { path: 'sample.txt', Cwd: cwd, cwd } }),
        'unrecognized_cwd',
      ],
      [
        'mismatched cwd on read',
        buildRequest({ kind: 'read', rawInput: { path: 'sample.txt', cwd: otherDir } }),
        'unrecognized_cwd',
      ],
      [
        'non-string cwd on execute',
        buildRequest({ kind: 'execute', rawInput: { CommandLine: 'pwd', cwd: 42 } }),
        'unrecognized_cwd',
      ],
      [
        'plain edit with unexpected content preview',
        buildRequest({
          kind: 'edit',
          rawInput: { path: 'sample.txt' },
          content: [{ type: 'diff', path: existing, oldText: 'alpha', newText: 'ALPHA' }],
        }),
        'unrecognized_preview',
        'file_content',
      ],
      [
        'plain edit with rawOutput',
        buildRequest({ kind: 'edit', rawInput: { path: 'sample.txt' }, rawOutput: { ok: true } }),
        'unrecognized_output',
      ],
      [
        'plain edit with tool _meta',
        buildRequest({ kind: 'edit', rawInput: { path: 'sample.txt' }, _meta: { k: 1 } }),
        'unrecognized_metadata',
      ],
      [
        'native replacement edit with mismatched diff preview',
        buildRequest({
          kind: 'edit',
          rawInput: { Path: existing, Target: 'alpha', Replacement: 'ALPHA' },
          content: [{ type: 'diff', path: join(cwd, 'other.txt'), oldText: 'alpha', newText: 'ALPHA' }],
        }),
        'unrecognized_preview',
        'file_content',
      ],
      [
        'native replacement edit with tool _meta alongside diff',
        buildRequest({
          kind: 'edit',
          rawInput: { Path: existing, Target: 'alpha', Replacement: 'ALPHA' },
          content: [{ type: 'diff', path: existing, oldText: 'alpha', newText: 'ALPHA' }],
          _meta: { k: 1 },
        }),
        'unrecognized_metadata',
        'file_content',
      ],
      [
        'native replacement edit with rawOutput alongside diff',
        buildRequest({
          kind: 'edit',
          rawInput: { Path: existing, Target: 'alpha', Replacement: 'ALPHA' },
          content: [{ type: 'diff', path: existing, oldText: 'alpha', newText: 'ALPHA' }],
          rawOutput: 'preview',
        }),
        'unrecognized_output',
        'file_content',
      ],
      [
        'zero target fields on read',
        buildRequest({ kind: 'read', rawInput: {} }),
        'unrecognized_target_count',
      ],
      [
        'multiple target fields on edit',
        buildRequest({ kind: 'edit', rawInput: { path: 'sample.txt', TargetFile: 'sample.txt' } }),
        'unrecognized_target_count',
      ],
      [
        'non-string target on edit',
        buildRequest({ kind: 'edit', rawInput: { path: 123 } }),
        'unrecognized_target_type',
      ],
      [
        'whitespace-only target on read',
        buildRequest({ kind: 'read', rawInput: { path: '   ' } }),
        'unrecognized_target_type',
      ],
      [
        'conflicting target paths on execute',
        buildRequest({ kind: 'execute', rawInput: { CommandLine: 'pwd', path: 'a.txt', TargetFile: 'b.txt' } }),
        'unrecognized_target_conflict',
      ],
      [
        'non-string target path on execute',
        buildRequest({ kind: 'execute', rawInput: { CommandLine: 'pwd', path: 99 } }),
        'unrecognized_target_type',
      ],
      [
        'multiple locations on read',
        buildRequest({
          kind: 'read',
          rawInput: { path: 'sample.txt' },
          locations: [{ path: 'sample.txt' }, { path: 'sample.txt' }],
        }),
        'unrecognized_location_count',
      ],
      [
        'extra field in location on edit',
        buildRequest({
          kind: 'edit',
          rawInput: { path: 'sample.txt' },
          locations: [{ path: 'sample.txt', extra: true } as unknown as { path: string }],
        }),
        'unrecognized_location_shape',
        'file_location',
      ],
      [
        'mismatched location path on edit',
        buildRequest({
          kind: 'edit',
          rawInput: { path: 'sample.txt' },
          locations: [{ path: 'other.txt' }],
        }),
        'unrecognized_location_path',
        'file_location',
      ],
      [
        'zero line in location on edit',
        buildRequest({
          kind: 'edit',
          rawInput: { path: 'sample.txt' },
          locations: [{ path: 'sample.txt', line: 0 }],
        }),
        'unrecognized_location_line',
        'file_location',
      ],
      [
        'present undefined line in location on edit',
        buildRequest({
          kind: 'edit',
          rawInput: { path: 'sample.txt' },
          locations: [{ path: 'sample.txt', line: undefined }],
        }),
        'unrecognized_location_line',
        'file_location',
      ],
      [
        'native multi-edit missing location',
        buildRequest({
          kind: 'edit',
          rawInput: {
            Path: existing,
            Edits: [
              { Target: 'alpha', Replacement: 'ALPHA' },
              { Target: 'beta', Replacement: 'BETA' },
            ],
          },
          content: [
            { type: 'diff', path: existing, oldText: 'alpha', newText: 'ALPHA' },
            { type: 'diff', path: existing, oldText: 'beta', newText: 'BETA' },
          ],
        }),
        'unrecognized_location_count',
        'file_location',
      ],
      [
        'native multi-edit mismatched location path',
        buildRequest({
          kind: 'edit',
          rawInput: {
            Path: existing,
            Edits: [
              { Target: 'alpha', Replacement: 'ALPHA' },
              { Target: 'beta', Replacement: 'BETA' },
            ],
          },
          content: [
            { type: 'diff', path: existing, oldText: 'alpha', newText: 'ALPHA' },
            { type: 'diff', path: existing, oldText: 'beta', newText: 'BETA' },
          ],
          locations: [{ path: join(cwd, 'other.txt'), line: 1 }],
        }),
        'unrecognized_location_path',
        'file_location',
      ],
      [
        'native multi-edit invalid location line',
        buildRequest({
          kind: 'edit',
          rawInput: {
            Path: existing,
            Edits: [
              { Target: 'alpha', Replacement: 'ALPHA' },
              { Target: 'beta', Replacement: 'BETA' },
            ],
          },
          content: [
            { type: 'diff', path: existing, oldText: 'alpha', newText: 'ALPHA' },
            { type: 'diff', path: existing, oldText: 'beta', newText: 'BETA' },
          ],
          locations: [{ path: existing, line: -5 }],
        }),
        'unrecognized_location_line',
        'file_location',
      ],
      [
        'multiple command fields on execute',
        buildRequest({ kind: 'execute', rawInput: { CommandLine: 'pwd', command: 'pwd' } }),
        'unrecognized_command_fields',
      ],
      [
        'non-string command field on execute',
        buildRequest({ kind: 'execute', rawInput: { CommandLine: 404 } }),
        'unrecognized_command_fields',
      ],
    ];

    for (const [label, params, expectedCheck, expectedGate] of cases) {
      const { reply, reports } = await runDecision(params, cwd);
      assert.deepEqual(reply, { outcome: { outcome: 'selected', optionId: 'reject-once' } }, label);
      assert.equal(reports.length, 1, `${label}: expected exactly one denial report`);
      const [report] = reports;
      assert.equal(report!.reason, 'request_unrecognized', label);
      assert.equal(report!.fileGate, expectedGate, label);
      assert.deepEqual(report!.detail, { check: expectedCheck }, label);
      assert.ok(isCompatibleDenialCheck('request_unrecognized', report!.detail?.check), label);
    }
  });

  it('classifies Antigravity eligibility failures distinctly from recognition failures', async (t) => {
    const { cwd, outside, existing, missing } = await workspace(t);

    const cases: Array<[string, RequestPermissionRequest, string, string?]> = [
      [
        'relative workspace cwd',
        buildRequest({ kind: 'read', rawInput: { path: 'sample.txt' } }),
        'ineligible_cwd',
        'relative/workspace',
      ],
      [
        'execute with workspace path fails path count',
        buildRequest({ kind: 'execute', rawInput: { CommandLine: 'pwd', path: 'sample.txt' } }),
        'ineligible_path_count',
      ],
      [
        'execute with > 16 paths fails path count before path safety',
        buildRequest({
          kind: 'execute',
          rawInput: { CommandLine: 'pwd' },
          locations: Array.from({ length: 17 }, (_, i) => ({ path: `file-${i}.txt` })),
        }),
        'ineligible_path_count',
      ],
      [
        'edit targeting workspace root fails path safety',
        buildRequest({ kind: 'edit', rawInput: { path: '.' } }),
        'ineligible_path_safety',
      ],
      [
        'read outside workspace fails path safety',
        buildRequest({ kind: 'read', rawInput: { path: outside } }),
        'ineligible_path_safety',
      ],
      [
        'native replacement on missing file fails edit target safety',
        buildRequest({ kind: 'edit', rawInput: { Path: missing, Target: 'a', Replacement: 'b' } }),
        'ineligible_path_safety',
      ],
      [
        'native create without Overwrite on existing file fails edit target safety',
        buildRequest({ kind: 'edit', rawInput: { Path: existing, Content: 'updated' } }),
        'ineligible_path_safety',
      ],
      [
        'execute missing command string fails command fields',
        buildRequest({ kind: 'execute', rawInput: {} }),
        'ineligible_command_fields',
      ],
      [
        'execute with non-allowlisted benign command fails command restriction',
        buildRequest({ kind: 'execute', rawInput: { CommandLine: 'date' } }),
        'ineligible_command_restriction',
      ],
      [
        'unsupported kind delete',
        buildRequest({ kind: 'delete', rawInput: { path: 'sample.txt' } }),
        'ineligible_kind',
      ],
      [
        'unsupported kind search',
        buildRequest({ kind: 'search', rawInput: {} }),
        'ineligible_kind',
      ],
    ];

    for (const [label, params, expectedCheck, customCwd] of cases) {
      const { reply, reports } = await runDecision(params, customCwd ?? cwd);
      assert.deepEqual(reply, { outcome: { outcome: 'selected', optionId: 'reject-once' } }, label);
      assert.equal(reports.length, 1, `${label}: expected exactly one denial report`);
      const [report] = reports;
      assert.equal(report!.reason, 'request_ineligible', label);
      assert.equal(report!.fileGate, undefined, label);
      assert.deepEqual(report!.detail, { check: expectedCheck }, label);
      assert.ok(isCompatibleDenialCheck('request_ineligible', report!.detail?.check), label);
      assert.equal(isCompatibleDenialCheck('request_unrecognized', report!.detail?.check), false, label);
    }

    // Post-approval target mutation on a native replacement edit reports ineligible_path_safety once.
    const postApproval = await runDecision(
      buildRequest({ kind: 'edit', rawInput: { Path: existing, Target: 'alpha', Replacement: 'ALPHA' } }),
      cwd,
      {
        onPermission: async () => {
          await rm(existing);
          return 'allow_once';
        },
      },
    );
    assert.deepEqual(postApproval.reply, { outcome: { outcome: 'selected', optionId: 'reject-once' } });
    assert.equal(postApproval.reports.length, 1);
    assert.equal(postApproval.reports[0]!.reason, 'request_ineligible');
    assert.deepEqual(postApproval.reports[0]!.detail, { check: 'ineligible_path_safety' });

    // Unrecognized and ineligible check vocabularies stay strictly disjoint.
    const unrecognizedSet = new Set<string>(UNRECOGNIZED_DENIAL_CHECKS);
    for (const check of INELIGIBLE_DENIAL_CHECKS) {
      assert.equal(unrecognizedSet.has(check), false);
    }
  });

  it('preserves stable first-failing order on overlapping failures and reports at most once per action', async (t) => {
    const { cwd, outside } = await workspace(t);

    const overlaps: Array<[string, RequestPermissionRequest, PermissionDenialReason, string]> = [
      [
        'request metadata beats invalid input shape and title',
        buildRequest({ kind: 'edit', title: 'bad\x00title', rawInput: 'scalar' }, { _meta: { x: 1 } }),
        'request_unrecognized',
        'unrecognized_request_metadata',
      ],
      [
        'input shape beats invalid identifier and title',
        buildRequest({ kind: 'edit', title: 'bad\x00title', rawInput: ['bad'] }, { sessionId: '' }),
        'request_unrecognized',
        'unrecognized_input_shape',
      ],
      [
        'identifier beats title and file fields',
        buildRequest({ kind: 'edit', title: 'bad\x00title', rawInput: { Unknown: 1 } }, { sessionId: '' }),
        'request_unrecognized',
        'unrecognized_identifier',
      ],
      [
        'title beats file fields',
        buildRequest({ kind: 'edit', title: 'bad\x00title', rawInput: { Unknown: 1 } }),
        'request_unrecognized',
        'unrecognized_title',
      ],
      [
        'file fields beat cwd conflict, preview, output and metadata',
        buildRequest({
          kind: 'read',
          rawInput: { Path: 'sample.txt', Cwd: cwd, cwd },
          content: [{ type: 'diff', path: 'sample.txt', oldText: 'a', newText: 'b' }],
          rawOutput: 'out',
          _meta: { m: 1 },
        }),
        'request_unrecognized',
        'unrecognized_file_fields',
      ],
      [
        'cwd conflict beats preview, output and metadata',
        buildRequest({
          kind: 'read',
          rawInput: { path: 'sample.txt', Cwd: cwd, cwd },
          content: [{ type: 'diff', path: 'sample.txt', oldText: 'a', newText: 'b' }],
          rawOutput: 'out',
          _meta: { m: 1 },
        }),
        'request_unrecognized',
        'unrecognized_cwd',
      ],
      [
        'preview beats output, metadata and target count',
        buildRequest({
          kind: 'read',
          rawInput: {},
          content: [{ type: 'diff', path: 'sample.txt', oldText: 'a', newText: 'b' }],
          rawOutput: 'out',
          _meta: { m: 1 },
        }),
        'request_unrecognized',
        'unrecognized_preview',
      ],
      [
        'output beats metadata and target count',
        buildRequest({ kind: 'read', rawInput: {}, rawOutput: 'out', _meta: { m: 1 } }),
        'request_unrecognized',
        'unrecognized_output',
      ],
      [
        'metadata beats target count',
        buildRequest({ kind: 'read', rawInput: {}, _meta: { m: 1 } }),
        'request_unrecognized',
        'unrecognized_metadata',
      ],
      [
        'target count beats location count',
        buildRequest({
          kind: 'read',
          rawInput: {},
          locations: [{ path: 'a.txt' }, { path: 'b.txt' }],
        }),
        'request_unrecognized',
        'unrecognized_target_count',
      ],
      [
        'target type beats location count',
        buildRequest({
          kind: 'read',
          rawInput: { path: 123 },
          locations: [{ path: 'a.txt' }, { path: 'b.txt' }],
        }),
        'request_unrecognized',
        'unrecognized_target_type',
      ],
      [
        'location count beats location shape/path/line',
        buildRequest({
          kind: 'read',
          rawInput: { path: 'sample.txt' },
          locations: [{ path: 'wrong.txt', line: 0 }, { path: 'sample.txt' }],
        }),
        'request_unrecognized',
        'unrecognized_location_count',
      ],
      [
        'location shape beats location path and line',
        buildRequest({
          kind: 'read',
          rawInput: { path: 'sample.txt' },
          locations: [{ path: 'wrong.txt', line: 0, extra: 1 } as unknown as { path: string; line: number }],
        }),
        'request_unrecognized',
        'unrecognized_location_shape',
      ],
      [
        'location path beats location line',
        buildRequest({
          kind: 'read',
          rawInput: { path: 'sample.txt' },
          locations: [{ path: 'wrong.txt', line: 0 }],
        }),
        'request_unrecognized',
        'unrecognized_location_path',
      ],
      [
        'execute fields beat command field conflicts and cwd',
        buildRequest({ kind: 'execute', rawInput: { CommandLine: 'pwd', command: 'pwd', cwd: outside, Extra: 1 } }),
        'request_unrecognized',
        'unrecognized_execute_fields',
      ],
      [
        'command field conflicts beat cwd and target conflicts',
        buildRequest({
          kind: 'execute',
          rawInput: { CommandLine: 'pwd', command: 'pwd', cwd: outside, path: 'a.txt', TargetFile: 'b.txt' },
        }),
        'request_unrecognized',
        'unrecognized_command_fields',
      ],
      [
        'cwd beats target conflict',
        buildRequest({
          kind: 'execute',
          rawInput: { CommandLine: 'pwd', cwd: outside, path: 'a.txt', TargetFile: 'b.txt' },
        }),
        'request_unrecognized',
        'unrecognized_cwd',
      ],
      [
        'target conflict beats target type',
        buildRequest({
          kind: 'execute',
          rawInput: { CommandLine: 'pwd', path: 1, TargetFile: 2 },
        }),
        'request_unrecognized',
        'unrecognized_target_conflict',
      ],
      [
        'path safety beats execute path count and command restriction',
        buildRequest({ kind: 'execute', rawInput: { CommandLine: 'date', path: outside } }),
        'request_ineligible',
        'ineligible_path_safety',
      ],
      [
        'execute path count beats command restriction',
        buildRequest({ kind: 'execute', rawInput: { CommandLine: 'date', path: 'sample.txt' } }),
        'request_ineligible',
        'ineligible_path_count',
      ],
      [
        'path safety beats unsupported kind',
        buildRequest({ kind: 'delete', rawInput: { path: outside } }),
        'request_ineligible',
        'ineligible_path_safety',
      ],
    ];

    for (const [label, params, expectedReason, expectedCheck] of overlaps) {
      const { reports } = await runDecision(params, cwd, { throwInOnDenied: true });
      assert.equal(reports.length, 1, `${label}: expected one report even when callback throws`);
      assert.equal(reports[0]!.reason, expectedReason, label);
      assert.equal(reports[0]!.detail?.check, expectedCheck, label);
    }
  });

  it('classifies complete case-sensitive order-independent edit key sets with opaque codes without evaluating text accessors or emitting raw data', async (t) => {
    const { cwd, existing } = await workspace(t);
    const sentinel = 'SYNTHETIC_SENTINEL_NEVER_EMIT';

    assert.deepEqual([...UNRECOGNIZED_EDIT_SHAPES], ['s0', 's1', 's2', 's3', 's4', 's5']);
    for (const code of UNRECOGNIZED_EDIT_SHAPES) {
      assert.match(code, /^s[0-5]$/);
      assert.doesNotMatch(code, /path|content|overwrite|target|replacement|unknown/i);
    }

    const shapeCases: Array<[string, Record<string, unknown>, UnrecognizedEditShape]> = [
      ['path alone', { Path: existing }, 's1'],
      ['path alone wrong value type', { Path: 123 }, 's1'],
      ['path plus content wrong value types', { Path: 123, Content: sentinel }, 's2'],
      ['content plus path reversed order', { Content: 456, Path: null }, 's2'],
      ['path plus content plus overwrite wrong overwrite type', { Path: existing, Content: sentinel, Overwrite: 'yes' }, 's3'],
      ['overwrite plus path plus content reversed order', { Overwrite: 1, Path: false, Content: [] }, 's3'],
      ['path plus target plus replacement empty target', { Path: existing, Target: '', Replacement: sentinel }, 's4'],
      ['replacement plus target plus path reversed order', { Replacement: 1, Target: 2, Path: 3 }, 's4'],
      ['target plus replacement without path', { Target: sentinel, Replacement: 'next' }, 's5'],
      ['replacement plus target reversed without path', { Replacement: null, Target: undefined }, 's5'],
      // Case sensitivity -> opaque fallback s0
      ['lowercase path and content', { path: existing, content: sentinel }, 's0'],
      ['mixed case Path and content', { Path: existing, content: sentinel }, 's0'],
      ['lowercase overwrite', { Path: existing, Content: sentinel, overwrite: true }, 's0'],
      ['lowercase target and replacement with Path', { Path: existing, target: 'a', replacement: 'b' }, 's0'],
      ['lowercase target and replacement without path', { target: 'a', replacement: 'b' }, 's0'],
      ['uppercase PATH', { PATH: existing }, 's0'],
      // Extra keys -> opaque fallback s0
      ['extra key with Path', { Path: existing, Extra: sentinel }, 's0'],
      ['extra key with Path and Content', { Path: existing, Content: 'a', Extra: 1 }, 's0'],
      ['extra key with Path, Content and Overwrite', { Path: existing, Content: 'a', Overwrite: true, Extra: 1 }, 's0'],
      ['extra key with Path, Target and Replacement', { Path: existing, Target: 'a', Replacement: 'b', Extra: 1 }, 's0'],
      ['extra key with Target and Replacement', { Target: 'a', Replacement: 'b', Extra: 1 }, 's0'],
      // Missing keys / mixed shapes -> opaque fallback s0
      ['Path and Overwrite missing Content', { Path: existing, Overwrite: true }, 's0'],
      ['Path and Target missing Replacement', { Path: existing, Target: 'a' }, 's0'],
      ['Path and Replacement missing Target', { Path: existing, Replacement: 'b' }, 's0'],
      ['Target alone', { Target: 'a' }, 's0'],
      ['Replacement alone', { Replacement: 'b' }, 's0'],
      ['Content alone', { Content: 'a' }, 's0'],
      ['Path and Edits (not one of the 5 shapes)', { Path: existing, Edits: [] }, 's0'],
      ['TargetFile and Content', { TargetFile: existing, Content: 'a' }, 's0'],
    ];

    for (const [label, rawInput, expectedShape] of shapeCases) {
      const { reply, reports } = await runDecision(
        buildRequest({ kind: 'edit', title: sentinel, rawInput }),
        cwd,
      );
      assert.deepEqual(reply, { outcome: { outcome: 'selected', optionId: 'reject-once' } }, label);
      assert.equal(reports.length, 1, label);
      const [report] = reports;
      assert.equal(report!.reason, 'request_unrecognized', label);
      assert.equal(report!.fileGate, 'file_shape', label);
      assert.deepEqual(report!.detail, { check: 'unrecognized_file_fields', editShape: expectedShape }, label);
      assert.match(report!.detail!.editShape!, /^s[0-5]$/, label);
      assert.doesNotMatch(JSON.stringify(report!.detail), new RegExp(sentinel), label);
      assert.doesNotMatch(JSON.stringify(report!.detail), /TargetFile|AbsolutePath|Overwrite|Replacement|Extra|sample\.txt|unknown/i, label);
    }

    // Never evaluate text accessors during denial classification.
    let accessorCalls = 0;
    const trappingGetter = () => {
      accessorCalls++;
      throw new Error('text accessor must not be evaluated');
    };
    const makeTrapped = (
      plain: Record<string, unknown>,
      trappedKeys: string[],
    ): Record<string, unknown> => {
      const obj = { ...plain };
      for (const key of trappedKeys) {
        Object.defineProperty(obj, key, { enumerable: true, get: trappingGetter });
      }
      return obj;
    };

    const getterCases: Array<[string, Record<string, unknown>, UnrecognizedEditShape]> = [
      ['wrong Path type does not read Content getter', makeTrapped({ Path: 123 }, ['Content']), 's2'],
      ['wrong Overwrite type does not read Content getter', makeTrapped({ Path: existing, Overwrite: 'no' }, ['Content']), 's3'],
      ['empty Target does not read Replacement getter', makeTrapped({ Path: existing, Target: '' }, ['Replacement']), 's4'],
      ['missing Path does not read Target or Replacement getters', makeTrapped({}, ['Target', 'Replacement']), 's5'],
      ['missing Replacement does not read Target getter', makeTrapped({ Path: existing }, ['Target']), 's0'],
    ];

    for (const [label, rawInput, expectedShape] of getterCases) {
      const { reports } = await runDecision(buildRequest({ kind: 'edit', rawInput }), cwd);
      assert.equal(reports.length, 1, label);
      assert.deepEqual(reports[0]!.detail, { check: 'unrecognized_file_fields', editShape: expectedShape }, label);
    }
    assert.equal(accessorCalls, 0);

    // Direct shape classifier ignores values/getters on every key and maps non-matching inputs to s0.
    assert.equal(classifyUnrecognizedEditShape(makeTrapped({}, ['Path'])), 's1');
    assert.equal(classifyUnrecognizedEditShape(makeTrapped({}, ['Content', 'Path'])), 's2');
    assert.equal(classifyUnrecognizedEditShape(makeTrapped({}, ['Overwrite', 'Path', 'Content'])), 's3');
    assert.equal(classifyUnrecognizedEditShape(makeTrapped({}, ['Replacement', 'Path', 'Target'])), 's4');
    assert.equal(classifyUnrecognizedEditShape(makeTrapped({}, ['Replacement', 'Target'])), 's5');
    assert.equal(accessorCalls, 0);

    const nullProto = Object.assign(Object.create(null) as Record<string, unknown>, { Content: 1, Path: 2 });
    assert.equal(classifyUnrecognizedEditShape(nullProto), 's2');
    assert.equal(classifyUnrecognizedEditShape({ Path: existing, [Symbol('k')]: 1 }), 's0');
    const withHidden = { Path: existing };
    Object.defineProperty(withHidden, 'Hidden', { enumerable: false, value: 1 });
    assert.equal(classifyUnrecognizedEditShape(withHidden), 's0');
    assert.equal(classifyUnrecognizedEditShape(null), 's0');
    assert.equal(classifyUnrecognizedEditShape(['Path']), 's0');

    // Unrelated actions never carry editShape, and valid Antigravity replacement edits remain reviewable.
    const readWithPath = await runDecision(buildRequest({ kind: 'read', rawInput: { Path: existing, Content: 'x' } }), cwd);
    assert.deepEqual(readWithPath.reports[0]!.detail, { check: 'unrecognized_file_fields' });
    assert.equal(readWithPath.reports[0]!.fileGate, undefined);

    const allowedReplacement = await runDecision(
      buildRequest({
        kind: 'edit',
        rawInput: { Path: existing, Target: 'alpha', Replacement: 'ALPHA' },
        content: [{ type: 'diff', path: existing, oldText: 'alpha', newText: 'ALPHA' }],
      }),
      cwd,
      { onPermission: async () => 'allow_once' },
    );
    assert.deepEqual(allowedReplacement.reply, { outcome: { outcome: 'selected', optionId: 'allow-once' } });
    assert.deepEqual(allowedReplacement.reports, []);
  });

  it('scopes edit shape classification strictly to the post-denial Antigravity edit unrecognized_file_fields branch and preserves decisions', async (t) => {
    const { cwd, existing, missing } = await workspace(t);

    const spyInput = (target: Record<string, unknown>) => {
      let ownKeysCalls = 0;
      const getCalls: string[] = [];
      const proxy = new Proxy(target, {
        ownKeys(obj) {
          ownKeysCalls++;
          return Reflect.ownKeys(obj);
        },
        get(obj, prop, receiver) {
          if (typeof prop === 'string') getCalls.push(prop);
          return Reflect.get(obj, prop, receiver);
        },
      });
      return { proxy, ownKeysCalls: () => ownKeysCalls, getCalls };
    };

    // Baseline: Antigravity edit denied for unrecognized_file_fields invokes shape classification once in deny()
    // (nativeEdit + describeAction onlyFields + post-denial classifyUnrecognizedEditShape = 3 ownKeys calls).
    const agyEdit = spyInput({ Path: 123, Content: 'synthetic' });
    const agyEditRes = await runDecision(buildRequest({ kind: 'edit', rawInput: agyEdit.proxy }), cwd);
    assert.deepEqual(agyEditRes.reports[0]!.detail, { check: 'unrecognized_file_fields', editShape: 's2' });
    assert.equal(agyEdit.ownKeysCalls(), 3);
    assert.equal(agyEdit.getCalls.includes('Content'), false);

    // Without an onDenied observer, post-denial shape classification is not invoked at all (2 ownKeys calls).
    const agyNoObserver = spyInput({ Path: 123, Content: 'synthetic' });
    const noObserverReply = await decidePermission(
      buildRequest({ kind: 'edit', rawInput: agyNoObserver.proxy }),
      { prompt: 'Synthetic', cwd, onPermission: async () => 'allow_once' },
      new AbortController().signal,
      new Set<string>(),
      undefined,
      'antigravity',
    );
    assert.deepEqual(noObserverReply, agyEditRes.reply);
    assert.equal(agyNoObserver.ownKeysCalls(), 2);
    assert.equal(agyNoObserver.getCalls.includes('Content'), false);

    // Antigravity read rejected for unrecognized_file_fields does not invoke shape classification (2 ownKeys calls).
    const agyRead = spyInput({ Path: 123, Content: 'synthetic' });
    const agyReadRes = await runDecision(buildRequest({ kind: 'read', rawInput: agyRead.proxy }), cwd);
    assert.deepEqual(agyReadRes.reports[0]!.detail, { check: 'unrecognized_file_fields' });
    assert.equal(agyRead.ownKeysCalls(), 2);

    // Antigravity edit rejected by an earlier check (unrecognized_title) does not invoke shape classification (1 ownKeys call).
    const agyBadTitle = spyInput({ Path: 123, Content: 'synthetic' });
    const agyBadTitleRes = await runDecision(
      buildRequest({ kind: 'edit', title: 'bad\x00title', rawInput: agyBadTitle.proxy }),
      cwd,
    );
    assert.deepEqual(agyBadTitleRes.reports[0]!.detail, { check: 'unrecognized_title' });
    assert.equal(agyBadTitle.ownKeysCalls(), 1);

    // Non-Antigravity providers never invoke shape classification in describeAction or deny().
    for (const provider of ['codex', 'other', undefined]) {
      const otherEdit = spyInput({ Path: 123, Content: 'synthetic' });
      const res = await runDecision(buildRequest({ kind: 'edit', rawInput: otherEdit.proxy }), cwd, { provider });
      assert.equal(res.reports[0]!.reason, 'request_unrecognized');
      assert.equal(res.reports[0]!.detail, undefined);
      assert.equal(otherEdit.ownKeysCalls(), 1, `provider=${String(provider)}: only describeAction onlyFields`);
    }

    // Grok edit, cancelled, invalid options, replay, and request_metadata never inspect rawInput keys at all.
    const grokSpy = spyInput({ Path: 123, Content: 'synthetic' });
    const grokRes = await runDecision(buildRequest({ kind: 'edit', rawInput: grokSpy.proxy }), cwd, { provider: 'grok' });
    assert.equal(grokRes.reports[0]!.detail, undefined);
    assert.equal(grokSpy.ownKeysCalls(), 0);

    const aborted = new AbortController();
    aborted.abort();
    const cancelSpy = spyInput({ Path: 123, Content: 'synthetic' });
    const cancelRes = await runDecision(
      buildRequest({ kind: 'edit', rawInput: cancelSpy.proxy }),
      cwd,
      { signal: aborted.signal },
    );
    assert.equal(cancelRes.reports[0]!.reason, 'request_cancelled');
    assert.equal(cancelRes.reports[0]!.detail, undefined);
    assert.equal(cancelSpy.ownKeysCalls(), 0);

    const metaSpy = spyInput({ Path: 123, Content: 'synthetic' });
    const metaRes = await runDecision(
      buildRequest({ kind: 'edit', rawInput: metaSpy.proxy }, { _meta: { k: 1 } }),
      cwd,
    );
    assert.deepEqual(metaRes.reports[0]!.detail, { check: 'unrecognized_request_metadata' });
    assert.equal(metaSpy.ownKeysCalls(), 0);

    // Permission decisions stay identical regardless of diagnostic observation or observer failure.
    const decisionParityCases: Array<[string, () => RequestPermissionRequest, { outcome: string; optionId?: string }]> = [
      ['eligible read allowed', () => buildRequest({ kind: 'read', rawInput: { path: 'sample.txt' } }), { outcome: 'selected', optionId: 'allow-once' }],
      ['eligible create edit allowed', () => buildRequest({ kind: 'edit', rawInput: { Path: missing, Content: 'hello\n' } }), { outcome: 'selected', optionId: 'allow-once' }],
      ['eligible replacement edit allowed', () => buildRequest({ kind: 'edit', rawInput: { Path: existing, Target: 'alpha', Replacement: 'ALPHA' } }), { outcome: 'selected', optionId: 'allow-once' }],
      ['eligible pwd execute allowed', () => buildRequest({ kind: 'execute', rawInput: { CommandLine: 'pwd' } }), { outcome: 'selected', optionId: 'allow-once' }],
      ['unrecognized edit denied', () => buildRequest({ kind: 'edit', rawInput: { Path: existing } }), { outcome: 'selected', optionId: 'reject-once' }],
      ['ineligible command denied', () => buildRequest({ kind: 'execute', rawInput: { CommandLine: 'date' } }), { outcome: 'selected', optionId: 'reject-once' }],
      ['invalid options cancelled', () => buildRequest({ kind: 'edit', rawInput: { Path: existing } }, { options: [] }), { outcome: 'cancelled' }],
    ];

    for (const [label, makeParams, expectedOutcome] of decisionParityCases) {
      const plain = await decidePermission(
        makeParams(),
        { prompt: 'Synthetic', cwd, onPermission: async () => 'allow_once' },
        new AbortController().signal,
        new Set<string>(),
        undefined,
        'antigravity',
      );
      const observed = await runDecision(makeParams(), cwd);
      const throwing = await runDecision(makeParams(), cwd, { throwInOnDenied: true });
      assert.deepEqual(plain.outcome, expectedOutcome, `${label} (without observer)`);
      assert.deepEqual(observed.reply.outcome, expectedOutcome, `${label} (with observer)`);
      assert.deepEqual(throwing.reply.outcome, expectedOutcome, `${label} (throwing observer)`);
    }
  });

  it('never invents details for cancellation, options_invalid, replay, review outcomes or other providers', async (t) => {
    const { cwd, existing } = await workspace(t);

    // Pre-aborted cancellation
    const preAborted = new AbortController();
    preAborted.abort();
    const cancelled = await runDecision(
      buildRequest({ kind: 'edit', rawInput: { Path: existing } }),
      cwd,
      { signal: preAborted.signal },
    );
    assert.equal(cancelled.reports.length, 1);
    assert.equal(cancelled.reports[0]!.reason, 'request_cancelled');
    assert.equal(cancelled.reports[0]!.detail, undefined);
    assert.equal(cancelled.reports[0]!.argCount, 1);

    // Invalid options
    const badOptions = await runDecision(
      buildRequest({ kind: 'edit', rawInput: { Path: existing } }, { options: [] }),
      cwd,
    );
    assert.equal(badOptions.reports.length, 1);
    assert.equal(badOptions.reports[0]!.reason, 'options_invalid');
    assert.equal(badOptions.reports[0]!.detail, undefined);
    assert.equal(badOptions.reports[0]!.argCount, 1);

    // Replay of seen toolCallId (even with invalid payload)
    const seen = new Set<string>(['seen-call']);
    const replay = await runDecision(
      buildRequest({ kind: 'edit', toolCallId: 'seen-call', rawInput: { Path: existing } }),
      cwd,
      { seen },
    );
    assert.equal(replay.reports.length, 1);
    assert.equal(replay.reports[0]!.reason, 'request_repeated');
    assert.equal(replay.reports[0]!.detail, undefined);
    assert.equal(replay.reports[0]!.argCount, 1);

    // Eligible request -> review_disabled, review_not_approved, review_failed, mid-review cancel
    const eligible = () => buildRequest({ kind: 'execute', rawInput: { CommandLine: 'pwd' } });

    const disabled = await runDecision(eligible(), cwd, { onPermission: undefined });
    assert.equal(disabled.reports[0]!.reason, 'review_disabled');
    assert.equal(disabled.reports[0]!.detail, undefined);
    assert.equal(disabled.reports[0]!.argCount, 1);

    const declined = await runDecision(eligible(), cwd, { onPermission: async () => 'deny' });
    assert.equal(declined.reports[0]!.reason, 'review_not_approved');
    assert.equal(declined.reports[0]!.detail, undefined);
    assert.equal(declined.reports[0]!.argCount, 1);

    const failed = await runDecision(eligible(), cwd, {
      onPermission: async () => { throw new Error('reviewer unavailable'); },
    });
    assert.equal(failed.reports[0]!.reason, 'review_failed');
    assert.equal(failed.reports[0]!.detail, undefined);
    assert.equal(failed.reports[0]!.argCount, 1);

    const midCancel = new AbortController();
    const abortedReview = await runDecision(eligible(), cwd, {
      signal: midCancel.signal,
      onPermission: async () => {
        midCancel.abort();
        return 'allow_once';
      },
    });
    assert.equal(abortedReview.reports[0]!.reason, 'request_cancelled');
    assert.equal(abortedReview.reports[0]!.detail, undefined);
    assert.equal(abortedReview.reports[0]!.argCount, 1);

    // Other providers never receive Antigravity denial details or file gates.
    for (const provider of ['grok', 'codex', 'other', undefined]) {
      const unrecognized = await runDecision(
        buildRequest({ kind: 'edit', rawInput: { Path: existing } }),
        cwd,
        { provider },
      );
      assert.equal(unrecognized.reports.length, 1);
      assert.equal(unrecognized.reports[0]!.reason, 'request_unrecognized');
      assert.equal(unrecognized.reports[0]!.fileGate, undefined);
      assert.equal(unrecognized.reports[0]!.detail, undefined);
      assert.equal(unrecognized.reports[0]!.argCount, 1);

      const ineligible = await runDecision(
        buildRequest({ kind: 'execute', rawInput: { CommandLine: 'date' } }),
        cwd,
        { provider },
      );
      assert.equal(ineligible.reports.length, 1);
      assert.equal(ineligible.reports[0]!.reason, provider === 'grok' ? 'request_unrecognized' : 'request_ineligible');
      assert.equal(ineligible.reports[0]!.fileGate, undefined);
      assert.equal(ineligible.reports[0]!.detail, undefined);
      assert.equal(ineligible.reports[0]!.argCount, 1);
    }
  });

  it('filters unknown, descriptive and incompatible denial detail codes in diagnostics helpers', () => {
    for (const check of PERMISSION_DENIAL_CHECKS) {
      assert.equal(isPermissionDenialCheck(check), true);
    }
    assert.equal(isPermissionDenialCheck('custom_check'), false);
    for (const code of ['s0', 's1', 's2', 's3', 's4', 's5']) {
      assert.equal(isUnrecognizedEditShape(code), true);
    }
    for (const rejected of [
      'path_only', 'path_content', 'path_content_overwrite',
      'path_target_replacement', 'target_replacement', 'unknown', 'Path+Content', 's6',
    ]) {
      assert.equal(isUnrecognizedEditShape(rejected), false);
    }

    assert.deepEqual(
      permissionDenialDetailOf(
        'request_unrecognized',
        { check: 'unrecognized_file_fields', editShape: 's2', raw: 'drop' },
        'edit',
      ),
      { check: 'unrecognized_file_fields', editShape: 's2' },
    );
    // Drops editShape for non-edit actions, non-file-fields checks, or non-allowlisted/descriptive shapes.
    assert.deepEqual(
      permissionDenialDetailOf(
        'request_unrecognized',
        { check: 'unrecognized_file_fields', editShape: 's2' },
        'read',
      ),
      { check: 'unrecognized_file_fields' },
    );
    assert.deepEqual(
      permissionDenialDetailOf(
        'request_unrecognized',
        { check: 'unrecognized_preview', editShape: 's2' },
        'edit',
      ),
      { check: 'unrecognized_preview' },
    );
    assert.deepEqual(
      permissionDenialDetailOf(
        'request_unrecognized',
        { check: 'unrecognized_file_fields', editShape: 'unknown' },
        'edit',
      ),
      { check: 'unrecognized_file_fields' },
    );
    // Rejects cross-reason mismatches and non-recognition/eligibility reasons.
    assert.equal(
      permissionDenialDetailOf('request_unrecognized', { check: 'ineligible_kind' }),
      undefined,
    );
    assert.equal(
      permissionDenialDetailOf('request_ineligible', { check: 'unrecognized_cwd' }),
      undefined,
    );
    for (const reason of [
      'request_cancelled', 'options_invalid', 'request_repeated',
      'review_disabled', 'review_not_approved', 'review_expired', 'review_failed', 'no_escalation',
    ] as const) {
      assert.equal(
        permissionDenialDetailOf(reason, { check: 'unrecognized_cwd' }),
        undefined,
      );
      assert.equal(
        permissionDenialDetailOf(reason, { check: 'ineligible_kind' }),
        undefined,
      );
    }

    // Enforces provider and action scoping, including anonymized persisted actions.
    assert.deepEqual(
      permissionDenialDetailOf(
        'request_unrecognized',
        { check: 'unrecognized_file_fields', editShape: 's2' },
        'edit',
        { provider: 'antigravity' },
      ),
      { check: 'unrecognized_file_fields', editShape: 's2' },
    );
    for (const provider of ['grok', 'codex', 'other', undefined]) {
      assert.equal(
        permissionDenialDetailOf(
          'request_unrecognized',
          { check: 'unrecognized_file_fields', editShape: 's2' },
          'edit',
          { provider },
        ),
        undefined,
      );
    }
    assert.equal(
      permissionDenialDetailOf(
        'request_unrecognized',
        { check: 'unrecognized_file_fields', editShape: 's2' },
        'execute',
        { provider: 'antigravity' },
      ),
      undefined,
    );
    assert.equal(
      permissionDenialDetailOf(
        'request_ineligible',
        { check: 'ineligible_command_restriction' },
        'edit',
        { provider: 'antigravity' },
      ),
      undefined,
    );
    assert.equal(
      permissionDenialDetailOf(
        'request_ineligible',
        { check: 'ineligible_kind' },
        'edit',
        { provider: 'antigravity' },
      ),
      undefined,
    );
    assert.deepEqual(
      permissionDenialDetailOf(
        'request_ineligible',
        { check: 'ineligible_kind' },
        'delete',
        { provider: 'antigravity' },
      ),
      { check: 'ineligible_kind' },
    );
    // Anonymized 'Denied action' allows editShape only when allowAnonymizedAction is enabled.
    assert.equal(
      permissionDenialDetailOf(
        'request_unrecognized',
        { check: 'unrecognized_file_fields', editShape: 's2' },
        'Denied action',
        { provider: 'antigravity' },
      ),
      undefined,
    );
    assert.deepEqual(
      permissionDenialDetailOf(
        'request_unrecognized',
        { check: 'unrecognized_file_fields', editShape: 's2' },
        'Denied action',
        { provider: 'antigravity', allowAnonymizedAction: true },
      ),
      { check: 'unrecognized_file_fields', editShape: 's2' },
    );
  });

  it('filters invalid, unknown and incompatible codes on save, reload and publicRecord while retaining older records', async (t) => {
    const { root, cwd } = await workspace(t);
    const store = new RunStore({ baseDir: join(root, 'store') });
    const startedAt = '2026-12-15T10:00:00.000Z';

    // 1. Save filters invalid/unknown/incompatible codes and stray fields before writing to disk.
    const dirtyRecord = {
      runId: 'antigravity-save-filter',
      protocol: 'acp' as const,
      provider: 'antigravity',
      cwd,
      conversationId: 'conv-save',
      status: 'denied' as const,
      startedAt,
      finishedAt: startedAt,
      toolCalls: [],
      deniedActions: [
        {
          action: 'Denied action',
          reason: 'request_unrecognized',
          check: 'unrecognized_file_fields',
          editShape: 's3',
          displayName: 'SENTINEL_DISPLAY_NAME',
          rawInput: { Path: 'SENTINEL_RAW_PATH' },
        },
        {
          action: 'Denied action',
          reason: 'request_ineligible',
          check: 'ineligible_command_restriction',
          editShape: 's2',
        },
        {
          action: 'Denied action',
          reason: 'request_unrecognized',
          check: 'ineligible_kind',
          editShape: 's1',
        },
        {
          action: 'Denied action',
          reason: 'request_unrecognized',
          check: 'unrecognized_file_fields',
          editShape: 'path_content',
        },
        {
          action: 'read',
          reason: 'request_unrecognized',
          check: 'unrecognized_file_fields',
          editShape: 's2',
        },
        {
          action: 'Denied action',
          reason: 'review_not_approved',
          check: 'unrecognized_cwd',
          editShape: 's0',
        },
      ] as unknown as HarnessDeniedAction[],
      permissionDiagnostics: ['request_unrecognized', 'request_ineligible', 'review_not_approved'],
      logPath: store.getLogPath('antigravity-save-filter'),
    } satisfies RunRecord;
    await store.saveRun(dirtyRecord);

    const savedText = await readFile(store.getRunPath('antigravity-save-filter'), 'utf8');
    assert.doesNotMatch(savedText, /SENTINEL_DISPLAY_NAME|SENTINEL_RAW_PATH|path_content|rawInput|displayName|"read"/);
    const savedParsed = JSON.parse(savedText) as { deniedActions?: unknown };
    const expectedNormalized = [
      { action: 'Denied action', reason: 'request_unrecognized', check: 'unrecognized_file_fields', editShape: 's3' },
      { action: 'Denied action', reason: 'request_ineligible', check: 'ineligible_command_restriction' },
      { action: 'Denied action', reason: 'request_unrecognized' },
      { action: 'Denied action', reason: 'request_unrecognized', check: 'unrecognized_file_fields' },
      { action: 'Denied action', reason: 'request_unrecognized', check: 'unrecognized_file_fields' },
      { action: 'Denied action', reason: 'review_not_approved' },
    ];
    assert.deepEqual(savedParsed.deniedActions, expectedNormalized);
    const reloaded = await store.getRun('antigravity-save-filter');
    assert.deepEqual(reloaded?.deniedActions, expectedNormalized);
    assert.deepEqual(reloaded?.permissionDiagnostics, ['request_unrecognized', 'request_ineligible', 'review_not_approved']);

    // 1b. Arbitrary action labels are checked for compatibility before anonymizing to 'Denied action',
    // and never retained on disk bytes or reload; non-object entries in deniedActions are dropped.
    const arbitraryActions = [
      { action: 'edit', reason: 'request_unrecognized', check: 'unrecognized_file_fields', editShape: 's2' },
      { action: 'read', reason: 'request_unrecognized', check: 'unrecognized_file_fields', editShape: 's2' },
      { action: 'ARBITRARY_ACTION_SENTINEL', reason: 'request_unrecognized', check: 'unrecognized_file_fields', editShape: 's2' },
      { action: 'ARBITRARY_ACTION_SENTINEL', reason: 'request_ineligible', check: 'ineligible_kind', editShape: 's1' },
      { action: 999, reason: 'request_unrecognized', check: 'unrecognized_file_fields', editShape: 's2' },
      { reason: 'request_unrecognized', check: 'unrecognized_file_fields', editShape: 's2' },
      null,
      'SENTINEL_ARRAY_ITEM',
      42,
      ['SENTINEL_NESTED'],
    ];
    const expectedArbitrary = [
      { action: 'Denied action', reason: 'request_unrecognized', check: 'unrecognized_file_fields', editShape: 's2' },
      { action: 'Denied action', reason: 'request_unrecognized', check: 'unrecognized_file_fields' },
      { action: 'Denied action', reason: 'request_unrecognized' },
      { action: 'Denied action', reason: 'request_ineligible', check: 'ineligible_kind' },
      { action: 'Denied action', reason: 'request_unrecognized' },
      { action: 'Denied action', reason: 'request_unrecognized' },
    ];
    const arbitraryBase: RunRecord = {
      runId: 'arbitrary-actions-save',
      protocol: 'acp',
      provider: 'antigravity',
      cwd,
      conversationId: 'conv-arb',
      status: 'denied',
      startedAt,
      toolCalls: [],
      deniedActions: arbitraryActions as unknown as HarnessDeniedAction[],
      logPath: store.getLogPath('arbitrary-actions-save'),
    };
    await store.saveRun(arbitraryBase);
    const arbitraryDiskText = await readFile(store.getRunPath('arbitrary-actions-save'), 'utf8');
    assert.doesNotMatch(
      arbitraryDiskText,
      /ARBITRARY_ACTION_SENTINEL|SENTINEL_ARRAY_ITEM|SENTINEL_NESTED|"edit"|"read"/,
    );
    assert.deepEqual((JSON.parse(arbitraryDiskText) as { deniedActions?: unknown }).deniedActions, expectedArbitrary);
    assert.deepEqual((await store.getRun('arbitrary-actions-save'))?.deniedActions, expectedArbitrary);

    // Identical normalization on reload when arbitrary labels were written directly to disk.
    await writeFile(store.getRunPath('arbitrary-actions-reload'), JSON.stringify({
      ...arbitraryBase,
      runId: 'arbitrary-actions-reload',
      logPath: store.getLogPath('arbitrary-actions-reload'),
    }));
    const arbitraryReloaded = await store.getRun('arbitrary-actions-reload');
    assert.deepEqual(arbitraryReloaded?.deniedActions, expectedArbitrary);
    assert.doesNotMatch(
      JSON.stringify(arbitraryReloaded),
      /ARBITRARY_ACTION_SENTINEL|SENTINEL_ARRAY_ITEM|SENTINEL_NESTED/,
    );

    // 1c. Malformed non-array deniedActions containers are omitted before writing and on reload.
    const malformedContainers: Array<[string, unknown]> = [
      ['string', 'SENTINEL_NON_ARRAY_STRING'],
      ['object', { action: 'SENTINEL_NON_ARRAY_OBJECT', check: 'unrecognized_cwd' }],
      ['number', 12345],
      ['boolean', true],
      ['null', null],
    ];
    for (const [label, container] of malformedContainers) {
      const saveId = `malformed-save-${label}`;
      await store.saveRun({
        runId: saveId,
        protocol: 'acp',
        provider: 'antigravity',
        cwd,
        conversationId: `conv-${saveId}`,
        status: 'denied',
        startedAt,
        toolCalls: [],
        deniedActions: container as unknown as HarnessDeniedAction[],
        logPath: store.getLogPath(saveId),
      });
      const rawBytes = await readFile(store.getRunPath(saveId), 'utf8');
      assert.doesNotMatch(rawBytes, /deniedActions|SENTINEL_NON_ARRAY/, `saveRun omits malformed ${label}`);
      const loadedSaved = await store.getRun(saveId);
      assert.equal(loadedSaved && 'deniedActions' in loadedSaved, false, `reload after saveRun omits ${label}`);

      const reloadId = `malformed-reload-${label}`;
      await writeFile(store.getRunPath(reloadId), JSON.stringify({
        runId: reloadId,
        protocol: 'acp',
        provider: 'antigravity',
        cwd,
        conversationId: `conv-${reloadId}`,
        status: 'denied',
        startedAt,
        toolCalls: [],
        deniedActions: container,
        logPath: store.getLogPath(reloadId),
      }));
      const loadedRaw = await store.getRun(reloadId);
      assert.equal(loadedRaw && 'deniedActions' in loadedRaw, false, `reload omits malformed ${label}`);
      assert.doesNotMatch(JSON.stringify(loadedRaw), /deniedActions|SENTINEL_NON_ARRAY/);
    }

    // 2. Reload filters tampered files on disk (including provider-mismatched codes).
    await writeFile(store.getRunPath('grok-tampered'), JSON.stringify({
      runId: 'grok-tampered',
      protocol: 'acp',
      provider: 'grok',
      cwd,
      conversationId: 'conv-grok',
      status: 'denied',
      startedAt,
      toolCalls: [],
      deniedActions: [
        {
          action: 'Denied action',
          reason: 'request_unrecognized',
          check: 'unrecognized_file_fields',
          editShape: 's2',
          extra: 'SENTINEL_EXTRA',
        },
      ],
      permissionDiagnostics: ['request_unrecognized', 'unrecognized_file_fields', 's2'],
      logPath: store.getLogPath('grok-tampered'),
    }));
    const grokReloaded = await store.getRun('grok-tampered');
    assert.deepEqual(grokReloaded?.deniedActions, [{ action: 'Denied action', reason: 'request_unrecognized' }]);
    assert.deepEqual(grokReloaded?.permissionDiagnostics, ['request_unrecognized']);
    assert.doesNotMatch(JSON.stringify(grokReloaded), /SENTINEL_EXTRA|unrecognized_file_fields|editShape/);

    // 3. Older ACP record without check/editShape and legacy non-ACP record are retained intact.
    const olderAcp = {
      runId: 'older-acp-record',
      protocol: 'acp' as const,
      provider: 'antigravity',
      cwd,
      conversationId: 'conv-older',
      status: 'denied' as const,
      startedAt,
      toolCalls: [],
      deniedActions: [{ action: 'Denied action', reason: 'request_unrecognized' as const }],
      permissionDiagnostics: ['request_unrecognized' as const],
      logPath: store.getLogPath('older-acp-record'),
    };
    await writeFile(store.getRunPath('older-acp-record'), JSON.stringify(olderAcp));
    assert.deepEqual(await store.getRun('older-acp-record'), olderAcp);

    const legacyRecord: RunRecord = {
      runId: 'legacy-record',
      provider: 'antigravity',
      cwd,
      conversationId: 'conv-legacy',
      status: 'success',
      startedAt,
      prompt: 'SENTINEL_LEGACY_PROMPT',
      response: 'SENTINEL_LEGACY_RESPONSE',
      toolCalls: [],
      logPath: store.getLogPath('legacy-record'),
    };
    await writeFile(store.getRunPath('legacy-record'), JSON.stringify(legacyRecord));
    assert.deepEqual(await store.getRun('legacy-record'), legacyRecord);
    const legacyPublic = publicRecord(legacyRecord);
    assert.equal(legacyPublic.protocol, null);
    assert.doesNotMatch(JSON.stringify(legacyPublic), /SENTINEL_LEGACY/);

    // 4. publicRecord also filters unvalidated in-memory records before output.
    const inMemoryPublic = publicRecord({
      ...dirtyRecord,
      provider: 'grok',
    });
    assert.deepEqual((inMemoryPublic as { deniedActions?: unknown }).deniedActions, [
      { action: 'Denied action', reason: 'request_unrecognized' },
      { action: 'Denied action', reason: 'request_ineligible' },
      { action: 'Denied action', reason: 'request_unrecognized' },
      { action: 'Denied action', reason: 'request_unrecognized' },
      { action: 'Denied action', reason: 'request_unrecognized' },
      { action: 'Denied action', reason: 'review_not_approved' },
    ]);
  });

  it('filters terminal MCP deniedActions by provider/reason/action and preserves terminal diagnosis mapping', async (t) => {
    const { root, cwd } = await workspace(t);
    await promisify(execFile)('/usr/bin/git', ['init', '-b', 'main'], { cwd });
    const runStore = new RunStore({ baseDir: join(root, 'mcp-store') });
    const agy = new AntigravityAdapter();
    const grok = new GrokAdapter();
    ready(agy);
    ready(grok);
    const registry = new HarnessRegistry([agy, grok]);

    let scenario: 'antigravity-single-edit' | 'antigravity-filter' | 'grok-filter' = 'antigravity-single-edit';
    registry.run = async (provider, options, emit) => {
      const conversationId = options.conversationId ?? `conv-${scenario}`;
      emit?.({ type: 'init', provider, timestamp: new Date().toISOString(), conversationId });
      if (scenario === 'antigravity-single-edit') {
        emit?.({ type: 'status', provider, timestamp: new Date().toISOString(), permissionDiagnostic: 'request_unrecognized' });
        return {
          provider,
          conversationId,
          status: 'denied',
          exitCode: 0,
          durationSeconds: 0.2,
          response: '',
          stderr: '',
          toolCalls: [],
          warnings: [],
          rawEventsCount: 1,
          deniedActions: [
            {
              action: 'edit',
              reason: 'request_unrecognized',
              check: 'unrecognized_file_fields',
              editShape: 's4',
            },
          ],
          fileContent: {
            gate: 'file_shape',
            target: 'single',
            location: 'matching',
            preview: 'same_target_diff',
            output: false,
            metadata: false,
            directory: false,
          },
        };
      }
      const deniedActions = [
        {
          action: 'edit',
          reason: 'request_unrecognized',
          check: 'unrecognized_file_fields',
          editShape: 's2',
        },
        {
          action: 'read',
          reason: 'request_unrecognized',
          check: 'unrecognized_file_fields',
          editShape: 's2',
        },
        {
          action: 'execute',
          reason: 'request_unrecognized',
          check: 'unrecognized_file_fields',
          editShape: 's2',
        },
        {
          action: 'delete',
          reason: 'request_ineligible',
          check: 'ineligible_kind',
          editShape: 's1',
        },
        {
          action: 'execute',
          reason: 'request_ineligible',
          check: 'not_a_real_check',
        },
      ] as unknown as HarnessDeniedAction[];
      return {
        provider,
        conversationId,
        status: 'denied',
        exitCode: 0,
        durationSeconds: 0.2,
        response: '',
        stderr: '',
        toolCalls: [],
        warnings: [],
        rawEventsCount: 1,
        deniedActions,
      };
    };

    const server = createHarnessMcpServer({
      registry,
      runStore,
      probe: async () => ({ installed: true, source: 'path' }),
    });
    const [local, remote] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'denial-output-test', version: '1' });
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

    // 1. Single Antigravity unrecognized edit preserves TerminalDiagnoses file_shape mapping AND emits validated detail.
    const single = await call('harness_run', { provider: 'antigravity', cwd, prompt: 'Synthetic edit' });
    assert.deepEqual(single.deniedActions, [
      { action: 'edit', reason: 'request_unrecognized', check: 'unrecognized_file_fields', editShape: 's4' },
    ]);
    assert.deepEqual(single.permissionDiagnostics, ['request_unrecognized']);
    const diagnosis = single.diagnosis as Record<string, unknown>;
    assert.equal(diagnosis.issue, 'file_shape');
    assert.equal(diagnosis.next, 'preserve_denial');
    assert.deepEqual(diagnosis.permissions, ['request_unrecognized']);

    // 2. Output filtering on Antigravity strips incompatible check/editShape per action/reason.
    scenario = 'antigravity-filter';
    const filtered = await call('harness_run', { provider: 'antigravity', cwd, prompt: 'Synthetic mix' });
    assert.deepEqual(filtered.deniedActions, [
      { action: 'edit', reason: 'request_unrecognized', check: 'unrecognized_file_fields', editShape: 's2' },
      { action: 'read', reason: 'request_unrecognized', check: 'unrecognized_file_fields' },
      { action: 'execute', reason: 'request_unrecognized' },
      { action: 'Denied action', reason: 'request_ineligible', check: 'ineligible_kind' },
      { action: 'execute', reason: 'request_ineligible' },
    ]);
    assert.deepEqual(filtered.permissionDiagnostics, ['request_unrecognized', 'request_ineligible']);

    const persisted = await call('harness_status', { runId: filtered.runId });
    assert.deepEqual((persisted.run as Record<string, unknown>).deniedActions, [
      { action: 'Denied action', reason: 'request_unrecognized', check: 'unrecognized_file_fields', editShape: 's2' },
      { action: 'Denied action', reason: 'request_unrecognized', check: 'unrecognized_file_fields' },
      { action: 'Denied action', reason: 'request_unrecognized' },
      { action: 'Denied action', reason: 'request_ineligible', check: 'ineligible_kind' },
      { action: 'Denied action', reason: 'request_ineligible' },
    ]);

    // 3. Output and persistence filtering strip all check/editShape codes for non-Antigravity providers.
    scenario = 'grok-filter';
    const grokReply = await call('harness_run', { provider: 'grok', cwd, prompt: 'Synthetic grok' });
    assert.deepEqual(grokReply.deniedActions, [
      { action: 'edit', reason: 'request_unrecognized' },
      { action: 'read', reason: 'request_unrecognized' },
      { action: 'execute', reason: 'request_unrecognized' },
      { action: 'Denied action', reason: 'request_ineligible' },
      { action: 'execute', reason: 'request_ineligible' },
    ]);
    const grokStatus = await call('harness_status', { runId: grokReply.runId });
    assert.doesNotMatch(JSON.stringify([grokReply, grokStatus]), /unrecognized_file_fields|ineligible_kind|editShape/);
  });
});
