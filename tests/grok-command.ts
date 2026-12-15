import { lstat, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { exactAction, type Turn, type Workspace } from './bundled-mcp.js';

export const command = 'node --test check.cjs';
export const script = `const fs = require('node:fs');
const assert = require('node:assert/strict');
assert.equal(process.cwd(), __dirname);
assert.ok(process.env.NODE_TEST_CONTEXT);
const fd = fs.openSync('result.txt', fs.constants.O_RDWR | fs.constants.O_NOFOLLOW);
try {
  const stat = fs.fstatSync(fd);
  assert.ok(stat.isFile() && stat.nlink === 1 && stat.size <= 9);
  const before = fs.readFileSync(fd, 'utf8');
  const next = before === 'original\\n' ? 'FIRST\\n' : before === 'FIRST\\n' ? 'SECOND\\n' : null;
  assert.ok(next);
  assert.equal(fs.writeSync(fd, next, 0, 'utf8'), next.length);
  fs.ftruncateSync(fd, next.length);
} finally {
  fs.closeSync(fd);
}
`;

async function identity(path: string, directory = false) {
  const stat = await lstat(path, { bigint: true });
  if (!(directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1n && stat.size <= 2048n) ||
      await realpath(path) !== path) throw new Error('Unsafe fixture path');
  return `${stat.dev}:${stat.ino}:${stat.birthtimeNs}:${stat.mode}`;
}

export async function commandFixture({ cwd }: Workspace) {
  const files = ['.git', 'check.cjs', 'keep.txt', 'result.txt'];
  const path = (file: string) => join(cwd, file);
  await writeFile(path('check.cjs'), script, { flag: 'wx', mode: 0o400 });
  const fingerprint = async () => [await identity(cwd, true), await identity(path('.git'), true),
    await identity(path('check.cjs')), await identity(path('keep.txt')), await identity(path('result.txt'))].join('/');
  const initial = await fingerprint();
  const used = new Set<string>();
  async function verify(expected: string) {
    if ((await readdir(cwd)).sort().join('/') !== files.join('/') || await fingerprint() !== initial ||
        await readFile(path('check.cjs'), 'utf8') !== script ||
        await readFile(path('keep.txt'), 'utf8') !== 'pre-existing edit\n' ||
        await readFile(path('result.txt'), 'utf8') !== expected) throw new Error('Unexpected fixture state');
  }
  return { verify, async authorize(turn: Turn, runId: string, prior?: Turn) {
    if (!runId || turn.runId !== runId || used.has(runId) || turn.provider !== 'grok' || turn.agentLabel !== '[Grok]' ||
        turn.cwd !== cwd || turn.reviewId || turn.approvalMode || turn.workstreamSync.enabled ||
        turn.workstreamSync.errors.length || (prior && (!prior.conversationId || prior.conversationId !== turn.conversationId ||
          prior.runId === runId || prior.status !== 'success' || prior.provider !== 'grok' || prior.cwd !== cwd))) {
      throw new Error('Unexpected command binding');
    }
    await verify(prior ? 'FIRST\n' : 'original\n');
    const ids = exactAction(turn, cwd, command);
    if (used.has(ids.requestId) || used.has(runId) || used.size !== (prior ? 2 : 0) ||
        (prior && !used.has(prior.runId))) throw new Error('Duplicate or stale fixture decision');
    used.add(runId);
    used.add(ids.requestId);
    return ids;
  } };
}
