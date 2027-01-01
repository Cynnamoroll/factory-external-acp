import { execFile } from 'node:child_process';
import { accessSync, constants, existsSync, realpathSync, statSync } from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { grokPath } from '../adapters/grok-path.js';
import type { HarnessRegistry } from '../adapters/registry.js';
import type { HarnessAdapter, HarnessAvailability } from '../adapters/types.js';
import { isCliVersion, SUPPORTED_VERSIONS } from '../adapters/versions.js';

export interface Installation {
  installed: boolean | null;
  source: 'omarchy' | 'path';
}

export const DEFAULT_PROVIDER = 'antigravity';
export const NONE_AVAILABLE = 'No supported ACP harnesses are available.';
const SEARCH_INCOMPLETE = 'The check for available ACP harnesses did not finish in time.';
export class UnavailableProvider extends Error {}

const DISCOVERY_TIMEOUT_MS = 15_000;

export type InstallationProbe = (binary: string, cwd: string) => Promise<Installation>;
type OmarchyCheck = (binary: string, directory?: string) => Promise<boolean | null>;

const packageBin = '/usr/share/omarchy/bin';
const launcher = '/omarchy/agent-accounts/bin/';

function trustedPackageTool(name: string) {
  const file = join(packageBin, name);
  try {
    const stat = statSync(file);
    // Packaged routes can be symlinks to the matching system binary.
    const target = realpathSync(file);
    return stat.isFile() && stat.uid === 0 && !(stat.mode & 0o022) &&
      (target === file || target === join('/usr/bin', name));
  } catch {
    return false;
  }
}

const checkOmarchy: OmarchyCheck = async (binary, directory) => {
  if (process.platform !== 'linux' || !trustedPackageTool('omarchy') ||
      !trustedPackageTool('omarchy-default-agent') || !trustedPackageTool('omarchy-install-ai-cli')) return null;
  return new Promise((done) => {
    // Never resolve the router or its helpers through a workspace or inherit shell startup settings.
    const path = [packageBin, '/usr/bin', ...(directory ? [directory] : [])].join(':');
    execFile(join(packageBin, 'omarchy'), ['default', 'agent', '--installed', binary], {
      cwd: '/', env: { PATH: path }, timeout: 1_200, killSignal: 'SIGKILL', maxBuffer: 8192,
    }, (error, stdout, stderr) => {
      if (stdout.trim() || stderr.trim()) return done(null);
      done(!error ? true : error.code === 1 && !error.killed ? false : null);
    });
  });
};

function insideRepo(directory: string): boolean {
  for (let dir = directory; dirname(dir) !== dir; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return true;
  }
  return false;
}

function canonicalOrResolved(directory: string): string {
  const resolved = resolve(directory);
  try {
    return realpathSync(resolved);
  } catch {
    return resolved;
  }
}

function locate(binary: string, cwd: string, path: string): string | null | undefined {
  const lexicalCwd = resolve(cwd);
  let realCwd: string | undefined;
  const getRealCwd = () => (realCwd ??= canonicalOrResolved(lexicalCwd));
  const directories = isAbsolute(binary) ? [dirname(binary)] : path.split(delimiter);
  for (const entry of directories) {
    const file = resolve(cwd, entry, basename(binary));
    if (!isAbsolute(entry) && existsSync(resolve(entry, basename(binary)))) return null;
    try {
      accessSync(file, constants.X_OK);
      if (!statSync(file).isFile()) continue;
      const target = realpathSync(file);
      const fileDir = dirname(file);
      const realFileDir = canonicalOrResolved(fileDir);
      const targetDir = dirname(target);
      const canonicalCwd = getRealCwd();
      // A shadowing executable cannot simply be skipped: the CLI would still run it.
      if (!isAbsolute(entry)) return null;
      for (const dir of new Set([fileDir, realFileDir, targetDir])) {
        if (dir === lexicalCwd || dir === canonicalCwd || insideRepo(dir)) return null;
      }
      if (file.includes(launcher) || target.includes(launcher)) continue;
      return file;
    } catch {
      // Missing, dangling or not executable.
    }
  }
}

export async function detectInstallation(
  binary: string,
  cwd = process.cwd(),
  path = process.env.PATH ?? '',
  check: OmarchyCheck = checkOmarchy,
): Promise<Installation> {
  const name = basename(binary);
  if (name !== 'agy' && name !== 'grok' && name !== 'claude') return { installed: null, source: 'path' };
  let file = locate(binary, cwd, path);
  // Reordering a user installation must not conceal an existing shadow or promote a new one.
  if (binary === 'grok' && file !== null) {
    const scoped = grokPath(path, cwd);
    // Version probes run from the plugin, but turns may target a different workspace.
    if (cwd !== process.cwd() && scoped !== grokPath(path)) return { installed: null, source: 'path' };
    if (scoped !== path) file = locate(binary, cwd, scoped);
  }
  if (file === null) return { installed: null, source: 'path' };
  if (!isAbsolute(binary)) {
    const installed = await check(name, file && dirname(file)).catch(() => null);
    if (installed === false || (installed && file)) return { installed, source: 'omarchy' };
  }
  return { installed: Boolean(file), source: 'path' };
}

export function matchesRelease(provider: string, info: Pick<HarnessAvailability, 'version' | 'acpBridge'>): boolean {
  if (!Object.hasOwn(SUPPORTED_VERSIONS, provider)) return false;
  // Retain the exported name for callers; eligibility is no longer release-pinned.
  const expectedBridge = provider === 'claude' ? 'local-agent-sdk' : undefined;
  return isCliVersion(info.version) && info.acpBridge === expectedBridge;
}

async function inspectProvider(
  adapter: HarnessAdapter,
  probe: InstallationProbe = detectInstallation,
  cwd = process.cwd(),
  signal?: AbortSignal,
) {
  try {
    const installation = await probe(adapter.binary, cwd);
    if (!installation.installed || signal?.aborted) return;
    const info = await adapter.checkAvailability({ cwd, signal });
    if (!info.available || info.status !== 'available' || info.protocol !== 'acp') return;
    if (info.provider !== adapter.id || info.binary !== adapter.binary || !matchesRelease(adapter.id, info)) return;
    return { adapter, info, installation };
  } catch {
    // One failed capability check must not hide other verified providers.
    return;
  }
}

export async function inspectProviders(
  registry: HarnessRegistry, probe?: InstallationProbe, cwd = process.cwd(), exclude?: string, signal?: AbortSignal,
) {
  const adapters = registry.listAdapters().filter(a => a.id !== exclude);
  const results = await Promise.all(adapters.map(({ id }) => inspectProvider(registry.get(id), probe, cwd, signal)));
  return results.filter(result => result !== undefined).map(({ adapter, info, installation }) => ({
    ...info, installation, provider: adapter.id, displayName: adapter.displayName,
    agentLabel: adapter.agentLabel, protocol: adapter.protocol, launch: adapter.launch,
  }));
}

async function resolveProvider(
  registry: HarnessRegistry, provider = DEFAULT_PROVIDER, probe?: InstallationProbe, cwd = process.cwd(),
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  // One deadline covers the requested provider and the search for alternatives.
  const deadline = AbortSignal.timeout(DISCOVERY_TIMEOUT_MS);
  const limit = signal ? AbortSignal.any([deadline, signal]) : deadline;
  const adapter = registry.has(provider) ? registry.get(provider) : undefined;
  const verified = adapter && await inspectProvider(adapter, probe, cwd, limit);
  signal?.throwIfAborted();
  if (verified) return verified;
  const available = await inspectProviders(registry, probe, cwd, adapter?.id, limit);
  signal?.throwIfAborted();
  const names = available.map(info => info.agentLabel);
  if (names.length) throw new UnavailableProvider(`Available ACP harnesses: ${names.join(', ')}.`);
  // Running out of time does not prove that no alternative is available.
  throw new UnavailableProvider(deadline.aborted ? SEARCH_INCOMPLETE : NONE_AVAILABLE);
}

export async function selectProvider(
  registry: HarnessRegistry, provider?: string, probe?: InstallationProbe, cwd?: string, signal?: AbortSignal,
) {
  return (await resolveProvider(registry, provider, probe, cwd, signal)).adapter;
}

export async function listProviderModels(
  registry: HarnessRegistry, provider?: string, probe?: InstallationProbe, signal?: AbortSignal,
) {
  const { adapter, info } = await resolveProvider(registry, provider, probe, undefined, signal);
  return { adapter, models: await adapter.listModels(info, signal) };
}
