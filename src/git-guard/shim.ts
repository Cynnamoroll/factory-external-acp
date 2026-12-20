import { createHash } from 'node:crypto';
import { chmod, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import {
  BLOCKED_GIT_SUBCOMMANDS,
  GIT_GLOBAL_FLAGS_WITH_VALUE,
  isAllowedGitCommand,
} from './policy.js';

export interface BlockedGitAttempt {
  timestamp: string;
  subcommand: string;
  blockedTarget?: string;
  argv: string[];
  cwd: string;
  reason: string;
}

export interface GitGuardOptions {
  blockedSubcommands?: readonly string[];
  realGitPath?: string;
  tempDirPrefix?: string;
}

export interface GitGuardHandle {
  binDir: string;
  shimPath: string;
  auditLogPath: string;
  buildEnv(baseEnv?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
  readBlockedAttempts(expectedProbeCwd?: string): Promise<BlockedGitAttempt[]>;
  cleanup(): Promise<void>;
}

const SAFE_PROBE = 'factory-safe-probe';

function buildShimScript(params: {
  binDir: string;
  auditLogPath: string;
  blockedSubcommands: readonly string[];
  realGitPath?: string;
}): string {
  const knownCommands = new Set<string>([...BLOCKED_GIT_SUBCOMMANDS, 'config', SAFE_PROBE]);
  const blockedSubcommands = params.blockedSubcommands.map(s => s.toLowerCase()).filter(cmd =>
    knownCommands.has(cmd) || isAllowedGitCommand(cmd, [], new Set()),
  );
  const configJson = JSON.stringify({
    binDir: params.binDir,
    auditLogPath: params.auditLogPath,
    blockedSubcommands,
    knownCommands: [...knownCommands, ...blockedSubcommands],
    safeProbe: SAFE_PROBE,
    globalFlagsWithValue: [...GIT_GLOBAL_FLAGS_WITH_VALUE],
    realGitPath: params.realGitPath ?? null,
  });

  return `#!/usr/bin/env node
import { accessSync, appendFileSync, constants, realpathSync, writeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { delimiter, join, resolve } from 'node:path';

const CONFIG = ${configJson};
const BLOCKED = new Set(CONFIG.blockedSubcommands);
const KNOWN = new Set(CONFIG.knownCommands);
const VALUE_FLAGS = new Set(CONFIG.globalFlagsWithValue);
const isAllowedGitCommand = ${isAllowedGitCommand.toString()};

function parseConfigEntry(raw) {
  const eqIdx = raw.indexOf('=');
  if (eqIdx === -1) return { key: raw.trim().toLowerCase(), value: 'true' };
  return { key: raw.slice(0, eqIdx).trim().toLowerCase(), value: raw.slice(eqIdx + 1) };
}

function aliasTargetsBlocked(aliasValue) {
  const trimmed = aliasValue.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('!')) {
    const shellBody = trimmed.slice(1);
    for (const cmd of BLOCKED) {
      const escaped = cmd.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
      const re = new RegExp('\\\\bgit\\\\b[^\\\\n;|&]*\\\\b' + escaped + '\\\\b', 'i');
      if (re.test(shellBody)) return cmd;
    }
    return null;
  }
  const firstWord = trimmed.split(/\\s+/)[0]?.toLowerCase();
  return firstWord && BLOCKED.has(firstWord) ? firstWord : null;
}

function inspectArgs(argv) {
  const configs = [];
  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === '--') return null;
    if (!arg.startsWith('-') || arg === '-') {
      const sub = arg.toLowerCase();
      for (const cfg of configs) {
        if (cfg.key === 'alias.' + sub) {
          const target = aliasTargetsBlocked(cfg.value);
          if (target) return target;
        }
      }
      return isAllowedGitCommand(sub, argv.slice(i + 1), BLOCKED) ? null : sub;
    }

    if (arg.startsWith('-C') && arg.length > 2) {
      i += 1;
      continue;
    }
    if (arg.startsWith('-c') && arg.length > 2) {
      configs.push(parseConfigEntry(arg.slice(2)));
      i += 1;
      continue;
    }
    const eqIdx = arg.indexOf('=');
    if (eqIdx !== -1) {
      const flag = arg.slice(0, eqIdx);
      const val = arg.slice(eqIdx + 1);
      if (flag === '--config-env') configs.push(parseConfigEntry(val));
      i += 1;
      continue;
    }
    if (VALUE_FLAGS.has(arg)) {
      const nextVal = argv[i + 1];
      if (nextVal !== undefined) {
        if (arg === '-c' || arg === '--config-env') configs.push(parseConfigEntry(nextVal));
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }
    i += 1;
  }
  return null;
}

function canonicalDir(dir) {
  const resolved = resolve(dir);
  try { return realpathSync(resolved); } catch { return resolved; }
}

function findRealGit() {
  if (CONFIG.realGitPath) return CONFIG.realGitPath;
  const shimDirResolved = resolve(CONFIG.binDir);
  const shimDirCanonical = canonicalDir(CONFIG.binDir);
  const pathEntries = (process.env.PATH || '').split(delimiter);
  for (const entry of pathEntries) {
    if (!entry) continue;
    if (resolve(entry) === shimDirResolved || canonicalDir(entry) === shimDirCanonical) continue;
    const candidate = join(entry, 'git');
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // continue searching
    }
  }
  return '/usr/bin/git';
}

const argv = process.argv.slice(2);
const target = inspectArgs(argv);

if (target !== null) {
  const subcommand = KNOWN.has(target) ? target : 'unknown';
  const reason = '[factory-external-acp] Blocked git ' + subcommand +
    ': third-party harnesses run edit-only; leave changes in the working tree for Droid to review and commit.';
  try {
    const isProbe = BLOCKED.has(CONFIG.safeProbe) && argv.length === 1 && argv[0] === CONFIG.safeProbe;
    const entry = JSON.stringify({
      timestamp: new Date().toISOString(),
      subcommand,
      blockedTarget: subcommand,
      argv: [],
      cwd: '',
      probeCwdDigest: isProbe ? createHash('sha256').update(CONFIG.binDir).update(process.cwd()).digest('hex') : undefined,
      reason,
    });
    appendFileSync(CONFIG.auditLogPath, entry + '\\n', 'utf8');
  } catch {
    // Do not prevent blocking if audit log cannot be written.
  }
  try {
    // An immediate exit can discard asynchronous writes to a pipe.
    writeSync(2, reason.slice(0, 255) + '\\n');
  } catch {
    // A missing or unwritable stderr must not change the denial status.
  }
  process.exit(126);
}

const realGit = findRealGit();
const shimDirResolved = resolve(CONFIG.binDir);
const shimDirCanonical = canonicalDir(CONFIG.binDir);
const filteredPath = (process.env.PATH || '')
  .split(delimiter)
  .filter((entry) => entry && resolve(entry) !== shimDirResolved && canonicalDir(entry) !== shimDirCanonical)
  .join(delimiter);

const res = spawnSync(realGit, argv, {
  stdio: 'inherit',
  env: { ...process.env, PATH: filteredPath },
});

if (res.error) {
  process.stderr.write('[factory-external-acp] Failed to invoke real git.\\n');
  process.exit(127);
}
if (res.signal) {
  process.kill(process.pid, res.signal);
}
process.exit(res.status ?? 0);
`;
}

export async function createGitGuardShim(
  options: GitGuardOptions = {},
): Promise<GitGuardHandle> {
  const baseTmp = await realpath(tmpdir()).catch(() => tmpdir());
  const rootDir = await mkdtemp(
    join(baseTmp, options.tempDirPrefix ?? 'fbe-git-guard-'),
  );
  const binDir = join(rootDir, 'bin');
  const shimPath = join(binDir, 'git');
  const auditLogPath = join(rootDir, 'blocked-git.jsonl');

  const { mkdir } = await import('node:fs/promises');
  await mkdir(binDir, { recursive: true });

  const script = buildShimScript({
    binDir,
    auditLogPath,
    blockedSubcommands: options.blockedSubcommands ?? BLOCKED_GIT_SUBCOMMANDS,
    realGitPath: options.realGitPath,
  });

  await writeFile(shimPath, script, { encoding: 'utf8', mode: 0o755 });
  await chmod(shimPath, 0o755);

  let cleaned = false;

  return {
    binDir,
    shimPath,
    auditLogPath,
    buildEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
      const currentPath = baseEnv.PATH ?? '';
      const pathEntries = currentPath
        .split(delimiter)
        .filter((entry) => entry && entry !== binDir);
      return {
        ...baseEnv,
        PATH: [binDir, ...pathEntries].join(delimiter),
      };
    },
    async readBlockedAttempts(expectedProbeCwd?: string): Promise<BlockedGitAttempt[]> {
      try {
        const raw = await readFile(auditLogPath, 'utf8');
        const attempts: BlockedGitAttempt[] = [];
        for (const line of raw.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const { probeCwdDigest, ...attempt } = JSON.parse(trimmed) as BlockedGitAttempt & { probeCwdDigest?: string };
            // Verify a fixture's location without writing its path to the log.
            if (expectedProbeCwd && attempt.subcommand === SAFE_PROBE && probeCwdDigest ===
              createHash('sha256').update(binDir).update(expectedProbeCwd).digest('hex')) {
              attempt.cwd = expectedProbeCwd;
            }
            attempts.push(attempt);
          } catch {
            // Skip malformed audit lines.
          }
        }
        return attempts;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          return [];
        }
        throw err;
      }
    },
    async cleanup(): Promise<void> {
      if (cleaned) return;
      cleaned = true;
      await rm(rootDir, { recursive: true, force: true });
    },
  };
}

export async function withGitGuard<T>(
  fn: (guard: GitGuardHandle) => Promise<T>,
  options?: GitGuardOptions,
): Promise<T> {
  const guard = await createGitGuardShim(options);
  try {
    return await fn(guard);
  } finally {
    await guard.cleanup();
  }
}
