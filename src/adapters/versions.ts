import { execFile } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { grokPath } from './grok-path.js';
import type { HarnessAdapter, HarnessAvailability, HarnessProbeOptions } from './types.js';

// Historical validation baselines, not an allowlist of client versions.
export const SUPPORTED_VERSIONS = Object.freeze({
  antigravity: '1.5.29',
  grok: '2.0.15',
  codex: '0.177.3',
  claude: '2.1.355',
} as const);

type Provider = keyof typeof SUPPORTED_VERSIONS;
const exec = promisify(execFile);

// Shared by the version and help probes. Large CLIs can take seconds to load from a cold page cache,
// and discovery starts them all at once. A timeout silently hides an installed provider.
const PROBE_TIMEOUT_MS = 10_000;

// Hand off the exact probe route once, without serializing PATH or accepting
// a caller-supplied resolvedPath as proof that this adapter verified it.
const verifiedRoutes = new WeakMap<HarnessAvailability, { adapter: HarnessAdapter; binary: string; path: string }>();

export async function modelLauncher(adapter: HarnessAdapter, availability?: HarnessAvailability, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const info = availability ?? await adapter.checkAvailability({ signal });
  signal?.throwIfAborted();
  const route = verifiedRoutes.get(info);
  if (!route || route.adapter !== adapter || !info.available || info.status !== 'available' ||
      info.resolvedPath !== route.binary || info.binary !== adapter.binary || info.provider !== adapter.id) {
    throw new Error('Unable to list models: CLI verification failed.');
  }
  verifiedRoutes.delete(info);
  return route;
}

// Capture the launcher itself, not its target or an executable behind an account wrapper.
function launcher(binary: string, path: string): string | undefined {
  if (isAbsolute(binary)) return binary;
  for (const dir of path.split(delimiter)) {
    if (!isAbsolute(dir)) continue;
    const file = join(dir, binary);
    try {
      accessSync(file, constants.X_OK);
      if (statSync(file).isFile()) return file;
    } catch {
      // Not an executable on this PATH.
    }
  }
}

export function isCliVersion(value: unknown): value is string {
  return typeof value === 'string' && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(value);
}

function detectedVersion(provider: Provider, output: string): string | undefined {
  let version: string | undefined;
  switch (provider) {
    case 'antigravity': version = output; break;
    case 'codex': version = /^codex-cli (\S+)$/.exec(output)?.[1]; break;
    case 'grok': {
      // The public compatibility version in the banner is not the unified release.
      version = /^grok (\S+) \([a-f0-9]+, public \d+\.\d+\.\d+\) \[unified\]$/.exec(output)?.[1];
      break;
    }
    case 'claude': {
      version = /^(\S+) \(Claude Code\)$/.exec(output)?.[1];
      break;
    }
  }
  return isCliVersion(version) ? version : undefined;
}

function supportsLaunch(provider: Provider, help: string, stderr: string): boolean {
  switch (provider) {
    case 'antigravity': {
      if (help) return /^\s*Usage:\s+agy acp(?:\s|$)/m.test(help);
      // Some agy releases write successful ACP help entirely to stderr.
      const usage = stderr.split(/\r?\n/).filter(line => /^\s*usage\s*:/i.test(line));
      return usage.length === 1 && /^\s*Usage:\s+agy acp(?:\s|$)/.test(usage[0]!);
    }
    case 'grok': return /^\s*Usage:\s+grok agent stdio(?:\s|$)/m.test(help);
    case 'codex': return /^Usage:\s+codex app-server(?:\s|$)/m.test(help) && /^\s*--stdio(?:\s|$)/m.test(help);
    case 'claude': return /^Usage:\s+claude(?:\s|$)/m.test(help) &&
      ['restricted', 'safe-mode', 'no-chrome', 'disable-slash-commands', 'permission-mode', 'resume',
        'session-id', 'model', 'effort', 'strict-mcp-config', 'tools', 'setting-sources', 'include-partial-messages']
        .every(flag => new RegExp(`^\\s*(?:-\\w,\\s*)?--${flag}(?:\\s|$)`, 'm').test(help));
  }
}

export async function checkCliAvailability(
  adapter: HarnessAdapter & { readonly id: Provider },
  options: HarnessProbeOptions = {},
): Promise<HarnessAvailability> {
  const { id, binary, displayName, agentLabel, protocol, launch } = adapter;
  const path = options.path ?? (binary === 'grok' ? grokPath(process.env.PATH, options.cwd) : process.env.PATH ?? '');
  const resolvedPath = launcher(binary, path);
  const base = { provider: id, binary, displayName, agentLabel, protocol, launch, resolvedPath };
  const missing = { ...base, available: false, status: 'missing_binary', reason: `${displayName} not found on PATH.` } as const;
  if (!resolvedPath) return missing;
  const { HOME, USER, SHELL, LANG } = process.env;
  const env: NodeJS.ProcessEnv = { PATH: path, HOME, USER, SHELL, LANG };
  if (id === 'antigravity') env.AGY_CLI_DISABLE_AUTO_UPDATE = 'true';
  if (id === 'claude') env.DISABLE_AUTOUPDATER = '1';
  const deadline = Date.now() + PROBE_TIMEOUT_MS;
  const probe = (args: string[]) => exec(resolvedPath, args, {
    cwd: '/', env, signal: options.signal, timeout: Math.max(1, deadline - Date.now()),
    killSignal: 'SIGKILL', maxBuffer: 128 * 1024,
  });
  let version: string | undefined;
  try {
    const versionArgs = id === 'grok' ? ['--no-auto-update', '--version'] : ['--version'];
    const info = await probe(versionArgs);
    version = detectedVersion(id, info.stdout.trim());
    if (version) {
      const helpArgs = id === 'codex' ? ['app-server', '--help'] : id === 'claude' ? ['--help'] : [...launch.args, '--help'];
      const help = await probe(helpArgs);
      if (supportsLaunch(id, help.stdout, help.stderr)) {
        const available: HarnessAvailability = {
          ...base, available: true, status: 'available', version,
          ...(id === 'codex' ? { acpBridge: 'local-app-server' as const } : {}),
          ...(id === 'claude' ? { acpBridge: 'local-agent-sdk' as const } : {}),
        };
        verifiedRoutes.set(available, { adapter, binary: resolvedPath, path });
        return available;
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return missing;
  }
  return { ...base, version, available: false, status: 'error', reason: `Could not verify ${displayName} CLI identity and protocol support.` };
}
