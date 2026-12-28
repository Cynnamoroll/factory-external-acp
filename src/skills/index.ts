import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative } from 'node:path';

export const SKILL_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
export const MAX_SKILL_BODY_BYTES = 16_384;
export const MAX_SKILLS_PER_TURN = 4;
export const MAX_TOTAL_SKILL_BYTES = 32_768;

const MAX_SKILL_FILE_READ_BYTES = 65_536;
const EXCLUDED_SKILLS = new Set(['external-harness']);

export interface DiscoveredSkill {
  name: string;
  description?: string;
  acpDefault: boolean;
  disableModelInvocation: boolean;
  body: string;
  bodyBytes: number;
  oversized: boolean;
  source: 'project' | 'user' | 'plugin';
}

export interface ResolveTurnSkillsOptions {
  cwd: string;
  requestedSkills?: readonly string[];
  isContinuation: boolean;
  reinjectDefaults?: boolean;
  factoryHome?: string;
}

export interface ResolvedTurnSkills {
  appliedSkills: string[];
  block?: string;
}

export function isSafeSkillName(name: string): boolean {
  return SKILL_NAME_RE.test(name);
}

function resolveFactoryHome(explicit?: string): string | null {
  const raw = explicit !== undefined ? explicit : process.env.FBE_FACTORY_HOME;
  if (raw !== undefined) {
    const trimmed = raw.trim();
    return trimmed && isAbsolute(trimmed) ? trimmed : null;
  }
  const home = homedir();
  return home && isAbsolute(home) ? join(home, '.factory') : null;
}

async function safeRealpath(path: string): Promise<string | null> {
  try {
    return await realpath(path);
  } catch {
    return null;
  }
}

function isContained(rootReal: string, targetReal: string): boolean {
  const rel = relative(rootReal, targetReal);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    if ((first === '"' || first === "'") && trimmed[trimmed.length - 1] === first) {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed.replace(/\s+#.*$/, '').trim();
}

export function parseSkillMarkdown(raw: string, fallbackName: string): {
  name: string;
  description?: string;
  acpDefault: boolean;
  disableModelInvocation: boolean;
  body: string;
} {
  const fields: Record<string, string> = {};
  let bodySource = raw;
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw);
  if (fmMatch) {
    bodySource = raw.slice(fmMatch[0].length);
    for (const line of fmMatch[1]!.split(/\r?\n/)) {
      if (!line || /^\s/.test(line) || line.trimStart().startsWith('#')) continue;
      const match = /^([a-zA-Z0-9_-]+):[ \t]*(.*)$/.exec(line);
      if (!match) continue;
      const key = match[1]!;
      const val = match[2]!.trim();
      if (val && val !== '|' && val !== '>' && val !== '|-' && val !== '>-') {
        fields[key] = unquote(val);
      }
    }
  } else {
    const emptyFm = /^---\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw);
    if (emptyFm) bodySource = raw.slice(emptyFm[0].length);
  }
  const name = fields.name || fallbackName;
  const description = fields.description || undefined;
  const acpDefault = fields['acp-default']?.toLowerCase() === 'true';
  const disableModelInvocation = fields['disable-model-invocation']?.toLowerCase() === 'true';
  return { name, description, acpDefault, disableModelInvocation, body: bodySource.trim() };
}

interface PluginInstallEntry {
  ids: string[];
  installPath: string;
}

function extractPluginEntries(parsed: unknown, fallbackId: string): PluginInstallEntry[] {
  const out: PluginInstallEntry[] = [];
  const visit = (node: unknown, inheritedIds: string[]) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, inheritedIds);
      return;
    }
    const obj = node as Record<string, unknown>;
    const ids = [...inheritedIds];
    if (typeof obj.pluginId === 'string' && obj.pluginId.trim()) ids.push(obj.pluginId.trim());
    if (typeof obj.name === 'string' && obj.name.trim()) ids.push(obj.name.trim());
    if (typeof obj.installPath === 'string') {
      out.push({ ids, installPath: obj.installPath });
      return;
    }
    if (obj.entry && typeof obj.entry === 'object') {
      visit(obj.entry, ids);
    }
    if (obj.plugins && typeof obj.plugins === 'object' && !Array.isArray(obj.plugins)) {
      const record = obj.plugins as Record<string, unknown>;
      for (const key of Object.keys(record).sort()) {
        visit(record[key], [...ids, key]);
      }
    }
  };
  visit(parsed, fallbackId ? [fallbackId] : []);
  return out;
}

async function readEnabledPlugins(factoryHome: string): Promise<Record<string, boolean> | null> {
  const homeReal = await safeRealpath(factoryHome);
  if (!homeReal) return null;
  const settingsReal = await safeRealpath(join(homeReal, 'settings.json'));
  if (!settingsReal || !isContained(homeReal, settingsReal)) return null;
  try {
    const parsed = JSON.parse(await readFile(settingsReal, 'utf8')) as Record<string, unknown>;
    const raw = parsed?.enabledPlugins;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const out: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value === 'boolean') out[key] = value;
    }
    return out;
  } catch {
    return null;
  }
}

function isPluginDisabled(ids: readonly string[], enabledPlugins: Record<string, boolean> | null): boolean {
  if (!enabledPlugins) return false;
  return ids.some((id) => enabledPlugins[id] === false);
}

const PROJECT_SKILL_SUBDIRS = [
  ['.factory', 'skills'],
  ['.agents', 'skills'],
  ['.claude', 'skills'],
] as const;

async function collectProjectRoots(cwd: string): Promise<string[]> {
  const start = await safeRealpath(cwd);
  if (!start) return [];
  const chain: string[] = [];
  let current = start;
  for (let depth = 0; depth < 32; depth += 1) {
    chain.push(current);
    try {
      await lstat(join(current, '.git'));
      return chain;
    } catch {
      // keep walking up until git root
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return [start];
}

async function scanSkillsDir(
  skillsDir: string,
  source: DiscoveredSkill['source'],
  discovered: Map<string, DiscoveredSkill>,
): Promise<void> {
  const rootReal = await safeRealpath(skillsDir);
  if (!rootReal) return;

  let entries: string[];
  try {
    entries = (await readdir(rootReal)).sort((a, b) => a.localeCompare(b));
  } catch {
    return;
  }

  for (const entry of entries) {
    if (EXCLUDED_SKILLS.has(entry)) continue;
    const skillDirReal = await safeRealpath(join(rootReal, entry));
    if (!skillDirReal || !isContained(rootReal, skillDirReal)) continue;

    const skillFileReal = await safeRealpath(join(skillDirReal, 'SKILL.md'));
    if (!skillFileReal || !isContained(skillDirReal, skillFileReal)) continue;

    let fileSize: number;
    try {
      const info = await stat(skillFileReal);
      if (!info.isFile()) continue;
      fileSize = info.size;
    } catch {
      continue;
    }

    if (fileSize > MAX_SKILL_FILE_READ_BYTES) {
      if (isSafeSkillName(entry) && !discovered.has(entry)) {
        discovered.set(entry, {
          name: entry,
          acpDefault: false,
          disableModelInvocation: false,
          body: '',
          bodyBytes: fileSize,
          oversized: true,
          source,
        });
      }
      continue;
    }

    let raw: string;
    try {
      raw = await readFile(skillFileReal, 'utf8');
    } catch {
      continue;
    }

    const parsed = parseSkillMarkdown(raw, entry);
    if (!isSafeSkillName(parsed.name) || EXCLUDED_SKILLS.has(parsed.name)) continue;
    if (discovered.has(parsed.name)) continue;

    const bodyBytes = Buffer.byteLength(parsed.body, 'utf8');
    const oversized = bodyBytes > MAX_SKILL_BODY_BYTES;
    if (!parsed.body && !oversized) continue;

    discovered.set(parsed.name, {
      ...parsed,
      body: oversized ? '' : parsed.body,
      bodyBytes,
      oversized,
      source,
    });
  }
}

async function collectPluginSkillDirs(factoryHome: string): Promise<string[]> {
  const pluginsRoot = await safeRealpath(join(factoryHome, 'plugins'));
  if (!pluginsRoot) return [];

  const installedDir = await safeRealpath(join(pluginsRoot, 'installed_plugins'));
  if (!installedDir || !isContained(pluginsRoot, installedDir)) return [];

  const enabledPlugins = await readEnabledPlugins(factoryHome);

  let files: string[];
  try {
    files = (await readdir(installedDir))
      .filter((f) => f.endsWith('.json'))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }

  const seen = new Set<string>();
  const skillDirs: string[] = [];
  for (const file of files) {
    const fileReal = await safeRealpath(join(installedDir, file));
    if (!fileReal || !isContained(installedDir, fileReal)) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(fileReal, 'utf8'));
    } catch {
      continue;
    }

    const fallbackId = file.slice(0, -'.json'.length);
    for (const { ids, installPath } of extractPluginEntries(parsed, fallbackId)) {
      if (isPluginDisabled(ids, enabledPlugins)) continue;
      if (!isAbsolute(installPath)) continue;
      const installReal = await safeRealpath(installPath);
      if (!installReal || !isContained(pluginsRoot, installReal) || seen.has(installReal)) continue;
      seen.add(installReal);
      skillDirs.push(join(installReal, 'skills'));
    }
  }
  return skillDirs;
}

export async function discoverInstalledSkills(options: {
  cwd: string;
  factoryHome?: string;
}): Promise<Map<string, DiscoveredSkill>> {
  const discovered = new Map<string, DiscoveredSkill>();
  if (isAbsolute(options.cwd)) {
    for (const root of await collectProjectRoots(options.cwd)) {
      for (const segments of PROJECT_SKILL_SUBDIRS) {
        await scanSkillsDir(join(root, ...segments), 'project', discovered);
      }
    }
  }
  const factoryHome = resolveFactoryHome(options.factoryHome);
  if (factoryHome) {
    await scanSkillsDir(join(factoryHome, 'skills'), 'user', discovered);
    for (const pluginSkillsDir of await collectPluginSkillDirs(factoryHome)) {
      await scanSkillsDir(pluginSkillsDir, 'plugin', discovered);
    }
  }
  return discovered;
}

export function formatSkillsBlock(
  skills: readonly Pick<DiscoveredSkill, 'name' | 'body'>[],
): string | undefined {
  if (skills.length === 0) return undefined;
  const header = [
    `[Factory Skills: ${skills.map((s) => s.name).join(', ')}]`,
    'Apply the following skill instructions for this turn while obeying [Edit-Only Boundary] above.',
  ].join('\n');
  const sections = skills.map((s) => `## Skill: ${s.name}\n${s.body}`);
  return `${header}\n\n${sections.join('\n\n')}`;
}

function appendDefaultSkills(
  discovered: Map<string, DiscoveredSkill>,
  selected: DiscoveredSkill[],
  totalBytes: number,
): void {
  const chosen = new Set(selected.map((s) => s.name));
  const candidates = [...discovered.values()]
    .filter((s) => s.acpDefault && !s.disableModelInvocation && !s.oversized && !chosen.has(s.name))
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const skill of candidates) {
    if (selected.length >= MAX_SKILLS_PER_TURN) break;
    if (totalBytes + skill.bodyBytes > MAX_TOTAL_SKILL_BYTES) continue;
    selected.push(skill);
    totalBytes += skill.bodyBytes;
  }
}

export async function resolveTurnSkills(
  options: ResolveTurnSkillsOptions,
): Promise<ResolvedTurnSkills> {
  const { cwd, requestedSkills, isContinuation, reinjectDefaults = false, factoryHome } = options;
  const includeDefaults = !isContinuation || reinjectDefaults;

  if (requestedSkills !== undefined) {
    if (requestedSkills.length === 0) return { appliedSkills: [] };

    const unique: string[] = [];
    const seen = new Set<string>();
    for (const rawName of requestedSkills) {
      if (!isSafeSkillName(rawName)) {
        throw new Error(`Invalid Factory skill name: '${rawName}'.`);
      }
      if (EXCLUDED_SKILLS.has(rawName)) {
        throw new Error(`Factory skill '${rawName}' cannot be forwarded.`);
      }
      if (!seen.has(rawName)) {
        seen.add(rawName);
        unique.push(rawName);
      }
    }

    if (unique.length > MAX_SKILLS_PER_TURN) {
      throw new Error(`Too many Factory skills requested (maximum ${MAX_SKILLS_PER_TURN} per turn).`);
    }

    const discovered = await discoverInstalledSkills({ cwd, factoryHome });
    const selected: DiscoveredSkill[] = [];
    let totalBytes = 0;

    for (const name of unique) {
      const skill = discovered.get(name);
      if (!skill) {
        throw new Error(`Unknown Factory skill: '${name}'.`);
      }
      if (skill.oversized) {
        throw new Error(
          `Factory skill '${name}' exceeds the maximum size of ${MAX_SKILL_BODY_BYTES} bytes.`,
        );
      }
      totalBytes += skill.bodyBytes;
      if (totalBytes > MAX_TOTAL_SKILL_BYTES) {
        throw new Error(
          `Combined Factory skills exceed the maximum size of ${MAX_TOTAL_SKILL_BYTES} bytes.`,
        );
      }
      selected.push(skill);
    }

    if (includeDefaults) {
      appendDefaultSkills(discovered, selected, totalBytes);
    }

    return {
      appliedSkills: selected.map((s) => s.name),
      block: formatSkillsBlock(selected),
    };
  }

  if (!includeDefaults) {
    return { appliedSkills: [] };
  }

  const discovered = await discoverInstalledSkills({ cwd, factoryHome });
  const selected: DiscoveredSkill[] = [];
  appendDefaultSkills(discovered, selected, 0);

  return {
    appliedSkills: selected.map((s) => s.name),
    block: formatSkillsBlock(selected),
  };
}
