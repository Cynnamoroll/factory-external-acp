import { createHash } from 'node:crypto';
import { chmod, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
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
  protectedRepoRoot?: string | null;
  protectedGitCommonDir?: string | null;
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

// Standard Git subcommands outside BLOCKED_GIT_SUBCOMMANDS that are still denied by
// the edit-only allowlist. Listing them preserves safe diagnostic logging (e.g.
// "Blocked git init:") without echoing arbitrary unrecognized user tokens.
const KNOWN_EXTRA_GIT_SUBCOMMANDS = [
  'init', 'clone', 'submodule', 'lfs', 'gc', 'prune', 'repack', 'bisect',
  'bundle', 'maintenance', 'sparse-checkout', 'rerere', 'daemon', 'instaweb',
  'pack-objects', 'pack-refs', 'write-tree', 'read-tree', 'update-index',
  'checkout-index', 'credential', 'hook', 'bugreport', 'diagnose', 'backfill',
  'replay', 'scalar',
] as const;

function buildShimScript(params: {
  binDir: string;
  auditLogPath: string;
  blockedSubcommands: readonly string[];
  realGitPath?: string;
  protectedRepoRoot?: string | null;
  protectedGitCommonDir?: string | null;
}): string {
  const knownCommands = new Set<string>([
    ...BLOCKED_GIT_SUBCOMMANDS,
    ...KNOWN_EXTRA_GIT_SUBCOMMANDS,
    'config',
    SAFE_PROBE,
  ]);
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
    protectedRepoRoot: params.protectedRepoRoot ?? null,
    protectedGitCommonDir: params.protectedGitCommonDir ?? null,
  });

  return `#!/usr/bin/env node
import { accessSync, appendFileSync, constants, existsSync, readFileSync, realpathSync, statSync, writeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const CONFIG = ${configJson};
const TEMP_ROOT = (() => {
  const rawTmp = tmpdir();
  try { return realpathSync(rawTmp); } catch { return resolve(rawTmp); }
})();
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

function resolveNearestReal(inputPath) {
  let current = resolve(inputPath);
  const tail = [];
  for (let depth = 0; depth < 64; depth += 1) {
    if (existsSync(current)) {
      try {
        const real = realpathSync(current);
        return tail.length ? join(real, ...tail.reverse()) : real;
      } catch {
        return resolve(inputPath);
      }
    }
    const parent = dirname(current);
    if (parent === current) break;
    tail.push(current.slice(parent.length).replace(/^[/\\\\]+/, ''));
    current = parent;
  }
  return resolve(inputPath);
}

function isWithin(root, candidate) {
  if (!root || !candidate) return false;
  const rel = relative(root, candidate);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel));
}

function readGitdirFile(filePath) {
  try {
    const st = statSync(filePath);
    if (!st.isFile()) return null;
    const text = readFileSync(filePath, 'utf8');
    const match = /^gitdir:\\s*(.+)\\s*$/m.exec(text);
    if (!match) return null;
    return resolveNearestReal(resolve(dirname(filePath), match[1].trim()));
  } catch {
    return null;
  }
}

function readGitdirLink(dir) {
  let current = dir;
  for (let depth = 0; depth < 32; depth += 1) {
    const dotGit = join(current, '.git');
    if (existsSync(dotGit)) {
      const linked = readGitdirFile(dotGit);
      return linked ?? resolveNearestReal(dotGit);
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

function touchesProtected(candidatePath) {
  const real = resolveNearestReal(candidatePath);
  if (isWithin(CONFIG.protectedRepoRoot, real)) return true;
  if (CONFIG.protectedGitCommonDir && isWithin(CONFIG.protectedGitCommonDir, real)) return true;
  return false;
}

function touchesProtectedWithGitdir(candidatePath) {
  if (touchesProtected(candidatePath)) return true;
  const linked = readGitdirFile(resolveNearestReal(candidatePath));
  if (linked && touchesProtected(linked)) return true;
  return false;
}

function isIsolatedTempPath(candidatePath) {
  if (touchesProtectedWithGitdir(candidatePath)) return false;
  return isWithin(TEMP_ROOT, resolveNearestReal(candidatePath));
}

function inspectArgs(argv) {
  const configs = [];
  let effectiveCwd = process.cwd();
  const explicitRawPaths = [];
  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === '--') return null;
    if (!arg.startsWith('-') || arg === '-') {
      const sub = arg.toLowerCase();
      const subArgs = argv.slice(i + 1);
      let blockedTarget = null;
      for (const cfg of configs) {
        if (cfg.key === 'alias.' + sub) {
          const target = aliasTargetsBlocked(cfg.value);
          if (target) {
            blockedTarget = target;
            break;
          }
        }
      }
      if (!blockedTarget) {
        blockedTarget = isAllowedGitCommand(sub, subArgs, BLOCKED) ? null : sub;
      }
      return blockedTarget
        ? { target: blockedTarget, sub, subArgs, effectiveCwd, explicitRawPaths }
        : null;
    }

    if (arg.startsWith('-C') && arg.length > 2) {
      effectiveCwd = resolve(effectiveCwd, arg.slice(2));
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
      if (flag === '--git-dir' || flag === '--work-tree') {
        explicitRawPaths.push(val);
      }
      i += 1;
      continue;
    }
    if (VALUE_FLAGS.has(arg)) {
      const nextVal = argv[i + 1];
      if (nextVal !== undefined) {
        if (arg === '-C') effectiveCwd = resolve(effectiveCwd, nextVal);
        if (arg === '-c' || arg === '--config-env') configs.push(parseConfigEntry(nextVal));
        if (arg === '--git-dir' || arg === '--work-tree') {
          explicitRawPaths.push(nextVal);
        }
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

function targetsProtectedRepo(match) {
  if (!CONFIG.protectedRepoRoot) return true;
  if (match.target === CONFIG.safeProbe) return true;
  // Never exempt remote-mutating verbs even when invoked from a temp directory.
  if (match.sub === 'push' || match.target === 'push' || match.sub === 'send-email' || match.target === 'send-email') {
    return true;
  }
  // Never exempt global/system git config mutations or --file targeting outside TEMP_ROOT.
  if (match.sub === 'config' || match.target === 'config') {
    for (let j = 0; j < match.subArgs.length; j += 1) {
      const tok = match.subArgs[j];
      if (tok === '--') break;
      if (tok === '--global' || tok === '--system') return true;
      if (tok === '-f' || tok === '--file') {
        const nextVal = match.subArgs[++j];
        if (!nextVal || !isIsolatedTempPath(resolve(match.effectiveCwd, nextVal))) return true;
      } else if (tok.startsWith('--file=')) {
        if (!isIsolatedTempPath(resolve(match.effectiveCwd, tok.slice('--file='.length)))) return true;
      }
    }
  }

  for (const envKey of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR']) {
    const val = process.env[envKey];
    if (val && !isIsolatedTempPath(resolve(match.effectiveCwd, val))) return true;
  }
  // Git applies all -C flags before resolving relative --git-dir / --work-tree paths.
  for (const rawPath of match.explicitRawPaths) {
    if (!isIsolatedTempPath(resolve(match.effectiveCwd, rawPath))) return true;
  }

  // Handle 'git init <dir>' and 'git clone <src> <dir>' invoked from inside the
  // protected repo (e.g. a test suite spawning a fixture repo in TEMP_ROOT).
  if (match.sub === 'init' || match.sub === 'clone') {
    const positionals = [];
    let afterDoubleDash = false;
    const valueOpts = match.sub === 'init'
      ? new Set(['-b', '--initial-branch', '--template', '--separate-git-dir', '--object-format', '--ref-format'])
      : new Set([
          '-b', '--branch', '-o', '--origin', '--depth', '--shallow-since', '--shallow-exclude',
          '--reference', '--reference-if-able', '--separate-git-dir', '-u', '--upload-pack',
          '-c', '--config', '--template', '-j', '--jobs', '--filter', '--server-option',
          '--bundle-uri', '--ref-format', '--revision', '--object-format',
        ]);
    const pathOpts = new Set(['--separate-git-dir', '--reference', '--reference-if-able']);
    for (let j = 0; j < match.subArgs.length; j += 1) {
      const tok = match.subArgs[j];
      if (afterDoubleDash) { positionals.push(tok); continue; }
      if (tok === '--') { afterDoubleDash = true; continue; }
      if (tok.startsWith('-')) {
        const eq = tok.indexOf('=');
        if (eq !== -1) {
          const flag = tok.slice(0, eq);
          const val = tok.slice(eq + 1);
          if (pathOpts.has(flag) && !isIsolatedTempPath(resolve(match.effectiveCwd, val))) return true;
          continue;
        }
        if (valueOpts.has(tok)) {
          const nextVal = match.subArgs[++j];
          if (pathOpts.has(tok) && (!nextVal || !isIsolatedTempPath(resolve(match.effectiveCwd, nextVal)))) {
            return true;
          }
        }
        continue;
      }
      positionals.push(tok);
    }
    const destArg = match.sub === 'init'
      ? positionals[0]
      : (positionals.length >= 2 ? positionals[1] : undefined);
    if (destArg) {
      return !isIsolatedTempPath(resolve(match.effectiveCwd, destArg));
    }
  }

  if (!isIsolatedTempPath(match.effectiveCwd)) return true;
  const linkedGitDir = readGitdirLink(resolveNearestReal(match.effectiveCwd));
  if (linkedGitDir && !isIsolatedTempPath(linkedGitDir)) return true;
  return false;
}

function canonicalDir(dir) {
  const resolved = resolve(dir);
  try {
    return realpathSync(resolved);
  } catch {
    return resolved;
  }
}

function getFilteredPathEntries() {
  const shimDirResolved = resolve(CONFIG.binDir);
  const shimDirReal = canonicalDir(shimDirResolved);
  const entries = [];
  for (const entry of (process.env.PATH || '').split(delimiter)) {
    if (!entry) continue;
    const resolved = resolve(entry);
    if (resolved === shimDirResolved || resolved === shimDirReal) continue;
    if (canonicalDir(resolved) === shimDirReal) continue;
    entries.push(entry);
  }
  return entries;
}

function findRealGit(pathEntries) {
  if (CONFIG.realGitPath) return CONFIG.realGitPath;
  for (const entry of pathEntries) {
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
const match = inspectArgs(argv);
const target = match && targetsProtectedRepo(match) ? match.target : null;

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

const filteredPathEntries = getFilteredPathEntries();
const realGit = findRealGit(filteredPathEntries);
const filteredPath = filteredPathEntries.join(delimiter);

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
  const rawTmp = tmpdir();
  const tmpRoot = await realpath(rawTmp).catch(() => rawTmp);
  const rootDir = await mkdtemp(
    join(tmpRoot, options.tempDirPrefix ?? 'fbe-git-guard-'),
  );
  const binDir = join(rootDir, 'bin');
  const shimPath = join(binDir, 'git');
  const auditLogPath = join(rootDir, 'blocked-git.jsonl');

  const { mkdir } = await import('node:fs/promises');
  await mkdir(binDir, { recursive: true });

  const resolveOptPath = async (p?: string | null): Promise<string | null> => {
    if (!p) return null;
    try {
      return await realpath(p);
    } catch {
      return resolve(p);
    }
  };
  const [protectedRepoRoot, protectedGitCommonDir] = await Promise.all([
    resolveOptPath(options.protectedRepoRoot),
    resolveOptPath(options.protectedGitCommonDir),
  ]);

  const script = buildShimScript({
    binDir,
    auditLogPath,
    blockedSubcommands: options.blockedSubcommands ?? BLOCKED_GIT_SUBCOMMANDS,
    realGitPath: options.realGitPath,
    protectedRepoRoot,
    protectedGitCommonDir,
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
