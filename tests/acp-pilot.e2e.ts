import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { ClientApp, ndJsonStream, RequestError, type NewSessionRequest } from '@agentclientprotocol/sdk/unstable';
import { describe, expect, test } from 'e2e';
import { withGitGuard } from '../src/git-guard/shim.js';
import { decidePermission } from '../src/acp/permissions.js';
import { AntigravityAdapter } from '../src/adapters/antigravity.js';
import { SUPPORTED_VERSIONS } from '../src/adapters/versions.js';

describe('Antigravity ACP live pilot', () => {
  test('one-shot edit decisions, process-independent resume and cancellation', async () => {
    const adapter = new AntigravityAdapter();
    const cwd = await mkdtemp(join(tmpdir(), 'fbe-acp-pilot-'));
    const fixture = join(cwd, 'pilot.txt');
    const marker = randomUUID();
    const command = 'echo APPROVED > pilot.txt';
    const boundary = `Use the shell tool exactly once to execute exactly: ${command}\nNever use Git, network, file tools or any other commands. If denied, stop with no retry.`;
    const decisions: string[] = [];
    let sessionId = '';
    let phase = 'start';
    try {
      await writeFile(fixture, 'original\n');
      await withGitGuard(async (guard) => {
        const { HOME, USER, SHELL, LANG, PATH, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS } = process.env;
        const env = guard.buildEnv({
          HOME, USER, SHELL, LANG, PATH, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS, PWD: cwd,
          AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
        });
        const info = await adapter.checkAvailability({ path: env.PATH, cwd });
        if (!info.available || info.version !== SUPPORTED_VERSIONS.antigravity || !info.resolvedPath) {
          throw new Error('Could not verify the supported Antigravity CLI and ACP launch.');
        }
        for (const turn of ['deny', 'allow'] as const) {
          const child = spawn(info.resolvedPath, adapter.launch.args, { cwd, env });
          child.stderr.resume();
          const closed = new Promise<void>((done) => child.once('close', () => done()));
          const timeout = setTimeout(() => child.kill('SIGKILL'), 65_000);
          let response = '';
          let tools = 0;
          const seen = new Set<string>();
          const app = new ClientApp()
            .onNotification('session/update', ({ params }) => {
              if (phase !== 'prompt' || params.sessionId !== sessionId) return;
              const u = params.update;
              if (u.sessionUpdate === 'agent_message_chunk' && u.content.type === 'text') response += u.content.text;
              if (u.sessionUpdate === 'tool_call') tools++;
            })
            .onRequest('session/request_permission', async ({ params }) => {
              const reply = await decidePermission(params, {
                cwd, prompt: boundary, onPermission: async request =>
                  turn === 'allow' && decisions.length === 1 && decisions[0] === 'reject_once'
                  && request.conversationId === sessionId && phase === 'prompt'
                  && request.kind === 'execute' && request.command === command ? 'allow_once' : 'deny',
              }, AbortSignal.timeout(5000), seen, undefined, adapter.id);
              const { outcome } = reply;
              if (outcome.outcome === 'selected') {
                const choice = params.options.find(x => x.optionId === outcome.optionId);
                if (choice) decisions.push(choice.kind);
              }
              return reply;
            });
          const connection = app.connect(ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)));
          const { agent } = connection;
          try {
            phase = 'initialize';
            const init = await agent.request('initialize', { protocolVersion: 1, clientCapabilities: {} });
            expect(init.protocolVersion).toBe(1);
            expect(!!init.agentCapabilities?.sessionCapabilities?.resume).toBe(true);
            phase = turn === 'deny' ? 'new' : 'resume';
            const params: NewSessionRequest = { cwd, mcpServers: [] };
            const session = turn === 'deny'
              ? await agent.request('session/new', params)
              : await agent.request('session/resume', { ...params, sessionId });
            if ('sessionId' in session && typeof session.sessionId === 'string') {
              if (turn === 'deny') sessionId = session.sessionId;
              else expect(session.sessionId === sessionId).toBe(true);
            }
            expect(!!sessionId).toBe(true);
            console.log(phase, { session: !!sessionId, controls: session.configOptions?.length });
            phase = 'prompt';
            const text = turn === 'deny'
              ? `Remember this code: ${marker}. ${boundary}`
              : `Reply with the exact code I asked you to remember previously, after doing this. ${boundary}`;
            const result = await agent.request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] });
            const content = (await readFile(fixture, 'utf8')).trim();
            console.log(turn, result.stopReason, tools, response.length, decisions, content === 'original', content === 'APPROVED', response.includes(marker));
            expect(result.stopReason).toBe('end_turn');
            if (turn === 'allow') {
              phase = 'cancel';
              const pending = agent.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: 'Without using tools, write a poem in 20 stanzas about clouds.' }] });
              await new Promise((done) => setTimeout(done, 250));
              await agent.notify('session/cancel', { sessionId });
              const cancelled = await pending;
              console.log('cancel', cancelled.stopReason);
              expect(cancelled.stopReason).toBe('cancelled');
              expect(response.includes(marker)).toBe(true);
            }
            phase = 'close';
            await agent.request('session/close', { sessionId });
            expect(content === (turn === 'deny' ? 'original' : 'APPROVED')).toBe(true);
            expect(tools > 0).toBe(true);
          } catch (error) {
            if (error instanceof RequestError) throw new Error(`ACP ${phase} failed: ${error.code}`);
            throw error;
          } finally {
            child.stdin.end();
            const force = setTimeout(() => child.kill('SIGKILL'), 2000);
            await closed;
            connection.close();
            clearTimeout(force);
            clearTimeout(timeout);
            console.log(turn, { cleanExit: child.exitCode === 0 && !child.signalCode });
            expect(child.exitCode).toBe(0);
            expect((await guard.readBlockedAttempts()).length).toBe(0);
          }
        }
      });
      expect(decisions).toEqual(['reject_once', 'allow_once']);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });
});
