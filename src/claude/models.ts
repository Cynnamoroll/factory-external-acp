import type { ModelInfo } from '@anthropic-ai/claude-agent-sdk/core';
import type { SessionConfigOption } from '@agentclientprotocol/sdk/unstable';
import { isClaudeEffort, isSafeModelId, type HarnessModelInfo } from '../adapters/types.js';

export function catalog(models: ModelInfo[]) {
  const rows = new Map<string, { info: HarnessModelInfo; wire: string }>();
  for (const m of models) {
    if (!isSafeModelId(m.value) || m.value === 'default') continue;
    const wire = m.resolvedModel ?? m.value;
    if (!isSafeModelId(wire) || rows.has(m.value)) throw new Error('Ambiguous SDK catalog.');
    const label = typeof m.displayName === 'string' && m.displayName.trim() ? m.displayName.trim() : m.value;
    const info: HarnessModelInfo = {
      provider: 'claude', id: m.value, displayName: label, ...(wire !== m.value && { resolvedModel: wire }),
    };
    if (m.supportsEffort && Array.isArray(m.supportedEffortLevels)) {
      const levels = [...new Set(m.supportedEffortLevels.filter(isClaudeEffort))];
      if (levels.length) info.supportedEfforts = levels;
    }
    rows.set(m.value, { wire, info });
  }
  if (!rows.size) throw new Error('No verifiable SDK models.');
  return rows;
}

export function confirmedModel(
  rows: ReturnType<typeof catalog>,
  wire: string,
  requested: string | undefined,
  requestedEffort: string | undefined,
  invalidParams: (message: string) => Error,
) {
  // An advertised ID wins, even if it is also the wire ID behind another alias.
  const exact = requested ? rows.get(requested) : undefined;
  const candidates = exact ? [exact] : [...rows.values()].filter(row => !requested || row.wire === requested);
  const matches = candidates.filter(row => row.wire === wire);
  if (matches.length !== 1) throw invalidParams('Unverified Claude model.');
  const match = matches[0]!;
  const value = requested === match.wire ? match.wire : match.info.id;
  const configOptions: SessionConfigOption[] = [{
    type: 'select', category: 'model', id: 'model', name: 'Model', currentValue: value, options: [{ name: value, value }],
  }];
  if (requestedEffort) {
    if (!match.info.supportedEfforts?.includes(requestedEffort)) {
      throw invalidParams('Unverified Claude effort.');
    }
    configOptions.push({
      type: 'select', category: 'thought_level', id: 'thought_level', name: 'Effort',
      currentValue: requestedEffort, options: [{ name: requestedEffort, value: requestedEffort }],
    });
  }
  return configOptions;
}
