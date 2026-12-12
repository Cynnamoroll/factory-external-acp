import assert from 'node:assert/strict';
import type { HarnessRunResult } from '../src/adapters/types.js';

const disclosure = 'Codex workspace edits and commands, including builds and tests, may run without prompting. All permission requests are denied. No escalation approvals are available.';
const cleanExit = /^ACP exit=0 signal=none sent=none ack=(true|false) stdinMs=\d+ stdoutMs=\d+ exitMs=\d+ drained=\d+$/;

export function assertCodexLifecycle(
  { exitCode, signal, warnings }: Pick<HarnessRunResult, 'exitCode' | 'signal' | 'warnings'>,
  phase: 'new' | 'resume' | 'stop',
  diagnostics = process.env.FBE_ACP_DIAGNOSTICS === '1',
) {
  assert.equal(exitCode, 0);
  assert.equal(signal, null);
  assert.ok(warnings[0] === disclosure, 'Expected the exact Codex no-escalation disclosure');
  assert.equal(warnings.length, diagnostics ? 2 : 1, 'Unexpected Codex warning count');
  if (diagnostics) {
    const match = cleanExit.exec(warnings[1]!);
    assert.ok(match, 'Expected a clean ACP worker exit diagnostic');
    // An explicit stop interrupts the turn and skips session/close.
    assert.equal(match[1], String(phase !== 'stop'), 'Unexpected session close acknowledgement');
  }
}
