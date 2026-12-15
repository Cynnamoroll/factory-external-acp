import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import { bindingId, effortId, providerId } from '../routing/schema.js';

const owner = { workstreamSpaceId: bindingId, orchestratorSessionId: bindingId };
const linked = { ...owner, workstreamTaskId: bindingId, agentSessionId: bindingId };
const review = { ...linked, reviewId: z.string().uuid() };
const operation = z.discriminatedUnion('action', [
  z.object({ action: z.literal('show'), ...owner }).strict(),
  z.object({ action: z.literal('set'), ...owner, mode: z.enum(['human', 'orchestrator']) }).strict(),
  z.object({ action: z.literal('inspect'), ...review }).strict(),
  z.object({ action: z.literal('diagnose'), ...linked, diagnosisRef: z.string().uuid() }).strict(),
  z.object({ action: z.literal('decide'), ...review, decision: z.enum(['allow_once', 'deny']) }).strict(),
]);

export const switchInput = z.object({
  action: z.enum(['show', 'set', 'clear']),
  ...linked,
  model: z.string().max(128).regex(/^[A-Za-z0-9][A-Za-z0-9./:_ ·()-]*$/).optional()
    .describe('Set only: advertised model or unambiguous shorthand on the existing provider.'),
  effort: effortId.optional().describe('Set only: change effort alone or with the model.'),
  expectedRevision: z.string().regex(/^[0-9a-f]{64}$/).optional()
    .describe('Required for set and clear. Copy the latest revision from show.'),
}).strict();

export const switchRequest = switchInput.superRefine((request, ctx) => {
  if (request.agentSessionId === request.orchestratorSessionId) {
    ctx.addIssue({ code: 'custom', message: 'A switch requires a distinct linked wrapper.' });
  }
  if ((request.action === 'set') !== (request.model !== undefined || request.effort !== undefined)) {
    ctx.addIssue({ code: 'custom', message: 'Only set accepts and requires a model, effort or both.' });
  }
  if ((request.action !== 'show') !== (request.expectedRevision !== undefined)) {
    ctx.addIssue({ code: 'custom', message: 'Only set and clear require the revision from show.' });
  }
});

// Do not hash the prompt, defaulted fields, or other settings into the wrapper receipt.
const continuation = z.object({
  provider: providerId,
  cwd: z.string().refine(path => isAbsolute(path) && !path.includes('\0')),
  conversationId: z.string().refine(id => !!id.trim()),
  workstreamSpaceId: bindingId,
  workstreamTaskId: bindingId,
  agentSessionId: bindingId,
}).strip();

const schemas = { harness_permissions: operation, harness_switch: switchRequest, harness_continue: continuation };
type ActorTool = keyof typeof schemas;

const lifetimeMs = 5_000;
const proofFile = /^[0-9a-f]{64}(?:\.[0-9a-f-]{36})?$/;

function digest(tool: ActorTool, request: object): string {
  // Zod emits fields in schema order, independent of the MCP client's key order.
  return createHash('sha256').update(`${tool}\0`).update(JSON.stringify(request)).digest('hex');
}

async function proofDirectory(root: string | undefined, create: boolean): Promise<string> {
  if (!root || !isAbsolute(root) || root === '/' || resolve(root) !== root || /[\x00-\x1f\x7f$]/.test(root)
    || root.trim() !== root || await realpath(root) !== root) throw new Error();
  const uid = process.getuid?.();
  const base = await lstat(root);
  if (!base.isDirectory() || base.uid !== uid || base.mode & 0o022) throw new Error();
  const dir = join(root, 'permission-actors');
  if (create) await mkdir(dir, { recursive: true, mode: 0o700 });
  const stat = await lstat(dir);
  if (!stat.isDirectory() || stat.uid !== uid || stat.mode & 0o077) throw new Error();
  return dir;
}

async function discardExpired(dir: string): Promise<void> {
  const cutoff = Date.now() - lifetimeMs;
  for (const name of await readdir(dir)) {
    if (!proofFile.test(name)) continue;
    const path = join(dir, name);
    try {
      const file = await lstat(path);
      if (file.isFile() && file.mtimeMs <= cutoff) await unlink(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
}

// This attests a matching Factory hook event within one trusted OS account. It
// cannot distinguish another process with the same account's filesystem access.
export async function issueActor(tool: ActorTool, input: unknown, session: string, baseDir: string | undefined): Promise<boolean> {
  try {
    const request = schemas[tool].parse(input);
    if ('orchestratorSessionId' in request) {
      if (request.orchestratorSessionId !== session ||
          ('agentSessionId' in request && request.agentSessionId === session)) return false;
    } else if (request.agentSessionId !== session) return false;
    const dir = await proofDirectory(baseDir, true);
    await discardExpired(dir);
    const key = digest(tool, request);
    await writeFile(join(dir, key), `${Date.now()}:${key}`, { flag: 'wx', mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

export function issuePermissionActor(input: unknown, session: string, baseDir: string | undefined): Promise<boolean> {
  return issueActor('harness_permissions', input, session, baseDir);
}

async function consumeActor(tool: ActorTool, input: unknown, baseDir = process.env.FBE_ROUTE_DATA): Promise<boolean> {
  try {
    const key = digest(tool, schemas[tool].parse(input));
    const dir = await proofDirectory(baseDir, false);
    const path = join(dir, key);
    const claimed = `${path}.${randomUUID()}`;
    // Rename first so only one concurrent server can consume this operation.
    await rename(path, claimed);
    try {
      const stat = await lstat(claimed);
      if (!stat.isFile() || stat.uid !== process.getuid?.() || stat.mode & 0o077 ||
          stat.nlink !== 1 || stat.size > 96) return false;
      const proof = await readFile(claimed, 'utf8');
      const issued = Number(proof.split(':', 1)[0]);
      const age = Date.now() - issued;
      return Number.isSafeInteger(issued) && proof === `${issued}:${key}` && age >= 0 && age < lifetimeMs;
    } finally {
      await unlink(claimed);
    }
  } catch {
    return false;
  }
}

export function consumePermissionActor(input: unknown, baseDir?: string): Promise<boolean> {
  return consumeActor('harness_permissions', input, baseDir);
}

export function consumeSwitchActor(input: unknown, baseDir?: string): Promise<boolean> {
  return consumeActor('harness_switch', input, baseDir);
}

export function consumeContinuationActor(input: unknown, baseDir?: string): Promise<boolean> {
  return consumeActor('harness_continue', input, baseDir);
}
