import { isSafeModelId, normalizeModelSelection, type HarnessModelInfo } from '../adapters/types.js';
import type { HarnessRegistry } from '../adapters/registry.js';
import { listProviderModels, selectProvider, UnavailableProvider, type InstallationProbe } from '../discovery/index.js';
import { providerId, routeSchema, RouteError, type Route } from './schema.js';
type Request = { provider?: string; model?: string; effort?: string };

function normalize(value: string) {
  return value.toLowerCase().trim().replace(/[\s_·()-]+/g, ' ').trim();
}

// Scope before discovery, but require the same advertised ID on every
// resolution, including a saved route or handoff with separate effort.
function reservedVariant(model: string, effort?: string, provider?: string) {
  if (provider && provider !== 'antigravity') return;
  const name = normalize(model);
  const high = name === 'neon high' || name === 'gemini 4 neon high';
  if (high && effort && effort !== 'high') throw new RouteError('Model and effort disagree.');
  if (high || (effort === 'high' && (name === 'neon' || name === 'gemini 4 neon'))) {
    return 'gemini-4-neon-high';
  }
}

function match(row: HarnessModelInfo, query: string, effort?: string) {
  const agy = row.provider === 'antigravity';
  const { model = row.id, effort: variant } = normalizeModelSelection(row.provider, row.id);
  const advertised = query === row.id || query === model;
  const resolved = !advertised && query === row.resolvedModel;
  const exact = advertised || resolved;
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
    (row.provider === 'codex' || row.provider === 'claude') && row.supportedEfforts?.includes(requested));
  return { rank: advertised ? 4 : resolved ? 3 : full ? 2 : 1, model: resolved ? query : model, effort: requested, supported, resolved };
}

export function matchModels(catalogs: Array<{ provider: string; agentLabel: string; models: HarnessModelInfo[] }>,
  model: string, effort?: string): Route[] {
  const choices = new Map<string, Route>();
  let best = 0;
  let conflicting = false;
  for (const catalog of catalogs) {
    const names = new Map<string, string>();
    const conflicts = new Set<string>();
    for (const row of catalog.models) {
      if (row.provider !== catalog.provider || !isSafeModelId(row.id)) continue;
      const name = normalize(row.displayName);
      // Native catalogs can repeat equivalent labels. Codex must map each
      // visible ID to exactly one wire model before opening a thread.
      if (names.has(row.id) && (row.provider === 'codex' || names.get(row.id) !== name)) conflicts.add(row.id);
      names.set(row.id, name);
    }
    // An advertised ID wins. Otherwise a wire ID must belong to exactly one alias.
    const shared = !names.has(model) && catalog.models.filter(row => row.resolvedModel === model).length > 1;
    for (const row of catalog.models) {
      if (row.provider !== catalog.provider || !isSafeModelId(row.id)) continue;
      const candidate = match(row, model, effort);
      if (!candidate || candidate.rank < best) continue;
      if (candidate.rank > best) {
        best = candidate.rank;
        conflicting = false;
        choices.clear();
      }
      if (!candidate.supported) continue;
      if (conflicts.has(row.id) || (candidate.resolved && shared)) conflicting = true;
      const route = routeSchema.parse({
        provider: catalog.provider, agentLabel: catalog.agentLabel, model: candidate.model, effort: candidate.effort,
      });
      choices.set(JSON.stringify(route), route);
    }
  }
  if (conflicting) throw new RouteError('Cannot verify conflicting entries for the requested model.');
  if (!choices.size) throw new RouteError(best ? 'The requested effort is not supported for this model.' :
    'No available harness advertises this model. Specify an exact model and provider.');
  return [...choices.values()];
}

export async function resolveModels(
  registry: HarnessRegistry, request: Request, probe?: InstallationProbe, signal?: AbortSignal,
): Promise<Route[]> {
  const { model, effort, provider } = request;
  if (!model) {
    if (!provider || effort) throw new RouteError('Specify a model for the requested effort.');
    const adapter = await selectProvider(registry, provider, probe, undefined, signal);
    return [routeSchema.parse({ provider: adapter.id, agentLabel: adapter.agentLabel })];
  }
  const variant = reservedVariant(model, effort, provider);
  const scoped = variant ? 'antigravity' : provider;
  // SDK catalog lookup opens a CLI session. Do not start it for unrelated model searches.
  const providers = scoped ? [scoped] : registry.listAdapters().map(a => a.id).filter(id => id !== 'claude');
  const results = await Promise.allSettled(providers.map(id => listProviderModels(registry, id, probe, signal)));
  const catalogs = [];
  let unavailable: UnavailableProvider | undefined;
  for (const result of results) {
    if (result.status === 'rejected') {
      if (!(result.reason instanceof UnavailableProvider)) {
        if (scoped) throw new RouteError(`Could not verify the ${providerId.parse(scoped)} model catalog.`);
        throw new RouteError('Could not verify the model catalog. Specify the intended provider or try again later.');
      }
      unavailable = result.reason;
    } else {
      const { adapter, models } = result.value;
      const rows = variant ? models.filter(row =>
        row?.id === variant && typeof row.displayName === 'string' && row.displayName.trim()) : models;
      if (variant && !rows.some(row => row.provider === scoped)) {
        throw new RouteError('Antigravity does not advertise the requested Neon High model and effort.');
      }
      catalogs.push({ provider: adapter.id, agentLabel: adapter.agentLabel, models: rows });
    }
  }
  if (!catalogs.length && unavailable) throw unavailable;
  return matchModels(catalogs, variant ?? model, effort);
}
