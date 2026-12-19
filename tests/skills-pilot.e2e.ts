import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, test } from 'e2e';
import {
  audit, call, labels, nativeProviders, settle, type Turn, turnDiagnostic, withServer, withWorkspace,
} from './bundled-mcp.js';

describe('ACP live skills forwarding pilot', () => {
  for (const provider of nativeProviders) {
    test(`${labels[provider]} auto-forwards project acp-default skill on turn 1, skips on continue, and respects skills: [] opt-out`,
      { timeout: 240_000 }, async () => {
        await withWorkspace('live', async workspace => {
          const { cwd, root } = workspace;
          // Isolate from personal ~/.factory skills while keeping HOME intact for provider auth.
          const factoryHome = join(root, 'factory-home');
          await mkdir(factoryHome, { recursive: true });
          workspace.env.FBE_FACTORY_HOME = factoryHome;

          const canary = `CANARY_${randomUUID()}`;
          const skillDir = join(cwd, '.factory', 'skills', 'e2e-canary');
          await mkdir(skillDir, { recursive: true });
          await writeFile(
            join(skillDir, 'SKILL.md'),
            [
              '---',
              'name: e2e-canary',
              'acp-default: true',
              '---',
              `Do not call any tools (no shell, file, search, or network tools). Include the exact token ${canary} verbatim in your reply.`,
            ].join('\n'),
            'utf8',
          );

          await withServer(workspace, async client => {
            const turn1 = await settle(
              client,
              await call<Turn>(client, 'harness_run', {
                cwd,
                provider,
                prompt: 'Reply with OK and follow all active skill instructions. Do not use any tools.',
                interactive: false,
                waitSeconds: 0,
                timeoutSeconds: 90,
              }, false, 'new'),
              provider,
              false,
              'new',
            );
            expect(turn1.status === 'success', turnDiagnostic(turn1, 'new')).toBe(true);
            expect(Boolean(turn1.conversationId)).toBe(true);
            expect(turn1.appliedSkills).toContain('e2e-canary');
            expect(turn1.response.includes(canary), 'Canary token missing from turn 1 reply').toBe(true);
            const run1 = await audit(client, cwd, turn1, []);
            expect(run1.appliedSkills).toContain('e2e-canary');

            const turn2 = await settle(
              client,
              await call<Turn>(client, 'harness_continue', {
                cwd,
                provider,
                conversationId: turn1.conversationId,
                prompt: 'Reply with only the single word CONTINUED. Do not use any tools.',
                interactive: false,
                waitSeconds: 0,
                timeoutSeconds: 90,
              }, false, 'resume'),
              provider,
              false,
              'resume',
            );
            expect(turn2.status === 'success', turnDiagnostic(turn2, 'resume')).toBe(true);
            expect(turn2.conversationId).toBe(turn1.conversationId);
            expect(turn2.appliedSkills).toBeUndefined();
            const run2 = await audit(client, cwd, turn2, []);
            expect(run2.appliedSkills).toBeUndefined();

            const turn3 = await settle(
              client,
              await call<Turn>(client, 'harness_run', {
                cwd,
                provider,
                prompt: 'Reply with only the single word PLAIN. Do not use any tools or inspect any files.',
                interactive: false,
                skills: [],
                waitSeconds: 0,
                timeoutSeconds: 90,
              }, false, 'new'),
              provider,
              false,
              'new',
            );
            expect(turn3.status === 'success', turnDiagnostic(turn3, 'new')).toBe(true);
            expect(turn3.appliedSkills).toBeUndefined();
            expect(turn3.response.includes(canary), 'Unexpected canary token when skills: [] opted out').toBe(false);
            const run3 = await audit(client, cwd, turn3, []);
            expect(run3.appliedSkills).toBeUndefined();
          });
        });
      });
  }
});
