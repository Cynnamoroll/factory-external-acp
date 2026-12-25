import type { HarnessAdapter, HarnessAvailability, HarnessModelInfo, HarnessProbeOptions } from './types.js';
import { checkCliAvailability, modelLauncher } from './versions.js';
import { vettedEnv } from './worker-env.js';

export interface ClaudeAdapterOptions {
  binaryPath?: string;
  defaultTimeoutSeconds?: number;
  killGraceMs?: number;
}

export class ClaudeAdapter implements HarnessAdapter {
  readonly id = 'claude';
  readonly displayName = 'Claude Code';
  readonly agentLabel = '[Claude]';
  readonly protocol = 'acp' as const;
  readonly launch = { command: 'claude', args: [] } as const;
  readonly binary: string;
  readonly defaultTimeoutSeconds: number;
  readonly killGraceMs: number;

  constructor(options: ClaudeAdapterOptions = {}) {
    this.binary = options.binaryPath ?? this.launch.command;
    this.defaultTimeoutSeconds = options.defaultTimeoutSeconds ?? 600;
    this.killGraceMs = options.killGraceMs ?? 1500;
  }

  checkAvailability(options?: HarnessProbeOptions) {
    return checkCliAvailability(this, options);
  }

  async listModels(availability?: HarnessAvailability, signal?: AbortSignal): Promise<HarnessModelInfo[]> {
    const { binary, path } = await modelLauncher(this, availability, signal);
    const { listClaudeModels } = await import('../claude/index.js');
    return listClaudeModels(binary, vettedEnv(this.id, '/', { PATH: path }), signal);
  }
}
