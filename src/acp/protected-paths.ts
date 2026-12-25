import { lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

const claudeSettings = /[\\/]\.claude[\\/]settings(?:\.local)?\.json$/i;

// These files can grant permissions and run hooks in later Claude sessions.
export function isClaudeSettingsPath(cwd: string, path: string): boolean {
  const target = resolve(cwd, path);
  if (claudeSettings.test(target)) return true;
  const entry = lstatSync(target, { throwIfNoEntry: false });
  try {
    return claudeSettings.test(entry ? realpathSync(target) : join(realpathSync(dirname(target)), basename(target)));
  } catch {
    // An unresolvable link could still point at a settings file.
    return !!entry;
  }
}
