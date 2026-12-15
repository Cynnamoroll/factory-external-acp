import type { InitialSessionConfigOption, SessionConfigOption } from '@agentclientprotocol/sdk/unstable';
import { isSafeEffort, isSafeModelId, type HarnessModelInfo } from '../adapters/types.js';
import { type AppServer, fields, identifier } from './rpc.js';

interface CatalogEntry {
  info: HarnessModelInfo;
  slug?: string;
}

export interface CodexSelection {
  id: string;
  model: string;
  effort?: string;
  supportedEfforts?: string[];
}

function catalogEntry(item: Record<string, unknown>): CatalogEntry {
  const id = identifier(item.id);
  const info: HarnessModelInfo = { provider: 'codex', id, displayName: identifier(item.displayName ?? id) };
  if (typeof item.isDefault === 'boolean') info.isDefault = item.isDefault;
  if (Array.isArray(item.supportedReasoningEfforts)) {
    const levels = item.supportedReasoningEfforts.map(x => identifier(fields(x).reasoningEffort));
    info.supportedEfforts = [...new Set(levels.filter(isSafeEffort))];
    if (typeof item.defaultReasoningEffort === 'string' && info.supportedEfforts.includes(item.defaultReasoningEffort)) {
      info.defaultEffort = item.defaultReasoningEffort;
    }
  }
  return { info, slug: item.model == null ? undefined : identifier(item.model) };
}

export async function catalog(server: AppServer) {
  const entries: CatalogEntry[] = [];
  const visited = new Set<string>();
  let cursor: string | undefined;
  do {
    const result = await server.request('model/list', { limit: 100, includeHidden: false, cursor });
    if (!Array.isArray(result.data)) throw new Error('Invalid Codex catalog.');
    for (const entry of result.data) {
      const item = fields(entry);
      if (!item.hidden) entries.push(catalogEntry(item));
    }
    cursor = result.nextCursor ? identifier(result.nextCursor) : undefined;
    if (cursor) {
      if (visited.has(cursor)) throw new Error('Invalid Codex pagination.');
      visited.add(cursor);
    }
  } while (cursor);
  return entries;
}

export async function requestedSelection(server: AppServer, options: InitialSessionConfigOption[] = []) {
  if (!options.length) return;
  const [model, effort] = options;
  if (options.length > 2 || model?.configId !== 'model' || typeof model.value !== 'string' ||
      (effort && (effort.configId !== 'thought_level' || typeof effort.value !== 'string'))) {
    throw new Error('Invalid Codex session options.');
  }
  const matches = (await catalog(server)).filter(entry => entry.info.id === model.value);
  const row = matches[0];
  if (matches.length !== 1 || !row || !isSafeModelId(row.slug) ||
      (effort && !row.info.supportedEfforts?.includes(effort.value))) {
    throw new Error('Codex selection not advertised.');
  }
  return { id: row.info.id, model: row.slug, effort: effort?.value, supportedEfforts: row.info.supportedEfforts };
}

export async function visibleModelId(server: AppServer, slug: string) {
  // A provider-selected thread reports a wire slug, not the ID a later
  // pinned request must use. Both directions must be unambiguous.
  const entries = await catalog(server);
  const matches = entries.filter(entry => entry.slug === slug);
  const id = matches[0]?.info.id;
  if (matches.length !== 1 || !isSafeModelId(id) || entries.filter(entry => entry.info.id === id).length !== 1) {
    throw new Error('Codex did not confirm a unique visible model.');
  }
  return id;
}

// Only the verified selection is active in this one-turn ACP session. Model
// changes require a fresh start/resume and another policy and catalog check.
export function confirmedConfig(model?: string, effort?: string) {
  const options: SessionConfigOption[] = [];
  for (const [id, value] of [['model', model], ['thought_level', effort]] as const) {
    if (value) options.push({
      type: 'select', category: id, id, name: id, currentValue: value, options: [{ name: value, value }],
    });
  }
  return options;
}
