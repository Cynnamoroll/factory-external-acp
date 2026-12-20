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

function trusted(file: string, home: string, cwd: string): boolean {
  const uid = process.getuid?.();
  const realHome = canonical(home);
  if (uid === undefined || !realHome || !executable(file)) return false;
  const realCwd = canonical(cwd);
  const isCwd = (dir: string) =>
    (dir === cwd && cwd !== home) || (realCwd !== undefined && dir === realCwd && realCwd !== realHome);
  try {
    for (const [candidate, root] of [[file, home], [realpathSync(file), realHome]] as const) {
      if (!candidate.startsWith(root + sep)) return false;
      for (let entry = candidate; entry !== dirname(entry); entry = dirname(entry)) {
        const stat = statSync(entry);
        if (stat.uid !== uid || (stat.mode & 0o022)) return false;
        if (stat.isDirectory() && (existsSync(join(entry, '.git')) || isCwd(entry))) return false;
        if (entry === root) break;
      }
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
  const binary = join(user, 'grok');
  if (!trusted(join(dispatcher, 'grok'), home, cwd) || !trusted(binary, home, cwd)) return path;
  for (const dir of entries.slice(first + 1, system)) {
    const candidate = resolve(cwd, dir, 'grok');
    if (!executable(candidate)) continue;
    if (!isAbsolute(dir) || dir !== resolve(dir) || !trusted(candidate, home, cwd) || !sameFile(candidate, binary)) return path;
  }
  return [...entries.slice(0, system), user, ...entries.slice(system).filter(dir => dir !== user)].join(delimiter);
}
