import { createHash } from 'node:crypto';
import { z } from 'zod';
import { normalizeModelSelection } from '../adapters/types.js';
import type { RunRecord } from './run-store.js';

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const selectionSchema = z.object({
  version: z.literal(1),
  previous: hash,
  revision: hash.optional(),
}).strict();

export type Selection = z.infer<typeof selectionSchema>;
type Settings = { model?: string; effort?: string };
type Pair = { model: string; effort?: string };

function merge(values: Settings[]) {
  const settings: Settings = {};
  for (const key of ['model', 'effort'] as const) {
    const bound = new Set(values.map(s => s[key]).filter(Boolean));
    if (bound.size > 1) throw new Error('Cannot verify conflicting model or effort history.');
    settings[key] = bound.values().next().value;
  }
  return settings;
}

function snapshot(r: RunRecord) {
  return [r.runId, r.provider, r.conversationId, r.cwd, r.spaceId, r.taskId, r.agentSessionId,
    r.requestedModel, r.requestedEffort, r.initialSettings?.model, r.initialSettings?.effort,
    r.model, r.effort, r.sandbox, r.mode, r.status];
}

function invalid(): never {
  throw new Error('Cannot verify the model switch history. Review the original conversation.');
}

export function selectionHistory(provider: string, turns: RunRecord[]) {
  const legacy = turns.filter(r => !r.selection);
  const settings = (model?: string, effort?: string) => normalizeModelSelection(provider, model, effort);
  // Original histories pin requests (including interrupted ones), but only ACP
  // confirmations, never legacy request hints, can authorize an effort-only edit.
  const verified = merge(legacy.flatMap(r => [
    settings(r.initialSettings?.model, r.initialSettings?.effort), settings(r.model, r.effort),
  ]));
  let pin = merge([verified, ...legacy.map(r => settings(r.requestedModel, r.requestedEffort))]);
  let confirmed: Pair | undefined = verified.model ? { model: verified.model, effort: verified.effort } : undefined;
  let applying: Pair | undefined;
  let uncertain = false;
  let consumedRevision: string | undefined;
  let epoch = digest([provider, verified.model, verified.effort]);
  let last = turns[0]!;

  // Link each post-switch turn to its full predecessor rather than trusting
  // wall-clock order. Never rewrite old runs or accept a fork, gap or replay.
  let head = digest(legacy.map(r => digest(snapshot(r))).sort());
  const successors = new Map<string, RunRecord>();
  const consumed = new Set<string>();
  for (const r of turns) {
    if (!r.selection) continue;
    if (!legacy.length || successors.has(r.selection.previous)) invalid();
    successors.set(r.selection.previous, r);
  }
  while (successors.size) {
    const r = successors.get(head);
    if (!r || !r.requestedModel || !r.initialSettings || !confirmed ||
        (successors.size > 1 && r.status === 'running')) invalid();
    successors.delete(head);
    const revision = r.selection!.revision;
    if (revision) {
      if (consumed.has(revision)) invalid();
      consumed.add(revision);
      consumedRevision = revision;
      epoch = digest([epoch, revision, r.runId]);
    } else if (!consumedRevision || uncertain || pin.model !== r.requestedModel || pin.effort !== r.requestedEffort) {
      invalid();
    }
    const initial = r.initialSettings;
    if (initial.model) {
      if (initial.model !== r.requestedModel || (r.requestedEffort && initial.effort !== r.requestedEffort) ||
          (r.model && (r.model !== initial.model || r.effort !== initial.effort))) invalid();
      confirmed = { model: initial.model, effort: initial.effort };
      pin = confirmed;
    } else if (initial.effort || r.model) invalid();
    if (!r.model && (r.effort || r.status === 'success')) invalid();
    uncertain = r.status !== 'running' && !r.model;
    if (revision && r.status === 'running' && !initial.model) {
      applying = { model: r.requestedModel, effort: r.requestedEffort };
    }
    head = digest([head, revision, snapshot(r)]);
    last = r;
  }
  return { pin, head, last, consumed, confirmed, applying, uncertain, epoch, consumedRevision };
}
