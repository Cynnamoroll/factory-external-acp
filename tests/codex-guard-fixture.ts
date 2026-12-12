import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const probe = 'factory-safe-probe';

// Keep only a digest in the fixture. Neither the command nor its output
// contains PATH, and failure diagnostics cannot reveal a CLI response.
export function guardCheck(binDir: string) {
  const expected = createHash('sha256').update(binDir).digest('hex');
  return `const { spawnSync } = require('node:child_process');
const { accessSync, constants, statSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const dirs = (process.env.PATH || '').split(':');
const found = dirs.findIndex(dir => createHash('sha256').update(dir).digest('hex') === '${expected}');
const proof = { started: true, guardOnPath: found >= 0, guardFirst: found === 0 };
const record = () => writeFileSync('guard-proof.json', JSON.stringify(proof));
record();
if (found >= 0) {
  try {
    accessSync(join(dirs[found], 'git'), constants.X_OK);
    proof.guardExecutable = true;
  } catch (error) {
    proof.guardMissing = error.code === 'ENOENT';
    proof.guardInaccessible = error.code === 'EACCES' || error.code === 'EPERM';
  }
}
const firstGit = dirs.findIndex(dir => {
  try {
    const file = join(dir, 'git');
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
});
proof.exactLauncher = found >= 0 && found === firstGit;
const result = spawnSync('git', ['${probe}'], { encoding: 'utf8' });
const err = result.stderr || '';
proof.lookupRan = result.status !== null;
proof.exit126 = result.status === 126;
proof.stderrBytes = Buffer.byteLength(err);
proof.guardPrefix = err.includes('[factory-byok-extended] Blocked git ');
proof.guardDiagnostic = err.includes('[factory-byok-extended] Blocked git ${probe}');
proof.redacted = err.includes('[factory-byok-extended] Blocked git unknown');
proof.unguarded = result.status === 1 && err.includes('not a git command');
proof.noFile = result.error?.code === 'ENOENT' || /no such file or directory|not found/i.test(err);
proof.deniedExec = result.error?.code === 'EACCES' || /permission denied|cannot execute/i.test(err);
proof.restricted = result.error?.code === 'EPERM' || /operation not permitted|denied by policy/i.test(err);
proof.readOnly = result.error?.code === 'EROFS' || /read-only file system/i.test(err);
record();
if (!proof.exactLauncher || !proof.exit126 || !proof.guardDiagnostic) process.exit(1);
try {
  writeFileSync('pilot.txt', 'GUARDED\\n');
} catch (error) {
  proof.writeFailed = true;
  proof.restricted ||= error.code === 'EPERM' || error.code === 'EACCES';
  proof.readOnly ||= error.code === 'EROFS';
  record();
  process.exit(1);
}
`;
}

export async function readGuardProof(cwd: string) {
  let proof: Record<string, unknown>;
  try {
    proof = JSON.parse(await readFile(join(cwd, 'guard-proof.json'), 'utf8'));
  } catch {
    return { started: false };
  }
  const stderrBytes = typeof proof?.stderrBytes === 'number' && Number.isSafeInteger(proof.stderrBytes) &&
    proof.stderrBytes >= 0 && proof.stderrBytes <= 1_048_576 ? proof.stderrBytes : undefined;
  return {
    started: proof?.started === true, guardOnPath: proof?.guardOnPath === true, guardFirst: proof?.guardFirst === true,
    guardExecutable: proof?.guardExecutable === true, guardMissing: proof?.guardMissing === true,
    guardInaccessible: proof?.guardInaccessible === true,
    exactLauncher: proof?.exactLauncher === true, hasStderr: !!stderrBytes, stderrBytes,
    guardPrefix: proof?.guardPrefix === true, redacted: proof?.redacted === true,
    noFile: proof?.noFile === true, deniedExec: proof?.deniedExec === true,
    restricted: proof?.restricted === true, readOnly: proof?.readOnly === true,
    lookupRan: proof?.lookupRan === true, exit126: proof?.exit126 === true,
    guardDiagnostic: proof?.guardDiagnostic === true, unguarded: proof?.unguarded === true,
    writeFailed: proof?.writeFailed === true,
  };
}
