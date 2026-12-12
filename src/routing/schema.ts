import { z } from 'zod';
import { isSafeEffort, isSafeModelId } from '../adapters/types.js';

export const providerId = z.enum(['antigravity', 'grok', 'codex']);
export const effortId = z.string().refine(isSafeEffort, 'Unsupported effort.');
const modelId = z.string().refine(isSafeModelId, 'Invalid model ID.');
export const bindingId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);
export const routeSchema = z.object({
  provider: providerId,
  agentLabel: z.enum(['[Antigravity]', '[Grok]', '[Codex]']),
  model: modelId.optional(),
  effort: effortId.optional(),
}).strict().refine(route => route.agentLabel.slice(1, -1).toLowerCase() === route.provider &&
  (!route.effort || !!route.model), 'Inconsistent route.');
export const handoffSchema = z.object({
  orchestratorSessionId: bindingId,
  routeId: z.string().uuid(),
}).strict();
export const routeRequest = z.object({
  action: z.enum(['set', 'show', 'clear', 'resolve']),
  workstreamSpaceId: bindingId,
  orchestratorSessionId: bindingId,
  workstreamTaskId: bindingId.optional().describe('Resolve only: issue a single-use handoff for this existing task.'),
  provider: providerId.optional(),
  model: z.string().trim().max(128).regex(/^[a-zA-Z0-9][a-zA-Z0-9./:_ ·()-]*$/).optional()
    .describe('Exact advertised model or unambiguous shorthand, e.g. "neon high". Required for set.'),
  effort: effortId.optional(),
}).strict();

export type Route = z.infer<typeof routeSchema>;
export class RouteError extends Error {}
