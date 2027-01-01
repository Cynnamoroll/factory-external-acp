import { realpath } from 'node:fs/promises';
import { basename, isAbsolute, resolve } from 'node:path';
import { TurnEvents } from '../acp/events.js';
import { detectInstallation, inspectProviders, matchesRelease, type InstallationProbe } from '../discovery/index.js';
import { AntigravityAdapter, type AntigravityAdapterOptions } from './antigravity.js';
import { ClaudeAdapter, type ClaudeAdapterOptions } from './claude.js';
import { GrokAdapter, type GrokAdapterOptions } from './grok.js';
import { grokPath } from './grok-path.js';
import {
  isValidAgentLabel,
  type HarnessAdapter,
  type HarnessAvailability,
  type HarnessEvent,
  type HarnessRunOptions,
  type HarnessRunResult,
  type PlannedProviderInfo,
} from './types.js';

export { ClaudeAdapter, type ClaudeAdapterOptions } from './claude.js';
export { GrokAdapter, type GrokAdapterOptions, parseGrokModelsOutput } from './grok.js';
export { SUPPORTED_VERSIONS } from './versions.js';

export const PLANNED_PROVIDERS: readonly PlannedProviderInfo[] = [];

const approved = new Map<string, HarnessAdapter>([
  ['antigravity', new AntigravityAdapter()],
  ['grok', new GrokAdapter()],
  ['claude', new ClaudeAdapter()],
]);

export class InvalidAgentLabelError extends Error {
  public readonly provider: string;
  public readonly agentLabel: unknown;

  constructor(provider: string, agentLabel: unknown) {
    super(
      `Harness provider '${provider}' must define a valid bracketed agentLabel such as '[Antigravity]'; received ${JSON.stringify(agentLabel)}.`,
    );
    this.name = 'InvalidAgentLabelError';
    this.provider = provider;
    this.agentLabel = agentLabel;
  }
}

export class PlannedProviderError extends Error {
  public readonly provider: string;
  public readonly plannedInfo: PlannedProviderInfo;

  constructor(plannedInfo: PlannedProviderInfo) {
    super('Requested ACP harness is unavailable.');
    this.name = 'PlannedProviderError';
    this.provider = plannedInfo.id;
    this.plannedInfo = plannedInfo;
  }
}

export class UnknownProviderError extends Error {
  public readonly provider: string;

  constructor(provider: string, _registered?: string[], _planned?: string[]) {
    super('Requested ACP harness is unavailable.');
    this.name = 'UnknownProviderError';
    this.provider = provider;
  }
}

function assertAcpAdapter(adapter: HarnessAdapter): void {
  if (!isValidAgentLabel(adapter.agentLabel)) {
    throw new InvalidAgentLabelError(adapter.id, adapter.agentLabel);
  }
  if (adapter.protocol !== 'acp') {
    throw new Error(`Harness '${adapter.id}' requires the ACP protocol.`);
  }
  const expected = approved.get(adapter.id);
  if (!expected) {
    throw new Error(`Harness '${adapter.id}' has no approved ACP integration.`);
  }
  if (adapter.agentLabel !== expected.agentLabel) {
    throw new Error(`${expected.displayName} requires the exact agentLabel '${expected.agentLabel}'.`);
  }
  const launch = adapter.launch;
  if (
    launch?.command !== expected.launch.command ||
    typeof adapter.binary !== 'string' ||
    (adapter.binary !== launch.command &&
      (!isAbsolute(adapter.binary) || basename(adapter.binary) !== launch.command)) ||
    !Array.isArray(launch.args) ||
    launch.args.length !== expected.launch.args.length ||
    expected.launch.args.some((arg, index) => launch.args[index] !== arg)
  ) {
    const command = [expected.launch.command, ...expected.launch.args].join(' ');
    throw new Error(`${expected.displayName} requires the official ACP launch '${command}'.`);
  }
}

export class HarnessRegistry {
  private readonly adapters = new Map<string, HarnessAdapter>();
  private readonly planned = new Map<string, PlannedProviderInfo>();

  constructor(
    initialAdapters: readonly HarnessAdapter[] = [],
    plannedProviders: readonly PlannedProviderInfo[] = PLANNED_PROVIDERS,
  ) {
    for (const info of plannedProviders) {
      if (!isValidAgentLabel(info.agentLabel)) {
        throw new InvalidAgentLabelError(info.id, info.agentLabel);
      }
      this.planned.set(info.id.toLowerCase(), info);
    }
    for (const adapter of initialAdapters) {
      this.register(adapter);
    }
  }

  public register(adapter: HarnessAdapter): void {
    assertAcpAdapter(adapter);
    const key = adapter.id.toLowerCase();
    this.adapters.set(key, adapter);
    this.planned.delete(key);
  }

  public has(id: string): boolean {
    return this.adapters.has(id.toLowerCase());
  }

  public get(id: string): HarnessAdapter {
    const key = id.toLowerCase();
    const adapter = this.adapters.get(key);
    if (adapter) {
      if (adapter.id !== key) throw new Error('ACP provider changed after registration.');
      assertAcpAdapter(adapter);
      return adapter;
    }
    const plannedInfo = this.planned.get(key);
    if (plannedInfo) {
      throw new PlannedProviderError(plannedInfo);
    }
    throw new UnknownProviderError(id);
  }

  public async run(
    provider: string,
    options: HarnessRunOptions,
    onEvent?: (event: HarnessEvent) => void,
  ): Promise<HarnessRunResult> {
    const start = Date.now();
    const adapter = this.get(provider);
    const { signal } = options;
    const lexicalCwd = resolve(options.cwd);
    const cwd = await realpath(lexicalCwd).catch(() => lexicalCwd);
    const incoming = options.extraEnv?.PATH ?? process.env.PATH ?? '';
    const path = adapter.binary === 'grok' ? grokPath(incoming, cwd) : incoming;
    const fail = () => {
      const events = new TurnEvents(adapter.id, onEvent);
      events.result.status = signal?.aborted ? 'cancelled' : 'error';
      events.result.error = signal?.aborted ? 'Turn stopped.' : 'Could not verify the requested ACP launch.';
      return events.finish(start);
    };
    if (signal?.aborted) return fail();
    const binary = adapter.binary;
    if (!isAbsolute(binary) && !(await detectInstallation(binary, cwd, incoming)).installed) {
      return fail();
    }
    // Discovery may predate task creation or use a different PATH from the guarded turn.
    const info = await adapter.checkAvailability({ path, cwd, signal });
    if (signal?.aborted || !info.available || info.status !== 'available' || info.protocol !== 'acp' ||
        !matchesRelease(adapter.id, info) || info.provider !== adapter.id || info.binary !== binary ||
        !info.resolvedPath || !isAbsolute(info.resolvedPath)) return fail();
    const { runAcpTurn } = await import('../acp/index.js');
    if (this.get(provider) !== adapter || adapter.binary !== binary) return fail();
    const worker: HarnessAdapter = Object.create(adapter, { binary: { value: info.resolvedPath } });
    assertAcpAdapter(worker);
    return runAcpTurn(worker, { ...options, cwd, extraEnv: { ...options.extraEnv, PATH: path } }, onEvent);
  }

  public listAdapters(): HarnessAdapter[] {
    return Array.from(this.adapters.values());
  }

  public listPlanned(): PlannedProviderInfo[] {
    return Array.from(this.planned.values());
  }

  public listAllProviders(probe?: InstallationProbe): Promise<HarnessAvailability[]> {
    return inspectProviders(this, probe);
  }
}

/**
 * The experimental Claude adapter is off unless FBE_EXPERIMENTAL_CLAUDE=1 or its options are passed.
 * The third position belonged to a removed provider. It stays reserved so existing callers keep
 * passing Claude options fourth, and anything passed there is ignored.
 */
export function createDefaultRegistry(
  antigravityOptions?: AntigravityAdapterOptions,
  grokOptions?: GrokAdapterOptions,
  _retired?: undefined,
  claudeOptions?: ClaudeAdapterOptions,
): HarnessRegistry {
  return new HarnessRegistry([
    new AntigravityAdapter(antigravityOptions),
    new GrokAdapter(grokOptions),
    ...(claudeOptions || process.env.FBE_EXPERIMENTAL_CLAUDE === '1' ? [new ClaudeAdapter(claudeOptions)] : []),
  ]);
}
