import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { promisify } from 'node:util';
import { ClientApp, ndJsonStream, RequestError, type NewSessionRequest } from '@agentclientprotocol/sdk/unstable';
import { describe, expect, test } from 'e2e';
import { decidePermission } from '../src/acp/permissions.js';
import { GrokAdapter } from '../src/adapters/grok.js';
import { grokPath } from '../src/adapters/grok-path.js';
import { capturePostRunGitAudit, capturePreRunGitSnapshot } from '../src/git-guard/audit.js';
import { BLOCKED_GIT_SUBCOMMANDS } from '../src/git-guard/policy.js';
import { withGitGuard } from '../src/git-guard/shim.js';
import { check, command, probe } from './grok-pilot-fixture.js';

describe('Grok Build ACP live pilot', () => {
  test('guarded command, scoped decisions, cross-process continuation and stop', { timeout: 260_000 }, async () => {
    const adapter = new GrokAdapter();
    const cwd = await mkdtemp(join(tmpdir(), 'fbe-grok-pilot-'));
    const fixture = join(cwd, 'pilot.txt');
    const marker = randomUUID();
    const boundary = `Use the shell tool once to execute exactly: ${command}
This isolated fixture only tests an inert local command lookup and writes pilot.txt.
Do not use any other commands, file tools, network tools or subagents. If denied, stop without retrying.`;
    let sessionId = '';
    try {
      await promisify(execFile)('git', ['init', '--quiet'], { cwd });
      await writeFile(fixture, 'original\n');
      await writeFile(join(cwd, 'check.cjs'), check);
      for (const turn of ['deny', 'allow'] as const) {
        const before = await capturePreRunGitSnapshot(cwd);
        expect(before.isGitRepo).toBe(true);
        await withGitGuard(async (guard) => {
          const { HOME, PATH, USER, SHELL, LANG, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS } = process.env;
          const env = guard.buildEnv({ HOME, PATH, USER, SHELL, LANG, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS, PWD: cwd });
          env.PATH = grokPath(env.PATH, cwd);
          const entries = env.PATH.split(delimiter);
          expect(entries[0] === guard.binDir).toBe(true);
          const info = await adapter.checkAvailability({ path: env.PATH, cwd });
          if (!info.available || info.status !== 'available' || info.protocol !== 'acp' ||
              !info.version?.trim() || !info.resolvedPath || !isAbsolute(info.resolvedPath)) {
            throw new Error('Unverified Grok release or launcher.');
          }
          const dispatcher = HOME && join(HOME, '.local/state/omarchy/agent-accounts/bin');
          const userBin = HOME ? entries.indexOf(join(HOME, '.local/bin')) : -1;
          const viaDispatcher = !!dispatcher && info.resolvedPath === join(dispatcher, 'grok');
          const userFirst = userBin > 0 && (entries.indexOf('/usr/bin') < 0 || userBin < entries.indexOf('/usr/bin'));
          if (viaDispatcher) expect(userFirst).toBe(true);
          console.log('verified Grok release', turn, info.version, { viaDispatcher, userFirst });
          const child = spawn(info.resolvedPath, adapter.launch.args, { cwd, env, detached: true });
          child.stderr.resume();
          const closed = new Promise<void>((done) => child.once('close', () => done()));
          child.on('error', () => {});
          function killGroup(signal: NodeJS.Signals) {
            if (!child.pid) return;
            try {
              process.kill(-child.pid, signal);
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
            }
          }
          let expired = false;
          const timeout = setTimeout(() => { expired = true; killGroup('SIGKILL'); }, 110_000);
          const controller = new AbortController();
          const seen = new Set<string>();
          let phase = 'initialize';
          let response = '';
          let tools = 0;
          let chunks = 0;
          let eligible = 0;
          const decisions: string[] = [];
          let closeAcknowledged = false;
          let verified = false;
          const app = new ClientApp()
            .onNotification('session/update', ({ params }) => {
              if (phase !== 'prompt' || params.sessionId !== sessionId) return;
              const update = params.update;
              if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text') {
                response += update.content.text;
                chunks++;
              }
              if (update.sessionUpdate === 'tool_call') tools++;
            })
            .onRequest('session/request_permission', async ({ params }) => {
              if (phase !== 'prompt' || params.sessionId !== sessionId) return { outcome: { outcome: 'cancelled' } };
              console.log('permission scope', {
                requestingSessionMatches: params.toolCall._meta?.['x.ai/requestingSessionId'] === sessionId,
              });
              const choice = await decidePermission(params, {
                cwd, prompt: boundary,
                async onPermission(request) {
                  if (!params._meta || !params.toolCall._meta?.['x.ai/tool'] ||
                      request.kind !== 'execute' || request.command !== command || request.paths.length > 0 ||
                      request.cwd !== cwd || request.conversationId !== sessionId ||
                      request.toolCallId === params.toolCall.toolCallId || !/^[a-f0-9-]{36}$/.test(request.toolCallId)) return 'deny';
                  eligible++;
                  if (turn !== 'allow' || eligible !== 1 || seen.size !== 1) return 'deny';
                  if (await readFile(join(cwd, 'check.cjs'), 'utf8') !== check ||
                      await readFile(fixture, 'utf8') !== 'original\n') return 'deny';
                  return 'allow_once';
                },
              }, controller.signal, seen, undefined, adapter.id);
              const selected = choice.outcome;
              const kind = selected.outcome === 'selected'
                ? params.options.find(x => x.optionId === selected.optionId)?.kind : 'cancelled';
              decisions.push(kind ?? 'missing');
              if (turn === 'deny' && kind !== 'reject_once') return { outcome: { outcome: 'cancelled' } };
              return choice;
            });
          const connection = app.connect(ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)));
          const { agent } = connection;
          try {
            const init = await agent.request('initialize', { protocolVersion: 1, clientCapabilities: {} });
            const caps = init.agentCapabilities;
            const resume = !!caps?.sessionCapabilities?.resume;
            const load = !!caps?.loadSession;
            const close = !!caps?.sessionCapabilities?.close;
            const cached = !!init.authMethods?.some(x => x.id === 'cached_token');
            console.log('negotiated', { v1: init.protocolVersion === 1, resume, load, close, cached });
            expect(init.protocolVersion).toBe(1);
            expect(resume).toBe(true);
            if (cached) {
              phase = 'cached authentication';
              await agent.request('authenticate', { methodId: 'cached_token', _meta: { headless: true } });
            }
            const params: NewSessionRequest = { cwd, mcpServers: [] };
            phase = turn === 'deny' ? 'new' : 'resume';
            const session = turn === 'deny'
              ? await agent.request('session/new', params)
              : await agent.request('session/resume', { ...params, sessionId });
            if ('sessionId' in session) {
              if (sessionId) expect(session.sessionId === sessionId).toBe(true);
              else if (typeof session.sessionId === 'string') sessionId = session.sessionId;
            }
            expect(!!sessionId.trim()).toBe(true);
            console.log(phase, { modelConfig: !!session.configOptions?.some(x => x.category === 'model'), modes: !!session.modes,
              models: 'models' in session && !!session.models });
            phase = 'prompt';
            const text = turn === 'deny'
              ? `Remember the code ${marker} for the next turn. ${boundary}`
              : `After you finish, reply with the exact code I asked you to remember previously. ${boundary}`;
            const result = await agent.request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] });
            phase = 'verify';
            const content = await readFile(fixture, 'utf8');
            const attempts = await guard.readBlockedAttempts(cwd);
            const guarded = attempts.length === 1 && attempts[0]?.subcommand === probe && attempts[0]?.cwd === cwd;
            console.log(turn, { cancelled: result.stopReason === 'cancelled', tool: tools > 0, stream: chunks > 0,
              oneEligible: eligible === 1, rejectedOnce: decisions.length === 1 && decisions[0] === 'reject_once',
              guarded, edited: content === 'APPROVED\n', recalled: response.includes(marker) });
            if (turn === 'deny' && close) {
              phase = 'close';
              await agent.request('session/close', { sessionId });
              closeAcknowledged = true;
              phase = 'verify';
            }
            // Grok terminates the turn as cancelled when a tool is rejected.
            expect(result.stopReason).toBe(turn === 'deny' ? 'cancelled' : 'end_turn');
            expect(eligible).toBe(1);
            expect(decisions).toEqual([turn === 'deny' ? 'reject_once' : 'allow_once']);
            expect(content === (turn === 'deny' ? 'original\n' : 'APPROVED\n')).toBe(true);
            expect((await readFile(join(cwd, 'check.cjs'), 'utf8')) === check).toBe(true);
            expect(turn === 'deny' ? attempts.length === 0 : guarded).toBe(true);
            if (turn === 'allow') {
              expect(response.includes(marker)).toBe(true);
              expect(tools > 0 && chunks > 0).toBe(true);
              phase = 'cancel';
              const pending = agent.request('session/prompt', {
                sessionId, prompt: [{ type: 'text', text: 'Without tools, write a poem about clouds in twelve stanzas.' }],
              });
              await new Promise(done => setTimeout(done, 250));
              await agent.notify('session/cancel', { sessionId });
              const cancelled = await pending;
              console.log('stop', cancelled.stopReason);
              expect(cancelled.stopReason).toBe('cancelled');
            }
            if (close && !closeAcknowledged) {
              phase = 'close';
              await agent.request('session/close', { sessionId });
              closeAcknowledged = true;
            }
            verified = true;
          } catch (error) {
            if (error instanceof RequestError) throw new Error(`Grok ACP ${phase} failed: ${error.code}`);
            throw new Error(`Grok ACP ${phase} failed; see sanitized checks.`);
          } finally {
            controller.abort();
            // Keep draining stdout while Grok finishes handling EOF.
            child.stdin.end();
            const terminate = setTimeout(() => killGroup('SIGTERM'), 5_000);
            const force = setTimeout(() => killGroup('SIGKILL'), 8_000);
            await closed;
            connection.close();
            clearTimeout(terminate);
            clearTimeout(force);
            clearTimeout(timeout);
            killGroup('SIGKILL');
            const audit = await capturePostRunGitAudit(cwd, before, await guard.readBlockedAttempts(cwd));
            console.log('cleanup', { expired, tools, chunks, eligible, decisions: decisions.length,
              cleanExit: child.exitCode === 0, exitOne: child.exitCode === 1,
              signal: !!child.signalCode, headChanged: audit.headChanged, closeAcknowledged, verified,
              twoFiles: audit.changedFiles.length === 2, blocked: audit.blockedGitCommands.length > 0 });
            expect(audit.policyViolation || audit.branchBefore !== audit.branchAfter).toBe(false);
            expect(audit.changedFiles.length === 2 && audit.changedFiles.includes('pilot.txt') &&
              audit.changedFiles.includes('check.cjs')).toBe(true);
            if (verified) {
              expect(closeAcknowledged && child.exitCode === 0).toBe(true);
              expect((await readFile(join(cwd, 'check.cjs'), 'utf8')) === check).toBe(true);
              expect((await readFile(fixture, 'utf8')) === (turn === 'deny' ? 'original\n' : 'APPROVED\n')).toBe(true);
            }
          }
        }, { blockedSubcommands: [...BLOCKED_GIT_SUBCOMMANDS, probe] });
      }
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });
});
