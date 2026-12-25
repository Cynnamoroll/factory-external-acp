import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { HarnessAdapter, HarnessAvailability, HarnessModelInfo, HarnessProbeOptions } from './types.js';
import { checkCliAvailability, modelLauncher } from './versions.js';

const discover = promisify(execFile);

export interface AntigravityAdapterOptions {
  binaryPath?: string;
  defaultTimeoutSeconds?: number;
  killGraceMs?: number;
}

const ANSI_ESCAPE = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\))/g;

export function parseAgyModelsOutput(output: string): HarnessModelInfo[] {
  const models: HarnessModelInfo[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const raw = rawLine.replace(ANSI_ESCAPE, '').trim();
    if (/^(fetching|loading)\b/i.test(raw)) continue;
    const match = /^(\S+)\t(.+)$/.exec(raw);
    if (match) {
      const id = match[1]!;
      models.push({ id, displayName: match[2]!.trim() || id, provider: 'antigravity', raw });
    }
  }
  return models;
}

export class AntigravityAdapter implements HarnessAdapter {
  readonly id = 'antigravity';
  readonly displayName = 'Antigravity';
  readonly agentLabel = '[Antigravity]';
  readonly protocol = 'acp' as const;
  readonly launch = { command: 'agy', args: ['acp'] } as const;
  readonly binary: string;
  readonly defaultTimeoutSeconds: number;
  readonly killGraceMs: number;

  constructor(options: AntigravityAdapterOptions = {}) {
    this.binary = options.binaryPath ?? this.launch.command;
    this.defaultTimeoutSeconds = options.defaultTimeoutSeconds ?? 600;
    this.killGraceMs = options.killGraceMs ?? 1500;
  }

  checkAvailability(options?: HarnessProbeOptions) {
    return checkCliAvailability(this, options);
  }

  async listModels(availability?: HarnessAvailability, signal?: AbortSignal): Promise<HarnessModelInfo[]> {
    const { binary, path } = await modelLauncher(this, availability, signal);
    try {
      const { stdout } = await discover(binary, ['models'], {
        cwd: '/', env: { ...process.env, PATH: path, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' },
        signal, timeout: 30_000, killSignal: 'SIGKILL',
      });
      return parseAgyModelsOutput(stdout);
    } catch (err) {
      const { stderr, stdout } = err as { stderr?: string; stdout?: string };
      if (/authentication|not authenticated|log in|sign in/i.test(`${stderr} ${stdout}`)) {
        throw new Error('Antigravity CLI requires an authorized local account.');
      }
      throw new Error('Unable to list models with `agy models`.');
    }
  }
}
