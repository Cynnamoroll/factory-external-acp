import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { HarnessAdapter, HarnessAvailability, HarnessModelInfo, HarnessProbeOptions } from './types.js';
import { checkCliAvailability, modelLauncher } from './versions.js';

const exec = promisify(execFile);

export interface GrokAdapterOptions {
  binaryPath?: string;
  defaultTimeoutSeconds?: number;
  killGraceMs?: number;
}

const ANSI_ESCAPE = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\))/g;

export function parseGrokModelsOutput(output: string): HarnessModelInfo[] {
  const models: HarnessModelInfo[] = [];
  const lines = output.replace(ANSI_ESCAPE, '').split(/\r?\n/);
  const heading = lines.findIndex(line => line.trim() === 'Available models:');
  if (heading < 0) return models;
  for (const line of lines.slice(heading + 1)) {
    const id = /^\s*[*-]\s+(grok-[\w.-]+)(?:\s|$)/.exec(line)?.[1];
    if (id) models.push({ id, displayName: id, provider: 'grok' });
  }
  return models;
}

export class GrokAdapter implements HarnessAdapter {
  readonly id = 'grok';
  readonly displayName = 'Grok Build CLI';
  readonly agentLabel = '[Grok]';
  readonly protocol = 'acp' as const;
  readonly launch = { command: 'grok', args: ['--no-auto-update', 'agent', 'stdio'] } as const;
  readonly binary: string;
  readonly defaultTimeoutSeconds: number;
  readonly killGraceMs: number;

  constructor(options: GrokAdapterOptions = {}) {
    this.binary = options.binaryPath ?? this.launch.command;
    this.defaultTimeoutSeconds = options.defaultTimeoutSeconds ?? 600;
    this.killGraceMs = options.killGraceMs ?? 1500;
  }

  checkAvailability(options?: HarnessProbeOptions) {
    return checkCliAvailability(this, options);
  }

  async listModels(availability?: HarnessAvailability, signal?: AbortSignal): Promise<HarnessModelInfo[]> {
    const { binary, path } = await modelLauncher(this, availability);
    try {
      const { HOME, USER, SHELL, LANG, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS } = process.env;
      const { stdout, stderr } = await exec(binary, ['--no-auto-update', 'models'], {
        cwd: '/', env: { HOME, PATH: path, USER, SHELL, LANG, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS },
        signal, timeout: 30_000, killSignal: 'SIGKILL', maxBuffer: 128 * 1024,
      });
      const models = parseGrokModelsOutput(`${stdout}\n${stderr}`);
      if (models.length) return models;
    } catch (error) {
      const { stdout, stderr } = error as { stdout?: string; stderr?: string };
      if (/authenticat|log ?in|sign ?in/i.test(`${stdout} ${stderr}`)) {
        throw new Error('Grok Build CLI requires an authorized local account.');
      }
    }
    throw new Error('Unable to list models with `grok --no-auto-update models`.');
  }
}
