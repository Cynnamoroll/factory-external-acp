import { execFile } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { grokPath } from './grok-path.js';
import type { HarnessAdapter, HarnessAvailability, HarnessProbeOptions } from './types.js';

export const SUPPORTED_VERSIONS = Object.freeze({
  antigravity: '1.5.29',
  grok: '2.0.15',
  codex: '0.177.3',
} as const);

type Provider = keyof typeof SUPPORTED_VERSIONS;
const exec = promisify(execFile);

// Hand off the exact probe route once, without serializing PATH or accepting
// a caller-supplied resolvedPath as proof that this adapter verified it.
const verifiedRoutes = new WeakMap<HarnessAvailability, { adapter: HarnessAdapter; binary: string; path: string }>();

export async function modelLauncher(adapter: HarnessAdapter, availability?: HarnessAvailability) {
  const info = availability ?? await adapter.checkAvailability();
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

function expectedVersion(provider: Provider, output: string): boolean {
  const version = SUPPORTED_VERSIONS[provider];
  switch (provider) {
    case 'antigravity': return output === version;
    case 'codex': return output === `codex-cli ${version}`;
    case 'grok': {
      // The public compatibility version in the banner is not the unified release.
      const unified = /^grok (\d+\.\d+\.\d+) \([a-f0-9]{12}, public \d+\.\d+\.\d+\) \[unified\]$/.exec(output);
      return unified?.[1] === version;
    }
  }
}

function supportsLaunch(provider: Provider, help: string, stderr: string): boolean {
  switch (provider) {
    case 'antigravity': {
      if (help) return /^\s*Usage:\s+agy acp(?:\s|$)/m.test(help);
      // Standalone agy 1.5.29 writes successful ACP help entirely to stderr.
      const usage = stderr.split(/\r?\n/).filter(line => /^\s*usage\s*:/i.test(line));
      return usage.length === 1 && usage[0] === 'Usage: agy acp [flags]';
    }
    case 'grok': return /^\s*Usage:\s+grok agent stdio(?:\s|$)/m.test(help);
    case 'codex': return /^Usage:\s+codex app-server(?:\s|$)/m.test(help) && /^\s*--stdio(?:\s|$)/m.test(help);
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
  const probe = { cwd: '/', env, signal: options.signal, timeout: 3_000, killSignal: 'SIGKILL', maxBuffer: 128 * 1024 } as const;
  try {
    const versionArgs = id === 'grok' ? ['--no-auto-update', '--version'] : ['--version'];
    const info = await exec(resolvedPath, versionArgs, probe);
    if (expectedVersion(id, info.stdout.trim())) {
      const helpArgs = id === 'codex' ? ['app-server', '--help'] : [...launch.args, '--help'];
      const help = await exec(resolvedPath, helpArgs, probe);
      if (supportsLaunch(id, help.stdout, help.stderr)) {
        const available: HarnessAvailability = {
          ...base, available: true, status: 'available', version: SUPPORTED_VERSIONS[id],
          ...(id === 'codex' ? { acpBridge: 'local-app-server' as const } : {}),
        };
        verifiedRoutes.set(available, { adapter, binary: resolvedPath, path });
        return available;
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return missing;
  }
  return { ...base, available: false, status: 'error', reason: `Could not verify ${displayName} version and protocol support.` };
}
