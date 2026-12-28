import { execFile } from 'node:child_process';
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, test } from 'e2e';
import {
  assertClosed, audit, call, events, labels, nativeProviders, plugin, settle, type Turn, withServer, withWorkspace, type Workspace,
} from './bundled-mcp.js';

const exec = promisify(execFile);
const cli = join(plugin, 'bin', 'cli.mjs');

interface WirePrompt {
  sessionId: string;
  text: string;
}

async function writeSkill(skillsDir: string, name: string, content: string) {
  const dir = join(skillsDir, name);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'SKILL.md'), content, 'utf8');
}

async function seedPluginSkills(root: string) {
  const pluginsDir = join(root, '.factory', 'plugins');
  const installedDir = join(pluginsDir, 'installed_plugins');
  const cacheDir = join(pluginsDir, 'cache', 'factory-stack', '1.0.0');
  const skillsDir = join(cacheDir, 'skills');

  await mkdir(installedDir, { recursive: true });
  await writeSkill(
    skillsDir,
    'dev-workflow',
    '---\nname: dev-workflow\nacp-default: true\n---\nPLUGIN_DEV_WORKFLOW_BODY',
  );
  await writeSkill(
    skillsDir,
    'specialist-x',
    '---\nname: specialist-x\ndescription: Specialist X skill\n---\nPLUGIN_SPECIALIST_X_BODY',
  );
  await writeSkill(
    skillsDir,
    'external-harness',
    '---\nname: external-harness\nacp-default: true\n---\nFORBIDDEN_EXTERNAL_HARNESS_BODY',
  );

  await writeFile(
    join(installedDir, 'factory-stack.json'),
    JSON.stringify({
      schemaVersion: 1,
      pluginId: 'factory-stack@factory-stack',
      entry: {
        scope: 'user',
        installPath: cacheDir,
      },
    }),
    'utf8',
  );
}

async function readPrompts(root: string): Promise<WirePrompt[]> {
  const raw = await readFile(join(root, 'prompts.jsonl'), 'utf8');
  return raw.trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as WirePrompt);
}

async function runCliJson(workspace: Workspace, args: string[]) {
  const { stdout } = await exec(process.execPath, [cli, ...args], {
    cwd: workspace.root,
    env: workspace.env,
    timeout: 30_000,
  });
  return JSON.parse(stdout) as {
    status: string;
    record: { conversationId?: string; appliedSkills?: string[] };
  };
}

describe('bundled skills forwarding with simulated ACP peer', () => {
  for (const provider of nativeProviders) {
    test(`${labels[provider]} bundled MCP forwards defaults, continuation opt-in, opt-out, precedence, and rejects invalid or escaped skills`, async () => {
      await withWorkspace('fixture', async workspace => {
        const { cwd, root } = workspace;
        await writeFile(join(root, 'scenario'), 'skills');
        await seedPluginSkills(root);

        await withServer(workspace, async client => {
          // Turn 1: harness_run with skills omitted auto-forwards acp-default plugin skill only.
          const turn1 = await settle(client, await call<Turn>(client, 'harness_run', {
            cwd,
            provider,
            prompt: 'TURN_1_PROMPT',
            interactive: false,
            waitSeconds: 0,
            timeoutSeconds: 15,
          }), provider);
          expect(turn1.status).toBe('success');
          expect(turn1.response).toBe('SKILLS_OK');
          expect(turn1.appliedSkills).toEqual(['dev-workflow']);
          const run1 = await audit(client, cwd, turn1, []);
          expect(run1.appliedSkills).toEqual(['dev-workflow']);

          let prompts = await readPrompts(root);
          expect(prompts).toHaveLength(1);
          const wire0 = prompts[0]!.text;
          expect(wire0.includes('[Edit-Only Boundary]')).toBe(true);
          expect(wire0.includes('[Factory Skills: dev-workflow]')).toBe(true);
          expect(wire0.includes('## Skill: dev-workflow')).toBe(true);
          expect(wire0.includes('PLUGIN_DEV_WORKFLOW_BODY')).toBe(true);
          expect(wire0.includes('TURN_1_PROMPT')).toBe(true);
          expect(wire0.indexOf('[Edit-Only Boundary]') < wire0.indexOf('[Factory Skills: dev-workflow]')).toBe(true);
          expect(wire0.indexOf('[Factory Skills: dev-workflow]') < wire0.indexOf('TURN_1_PROMPT')).toBe(true);
          expect(wire0.includes('external-harness')).toBe(false);
          expect(wire0.includes('FORBIDDEN_EXTERNAL_HARNESS_BODY')).toBe(false);
          expect(wire0.includes('specialist-x')).toBe(false);
          expect(wire0.includes('PLUGIN_SPECIALIST_X_BODY')).toBe(false);

          // Turn 2: harness_continue with skills omitted does not re-inject acp-default.
          const turn2 = await settle(client, await call<Turn>(client, 'harness_continue', {
            cwd,
            provider,
            conversationId: turn1.conversationId,
            prompt: 'TURN_2_PROMPT',
            interactive: false,
            waitSeconds: 0,
            timeoutSeconds: 15,
          }), provider);
          expect(turn2.status).toBe('success');
          expect(turn2.conversationId).toBe(turn1.conversationId);
          expect(turn2.appliedSkills).toBeUndefined();
          const run2 = await audit(client, cwd, turn2, []);
          expect(run2.appliedSkills).toBeUndefined();

          prompts = await readPrompts(root);
          expect(prompts).toHaveLength(2);
          expect(prompts[1]!.text.includes('TURN_2_PROMPT')).toBe(true);
          expect(prompts[1]!.text.includes('[Factory Skills:')).toBe(false);
          expect(prompts[1]!.text.includes('## Skill:')).toBe(false);

          // Turn 3: harness_continue with explicit specialist skill forwards only that skill.
          const turn3 = await settle(client, await call<Turn>(client, 'harness_continue', {
            cwd,
            provider,
            conversationId: turn1.conversationId,
            prompt: 'TURN_3_PROMPT',
            skills: ['specialist-x'],
            interactive: false,
            waitSeconds: 0,
            timeoutSeconds: 15,
          }), provider);
          expect(turn3.status).toBe('success');
          expect(turn3.appliedSkills).toEqual(['specialist-x']);
          const run3 = await audit(client, cwd, turn3, []);
          expect(run3.appliedSkills).toEqual(['specialist-x']);

          prompts = await readPrompts(root);
          expect(prompts).toHaveLength(3);
          const wire2 = prompts[2]!.text;
          expect(wire2.includes('[Factory Skills: specialist-x]')).toBe(true);
          expect(wire2.includes('## Skill: specialist-x')).toBe(true);
          expect(wire2.includes('PLUGIN_SPECIALIST_X_BODY')).toBe(true);
          expect(wire2.includes('TURN_3_PROMPT')).toBe(true);
          expect(wire2.includes('dev-workflow')).toBe(false);
          expect(wire2.includes('PLUGIN_DEV_WORKFLOW_BODY')).toBe(false);

          // Turn 4: harness_run with skills: [] opts out of acp-default.
          const turn4 = await settle(client, await call<Turn>(client, 'harness_run', {
            cwd,
            provider,
            prompt: 'TURN_4_PROMPT',
            skills: [],
            interactive: false,
            waitSeconds: 0,
            timeoutSeconds: 15,
          }), provider);
          expect(turn4.status).toBe('success');
          expect(turn4.appliedSkills).toBeUndefined();
          const run4 = await audit(client, cwd, turn4, []);
          expect(run4.appliedSkills).toBeUndefined();

          prompts = await readPrompts(root);
          expect(prompts).toHaveLength(4);
          expect(prompts[3]!.text.includes('TURN_4_PROMPT')).toBe(true);
          expect(prompts[3]!.text.includes('[Factory Skills:')).toBe(false);
          expect(prompts[3]!.text.includes('## Skill:')).toBe(false);

          // Precedence: user overrides plugin, then project overrides user and plugin.
          await writeSkill(
            join(root, '.factory', 'skills'),
            'dev-workflow',
            '---\nname: dev-workflow\nacp-default: true\n---\nUSER_DEV_WORKFLOW_BODY',
          );
          const turnUser = await settle(client, await call<Turn>(client, 'harness_run', {
            cwd,
            provider,
            prompt: 'TURN_USER_PRECEDENCE',
            interactive: false,
            waitSeconds: 0,
            timeoutSeconds: 15,
          }), provider);
          expect(turnUser.status).toBe('success');
          expect(turnUser.appliedSkills).toEqual(['dev-workflow']);
          prompts = await readPrompts(root);
          expect(prompts).toHaveLength(5);
          expect(prompts[4]!.text.includes('USER_DEV_WORKFLOW_BODY')).toBe(true);
          expect(prompts[4]!.text.includes('PLUGIN_DEV_WORKFLOW_BODY')).toBe(false);

          await writeSkill(
            join(cwd, '.factory', 'skills'),
            'dev-workflow',
            '---\nname: dev-workflow\nacp-default: true\n---\nPROJECT_DEV_WORKFLOW_BODY',
          );
          const turnProject = await settle(client, await call<Turn>(client, 'harness_run', {
            cwd,
            provider,
            prompt: 'TURN_PROJECT_PRECEDENCE',
            interactive: false,
            waitSeconds: 0,
            timeoutSeconds: 15,
          }), provider);
          expect(turnProject.status).toBe('success');
          expect(turnProject.appliedSkills).toEqual(['dev-workflow']);
          prompts = await readPrompts(root);
          expect(prompts).toHaveLength(6);
          expect(prompts[5]!.text.includes('PROJECT_DEV_WORKFLOW_BODY')).toBe(true);
          expect(prompts[5]!.text.includes('USER_DEV_WORKFLOW_BODY')).toBe(false);
          expect(prompts[5]!.text.includes('PLUGIN_DEV_WORKFLOW_BODY')).toBe(false);

          // Security and validation: invalid, excluded, or missing skills error before spawning ACP peer.
          const eventsBefore = (await events(workspace)).length;
          for (const [bad, pattern] of [
            ['external-harness', /cannot be forwarded/],
            ['../escape', /Invalid Factory skill name/],
            ['missing-skill', /Unknown Factory skill/],
          ] as const) {
            const failed = await call<Turn>(client, 'harness_run', {
              cwd,
              provider,
              prompt: 'SHOULD_NOT_RUN',
              skills: [bad],
              interactive: false,
              timeoutSeconds: 15,
            }, true);
            expect(failed.status).toBe('error');
            expect(failed.error ?? '').toMatch(pattern);
          }
          expect((await readPrompts(root))).toHaveLength(6);
          expect((await events(workspace)).length).toBe(eventsBefore);

          // Symlink escaping the skills root is ignored during auto-discovery and refused when requested.
          const outsideSkill = join(root, 'outside-secret.md');
          await writeFile(
            outsideSkill,
            '---\nname: escaped\nacp-default: true\n---\nESCAPED_SECRET_BODY',
            'utf8',
          );
          const escapedDir = join(cwd, '.factory', 'skills', 'escaped');
          await mkdir(escapedDir, { recursive: true });
          await symlink(outsideSkill, join(escapedDir, 'SKILL.md'));

          const turnSymlinkCheck = await settle(client, await call<Turn>(client, 'harness_run', {
            cwd,
            provider,
            prompt: 'TURN_SYMLINK_CHECK',
            interactive: false,
            waitSeconds: 0,
            timeoutSeconds: 15,
          }), provider);
          expect(turnSymlinkCheck.status).toBe('success');
          expect(turnSymlinkCheck.appliedSkills).toEqual(['dev-workflow']);
          prompts = await readPrompts(root);
          expect(prompts).toHaveLength(7);
          expect(prompts[6]!.text.includes('ESCAPED_SECRET_BODY')).toBe(false);
          expect(prompts[6]!.text.includes('## Skill: escaped')).toBe(false);

          const eventsBeforeEscape = (await events(workspace)).length;
          const escapeErr = await call<Turn>(client, 'harness_run', {
            cwd,
            provider,
            prompt: 'SHOULD_NOT_RUN_ESCAPED',
            skills: ['escaped'],
            interactive: false,
            timeoutSeconds: 15,
          }, true);
          expect(escapeErr.status).toBe('error');
          expect(escapeErr.error ?? '').toMatch(/Unknown Factory skill/);
          expect((await readPrompts(root))).toHaveLength(7);
          expect((await events(workspace)).length).toBe(eventsBeforeEscape);
        });

        await assertClosed(workspace);
      });
    });

    test(`${labels[provider]} bundled CLI forwards defaults, respects --no-skills and --skill, and skips defaults on continue`, async () => {
      await withWorkspace('fixture', async workspace => {
        const { cwd, root } = workspace;
        await writeFile(join(root, 'scenario'), 'skills');
        await seedPluginSkills(root);

        const first = await runCliJson(workspace, [
          'run', '--provider', provider, '--cwd', cwd, '--json', '--', 'CLI_TURN_1',
        ]);
        expect(first.status).toBe('success');
        expect(first.record.appliedSkills).toEqual(['dev-workflow']);
        expect(Boolean(first.record.conversationId)).toBe(true);

        const noSkills = await runCliJson(workspace, [
          'run', '--provider', provider, '--cwd', cwd, '--no-skills', '--json', '--', 'CLI_TURN_2',
        ]);
        expect(noSkills.status).toBe('success');
        expect(noSkills.record.appliedSkills).toBeUndefined();

        const explicit = await runCliJson(workspace, [
          'run', '--provider', provider, '--cwd', cwd, '--skill', 'specialist-x', '--json', '--', 'CLI_TURN_3',
        ]);
        expect(explicit.status).toBe('success');
        expect(explicit.record.appliedSkills).toEqual(['specialist-x', 'dev-workflow']);

        const continued = await runCliJson(workspace, [
          'continue', '-c', first.record.conversationId!, '--provider', provider, '--cwd', cwd, '--json', '--', 'CLI_TURN_4',
        ]);
        expect(continued.status).toBe('success');
        expect(continued.record.conversationId).toBe(first.record.conversationId);
        expect(continued.record.appliedSkills).toBeUndefined();

        const prompts = await readPrompts(root);
        expect(prompts).toHaveLength(4);

        expect(prompts[0]!.text.includes('[Factory Skills: dev-workflow]')).toBe(true);
        expect(prompts[0]!.text.includes('## Skill: dev-workflow')).toBe(true);
        expect(prompts[0]!.text.includes('PLUGIN_DEV_WORKFLOW_BODY')).toBe(true);
        expect(prompts[0]!.text.includes('CLI_TURN_1')).toBe(true);
        expect(prompts[0]!.text.includes('external-harness')).toBe(false);
        expect(prompts[0]!.text.includes('specialist-x')).toBe(false);

        expect(prompts[1]!.text.includes('CLI_TURN_2')).toBe(true);
        expect(prompts[1]!.text.includes('[Factory Skills:')).toBe(false);

        expect(prompts[2]!.text.includes('[Factory Skills: specialist-x, dev-workflow]')).toBe(true);
        expect(prompts[2]!.text.includes('## Skill: specialist-x')).toBe(true);
        expect(prompts[2]!.text.includes('PLUGIN_SPECIALIST_X_BODY')).toBe(true);
        expect(prompts[2]!.text.includes('## Skill: dev-workflow')).toBe(true);
        expect(prompts[2]!.text.includes('PLUGIN_DEV_WORKFLOW_BODY')).toBe(true);
        expect(prompts[2]!.text.includes('CLI_TURN_3')).toBe(true);

        expect(prompts[3]!.text.includes('CLI_TURN_4')).toBe(true);
        expect(prompts[3]!.text.includes('[Factory Skills:')).toBe(false);

        await assertClosed(workspace);
      });
    });
  }
});
