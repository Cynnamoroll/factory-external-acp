import { lstatSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, parse, resolve, sep } from 'node:path';

const claudeSettings = /[\\/]\.claude[\\/]settings(?:\.local)?\.json$/i;

// Follow each link before applying a later `..`, as the filesystem does. Missing segments stay as written.
function physicalPath(path: string): string {
  const { root } = parse(path);
  let current = root;
  for (const part of path.slice(root.length).split(sep)) {
    if (!part || part === '.') continue;
    if (part === '..') {
      current = dirname(current);
      continue;
    }
    const next = join(current, part);
    current = lstatSync(next, { throwIfNoEntry: false }) ? realpathSync(next) : next;
  }
  return current;
}

// These files can grant permissions and run hooks in later Claude sessions.
export function isClaudeSettingsPath(cwd: string, path: string): boolean {
  const target = resolve(cwd, path);
  if (claudeSettings.test(target)) return true;
  try {
    // The tool may collapse `..` itself or leave it to the filesystem.
    const raw = isAbsolute(path) ? path : `${resolve(cwd)}${sep}${path}`;
    return [target, raw].some(candidate => claudeSettings.test(physicalPath(candidate)));
  } catch {
    // An unresolvable link could still point at a settings file.
    return true;
  }
}
