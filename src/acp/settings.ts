import { basename, isAbsolute, resolve } from 'node:path';
import type { ClientContext, SessionConfigOption } from '@agentclientprotocol/sdk/unstable';
import { AntigravityAdapter } from '../adapters/antigravity.js';
import { ClaudeAdapter } from '../adapters/claude.js';
import { CodexAdapter } from '../adapters/codex.js';
import { GrokAdapter } from '../adapters/grok.js';
import type { HarnessAdapter, HarnessRunOptions } from '../adapters/types.js';
import { isSafeEffort, isSafeModelId, normalizeModelSelection } from '../adapters/types.js';

export class TurnError extends Error {}

const agyModes = new Set(['default', 'accept-edits', 'plan']);
const launches = new Map<string, HarnessAdapter>([
  ['antigravity', new AntigravityAdapter()],
  ['claude', new ClaudeAdapter()],
  ['codex', new CodexAdapter()],
  ['grok', new GrokAdapter()],
]);

export function launchArgs(adapter: HarnessAdapter, options: HarnessRunOptions): string[] {
  const expected = launches.get(adapter.id);
  const approved = expected?.launch;
  if (!approved || adapter.agentLabel !== expected.agentLabel || adapter.protocol !== 'acp' ||
      adapter.launch?.command !== approved.command || !Array.isArray(adapter.launch.args) ||
      adapter.launch.args.length !== approved.args.length ||
      approved.args.some((arg, i) => arg !== adapter.launch.args[i]) ||
      (adapter.binary !== approved.command &&
        !(isAbsolute(adapter.binary) && basename(adapter.binary) === approved.command))) {
    throw new TurnError('Requires an approved provider and exact ACP launch.');
  }
  if (options.allowShell !== undefined || options.dangerouslySkipPermissions) {
    throw new TurnError('ACP does not support shell permission overrides or bypasses.');
  }
  if (options.jsonSchema !== undefined) throw new TurnError('ACP does not support jsonSchema.');
  if (options.model !== undefined && !isSafeModelId(options.model)) throw new TurnError('Invalid model ID.');
  if (options.effort !== undefined && !isSafeEffort(options.effort)) throw new TurnError('Invalid effort.');
  if (options.conversationId !== undefined && !options.conversationId.trim()) {
    throw new TurnError('Cannot resume an empty ACP session ID. Start a new conversation explicitly.');
  }
  const args = [...approved.args];
  if (adapter.id === 'codex') {
    if (options.mode !== undefined || options.sandbox !== undefined || options.addDirs?.length) {
      throw new TurnError('Codex requires its fixed workspace sandbox. Mode, sandbox and directory overrides are unsupported.');
    }
    if (options.effort !== undefined && !options.model) throw new TurnError('Codex effort requires an explicit model.');
    return args;
  }
  if (adapter.id === 'claude') {
    if (options.mode !== undefined || options.sandbox !== undefined || options.addDirs?.length) {
      throw new TurnError('Claude Code requires its fixed acceptEdits ACP-reviewed policy. Mode, sandbox and directory overrides are unsupported.');
    }
    if (options.effort !== undefined && !options.model) throw new TurnError('Claude effort requires an explicit model.');
    if (options.effort !== undefined && !/^(?:low|medium|high|xhigh|max)$/.test(options.effort)) {
      throw new TurnError('Unsupported Claude effort level.');
    }
    if (options.conversationId !== undefined &&
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(options.conversationId)) {
      throw new TurnError('Invalid Claude Code session ID.');
    }
    return args;
  }
  if (adapter.id === 'grok') {
    if (options.mode !== undefined) throw new TurnError('Grok ACP does not support mode selection.');
    if (options.sandbox !== undefined) throw new TurnError('Grok ACP sandbox options are not supported.');
    if (options.addDirs?.length) throw new TurnError('Grok ACP does not support additional directories.');
    return args;
  }
  if (options.mode !== undefined && !agyModes.has(options.mode)) {
    throw new TurnError('Unsupported ACP mode. Use Droid for read-only or always-ask work.');
  }
  if (options.sandbox) args.push('--sandbox');
  for (const dir of options.addDirs ?? []) {
    if (!dir.trim()) throw new TurnError('An additional directory cannot be empty.');
    args.push('--add-dir', resolve(options.cwd, dir));
  }
  return args;
}

function select(config: SessionConfigOption[], category: string) {
  const matches = config.filter(x => (x.category ?? x.id) === category);
  const item = matches[0];
  return matches.length === 1 && item?.type === 'select' && item.id.trim() &&
    !config.some(x => x !== item && x.id === item.id) ? item : undefined;
}

function values(config: SessionConfigOption[], id: string): string[] {
  const items = select(config, id)?.options ?? [];
  return items.flatMap(x => 'options' in x ? x.options : [x]).map(x => x.value);
}

type EffectiveSettings = Pick<HarnessRunOptions, 'model' | 'effort' | 'mode'>;

function current(config: SessionConfigOption[], id: string) {
  const value = select(config, id)?.currentValue;
  if (value && value.trim() === value && values(config, id).filter(x => x === value).length === 1) return value;
}

export function matchesSettings(config: SessionConfigOption[], expected: EffectiveSettings) {
  return (expected.model === undefined || current(config, 'model') === expected.model) &&
    (expected.effort === undefined || current(config, 'thought_level') === expected.effort) &&
    (expected.mode === undefined || current(config, 'mode') === expected.mode);
}

export async function configure(
  provider: string,
  agent: ClientContext,
  sessionId: string,
  config: SessionConfigOption[],
  options: HarnessRunOptions,
  signal: AbortSignal,
): Promise<Pick<EffectiveSettings, 'model' | 'effort'>> {
  const { model, effort } = normalizeModelSelection(provider, options.model, options.effort);
  const requested = { model, thought_level: effort, mode: options.mode };
  for (const [id, value] of Object.entries(requested)) {
    if (value === undefined) continue;
    const setting = select(config, id);
    if (!setting || !value || values(config, id).filter(x => x === value).length !== 1) {
      throw new TurnError(`Requested ${id} is not available in this ACP session.`);
    }
    if (setting.currentValue !== value) {
      signal.throwIfAborted();
      const reply = await agent.request('session/set_config_option', { sessionId, configId: setting.id, value });
      if (!Array.isArray(reply?.configOptions)) {
        throw new TurnError(`The ACP server did not apply the requested ${id}.`);
      }
      config = reply.configOptions;
      if (current(config, id) !== value) throw new TurnError(`The ACP server did not apply the requested ${id}.`);
    }
  }
  for (const [id, value] of Object.entries(requested)) {
    if (value !== undefined && current(config, id) !== value) {
      throw new TurnError(`The ACP server did not apply the requested ${id}.`);
    }
  }
  const mode = select(config, 'mode')?.currentValue;
  if (mode && (provider !== 'antigravity' || !agyModes.has(mode))) throw new TurnError('Unsupported ACP permission mode.');
  const confirmedModel = current(config, 'model');
  const confirmedEffort = current(config, 'thought_level');
  return {
    ...(isSafeModelId(confirmedModel) && { model: confirmedModel }),
    ...(isSafeEffort(confirmedEffort) && { effort: confirmedEffort }),
  };
}
