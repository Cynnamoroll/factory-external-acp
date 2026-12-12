import { basename, isAbsolute, resolve } from 'node:path';
import type { ClientContext, SessionConfigOption } from '@agentclientprotocol/sdk/unstable';
import { AntigravityAdapter } from '../adapters/antigravity.js';
import { CodexAdapter } from '../adapters/codex.js';
import { GrokAdapter } from '../adapters/grok.js';
import type { HarnessAdapter, HarnessRunOptions } from '../adapters/types.js';

export class TurnError extends Error {}

const agyModes = new Set(['default', 'accept-edits', 'plan']);
const launches = new Map<string, HarnessAdapter>([
  ['antigravity', new AntigravityAdapter()],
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
  if (options.conversationId !== undefined && !options.conversationId.trim()) {
    throw new TurnError('Cannot resume an empty ACP session ID. Start a new conversation explicitly.');
  }
  const args = [...approved.args];
  if (adapter.id === 'codex') {
    if (options.mode !== undefined || options.sandbox !== undefined || options.addDirs?.length) {
      throw new TurnError('Codex requires its fixed workspace sandbox. Mode, sandbox and directory overrides are unsupported.');
    }
    if (options.model !== undefined || options.effort !== undefined) {
      throw new TurnError('Codex model and effort overrides are not supported by this bridge.');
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
  return matches.length === 1 && item?.type === 'select' ? item : undefined;
}

function values(config: SessionConfigOption[], id: string): string[] {
  const items = select(config, id)?.options ?? [];
  return items.flatMap(x => 'options' in x ? x.options : [x]).map(x => x.value);
}

export async function configure(
  provider: string,
  agent: ClientContext,
  sessionId: string,
  config: SessionConfigOption[],
  options: HarnessRunOptions,
  signal: AbortSignal,
): Promise<string | undefined> {
  let { model, effort } = options;
  // `agy models` also lists compound IDs like gemini-4-neon-high, whereas
  // ACP exposes independent model and thought_level selections.
  const models = values(config, 'model');
  if (provider === 'antigravity' && model && !models.includes(model)) {
    const parts = /^(.+)-(low|medium|high|extra|xhigh|max)$/.exec(model);
    if (parts && models.includes(parts[1]!)) {
      if (effort !== undefined && effort !== parts[2]) throw new TurnError('Model and effort disagree.');
      model = parts[1];
      effort = parts[2];
    }
  }
  const requested = { model, thought_level: effort, mode: options.mode };
  for (const [id, value] of Object.entries(requested)) {
    if (value === undefined) continue;
    const setting = select(config, id);
    if (!setting || !value || !values(config, id).includes(value)) {
      throw new TurnError(`Requested ${id} is not available in this ACP session.`);
    }
    if (setting.currentValue !== value) {
      signal.throwIfAborted();
      const reply = await agent.request('session/set_config_option', { sessionId, configId: setting.id, value });
      config = reply.configOptions;
    }
  }
  for (const [id, value] of Object.entries(requested)) {
    if (value !== undefined && select(config, id)?.currentValue !== value) {
      throw new TurnError(`The ACP server did not apply the requested ${id}.`);
    }
  }
  const mode = select(config, 'mode')?.currentValue;
  if (mode && (provider !== 'antigravity' || !agyModes.has(mode))) throw new TurnError('Unsupported ACP permission mode.');
  return select(config, 'model')?.currentValue;
}
