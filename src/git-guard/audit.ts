import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, realpathSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  findForbiddenAttribution,
  type AttributionFinding,
} from './policy.js';
import type { BlockedGitAttempt } from './shim.js';

const execFileAsync = promisify(execFile);

export interface GitPreRunSnapshot {
  isGitRepo: boolean;
  repoRoot: string | null;
  gitCommonDir?: string | null;
  headBefore: string | null;
  branchBefore: string | null;
  refsBefore?: string | null;
  siblingWorktreeRefs?: string[];
  dirtyBefore: boolean;
}

export interface UnauthorizedCommitInfo {
  hash: string;
  authorName: string;
  authorEmail: string;
  message: string;
  attributionFindings: AttributionFinding[];
}

export interface GitPostRunAudit {
  isGitRepo: boolean;
  repoRoot: string | null;
  headBefore: string | null;
  headAfter: string | null;
  branchBefore: string | null;
  branchAfter: string | null;
  dirtyBefore: boolean;
  headChanged: boolean;
  refsChanged?: boolean;
  refsVerified?: boolean;
  policyViolation: boolean;
  changedFiles: string[];
  diffStat: string;
  blockedGitCommands: BlockedGitAttempt[];
  unauthorizedCommits: UnauthorizedCommitInfo[];
  attributionFindings: AttributionFinding[];
}

export interface DroidCommitReadinessAudit {
  isGitRepo: boolean;
  repoRoot: string | null;
  branch: string | null;
  head: string | null;
  readyToCommit: boolean;
  hasChanges: boolean;
  changedFiles: string[];
  stagedFiles: string[];
  unstagedFiles: string[];
  untrackedFiles: string[];
  diffStat: string;
  recentCommitFindings: UnauthorizedCommitInfo[];
  summary: string;
}

function resolveRealGitBinary(): string {
  const pathEntries = (process.env.PATH ?? '').split(delimiter);
  for (const dir of pathEntries) {
    if (!dir) continue;
    // Skip any temporary fbe-git-guard shim directory if PATH happens to contain one.
    if (dir.includes('fbe-git-guard-')) continue;
    const candidate = join(dir, 'git');
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // continue
    }
  }
  return '/usr/bin/git';
}

async function runGit(
  cwd: string,
  args: readonly string[],
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  const gitBin = resolveRealGitBinary();
  try {
    const { stdout, stderr } = await execFileAsync(gitBin, [...args], {
      cwd,
      maxBuffer: 10 * 1024 * 1024,
    });
    return { ok: true, stdout, stderr };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: e.stdout ?? '',
      stderr: e.stderr ?? e.message ?? '',
    };
  }
}

async function getCurrentBranch(cwd: string): Promise<string | null> {
  const sym = await runGit(cwd, ['symbolic-ref', '--short', 'HEAD']);
  if (sym.ok && sym.stdout.trim()) {
    return sym.stdout.trim();
  }
  const rev = await runGit(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (rev.ok && rev.stdout.trim()) {
    return rev.stdout.trim();
  }
  return null;
}

async function getCurrentHead(cwd: string): Promise<string | null> {
  const head = await runGit(cwd, ['rev-parse', '--verify', 'HEAD']);
  if (head.ok && head.stdout.trim()) {
    return head.stdout.trim();
  }
  return null;
}

function safeRealpath(target: string): string {
  try {
    return realpathSync(target);
  } catch {
    return resolve(target);
  }
}

async function getSiblingWorktreeBranches(cwd: string, repoRoot: string | null): Promise<string[]> {
  const res = await runGit(cwd, ['worktree', 'list', '--porcelain']);
  if (!res.ok || !res.stdout.trim()) return [];
  const currentRoot = safeRealpath(repoRoot ?? cwd);
  const excluded = new Set<string>();
  let blockPath: string | null = null;
  let blockBranch: string | null = null;

  const flush = () => {
    if (blockPath && blockBranch && safeRealpath(blockPath) !== currentRoot) {
      excluded.add(blockBranch);
    }
    blockPath = null;
    blockBranch = null;
  };

  for (const rawLine of res.stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      flush();
      continue;
    }
    if (line.startsWith('worktree ')) {
      blockPath = line.slice('worktree '.length).trim();
    } else if (line.startsWith('branch ')) {
      blockBranch = line.slice('branch '.length).trim();
    }
  }
  flush();
  return [...excluded];
}

async function getRefDigest(cwd: string, excludedRefs: readonly string[] = []): Promise<string | null> {
  const refs = await runGit(cwd, ['for-each-ref', '--format=%(refname)%00%(objectname)%00%(symref)']);
  if (!refs.ok) return null;
  if (excludedRefs.length === 0) {
    return createHash('sha256').update(refs.stdout).digest('hex');
  }
  const skip = new Set(excludedRefs);
  const filtered = refs.stdout
    .split('\n')
    .filter((line) => {
      if (!line) return false;
      const sepIdx = line.indexOf('\0');
      const refName = sepIdx === -1 ? line : line.slice(0, sepIdx);
      return !skip.has(refName);
    })
    .join('\n');
  return createHash('sha256').update(filtered ? `${filtered}\n` : '').digest('hex');
}

function parsePorcelainStatus(output: string): {
  changedFiles: string[];
  stagedFiles: string[];
  unstagedFiles: string[];
  untrackedFiles: string[];
} {
  const changedSet = new Set<string>();
  const stagedFiles: string[] = [];
  const unstagedFiles: string[] = [];
  const untrackedFiles: string[] = [];

  for (const rawLine of output.split(/\r?\n/)) {
    if (!rawLine || rawLine.length < 4) continue;
    const x = rawLine[0]!;
    const y = rawLine[1]!;
    let filePath = rawLine.slice(3).trim();
    const renameIdx = filePath.indexOf(' -> ');
    if (renameIdx !== -1) {
      filePath = filePath.slice(renameIdx + 4);
    }
    if (!filePath) continue;

    changedSet.add(filePath);
    if (x === '?' && y === '?') {
      untrackedFiles.push(filePath);
    } else {
      if (x !== ' ' && x !== '?') stagedFiles.push(filePath);
      if (y !== ' ' && y !== '?') unstagedFiles.push(filePath);
    }
  }

  return {
    changedFiles: Array.from(changedSet),
    stagedFiles,
    unstagedFiles,
    untrackedFiles,
  };
}

export async function collectDiffStat(cwd: string, files?: readonly string[]): Promise<string> {
  const scoped = files && files.length > 0 ? ['--', ...files.slice(0, 200)] : [];
  const prefix = scoped.length > 0 ? ['--literal-pathspecs', 'diff'] : ['diff'];
  const [unstaged, staged] = await Promise.all([
    runGit(cwd, [...prefix, '--stat', ...scoped]),
    runGit(cwd, [...prefix, '--cached', '--stat', ...scoped]),
  ]);
  const parts: string[] = [];
  if (staged.ok && staged.stdout.trim()) {
    parts.push(`[staged]\n${staged.stdout.trim()}`);
  }
  if (unstaged.ok && unstaged.stdout.trim()) {
    parts.push(unstaged.stdout.trim());
  }
  return parts.join('\n');
}

async function inspectCommits(
  cwd: string,
  revRange: string,
  maxCount = 20,
): Promise<UnauthorizedCommitInfo[]> {
  const logRes = await runGit(cwd, [
    'log',
    '-n',
    String(maxCount),
    '--format=%H%x00%an%x00%ae%x00%cn%x00%ce%x00%B%x1e',
    revRange,
  ]);
  if (!logRes.ok || !logRes.stdout.trim()) {
    return [];
  }

  const commits: UnauthorizedCommitInfo[] = [];
  for (const record of logRes.stdout.split('\x1e')) {
    const trimmed = record.trim();
    if (!trimmed) continue;
    const parts = trimmed.split('\x00');
    const hash = parts[0]?.trim() ?? '';
    const authorName = parts[1]?.trim() ?? '';
    const authorEmail = parts[2]?.trim() ?? '';
    const committerName = parts[3]?.trim() ?? '';
    const committerEmail = parts[4]?.trim() ?? '';
    const message = parts[5]?.trim() ?? '';
    if (!hash) continue;

    const identities = `Authored-by: ${authorName} <${authorEmail}>\nCommitted-by: ${committerName} <${committerEmail}>`;
    const findings = [
      ...findForbiddenAttribution(identities).map(f => ({ ...f, line: f.line.split(':', 1)[0]! })),
      ...findForbiddenAttribution(message),
    ];
    commits.push({
      hash,
      authorName,
      authorEmail,
      message,
      attributionFindings: findings,
    });
  }

  return commits;
}

export async function capturePreRunGitSnapshot(
  cwd: string,
): Promise<GitPreRunSnapshot> {
  const inside = await runGit(cwd, ['rev-parse', '--is-inside-work-tree']);
  if (!inside.ok || inside.stdout.trim() !== 'true') {
    return {
      isGitRepo: false,
      repoRoot: null,
      headBefore: null,
      branchBefore: null,
      dirtyBefore: false,
    };
  }

  const [rootRes, commonRes, headBefore, branchBefore, statusRes] = await Promise.all([
    runGit(cwd, ['rev-parse', '--show-toplevel']),
    runGit(cwd, ['rev-parse', '--git-common-dir']),
    getCurrentHead(cwd),
    getCurrentBranch(cwd),
    runGit(cwd, ['status', '--porcelain']),
  ]);
  const repoRoot = rootRes.ok ? rootRes.stdout.trim() : null;
  const siblingWorktreeRefs = await getSiblingWorktreeBranches(cwd, repoRoot);
  const refsBefore = await getRefDigest(cwd, siblingWorktreeRefs);

  return {
    isGitRepo: true,
    repoRoot,
    gitCommonDir: commonRes.ok && commonRes.stdout.trim() ? resolve(cwd, commonRes.stdout.trim()) : null,
    headBefore,
    branchBefore,
    refsBefore,
    siblingWorktreeRefs,
    dirtyBefore: statusRes.ok && statusRes.stdout.trim().length > 0,
  };
}

export async function capturePostRunGitAudit(
  cwd: string,
  before: GitPreRunSnapshot,
  blockedGitCommands: BlockedGitAttempt[] = [],
): Promise<GitPostRunAudit> {
  if (!before.isGitRepo) {
    return {
      isGitRepo: false,
      repoRoot: null,
      headBefore: null,
      headAfter: null,
      branchBefore: null,
      branchAfter: null,
      dirtyBefore: false,
      headChanged: false,
      refsChanged: false,
      policyViolation: false,
      changedFiles: [],
      diffStat: '',
      blockedGitCommands,
      unauthorizedCommits: [],
      attributionFindings: [],
    };
  }

  const [headAfter, branchAfter, statusRes, diffStat] = await Promise.all([
    getCurrentHead(cwd),
    getCurrentBranch(cwd),
    runGit(cwd, ['status', '--porcelain']),
    collectDiffStat(cwd),
  ]);
  const refsAfter = await getRefDigest(cwd, before.siblingWorktreeRefs ?? []);

  const parsedStatus = parsePorcelainStatus(statusRes.ok ? statusRes.stdout : '');
  const headChanged = before.headBefore !== headAfter;
  const refsChanged = before.refsBefore !== undefined && before.refsBefore !== refsAfter;
  const policyViolation = headChanged || before.branchBefore !== branchAfter || refsChanged;

  let unauthorizedCommits: UnauthorizedCommitInfo[] = [];
  if (headChanged && headAfter) {
    const revRange = before.headBefore
      ? `${before.headBefore}..${headAfter}`
      : headAfter;
    unauthorizedCommits = await inspectCommits(cwd, revRange);
  }

  const attributionFindings = unauthorizedCommits.flatMap(
    (c) => c.attributionFindings,
  );

  return {
    isGitRepo: true,
    repoRoot: before.repoRoot,
    headBefore: before.headBefore,
    headAfter,
    branchBefore: before.branchBefore,
    branchAfter,
    dirtyBefore: before.dirtyBefore,
    headChanged,
    refsChanged,
    // Two failed reads also compare equal. Only accept a missing HEAD on
    // a named, unborn branch when both successful scans found no refs.
    refsVerified: !!before.branchBefore && !!branchAfter && !!before.refsBefore && !!refsAfter &&
      (!!before.headBefore && !!headAfter || (!before.headBefore && !headAfter && before.refsBefore === refsAfter &&
        refsAfter === createHash('sha256').digest('hex'))),
    policyViolation,
    changedFiles: parsedStatus.changedFiles,
    diffStat,
    blockedGitCommands,
    unauthorizedCommits,
    attributionFindings,
  };
}

export async function auditRepoForDroidCommit(
  cwd: string,
  recentCommitsToScan = 5,
): Promise<DroidCommitReadinessAudit> {
  const snapshot = await capturePreRunGitSnapshot(cwd);
  if (!snapshot.isGitRepo) {
    return {
      isGitRepo: false,
      repoRoot: null,
      branch: null,
      head: null,
      readyToCommit: false,
      hasChanges: false,
      changedFiles: [],
      stagedFiles: [],
      unstagedFiles: [],
      untrackedFiles: [],
      diffStat: '',
      recentCommitFindings: [],
      summary: 'Directory is not a git repository.',
    };
  }

  const [statusRes, diffStat] = await Promise.all([
    runGit(cwd, ['status', '--porcelain']),
    collectDiffStat(cwd),
  ]);
  const parsed = parsePorcelainStatus(statusRes.ok ? statusRes.stdout : '');

  let recentCommitFindings: UnauthorizedCommitInfo[] = [];
  if (snapshot.headBefore && recentCommitsToScan > 0) {
    const recent = await inspectCommits(
      cwd,
      snapshot.headBefore,
      recentCommitsToScan,
    );
    recentCommitFindings = recent.filter((c) => c.attributionFindings.length > 0);
  }

  const hasChanges = parsed.changedFiles.length > 0;
  const readyToCommit = hasChanges && recentCommitFindings.length === 0;

  let summary: string;
  if (recentCommitFindings.length > 0) {
    summary = `Found ${recentCommitFindings.length} recent commit(s) containing forbidden third-party attribution. Inspect before proceeding.`;
  } else if (!hasChanges) {
    summary = 'Working tree is clean; nothing to commit.';
  } else {
    summary = `Ready for Droid to review and commit ${parsed.changedFiles.length} changed file(s) on branch '${snapshot.branchBefore ?? 'HEAD'}'.`;
  }

  return {
    isGitRepo: true,
    repoRoot: snapshot.repoRoot,
    branch: snapshot.branchBefore,
    head: snapshot.headBefore,
    readyToCommit,
    hasChanges,
    changedFiles: parsed.changedFiles,
    stagedFiles: parsed.stagedFiles,
    unstagedFiles: parsed.unstagedFiles,
    untrackedFiles: parsed.untrackedFiles,
    diffStat,
    recentCommitFindings,
    summary,
  };
}
