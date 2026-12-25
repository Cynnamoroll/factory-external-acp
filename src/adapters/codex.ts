import type { HarnessAdapter, HarnessAvailability, HarnessModelInfo, HarnessProbeOptions } from './types.js';
import { checkCliAvailability, modelLauncher } from './versions.js';

export interface CodexAdapterOptions {
  binaryPath?: string;
  defaultTimeoutSeconds?: number;
  killGraceMs?: number;
}

export class CodexAdapter implements HarnessAdapter {
  readonly id = 'codex';
  readonly displayName = 'Codex';
  readonly agentLabel = '[Codex]';
  // ACP terminates at the project bridge. Only the final hop uses App Server JSON-RPC.
  readonly protocol = 'acp' as const;
  readonly launch = { command: 'codex', args: ['app-server', '--stdio'] } as const;
  readonly binary: string;
  readonly defaultTimeoutSeconds: number;
  readonly killGraceMs: number;

  constructor(options: CodexAdapterOptions = {}) {
    this.binary = options.binaryPath ?? this.launch.command;
    this.defaultTimeoutSeconds = options.defaultTimeoutSeconds ?? 600;
    this.killGraceMs = options.killGraceMs ?? 1500;
  }

  checkAvailability(options?: HarnessProbeOptions) {
    return checkCliAvailability(this, options);
  }

  async listModels(availability?: HarnessAvailability, signal?: AbortSignal): Promise<HarnessModelInfo[]> {
    const { binary, path } = await modelLauncher(this, availability, signal);
    const { listCodexModels } = await import('../codex/index.js');
    return listCodexModels(binary, path, signal);
  }
}
