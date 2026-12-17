import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import { isSafeEffort, isSafeModelId } from '../adapters/types.js';
import type { SwitchPending, SwitchTarget } from '../runner/run-store.js';
import type { WrapperScope } from './index.js';
import { RouteError } from './schema.js';
import { loadPrivate, privateDirectory, savePrivate } from './store.js';

const choice = z.object({
  model: z.string().refine(isSafeModelId),
  effort: z.string().refine(isSafeEffort).optional(),
}).strict();
const metadata = z.object({
  binding: z.string().regex(/^[a-f0-9]{64}$/),
  generation: z.string().uuid(),
  recovery: z.boolean(),
  pending: choice.nullable(),
}).strict();

const digest = (...parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
type Thread = Pick<SwitchTarget, 'provider' | 'conversationId' | 'cwd'> &
  Partial<Pick<SwitchTarget, 'consumedRevision'>>;
const threadKey = (target: Thread) => digest(target.provider, target.conversationId, target.cwd);
const bindingKey = (target: Thread, scope: WrapperScope) => digest(threadKey(target), scope.workstreamSpaceId,
  scope.orchestratorSessionId, scope.workstreamTaskId, scope.agentSessionId);

export async function switchSnapshot(baseDir: string, target: Thread, scope?: WrapperScope) {
  const dir = await privateDirectory(baseDir, ['switches']);
  const saved = dir ? await loadPrivate(join(dir, `${threadKey(target)}.json`), metadata) : null;
  // The spent revision must stay stable across later confirmations and ordinary
  // turns. The owner's compare-and-set token also covers the live settings epoch.
  const id = digest(threadKey(target), saved);
  const spent = !saved?.pending || target.consumedRevision === id;
  if (saved && scope && saved.binding !== bindingKey(target, scope) && !spent) {
    throw new RouteError('The pending selection belongs to a different Workstream binding.');
  }
  return { id, saved };
}

export async function readSwitchPending(
  baseDir: string, target: SwitchTarget, scope?: WrapperScope, ingress?: string,
): Promise<SwitchPending | undefined> {
  const { id, saved } = await switchSnapshot(baseDir, target, scope);
  if (ingress !== undefined && id !== ingress) {
    throw new RouteError('The queued selection changed during this follow-up. Check the thread before continuing.');
  }
  if (!saved?.pending || target.consumedRevision === id) return;
  if (target.uncertain && !saved.recovery) {
    throw new RouteError('The previous configuration is uncertain. The orchestrator must explicitly set or clear the switch.');
  }
  return { ...saved.pending, revision: id };
}

function project(settings?: { model: string; effort?: string }) {
  return settings ? { model: settings.model, effort: settings.effort } : null;
}

export async function switchView(baseDir: string, target: SwitchTarget, scope: WrapperScope) {
  const { id, saved } = await switchSnapshot(baseDir, target, scope);
  const pending = id === target.consumedRevision ? undefined : saved?.pending;
  const confirmed = project(target.confirmed);
  const applying = project(target.applying);
  return {
    provider: target.provider, busy: target.busy, confirmed, pending: project(pending ?? undefined), applying,
    uncertain: target.uncertain,
    revision: digest(bindingKey(target, scope), target.epoch, id, target.consumedRevision,
      confirmed, applying, target.uncertain),
  };
}

// Only called under RunStore.withSwitchTarget, after checking the owner's revision.
export async function writeSwitch(
  baseDir: string, target: SwitchTarget, scope: WrapperScope, pending: z.infer<typeof choice> | null,
) {
  const dir = await privateDirectory(baseDir, ['switches'], true);
  const state = metadata.parse({
    binding: bindingKey(target, scope), generation: randomUUID(), recovery: target.uncertain, pending,
  });
  await savePrivate(join(dir!, `${threadKey(target)}.json`), state);
}
