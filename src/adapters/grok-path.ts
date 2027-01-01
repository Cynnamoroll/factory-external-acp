import { accessSync, constants, existsSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path';

function executable(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function canonical(dir: string): string | undefined {
  try {
    return realpathSync(dir);
  } catch {
    return undefined;
  }
}

interface TrustContext {
  uid: number;
  home: string;
  realHome: string;
  cwd: string;
  realCwd: string | undefined;
  cwdIsHome: boolean;
  verifiedPairs: Set<string>;
}

function trusted(file: string, ctx: TrustContext): boolean {
  if (!executable(file)) return false;
  const isCwd = (dir: string) =>
    !ctx.cwdIsHome && (dir === ctx.cwd || (ctx.realCwd !== undefined && dir === ctx.realCwd));
  try {
    const realFile = realpathSync(file);
    const pairs: readonly [string, string][] =
      realFile === file && ctx.realHome === ctx.home
        ? [[file, ctx.home]]
        : [[file, ctx.home], [realFile, ctx.realHome]];
    for (const [candidate, root] of pairs) {
      const key = `${candidate}\0${root}`;
      if (ctx.verifiedPairs.has(key)) continue;
      if (!candidate.startsWith(root + sep)) return false;
      for (let entry = candidate; entry !== dirname(entry); entry = dirname(entry)) {
        const stat = statSync(entry);
        if (stat.uid !== ctx.uid || (stat.mode & 0o022)) return false;
        if (stat.isDirectory() && (existsSync(join(entry, '.git')) || isCwd(entry))) return false;
        if (entry === root) break;
      }
      ctx.verifiedPairs.add(key);
    }
    return true;
  } catch {
    return false;
  }
}

function sameFile(a: string, b: string): boolean {
  try {
    const left = statSync(a, { bigint: true });
    const right = statSync(b, { bigint: true });
    return left.dev === right.dev && left.ino === right.ino;
  } catch {
    return false;
  }
}

// Keep the Git guard, account dispatcher and trusted aliases ahead of the user installation.
export function grokPath(path = process.env.PATH ?? '', cwd = process.cwd(), home = homedir()): string {
  if (!isAbsolute(home) || home !== resolve(home) || home === '/') return path;
  const entries = path.split(delimiter);
  const dispatcher = join(home, '.local/state/omarchy/agent-accounts/bin');
  const user = join(home, '.local/bin');
  if (!entries.includes(dispatcher)) return path;
  const first = entries.findIndex(dir => executable(resolve(cwd, dir, 'grok')));
  if (entries[first] !== dispatcher) return path;
  const system = entries.findIndex((dir, index) => index > first && (dir === '/usr/bin' || dir === '/bin'));
  if (system < 0 || entries.slice(0, system).includes(user)) return path;
  const uid = process.getuid?.();
  const realHome = canonical(home);
  if (uid === undefined || !realHome) return path;
  const resolvedCwd = resolve(cwd);
  const realCwd = canonical(resolvedCwd);
  const cwdIsHome = resolvedCwd === home || (realCwd !== undefined && realCwd === realHome);
  const ctx: TrustContext = {
    uid,
    home,
    realHome,
    cwd: resolvedCwd,
    realCwd,
    cwdIsHome,
    verifiedPairs: new Set(),
  };
  const binary = join(user, 'grok');
  if (!trusted(join(dispatcher, 'grok'), ctx) || !trusted(binary, ctx)) return path;
  for (const dir of entries.slice(first + 1, system)) {
    const candidate = resolve(cwd, dir, 'grok');
    if (!executable(candidate)) continue;
    if (!isAbsolute(dir) || dir !== resolve(dir) || !trusted(candidate, ctx) || !sameFile(candidate, binary)) return path;
  }
  return [...entries.slice(0, system), user, ...entries.slice(system).filter(dir => dir !== user)].join(delimiter);
}
