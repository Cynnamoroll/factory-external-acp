import { execFile } from 'node:child_process';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { collectDiffStat, type GitPostRunAudit } from '../git-guard/audit.js';

const git = promisify(execFile);

// Git status alone cannot distinguish a preexisting dirty file from another
// edit of that same file. Compare index metadata and lstat without reading
// untracked file contents or following symlinks.
export async function snapshotChanges(root: string | null): Promise<Map<string, string> | undefined> {
  if (!root) return;
  try {
    const { stdout } = await git('git', [
      'status', '--porcelain=v2', '-z', '--no-renames', '--untracked-files=all',
    ], { cwd: root, maxBuffer: 10 * 1024 * 1024, timeout: 15_000 });
    const state = new Map<string, string>();
    for (const entry of stdout.split('\0')) {
      if (!entry) continue;
      const path = /^(?:1 (?:\S+ ){7}|u (?:\S+ ){9}|\? )(.+)$/s.exec(entry)?.[1];
      if (!path || path.includes('\uFFFD')) return;
      try {
        const stat = await lstat(join(root, path), { bigint: true });
        state.set(path, `${entry}:${stat.ino}:${stat.mtimeNs}:${stat.size}:${stat.mode}`);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        state.set(path, entry);
      }
    }
    return state;
  } catch {
    return undefined;
  }
}

export async function summarizeChanges(
  audit: GitPostRunAudit,
  before: Map<string, string> | undefined,
): Promise<boolean> {
  const after = await snapshotChanges(audit.repoRoot);
  audit.changedFiles = [];
  if (!before || !after || audit.headChanged) {
    audit.diffStat = '';
    return false;
  }
  const paths = new Set([...before.keys(), ...after.keys()]);
  audit.changedFiles = [...paths].filter((path) => before.get(path) !== after.get(path)).sort();
  if (before.size) {
    audit.diffStat = audit.repoRoot && audit.changedFiles.length > 0
      ? await collectDiffStat(audit.repoRoot, audit.changedFiles)
      : '';
  }
  return true;
}
