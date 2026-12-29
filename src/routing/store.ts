import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import { bindingId, routeSchema, RouteError, type Route } from './schema.js';

const snapshot = z.object({ routeId: z.string().uuid(), route: routeSchema }).strict();
// Well-formed records for the removed provider never route. A retired default reads as unset;
// a retired task assignment still counts as assigned, so the task needs a fresh handoff.
const retiredRoute = routeSchema.innerType().extend({
  provider: z.literal('codex'),
  agentLabel: z.literal('[Codex]'),
}).strict().refine(route => !route.effort || !!route.model);
const retiredSnapshot = snapshot.extend({ route: retiredRoute });
const selection = snapshot.refine(value => !!value.route.model, 'A standing preference requires a model.');
const assignment = snapshot.extend({ defaultId: z.string().uuid().optional() }).strict()
  .refine(value => !value.defaultId || !!value.route.model, 'An inherited assignment requires a model.');
const storedSelection = selection.or(retiredSnapshot.refine(value => !!value.route.model).transform(() => null));
const storedAssignment = assignment.or(retiredSnapshot.extend({ defaultId: z.string().uuid().optional() }).strict()
  .refine(value => !value.defaultId || !!value.route.model).transform(() => 'retired' as const));
export const approvalMode = z.enum(['orchestrator', 'human']);
const policy = z.object({ mode: approvalMode, revision: z.string().uuid() }).strict();
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const storageError = () => new RouteError('Cannot verify private route storage. Do not delegate.');

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT';
}

function directory(root: string, segments: string[], create = false) {
  return privateDirectory(root, ['routes', ...segments], create);
}

export async function privateDirectory(root: string, segments: string[], create = false) {
  if (!isAbsolute(root) || root === '/' || resolve(root) !== root || /[\x00-\x1f$]/.test(root)) throw storageError();
  let path = resolve(root);
  if (create) await mkdir(path, { recursive: true, mode: 0o700 });
  try {
    if (await realpath(path) !== path) throw storageError();
    for (const segment of ['', ...segments]) {
      path = join(path, segment);
      if (create && segment) await mkdir(path, { recursive: true, mode: 0o700 });
      const stat = await lstat(path);
      if (!stat.isDirectory() || stat.uid !== process.getuid?.() || stat.mode & (segment ? 0o077 : 0o022)) {
        throw storageError();
      }
    }
    return path;
  } catch (error) {
    if (!create && missing(error)) return;
    throw storageError();
  }
}

async function load<T>(path: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>): Promise<T | null> {
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.uid !== process.getuid?.() || stat.mode & 0o077 || stat.size > 2048) throw storageError();
    return schema.parse(JSON.parse(await readFile(path, 'utf8')));
  } catch (error) {
    if (missing(error)) return null;
    throw storageError();
  }
}

async function save(path: string, data: unknown) {
  const tmp = `${path}.${randomUUID()}`;
  try {
    await writeFile(tmp, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}

export { load as loadPrivate, save as savePrivate };

export async function readSessionRoute(
  sessionId: string,
  baseDir = process.env.DROID_PLUGIN_DATA ?? '',
): Promise<Route | null> {
  if (!bindingId.safeParse(sessionId).success) return null;
  const owner = hash(sessionId);
  const path = await directory(baseDir, [owner]);
  if (!path) return null;
  let active: Route | null = null;
  for (const space of await readdir(path)) {
    if (!/^[0-9a-f]{64}$/.test(space)) continue;
    const dir = await directory(baseDir, [owner, space]);
    const info = dir && await load(join(dir, 'default.json'), storedSelection);
    if (!info) continue;
    if (active) return null;
    active = info.route;
  }
  return active;
}

export class RouteStore {
  private readonly scope: string[];

  constructor(private readonly root: string, owner: string, space: string) {
    this.scope = [hash(owner), hash(space)];
  }

  async current() {
    const dir = await directory(this.root, this.scope);
    return dir ? load(join(dir, 'default.json'), storedSelection) : null;
  }

  async permissions() {
    const dir = await directory(this.root, this.scope);
    const saved = dir && await load(join(dir, 'permissions.json'), policy);
    return saved || { mode: 'orchestrator' as const, revision: null };
  }

  async setPermissions(mode: z.infer<typeof approvalMode>) {
    const dir = await directory(this.root, this.scope, true);
    await save(join(dir!, 'permissions.json'), policy.parse({ mode, revision: randomUUID() }));
  }

  async set(route: Route) {
    const dir = await directory(this.root, this.scope, true);
    await save(join(dir!, 'default.json'), selection.parse({ routeId: randomUUID(), route }));
  }

  async clear() {
    const dir = await directory(this.root, this.scope);
    if (dir) await rm(join(dir, 'default.json'), { force: true });
  }

  async issue(taskId: string, route: Route, defaultId?: string) {
    const dir = await directory(this.root, this.scope, true);
    const routeId = randomUUID();
    await save(join(dir!, `${hash(taskId)}.json`), assignment.parse({ routeId, route, defaultId }));
    return routeId;
  }

  async hasAssignment(taskId: string) {
    const dir = await directory(this.root, this.scope);
    return !!dir && !!await load(join(dir, `${hash(taskId)}.json`), storedAssignment);
  }

  async claim(taskId: string, routeId: string, request: { provider?: string; model?: string; effort?: string }) {
    const dir = await directory(this.root, this.scope);
    if (!dir) throw storageError();
    const path = join(dir, `${hash(taskId)}.json`);
    const info = await load(path, storedAssignment);
    if (!info || info === 'retired' || info.routeId !== routeId || info.route.provider !== request.provider ||
        info.route.model !== request.model || info.route.effort !== request.effort) {
      throw new RouteError('Missing, stale or mismatched task handoff. Ask the orchestrator to resolve it again.');
    }
    // Only one wrapper can consume the handoff, even across separate MCP processes.
    await writeFile(`${path}.${routeId}.used`, '', { flag: 'wx', mode: 0o600 });
    const latest = await load(path, storedAssignment);
    if (latest === 'retired' || latest?.routeId !== routeId ||
        (info.defaultId && (await this.current())?.routeId !== info.defaultId)) {
      throw new RouteError('This handoff has changed. Ask the orchestrator to resolve it again.');
    }
    return info.route;
  }
}
