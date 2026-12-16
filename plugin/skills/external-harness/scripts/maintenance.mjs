import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { isAbsolute, join, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

// Only a native owner may run this in an independently verified clone.
// The ledger holds empty directories, never receipts or incident data.
const origin = 'https://github.com/Cynnamoroll/factory-external-acp.git';
const issueSlug = /^[a-z][a-z0-9_-]{1,47}$/;
const intake = ['owner', 'authorized', 'linked', 'redeemed', 'audit', 'isolated', 'currentBase', 'noRelatedPR', 'originalTurn'];
const release = [...intake, 'regression', 'minimal', 'typecheck', 'build', 'offline', 'review', 'gitAudit', 'signature'];
const allowedPath = /^(?:src\/(?:[a-zA-Z0-9][a-zA-Z0-9_-]*\/)*[a-zA-Z0-9][a-zA-Z0-9._-]*\.ts|tests\/(?:[a-zA-Z0-9][a-zA-Z0-9_-]*\/)*[a-zA-Z0-9][a-zA-Z0-9._-]*\.test\.ts|plugin\/skills\/external-harness\/(?:[a-zA-Z0-9][a-zA-Z0-9_-]*\/)*[a-zA-Z0-9][a-zA-Z0-9._-]*\.(?:md|mjs)|docs\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.md|plugin\/bin\/(?:cli|mcp-server)\.mjs)$/;
const maxFiles = 20;

function git(...args) {
  return execFileSync('git', ['--no-optional-locks', ...args], {
    stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000, maxBuffer: 16384, encoding: 'utf8',
  }).replace(/\n$/, '');
}

function privateDirectory(path, root = false) {
  const info = lstatSync(path);
  return info.isDirectory() && info.uid === process.getuid?.() && !(info.mode & (root ? 0o022 : 0o077)) &&
    realpathSync(path) === path;
}

function reserve(issue, base, publish) {
  const root = process.argv[2];
  if (process.argv.length !== 3 || !isAbsolute(root) || root === '/' || root.includes('$') ||
      root === process.cwd() || root.startsWith(process.cwd() + sep) || !privateDirectory(root, true)) return false;
  const ledger = join(root, 'maintenance');
  if (!publish) mkdirSync(ledger, { recursive: true, mode: 0o700 });
  if (!privateDirectory(ledger)) return false;
  const key = createHash('sha256').update(`${issue}:${base}`).digest('hex');
  const lock = join(ledger, key);
  const clone = lstatSync('.git', { bigint: true });
  if (!clone.isDirectory() || clone.uid !== BigInt(process.getuid())) return false;
  const holder = join(lock, `${clone.dev}-${clone.ino}-${clone.birthtimeNs}`);
  if (!publish) {
    // One winner across processes and clones. A failed attempt stays consumed.
    mkdirSync(lock, { mode: 0o700 });
    mkdirSync(holder, { mode: 0o700 });
  } else {
    if (!privateDirectory(lock) || !privateDirectory(holder)) return false;
    mkdirSync(join(holder, 'prepared'), { mode: 0o700 });
  }
  return true;
}

function plan(input) {
  const issue = input?.issue;
  if (typeof issue !== 'string' || !issueSlug.test(issue)) return;
  const publish = input?.stage === 'pr';
  const checks = Object.fromEntries((publish ? release : intake).map(key => [key, true]));
  if (!isDeepStrictEqual(input, { stage: publish ? 'pr' : 'reproduce', issue, checks })) return;
  if (git('rev-parse', '--show-toplevel') !== process.cwd() || git('remote') !== 'origin' ||
      git('remote', 'get-url', '--all', 'origin') !== origin ||
      git('remote', 'get-url', '--push', '--all', 'origin') !== origin ||
      git('status', '--porcelain', '--untracked-files=all')) return;
  const base = git('rev-parse', '--verify', 'refs/remotes/origin/main');
  if (!/^[0-9a-f]{40}$/.test(base)) return;
  const branch = `droid/acp-${issue.replaceAll('_', '-')}-${base.slice(0, 12)}`;
  if (git('branch', '--show-current') !== (publish ? branch : 'main')) return;
  if (!publish) {
    if (git('rev-parse', 'HEAD') !== base || !reserve(issue, base, false)) return;
    return { next: 'offline_regression', branch };
  }
  if (git('log', '-1', '--format=%P') !== base ||
      !git('cat-file', 'commit', 'HEAD').split('\n\n', 1)[0].includes('\ngpgsig -----BEGIN SSH SIGNATURE-----\n')) return;
  const files = git('diff-tree', '--no-commit-id', '--no-renames', '-r', '--raw', 'HEAD').split('\n');
  const paths = files.map(line => (
    /^:(100644|100755) \1 [a-f0-9]+ [a-f0-9]+ M\t(.+)$/.exec(line) ??
    /^:000000 (100644) [a-f0-9]+ [a-f0-9]+ A\t(.+)$/.exec(line)
  )?.[2]);
  if (paths.length === 0 || paths.length > maxFiles ||
      paths.some(path => !path || path.includes('..') || !allowedPath.test(path)) ||
      !paths.some(path => path.startsWith('tests/')) || !paths.some(path => !path.startsWith('tests/')) ||
      (paths.some(path => path.startsWith('src/')) && !paths.some(path => path.startsWith('plugin/bin/')))) return;
  if (reserve(issue, base, true)) return { next: 'open_pr', origin, branch, base: 'main' };
}

let result;
try {
  let body = '';
  for await (const chunk of process.stdin) {
    body += chunk;
    if (body.length > 2048) throw new Error();
  }
  result = plan(JSON.parse(body));
} catch {
  // Never echo failed checks, filesystem paths or subprocess output.
}
process.stdout.write(JSON.stringify(result ?? { next: 'stop' }) + '\n');
