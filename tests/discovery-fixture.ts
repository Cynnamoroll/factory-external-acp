import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { HarnessAdapter } from '../src/adapters/types.js';
import { SUPPORTED_VERSIONS } from '../src/adapters/versions.js';

export const UNIFIED_GROK_VERSION = `grok ${SUPPORTED_VERSIONS.grok} (f5c6f2a85b5a, public 1.0.106) [unified]`;

export function ready(adapter: HarnessAdapter) {
  adapter.checkAvailability = async () => ({
    provider: adapter.id, displayName: adapter.displayName, agentLabel: adapter.agentLabel,
    binary: adapter.binary, protocol: 'acp', launch: adapter.launch,
    version: SUPPORTED_VERSIONS[adapter.id as keyof typeof SUPPORTED_VERSIONS],
    ...(adapter.id === 'codex' ? { acpBridge: 'local-app-server' as const } : {}),
    ...(adapter.id === 'claude' ? { acpBridge: 'local-agent-sdk' as const } : {}),
    available: true, status: 'available',
  });
}

export async function isolatedBinaries(root: string) {
  const dir = join(root, 'bin');
  await mkdir(dir);
  await symlink('/usr/bin/git', join(dir, 'git'));
  await writeFile(join(dir, 'agy'), `#!/bin/sh
case "$*" in
  "--version") echo '${SUPPORTED_VERSIONS.antigravity}' ;;
  "acp --help") echo 'Usage: agy acp [flags]' ;;
  *) exit 2 ;;
esac
`, { mode: 0o700 });
  await writeFile(join(dir, 'grok'), `#!/bin/sh
case "$*" in
  "--no-auto-update --version") echo '${UNIFIED_GROK_VERSION}' ;;
  "--no-auto-update agent stdio --help") echo 'Usage: grok agent stdio [OPTIONS]' ;;
  *) exit 2 ;;
esac
`, { mode: 0o700 });
  await writeFile(join(dir, 'codex'), `#!/bin/sh
case "$*" in
  "--version") echo 'codex-cli ${SUPPORTED_VERSIONS.codex}' ;;
  "app-server --help") printf '%s\\n' 'Usage: codex app-server [OPTIONS] [COMMAND]' '  --stdio' ;;
  *) exit 2 ;;
esac
`, { mode: 0o700 });
  return dir;
}
