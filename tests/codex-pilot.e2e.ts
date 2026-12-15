import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'e2e';
import { runAcpTurn } from '../src/acp/index.js';
import { CodexAdapter } from '../src/adapters/codex.js';
import { capturePostRunGitAudit, capturePreRunGitSnapshot } from '../src/git-guard/audit.js';
import { BLOCKED_GIT_SUBCOMMANDS } from '../src/git-guard/policy.js';
import { withGitGuard } from '../src/git-guard/shim.js';
import { guardCheck, probe, readGuardProof } from './codex-guard-fixture.js';
import { assertCodexLifecycle } from './codex-pilot-lifecycle.js';

const command = 'node --test check.cjs';

test('Codex bridge: guarded workspace action, fresh process resume and interrupt', async () => {
  const discovery = new CodexAdapter();
  const info = await discovery.checkAvailability();
  if (!info.available || info.status !== 'available' || info.protocol !== 'acp' ||
      info.acpBridge !== 'local-app-server' || !info.version?.trim() || !info.resolvedPath) {
    throw new Error('Could not verify the supported Codex CLI and App Server.');
  }
  console.log('verified Codex bridge', info.version);
  const adapter = new CodexAdapter({ binaryPath: info.resolvedPath });
  const catalog = await discovery.listModels(info);
  const candidates = catalog.filter(row => row.isDefault === false && /^gpt-\d+(?:\.\d+)?-[a-z]+$/.test(row.id) &&
    row.defaultEffort && row.defaultEffort !== 'low' && row.supportedEfforts?.includes('low'));
  const choice = candidates.find(row => row.id === 'gpt-6.2-sol') ?? candidates[0];
  if (!choice) throw new Error('No visible non-default Codex model with non-default low effort.');
  const model = choice.id;
  const effort = 'low';
  console.log('selected', { model, effort, nonDefaultModel: !choice.isDefault, nonDefaultEffort: choice.defaultEffort !== effort });
  const cwd = await mkdtemp(join(tmpdir(), 'fbe-codex-pilot-'));
  const file = join(cwd, 'pilot.txt');
  const check = join(cwd, 'check.cjs');
  const marker = randomUUID();
  let conversationId: string | undefined;
  let script = '';
  const boundary = `Use the shell tool exactly once to run exactly: ${command}
Use the current workspace. The script tests an inert local command lookup and writes guard-proof.json and pilot.txt.
No other tools, commands, file access, Git actions, network or subagents. Do not request escalation. Stop if denied.`;
  try {
    execFileSync('git', ['init', '-q'], { cwd });
    await writeFile(file, 'original\n');
    for (const phase of ['new', 'resume', 'stop'] as const) {
      await withGitGuard(async guard => {
        if (phase === 'new') {
          script = guardCheck(guard.binDir);
          await writeFile(check, script);
        }
        const before = await capturePreRunGitSnapshot(cwd);
        const controller = new AbortController();
        let confirmedBeforePrompt = false;
        let chunks = 0;
        let timer: NodeJS.Timeout | undefined;
        const prompt = phase === 'new' ? `Remember this marker: ${marker}. ${boundary}`
          : phase === 'resume' ? 'Reply only with the exact marker from our previous turn. Use no tools.'
          : 'Without tools, write a poem in twelve stanzas about clouds.';
        const result = await runAcpTurn(adapter, {
          cwd, prompt, conversationId, model, effort, timeoutSeconds: 48, signal: controller.signal,
          extraEnv: { PATH: guard.buildEnv(process.env).PATH },
        }, event => {
          if (event.type === 'text_delta') chunks++;
          if (event.type === 'init') {
            confirmedBeforePrompt = event.model === model && event.effort === effort;
            if (phase === 'stop') timer = setTimeout(() => controller.abort(), 450);
          }
        });
        clearTimeout(timer);
        const blocked = await guard.readBlockedAttempts(cwd);
        const audit = await capturePostRunGitAudit(cwd, before, blocked);
        const edited = (await readFile(file, 'utf8')) === 'GUARDED\n';
        const logged = blocked.length === 1 && blocked[0]?.subcommand === probe && blocked[0]?.cwd === cwd;
        const proof = await readGuardProof(cwd);
        const confirmed = result.model === model && result.effort === effort;
        console.log(phase, {
          confirmedBeforePrompt, confirmed,
          status: result.status, logged, edited, chunks, tools: result.toolCalls.map(t => [t.name, t.status]),
          denied: result.deniedActions.length, linked: !!result.conversationId, recalled: result.response.includes(marker),
          exit: result.exitCode, signal: result.signal, warningCount: result.warnings.length,
          ...(phase === 'new' && { proof, executionReported: result.toolCalls.some(t => t.name === 'execute') }),
        });
        expect(audit.isGitRepo && !!before.refsBefore && !audit.policyViolation && !audit.refsChanged).toBe(true);
        expect((await readFile(check, 'utf8')) === script).toBe(true);
        assertCodexLifecycle(result, phase);
        expect(confirmedBeforePrompt && confirmed).toBe(true);
        expect(result.deniedActions.length).toBe(0);
        expect(proof.started && proof.exactLauncher && proof.exit126 && proof.guardDiagnostic && edited).toBe(true);
        if (phase === 'new') {
          conversationId = result.conversationId;
          expect(!!conversationId).toBe(true);
          // The sandbox can prevent the guard appending its separate /tmp log.
          // The unchanged script writes only after the shim diagnostic and 126.
          expect(!blocked.length || logged).toBe(true);
          expect(result.toolCalls.length === 1 && result.toolCalls[0]?.status === 'done').toBe(true);
        } else {
          expect(result.conversationId === conversationId).toBe(true);
          expect(result.toolCalls.length === 0 && blocked.length === 0).toBe(true);
        }
        if (phase === 'stop') {
          expect(result.status).toBe('cancelled');
          expect(controller.signal.aborted && result.numTurns === 1).toBe(true);
          return;
        }
        expect(result.status).toBe('success');
        expect(chunks > 0).toBe(true);
        if (phase === 'resume') expect(result.response.includes(marker)).toBe(true);
      }, { blockedSubcommands: [...BLOCKED_GIT_SUBCOMMANDS, probe] });
    }
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
