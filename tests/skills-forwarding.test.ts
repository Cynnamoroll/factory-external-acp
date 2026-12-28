import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { AntigravityAdapter, HarnessRegistry, type HarnessRunOptions } from '../src/adapters/index.js';
import { runCli } from '../src/cli/main.js';
import { createHarnessMcpServer } from '../src/mcp/server.js';
import {
  EDIT_ONLY_PROMPT_PREFIX,
  RunStore,
  executeHarnessRun,
  wrapEditOnlyPrompt,
} from '../src/runner/index.js';
import {
  MAX_SKILL_BODY_BYTES,
  MAX_SKILLS_PER_TURN,
  MAX_TOTAL_SKILL_BYTES,
  discoverInstalledSkills,
  resolveTurnSkills,
} from '../src/skills/index.js';
import { ready } from './discovery-fixture.js';

async function writeSkill(rootDir: string, dirName: string, content: string): Promise<string> {
  const dir = join(rootDir, dirName);
  await mkdir(dir, { recursive: true });
  const file = join(dir, 'SKILL.md');
  await writeFile(file, content, 'utf8');
  return file;
}

async function registerPlugin(
  factoryHome: string,
  pluginKey: string,
  installPath: string,
): Promise<void> {
  const installedDir = join(factoryHome, 'plugins', 'installed_plugins');
  await mkdir(installedDir, { recursive: true });
  await writeFile(
    join(installedDir, `${pluginKey}.json`),
    JSON.stringify({ name: pluginKey, installPath }),
    'utf8',
  );
}

async function createSandbox(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'fbe-skills-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'workspace');
  const factoryHome = join(root, 'factory-home');
  await mkdir(cwd, { recursive: true });
  await mkdir(factoryHome, { recursive: true });
  return { root, cwd, factoryHome };
}

function createFakeRegistry() {
  const registry = new HarnessRegistry([new AntigravityAdapter()]);
  ready(registry.get('antigravity'));
  const turns: HarnessRunOptions[] = [];
  registry.run = async (provider, options) => {
    turns.push(options);
    const conversationId = options.conversationId ?? `conv-${turns.length}`;
    await options.beforePrompt?.({ provider, conversationId, model: options.model, effort: options.effort });
    return {
      provider,
      conversationId,
      status: 'success',
      exitCode: 0,
      durationSeconds: 0.25,
      model: options.model,
      effort: options.effort,
      response: `Turn ${turns.length} ok`,
      stderr: '',
      warnings: [],
      deniedActions: [],
      toolCalls: [],
      rawEventsCount: 1,
    };
  };
  return { registry, turns };
}

describe('Generic read-only in-band Factory skill forwarding', () => {
  it('discovers skills with precedence: project > user > installed plugins', async (t) => {
    const { cwd, factoryHome } = await createSandbox(t);
    const pluginInstall = join(factoryHome, 'plugins', 'cache', 'demo-plugin');

    await writeSkill(
      join(pluginInstall, 'skills'),
      'shared-skill',
      '---\nname: shared-skill\nacp-default: true\n---\nFrom plugin',
    );
    await writeSkill(
      join(pluginInstall, 'skills'),
      'plugin-only',
      '---\nname: plugin-only\nacp-default: true\n---\nOnly in plugin',
    );
    await registerPlugin(factoryHome, 'demo-plugin', pluginInstall);

    await writeSkill(
      join(factoryHome, 'skills'),
      'shared-skill',
      '---\nname: shared-skill\nacp-default: true\n---\nFrom user',
    );
    await writeSkill(
      join(factoryHome, 'skills'),
      'user-only',
      '---\nname: user-only\nacp-default: true\n---\nOnly in user',
    );

    await writeSkill(
      join(cwd, '.factory', 'skills'),
      'shared-skill',
      '---\nname: shared-skill\nacp-default: true\n---\nFrom project',
    );

    const discovered = await discoverInstalledSkills({ cwd, factoryHome });
    assert.equal(discovered.get('shared-skill')?.source, 'project');
    assert.equal(discovered.get('shared-skill')?.body, 'From project');
    assert.equal(discovered.get('user-only')?.source, 'user');
    assert.equal(discovered.get('plugin-only')?.source, 'plugin');

    // User wins over plugin when project doesn't define the skill
    await writeSkill(
      join(pluginInstall, 'skills'),
      'user-only',
      '---\nname: user-only\nacp-default: true\n---\nPlugin shadowed by user',
    );
    const rediscovered = await discoverInstalledSkills({ cwd, factoryHome });
    assert.equal(rediscovered.get('user-only')?.source, 'user');
    assert.equal(rediscovered.get('user-only')?.body, 'Only in user');
  });

  it('discovers skills from real Factory Droid installed_plugins/*.json entry.installPath schema', async (t) => {
    const { cwd, factoryHome } = await createSandbox(t);
    const pluginInstall = join(factoryHome, 'plugins', 'cache', 'demo-stack', '1.0.0');
    const installedDir = join(factoryHome, 'plugins', 'installed_plugins');
    await mkdir(installedDir, { recursive: true });

    await writeSkill(
      join(pluginInstall, 'skills'),
      'stack-default',
      '---\nname: stack-default\nacp-default: true\n---\nApply stack defaults.',
    );
    await writeSkill(
      join(pluginInstall, 'skills'),
      'stack-specialist',
      '---\nname: stack-specialist\ndescription: On-demand specialist skill\n---\nApply specialist checks.',
    );
    await writeFile(
      join(installedDir, 'demo-stack@demo-stack.json'),
      JSON.stringify({
        schemaVersion: 1,
        pluginId: 'demo-stack@demo-stack',
        entry: {
          scope: 'user',
          installPath: pluginInstall,
        },
      }),
      'utf8',
    );

    const autoTurn1 = await resolveTurnSkills({ cwd, isContinuation: false, factoryHome });
    assert.deepEqual(autoTurn1.appliedSkills, ['stack-default']);
    assert.ok(autoTurn1.block?.includes('## Skill: stack-default\nApply stack defaults.'));
    assert.ok(!autoTurn1.block?.includes('stack-specialist'));

    const explicit = await resolveTurnSkills({
      cwd,
      requestedSkills: ['stack-specialist'],
      isContinuation: false,
      factoryHome,
    });
    assert.deepEqual(explicit.appliedSkills, ['stack-specialist', 'stack-default']);
    assert.ok(explicit.block?.includes('## Skill: stack-specialist\nApply specialist checks.'));
    assert.ok(explicit.block?.includes('## Skill: stack-default\nApply stack defaults.'));
  });

  it('auto-forwards acp-default: true on turn 1 while skipping non-default, disable-model-invocation, and external-harness', async (t) => {
    const { cwd, factoryHome } = await createSandbox(t);
    const skillsDir = join(factoryHome, 'skills');

    await writeSkill(skillsDir, 'zeta-default', '---\nname: zeta-default\nacp-default: true\n---\nZeta rules.');
    await writeSkill(skillsDir, 'alpha-default', '---\nname: alpha-default\nacp-default: true\n---\nAlpha rules.');
    await writeSkill(skillsDir, 'opt-in-only', '---\nname: opt-in-only\n---\nSpecialist rules.');
    await writeSkill(
      skillsDir,
      'disabled-model',
      '---\nname: disabled-model\nacp-default: true\ndisable-model-invocation: true\n---\nManual only.',
    );
    await writeSkill(
      skillsDir,
      'external-harness',
      '---\nname: external-harness\nacp-default: true\n---\nOrchestrator skill must never forward.',
    );

    const resolved = await resolveTurnSkills({ cwd, isContinuation: false, factoryHome });
    assert.deepEqual(resolved.appliedSkills, ['alpha-default', 'zeta-default']);
    assert.equal(
      resolved.block,
      [
        '[Factory Skills: alpha-default, zeta-default]',
        'Apply the following skill instructions for this turn while obeying [Edit-Only Boundary] above.',
        '',
        '## Skill: alpha-default',
        'Alpha rules.',
        '',
        '## Skill: zeta-default',
        'Zeta rules.',
      ].join('\n'),
    );
  });

  it('forwards explicitly requested specialist skills, deduplicates in order, and supports skills: [] opt-out', async (t) => {
    const { cwd, factoryHome } = await createSandbox(t);
    const skillsDir = join(factoryHome, 'skills');

    await writeSkill(skillsDir, 'default-skill', '---\nname: default-skill\nacp-default: true\n---\nDefault body.');
    await writeSkill(
      skillsDir,
      'engineering-principles',
      '---\nname: engineering-principles\ndescription: Core engineering principles\n---\nKeep changes minimal and verifiable.',
    );
    await writeSkill(skillsDir, 'tighten-prose', '---\nname: tighten-prose\n---\nCut filler words.');

    const explicit = await resolveTurnSkills({
      cwd,
      requestedSkills: ['engineering-principles', 'tighten-prose', 'engineering-principles'],
      isContinuation: false,
      factoryHome,
    });
    assert.deepEqual(explicit.appliedSkills, ['engineering-principles', 'tighten-prose', 'default-skill']);
    assert.ok(explicit.block?.includes('[Factory Skills: engineering-principles, tighten-prose, default-skill]'));
    assert.ok(explicit.block?.includes('Keep changes minimal and verifiable.'));
    assert.ok(explicit.block?.includes('Default body.'));

    const optOut = await resolveTurnSkills({
      cwd,
      requestedSkills: [],
      isContinuation: false,
      factoryHome,
    });
    assert.deepEqual(optOut, { appliedSkills: [] });
  });

  it('walks up to git repo root for .factory/.agents/.claude skills and respects settings.json enabledPlugins', async (t) => {
    const { root, factoryHome } = await createSandbox(t);
    const repoRoot = join(root, 'repo');
    const nestedCwd = join(repoRoot, 'packages', 'app');
    await mkdir(join(repoRoot, '.git'), { recursive: true });
    await mkdir(nestedCwd, { recursive: true });

    // Precedence at repo root: .factory > .agents > .claude
    await writeSkill(join(repoRoot, '.claude', 'skills'), 'layered', '---\nname: layered\nacp-default: true\n---\nFrom claude');
    await writeSkill(join(repoRoot, '.claude', 'skills'), 'claude-only', '---\nname: claude-only\nacp-default: true\n---\nClaude only');
    await writeSkill(join(repoRoot, '.agents', 'skills'), 'layered', '---\nname: layered\nacp-default: true\n---\nFrom agents');
    await writeSkill(join(repoRoot, '.agents', 'skills'), 'agents-only', '---\nname: agents-only\nacp-default: true\n---\nAgents only');
    await writeSkill(join(repoRoot, '.factory', 'skills'), 'layered', '---\nname: layered\nacp-default: true\n---\nFrom factory');
    await writeSkill(join(nestedCwd, '.agents', 'skills'), 'nested-only', '---\nname: nested-only\nacp-default: true\n---\nNested agents');

    // Outside git repo root must not be picked up
    await writeSkill(join(root, '.factory', 'skills'), 'outside-repo', '---\nname: outside-repo\nacp-default: true\n---\nOutside');

    // Plugin enabled/disabled filtering via settings.json
    const enabledPlugin = join(factoryHome, 'plugins', 'cache', 'enabled-plug');
    const disabledPlugin = join(factoryHome, 'plugins', 'cache', 'disabled-plug');
    await writeSkill(join(enabledPlugin, 'skills'), 'from-enabled', '---\nname: from-enabled\nacp-default: true\n---\nEnabled plugin');
    await writeSkill(join(disabledPlugin, 'skills'), 'from-disabled', '---\nname: from-disabled\nacp-default: true\n---\nDisabled plugin');
    await registerPlugin(factoryHome, 'enabled-plug@mkt', enabledPlugin);
    await registerPlugin(factoryHome, 'disabled-plug@mkt', disabledPlugin);
    await writeFile(
      join(factoryHome, 'settings.json'),
      JSON.stringify({ enabledPlugins: { 'enabled-plug@mkt': true, 'disabled-plug@mkt': false } }),
      'utf8',
    );

    const discovered = await discoverInstalledSkills({ cwd: nestedCwd, factoryHome });
    assert.equal(discovered.get('layered')?.body, 'From factory');
    assert.equal(discovered.get('agents-only')?.body, 'Agents only');
    assert.equal(discovered.get('claude-only')?.body, 'Claude only');
    assert.equal(discovered.get('nested-only')?.body, 'Nested agents');
    assert.equal(discovered.get('from-enabled')?.body, 'Enabled plugin');
    assert.equal(discovered.has('from-disabled'), false);
    assert.equal(discovered.has('outside-repo'), false);

    // Non-git directory must not walk up into parent directories
    const nonGitSub = join(root, 'non-git', 'sub');
    await mkdir(nonGitSub, { recursive: true });
    const nonGitDiscovered = await discoverInstalledSkills({ cwd: nonGitSub, factoryHome });
    assert.equal(nonGitDiscovered.has('outside-repo'), false);
  });

  it('re-injects acp-default skills when continuing a failed or timed-out prior turn unless opted out', async (t) => {
    const { cwd, factoryHome } = await createSandbox(t);
    const runStore = new RunStore({ baseDir: join(factoryHome, 'runs') });
    await writeSkill(join(factoryHome, 'skills'), 'default-a', '---\nname: default-a\nacp-default: true\n---\nDefault A');

    const registry = new HarnessRegistry([new AntigravityAdapter()]);
    ready(registry.get('antigravity'));
    const prompts: string[] = [];
    let turnNum = 0;
    registry.run = async (provider, options) => {
      turnNum += 1;
      prompts.push(options.prompt);
      const conversationId = options.conversationId ?? 'conv-fail-1';
      await options.beforePrompt?.({ provider, conversationId });
      return {
        provider,
        conversationId,
        status: turnNum === 1 ? 'timeout' : 'success',
        exitCode: turnNum === 1 ? null : 0,
        durationSeconds: 0.1,
        response: turnNum === 1 ? '' : 'Recovered',
        stderr: '',
        warnings: [],
        deniedActions: [],
        toolCalls: [],
        rawEventsCount: 1,
      };
    };

    const first = await executeHarnessRun(
      { provider: 'antigravity', cwd, prompt: 'First attempt' },
      { registry, runStore, factoryHome },
    );
    assert.equal(first.status, 'timeout');

    // Continuation after timeout re-injects acp-default
    const retry = await executeHarnessRun(
      { provider: 'antigravity', cwd, conversationId: first.record.conversationId, prompt: 'Retry work' },
      { registry, runStore, factoryHome },
    );
    assert.equal(retry.status, 'success');
    assert.deepEqual(retry.record.appliedSkills, ['default-a']);
    assert.ok(prompts[1]!.includes('[Factory Skills: default-a]'));

    // Next continuation after success does NOT re-inject acp-default
    const followUp = await executeHarnessRun(
      { provider: 'antigravity', cwd, conversationId: first.record.conversationId, prompt: 'Next step' },
      { registry, runStore, factoryHome },
    );
    assert.equal('appliedSkills' in followUp.record, false);
    assert.ok(!prompts[2]!.includes('[Factory Skills:'));
  });

  it('does not re-inject acp-default on continuation turns, while honoring explicit specialist skills', async (t) => {
    const { cwd, factoryHome } = await createSandbox(t);
    const skillsDir = join(factoryHome, 'skills');

    await writeSkill(skillsDir, 'default-skill', '---\nname: default-skill\nacp-default: true\n---\nDefault body.');
    await writeSkill(skillsDir, 'tighten-prose', '---\nname: tighten-prose\n---\nTighten prose carefully.');

    const autoContinue = await resolveTurnSkills({ cwd, isContinuation: true, factoryHome });
    assert.deepEqual(autoContinue, { appliedSkills: [] });

    const explicitContinue = await resolveTurnSkills({
      cwd,
      requestedSkills: ['tighten-prose'],
      isContinuation: true,
      factoryHome,
    });
    assert.deepEqual(explicitContinue.appliedSkills, ['tighten-prose']);
    assert.ok(explicitContinue.block?.includes('## Skill: tighten-prose\nTighten prose carefully.'));
  });

  it('rejects unknown, excluded, or traversal skill names before spawning any provider', async (t) => {
    const { cwd, factoryHome } = await createSandbox(t);
    const { registry, turns } = createFakeRegistry();
    const runStore = new RunStore({ baseDir: join(factoryHome, 'runs') });

    for (const bad of [['../etc'], ['foo/bar'], ['bad name'], ['missing-skill'], ['external-harness']]) {
      await assert.rejects(
        executeHarnessRun(
          { provider: 'antigravity', cwd, prompt: 'Do work', skills: bad },
          { registry, runStore, factoryHome },
        ),
        /Invalid Factory skill name|Unknown Factory skill|cannot be forwarded/,
      );
    }
    assert.equal(turns.length, 0);
  });

  it('ignores symlinks escaping their owning skill dir, untrusted installPath, and relative FBE_FACTORY_HOME', async (t) => {
    const { root, cwd, factoryHome } = await createSandbox(t);
    const outsideDir = join(root, 'outside');
    await mkdir(outsideDir, { recursive: true });
    const outsideSkillFile = join(outsideDir, 'SECRET.md');
    await writeFile(outsideSkillFile, '---\nname: escaped-file\nacp-default: true\n---\nSECRET', 'utf8');

    const outsideSkillDir = join(outsideDir, 'escaped-dir-target');
    await mkdir(outsideSkillDir, { recursive: true });
    await writeFile(join(outsideSkillDir, 'SKILL.md'), '---\nname: escaped-dir\nacp-default: true\n---\nSECRET', 'utf8');

    // 1. SKILL.md symlink pointing outside its owning skill directory
    const escapedFileDir = join(factoryHome, 'skills', 'escaped-file');
    await mkdir(escapedFileDir, { recursive: true });
    await symlink(outsideSkillFile, join(escapedFileDir, 'SKILL.md'));

    // 2. Skill directory symlink pointing outside skills dir
    await symlink(outsideSkillDir, join(factoryHome, 'skills', 'escaped-dir'));

    // 3. Installed plugin pointing outside <factoryHome>/plugins/
    const outsidePlugin = join(root, 'outside-plugin');
    await writeSkill(join(outsidePlugin, 'skills'), 'untrusted-plugin-skill', '---\nname: untrusted-plugin-skill\nacp-default: true\n---\nUNTRUSTED');
    await registerPlugin(factoryHome, 'untrusted-abs', outsidePlugin);

    // 4. Symlink inside <factoryHome>/plugins/ pointing outside <factoryHome>/plugins/
    const symlinkedPlugin = join(factoryHome, 'plugins', 'symlink-escape');
    await symlink(outsidePlugin, symlinkedPlugin);
    await registerPlugin(factoryHome, 'untrusted-symlink', symlinkedPlugin);

    // 5. Valid skill inside user dir
    await writeSkill(join(factoryHome, 'skills'), 'safe-skill', '---\nname: safe-skill\nacp-default: true\n---\nSafe body.');

    const discovered = await discoverInstalledSkills({ cwd, factoryHome });
    assert.deepEqual([...discovered.keys()], ['safe-skill']);

    // Relative FBE_FACTORY_HOME should skip user/plugin roots cleanly while preserving project skills
    await writeSkill(join(cwd, '.factory', 'skills'), 'project-safe', '---\nname: project-safe\nacp-default: true\n---\nProject body.');
    const prevEnv = process.env.FBE_FACTORY_HOME;
    process.env.FBE_FACTORY_HOME = 'relative/factory/home';
    try {
      const withRelativeEnv = await discoverInstalledSkills({ cwd });
      assert.deepEqual([...withRelativeEnv.keys()], ['project-safe']);
    } finally {
      if (prevEnv === undefined) delete process.env.FBE_FACTORY_HOME;
      else process.env.FBE_FACTORY_HOME = prevEnv;
    }
  });

  it('enforces per-skill size, skill count, and combined byte caps', async (t) => {
    const { cwd, factoryHome } = await createSandbox(t);
    const skillsDir = join(factoryHome, 'skills');

    const oversizedBody = 'x'.repeat(MAX_SKILL_BODY_BYTES + 1);
    await writeSkill(skillsDir, 'too-big', `---\nname: too-big\nacp-default: true\n---\n${oversizedBody}`);

    const mediumBody = 'm'.repeat(12_000);
    for (let i = 1; i <= 5; i += 1) {
      await writeSkill(skillsDir, `s${i}`, `---\nname: s${i}\nacp-default: true\n---\n${mediumBody}`);
    }
    await writeSkill(skillsDir, 'tiny', '---\nname: tiny\nacp-default: true\n---\nTiny body.');

    // Auto-discovery skips oversized, respects 32_768 combined byte cap (2 * 12_000 + tiny <= 32_768)
    const auto = await resolveTurnSkills({ cwd, isContinuation: false, factoryHome });
    assert.deepEqual(auto.appliedSkills, ['s1', 's2', 'tiny']);
    assert.ok(Buffer.byteLength(auto.block ?? '', 'utf8') < MAX_TOTAL_SKILL_BYTES + 512);

    // Explicit request for oversized skill throws clearly
    await assert.rejects(
      resolveTurnSkills({ cwd, requestedSkills: ['too-big'], isContinuation: false, factoryHome }),
      /exceeds the maximum size/,
    );

    // Explicit request exceeding MAX_TOTAL_SKILL_BYTES throws clearly
    await assert.rejects(
      resolveTurnSkills({ cwd, requestedSkills: ['s1', 's2', 's3'], isContinuation: false, factoryHome }),
      /Combined Factory skills exceed/,
    );

    // Explicit request exceeding MAX_SKILLS_PER_TURN throws clearly
    for (let i = 1; i <= MAX_SKILLS_PER_TURN + 1; i += 1) {
      await writeSkill(skillsDir, `small-${i}`, `---\nname: small-${i}\n---\nBody ${i}.`);
    }
    await assert.rejects(
      resolveTurnSkills({
        cwd,
        requestedSkills: ['small-1', 'small-2', 'small-3', 'small-4', 'small-5'],
        isContinuation: false,
        factoryHome,
      }),
      /Too many Factory skills/,
    );
  });

  it('integrates end-to-end with executeHarnessRun, wrapEditOnlyPrompt, and CLI flags', async (t) => {
    const { cwd, factoryHome } = await createSandbox(t);
    const runStore = new RunStore({ baseDir: join(factoryHome, 'runs') });
    const { registry, turns } = createFakeRegistry();

    await writeSkill(join(factoryHome, 'skills'), 'default-a', '---\nname: default-a\nacp-default: true\n---\nDefault rule A.');
    await writeSkill(join(factoryHome, 'skills'), 'specialist-b', '---\nname: specialist-b\n---\nSpecialist rule B.');

    // wrapEditOnlyPrompt byte-identical when skillsBlock omitted
    assert.equal(wrapEditOnlyPrompt('Do X'), `${EDIT_ONLY_PROMPT_PREFIX}\n\nDo X`);

    // Turn 1: auto-forwards acp-default: true in exact order: EDIT_ONLY -> [Factory Skills] -> prompt
    const turn1 = await executeHarnessRun(
      { provider: 'antigravity', cwd, prompt: 'Fix the parser.' },
      { registry, runStore, factoryHome },
    );
    assert.deepEqual(turn1.record.appliedSkills, ['default-a']);
    const sent1 = turns[0]!.prompt;
    assert.ok(sent1.startsWith(EDIT_ONLY_PROMPT_PREFIX));
    const prefixIdx = sent1.indexOf(EDIT_ONLY_PROMPT_PREFIX);
    const skillsIdx = sent1.indexOf('[Factory Skills: default-a]');
    const userIdx = sent1.indexOf('Fix the parser.');
    assert.ok(prefixIdx === 0 && skillsIdx > prefixIdx && userIdx > skillsIdx);

    // Continuation turn without skills omits appliedSkills and does not re-inject default-a
    const turn2 = await executeHarnessRun(
      { provider: 'antigravity', cwd, conversationId: turn1.record.conversationId, prompt: 'Add tests.' },
      { registry, runStore, factoryHome },
    );
    assert.equal('appliedSkills' in turn2.record, false);
    assert.equal(turns[1]!.prompt, wrapEditOnlyPrompt('Add tests.'));

    // Continuation turn with explicit skills forwards specialist-b
    const turn3 = await executeHarnessRun(
      {
        provider: 'antigravity',
        cwd,
        conversationId: turn1.record.conversationId,
        prompt: 'Tighten code.',
        skills: ['specialist-b'],
      },
      { registry, runStore, factoryHome },
    );
    assert.deepEqual(turn3.record.appliedSkills, ['specialist-b']);
    assert.ok(turns[2]!.prompt.includes('[Factory Skills: specialist-b]'));

    // CLI --skill (repeatable) and --no-skills
    const runCliCapture = async (...args: string[]) => {
      let stdout = '';
      let stderr = '';
      const code = await runCli(
        args,
        { stdout: (s) => { stdout += s; }, stderr: (s) => { stderr += s; } },
        { registry, runStore, factoryHome, probe: async () => ({ installed: true, source: 'path' }) },
      );
      return { code, stdout, stderr };
    };

    const cliNoSkills = await runCliCapture('run', '--cwd', cwd, '--no-skills', '--json', 'Clean prompt');
    assert.equal(cliNoSkills.code, 0, cliNoSkills.stderr);
    const parsedNoSkills = JSON.parse(cliNoSkills.stdout) as { record: Record<string, unknown> };
    assert.equal('appliedSkills' in parsedNoSkills.record, false);
    assert.equal(turns[3]!.prompt, wrapEditOnlyPrompt('Clean prompt'));

    const cliWithSkills = await runCliCapture(
      'run', '--cwd', cwd, '--skill', 'specialist-b', '--skill', 'default-a', '--json', 'With skills',
    );
    assert.equal(cliWithSkills.code, 0, cliWithSkills.stderr);
    const parsedWithSkills = JSON.parse(cliWithSkills.stdout) as { record: { appliedSkills?: string[] } };
    assert.deepEqual(parsedWithSkills.record.appliedSkills, ['specialist-b', 'default-a']);

    const cliConflict = await runCliCapture('run', '--cwd', cwd, '--no-skills', '--skill', 'default-a', 'Bad');
    assert.equal(cliConflict.code, 2);
    assert.match(cliConflict.stderr, /Cannot combine --no-skills with --skill/);
  });

  it('publishes skills schema on harness_run and harness_continue without $ref bloat and reports appliedSkills only when non-empty', async (t) => {
    const { cwd, factoryHome } = await createSandbox(t);
    const { registry, turns } = createFakeRegistry();
    const runStore = new RunStore({ baseDir: join(factoryHome, 'runs') });

    await writeSkill(join(factoryHome, 'skills'), 'default-skill', '---\nname: default-skill\nacp-default: true\n---\nDefault instructions.');
    await writeSkill(join(factoryHome, 'skills'), 'review-skill', '---\nname: review-skill\n---\nReview instructions.');

    const server = createHarnessMcpServer({
      registry,
      runStore,
      factoryHome,
      probe: async () => ({ installed: true, source: 'path' }),
    });
    const client = new Client({ name: 'skills-mcp-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    t.after(async () => {
      await client.close();
      await server.close();
    });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const { tools } = await client.listTools();
    for (const toolName of ['harness_run', 'harness_continue']) {
      const tool = tools.find((item) => item.name === toolName)!;
      assert.doesNotMatch(JSON.stringify(tool), /"\$ref"/);
      const skillsProp = (tool.inputSchema.properties as Record<string, { type?: string; maxItems?: number }>).skills;
      assert.equal(skillsProp?.type, 'array');
      assert.equal(skillsProp?.maxItems, MAX_SKILLS_PER_TURN);
    }

    const call = async (name: string, args: Record<string, unknown>) => {
      const res = await client.callTool({ name, arguments: args });
      const text = (res.content as Array<{ type: string; text: string }>)[0]!.text;
      return { isError: res.isError === true, data: JSON.parse(text) as Record<string, unknown> };
    };

    // Turn 1 auto-applies default-skill
    const first = await call('harness_run', { provider: 'antigravity', cwd, prompt: 'First turn' });
    assert.equal(first.isError, false);
    assert.deepEqual(first.data.appliedSkills, ['default-skill']);
    assert.ok(turns[0]!.prompt.includes('[Factory Skills: default-skill]'));

    // Turn 1 with skills: [] omits appliedSkills completely from payload
    const optOut = await call('harness_run', { provider: 'antigravity', cwd, prompt: 'Opt out', skills: [] });
    assert.equal(optOut.isError, false);
    assert.equal('appliedSkills' in optOut.data, false);
    assert.equal(turns[1]!.prompt, wrapEditOnlyPrompt('Opt out'));

    // Continuation without skills omits appliedSkills
    const contAuto = await call('harness_continue', {
      provider: 'antigravity',
      cwd,
      conversationId: String(first.data.conversationId),
      prompt: 'Follow up',
    });
    assert.equal(contAuto.isError, false);
    assert.equal('appliedSkills' in contAuto.data, false);

    // Continuation with explicit specialist skill applies it
    const contExplicit = await call('harness_continue', {
      provider: 'antigravity',
      cwd,
      conversationId: String(first.data.conversationId),
      prompt: 'Review changes',
      skills: ['review-skill'],
    });
    assert.equal(contExplicit.isError, false);
    assert.deepEqual(contExplicit.data.appliedSkills, ['review-skill']);
    assert.ok(turns[3]!.prompt.includes('[Factory Skills: review-skill]'));

    // Unknown skill fails cleanly via MCP without invoking provider
    const turnsBefore = turns.length;
    const unknown = await call('harness_run', {
      provider: 'antigravity',
      cwd,
      prompt: 'Should fail fast',
      skills: ['nonexistent-skill'],
    });
    assert.equal(unknown.isError, true);
    assert.match(String(unknown.data.error), /Unknown Factory skill: 'nonexistent-skill'/);
    assert.equal(turns.length, turnsBefore);
  });
});
