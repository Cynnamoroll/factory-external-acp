import { isSafeModelId, normalizeModelSelection, type HarnessModelInfo } from '../adapters/types.js';
import type { HarnessRegistry } from '../adapters/registry.js';
import { listProviderModels, selectProvider, UnavailableProvider, type InstallationProbe } from '../discovery/index.js';
import { routeSchema, RouteError, type Route } from './schema.js';
type Request = { provider?: string; model?: string; effort?: string };

function normalize(value: string) {
  return value.toLowerCase().trim().replace(/[\s_·()-]+/g, ' ').trim();
}

function match(row: HarnessModelInfo, query: string, effort?: string) {
  const agy = row.provider === 'antigravity';
  const { model = row.id, effort: variant } = normalizeModelSelection(row.provider, row.id);
  const exact = query === row.id || query === model;
  const input = normalize(query);
  const names = new Set([normalize(row.id), normalize(row.displayName), normalize(model)]);
  const base = normalize(model);
  const aliases = new Set([base]);
  if (agy) {
    // Drop only the Gemini family/version prefix, never a qualifier such as Orchestrator.
    aliases.add(base.replace(/^gemini \d+(?:\.\d+)? /, ''));
  }
  const full = names.has(input);
  const shorthand = variant && [...aliases].some(name => `${name} ${variant}` === input);
  if (!exact && !full && !aliases.has(input) && !shorthand) return;
  const embedded = !!variant && (query === row.id || shorthand || (full && input.endsWith(` ${variant}`)));
  const requested = effort ?? (embedded ? variant : undefined);
  const supported = !requested || (agy ? requested === variant :
    row.provider === 'codex' && row.supportedEfforts?.includes(requested));
  return { rank: exact ? 3 : full ? 2 : 1, model, effort: requested, supported };
}

export function matchModels(catalogs: Array<{ provider: string; agentLabel: string; models: HarnessModelInfo[] }>,
  model: string, effort?: string): Route[] {
  const choices = new Map<string, Route>();
  let best = 0;
  for (const catalog of catalogs) {
    for (const row of catalog.models) {
      if (row.provider !== catalog.provider || !isSafeModelId(row.id)) continue;
      const candidate = match(row, model, effort);
      if (!candidate || candidate.rank < best) continue;
      if (candidate.rank > best) {
        best = candidate.rank;
        choices.clear();
      }
      if (!candidate.supported) continue;
      const route = routeSchema.parse({
        provider: catalog.provider, agentLabel: catalog.agentLabel, model: candidate.model, effort: candidate.effort,
      });
      choices.set(JSON.stringify(route), route);
    }
  }
  if (!choices.size) throw new RouteError(best ? 'The requested effort is not supported for this model.' :
    'No available harness advertises this model. Specify an exact model and provider.');
  return [...choices.values()];
}

export async function resolveModels(
  registry: HarnessRegistry, request: Request, probe?: InstallationProbe,
): Promise<Route[]> {
  const { model, effort, provider } = request;
  if (!model) {
    if (!provider || effort) throw new RouteError('Specify a model for the requested effort.');
    const adapter = await selectProvider(registry, provider, probe);
    return [routeSchema.parse({ provider: adapter.id, agentLabel: adapter.agentLabel })];
  }
  const providers = provider ? [provider] : registry.listAdapters().map(a => a.id);
  const results = await Promise.allSettled(providers.map(id => listProviderModels(registry, id, probe)));
  const catalogs = [];
  let unavailable: UnavailableProvider | undefined;
  for (const result of results) {
    if (result.status === 'rejected') {
      if (!(result.reason instanceof UnavailableProvider)) {
        throw new RouteError('Could not verify the model catalog. Specify the intended provider or try again later.');
      }
      unavailable = result.reason;
    } else {
      const { adapter, models } = result.value;
      catalogs.push({ provider: adapter.id, agentLabel: adapter.agentLabel, models });
    }
  }
  if (!catalogs.length && unavailable) throw unavailable;
  return matchModels(catalogs, model, effort);
}
