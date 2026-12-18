import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { parseAgyModelsOutput } from '../src/adapters/antigravity.js';
import { parseGrokModelsOutput } from '../src/adapters/grok.js';
import { createDefaultRegistry } from '../src/adapters/registry.js';
import { SUPPORTED_VERSIONS } from '../src/adapters/versions.js';
import { publicAudit } from '../src/mcp/delegation.js';
import { createHarnessMcpServer } from '../src/mcp/server.js';
import type { GitPostRunAudit } from '../src/git-guard/audit.js';

async function writePeer(t: TestContext, name: string, source: string) {
  const dir = await mkdtemp(join(tmpdir(), `fbe-resilience-${name}-`));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const binaryPath = join(dir, name);
  await writeFile(binaryPath, source, { mode: 0o755 });
  return { dir, binaryPath };
}

describe('ACP transport, CLI parsing, and MCP efficiency regressions', () => {
  it('tolerates blank lines and CRLF framing on App Server stdout for models and turns', async t => {
    const peer = `#!${process.execPath}
const { createInterface } = require('node:readline');
const args = process.argv.slice(2).join(' ');
if (args === '--version') { console.log('codex-cli ${SUPPORTED_VERSIONS.codex}'); process.exit(0); }
if (args === 'app-server --help') { console.log('Usage: codex app-server [OPTIONS]\\n  --stdio'); process.exit(0); }
if (args !== 'app-server --stdio') process.exit(2);
const send = (m) => process.stdout.write('\\r\\n' + JSON.stringify(m) + '\\r\\n   \\r\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  const m = JSON.parse(line);
  if (m.method === 'initialize') send({ id: m.id, result: { userAgent: 'codex/0.178.0' } });
  else if (m.method === 'model/list') send({ id: m.id, result: { data: [{ id: 'gpt-5.3-codex', model: 'gpt-5.3-codex', displayName: 'GPT-5.3', supportedReasoningEfforts: [{ reasoningEffort: 'high' }] }], nextCursor: null } });
  else if (m.method === 'thread/start') send({ id: m.id, result: { thread: { id: 'th-1', cwd: m.params.cwd }, cwd: m.params.cwd, model: 'gpt-5.3-codex', reasoningEffort: 'high', approvalPolicy: m.params.approvalPolicy, approvalsReviewer: 'user', sandbox: { type: 'workspaceWrite', writableRoots: [m.params.cwd], networkAccess: false, excludeTmpdirEnvVar: true, excludeSlashTmp: true } } });
  else if (m.method === 'turn/start') {
    send({ id: m.id, result: { turn: { id: 'tn-1' } } });
    send({ method: 'item/agentMessage/delta', params: { threadId: 'th-1', turnId: 'tn-1', itemId: 'i1', delta: 'Blank-line safe.' } });
    send({ method: 'turn/completed', params: { threadId: 'th-1', turn: { id: 'tn-1', status: 'completed' } } });
  } else if (m.method === 'thread/unsubscribe') send({ id: m.id, result: { status: 'unsubscribed' } });
});
`;
    const { dir, binaryPath } = await writePeer(t, 'codex', peer);
    const registry = createDefaultRegistry(undefined, undefined, { binaryPath, defaultTimeoutSeconds: 5, killGraceMs: 200 });
    const adapter = registry.get('codex');
    const info = await adapter.checkAvailability({ cwd: dir, path: `${dir}:/usr/bin` });
    assert.equal(info.available, true);
    const models = await adapter.listModels(info);
    assert.deepEqual(models.map(m => m.id), ['gpt-5.3-codex']);
    const result = await registry.run('codex', { prompt: 'hello', cwd: dir, extraEnv: { PATH: `${dir}:/usr/bin` } });
    assert.equal(result.status, 'success', result.error);
    assert.equal(result.response, 'Blank-line safe.');
  });

  it('buffers early App Server turn notifications emitted before the turn/start reply', async t => {
    const peer = `#!${process.execPath}
const { createInterface } = require('node:readline');
const args = process.argv.slice(2).join(' ');
if (args === '--version') { console.log('codex-cli ${SUPPORTED_VERSIONS.codex}'); process.exit(0); }
if (args === 'app-server --help') { console.log('Usage: codex app-server [OPTIONS]\\n  --stdio'); process.exit(0); }
if (args !== 'app-server --stdio') process.exit(2);
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  const m = JSON.parse(line);
  if (m.method === 'initialize') send({ id: m.id, result: { userAgent: 'codex/0.178.0' } });
  else if (m.method === 'model/list') send({ id: m.id, result: { data: [{ id: 'gpt-5.3-codex', model: 'gpt-5.3-codex', displayName: 'GPT-5.3', supportedReasoningEfforts: [{ reasoningEffort: 'high' }] }], nextCursor: null } });
  else if (m.method === 'thread/start') send({ id: m.id, result: { thread: { id: 'th-early', cwd: m.params.cwd }, cwd: m.params.cwd, model: 'gpt-5.3-codex', reasoningEffort: 'high', approvalPolicy: m.params.approvalPolicy, approvalsReviewer: 'user', sandbox: { type: 'workspaceWrite', writableRoots: [m.params.cwd], networkAccess: false, excludeTmpdirEnvVar: true, excludeSlashTmp: true } } });
  else if (m.method === 'turn/start') {
    // Emit delta and completion BEFORE replying to turn/start.
    send({ method: 'item/agentMessage/delta', params: { threadId: 'th-early', turnId: 'tn-early', itemId: 'i1', delta: 'Early frame preserved.' } });
    send({ method: 'turn/completed', params: { threadId: 'th-early', turn: { id: 'tn-early', status: 'completed' } } });
    send({ id: m.id, result: { turn: { id: 'tn-early' } } });
  } else if (m.method === 'thread/unsubscribe') send({ id: m.id, result: { status: 'unsubscribed' } });
});
`;
    const { dir, binaryPath } = await writePeer(t, 'codex', peer);
    const registry = createDefaultRegistry(undefined, undefined, { binaryPath, defaultTimeoutSeconds: 5, killGraceMs: 200 });
    const result = await registry.run('codex', { prompt: 'hello', cwd: dir, extraEnv: { PATH: `${dir}:/usr/bin` } });
    assert.equal(result.status, 'success', result.error);
    assert.equal(result.response, 'Early frame preserved.');
  });

  it('strips ANSI CSI and OSC escape sequences from CLI model catalog output', () => {
    const agyOut = '\x1b[2mFetching models...\x1b[0m\n\x1b[32mgemini-4-neon\x1b[0m\t\x1b[1mGemini 4 Neon\x1b[0m\n\x1b]0;title\x07gemini-4-pro\tGemini 4 Pro\n';
    const agyModels = parseAgyModelsOutput(agyOut);
    assert.deepEqual(agyModels.map(m => [m.id, m.displayName]), [
      ['gemini-4-neon', 'Gemini 4 Neon'],
      ['gemini-4-pro', 'Gemini 4 Pro'],
    ]);

    const grokOut = '\x1b[1mAvailable models:\x1b[0m\n  \x1b[36m-\x1b[0m \x1b[32mgrok-4.7\x1b[0m (default)\n  * \x1b[33mgrok-4.6\x1b[0m\n';
    const grokModels = parseGrokModelsOutput(grokOut);
    assert.deepEqual(grokModels.map(m => m.id), ['grok-4.7', 'grok-4.6']);
  });

  it('falls back from session/resume to session/load when the ACP server returns -32601', async t => {
    const peer = `#!${process.execPath}
const { createInterface } = require('node:readline');
const args = process.argv.slice(2).join(' ');
if (args === '--version') { console.log('${SUPPORTED_VERSIONS.antigravity}'); process.exit(0); }
if (args === 'acp --help') { console.log('Usage: agy acp [flags]'); process.exit(0); }
if (args !== 'acp') process.exit(2);
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  const m = JSON.parse(line);
  if (m.method === 'initialize') {
    send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} } } } });
  } else if (m.method === 'session/resume') {
    send({ id: m.id, error: { code: -32601, message: 'Method not found' } });
  } else if (m.method === 'session/load') {
    send({ id: m.id, result: { configOptions: [{ id: 'model', category: 'model', type: 'select', currentValue: 'gemini-4-neon', options: [{ value: 'gemini-4-neon', name: 'Neon' }] }] } });
  } else if (m.method === 'session/prompt') {
    send({ method: 'session/update', params: { sessionId: m.params.sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Loaded via fallback.' } } } });
    send({ id: m.id, result: { stopReason: 'end_turn' } });
  }
});
`;
    const { dir, binaryPath } = await writePeer(t, 'agy', peer);
    const registry = createDefaultRegistry({ binaryPath, defaultTimeoutSeconds: 5, killGraceMs: 200 });
    const result = await registry.run('antigravity', {
      prompt: 'continue',
      cwd: dir,
      conversationId: 'sess-fallback-1',
      extraEnv: { PATH: `${dir}:/usr/bin` },
    });
    assert.equal(result.status, 'success', result.error);
    assert.equal(result.conversationId, 'sess-fallback-1');
    assert.equal(result.response, 'Loaded via fallback.');
  });

  it('reports a clean TurnError when session/set_config_option omits configOptions', async t => {
    const peer = `#!${process.execPath}
const { createInterface } = require('node:readline');
const args = process.argv.slice(2).join(' ');
if (args === '--version') { console.log('${SUPPORTED_VERSIONS.antigravity}'); process.exit(0); }
if (args === 'acp --help') { console.log('Usage: agy acp [flags]'); process.exit(0); }
if (args !== 'acp') process.exit(2);
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  const m = JSON.parse(line);
  if (m.method === 'initialize') {
    send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: {} } });
  } else if (m.method === 'session/new') {
    send({ id: m.id, result: { sessionId: 'sess-cfg', configOptions: [{ id: 'model', category: 'model', type: 'select', currentValue: 'a', options: [{ value: 'a', name: 'A' }, { value: 'b', name: 'B' }] }] } });
  } else if (m.method === 'session/set_config_option') {
    send({ id: m.id, result: {} });
  }
});
`;
    const { dir, binaryPath } = await writePeer(t, 'agy', peer);
    const registry = createDefaultRegistry({ binaryPath, defaultTimeoutSeconds: 5, killGraceMs: 200 });
    const result = await registry.run('antigravity', {
      prompt: 'test',
      cwd: dir,
      model: 'b',
      extraEnv: { PATH: `${dir}:/usr/bin` },
    });
    assert.equal(result.status, 'error');
    assert.match(result.error ?? '', /did not apply the requested model/i);
    assert.doesNotMatch(result.error ?? '', /TypeError|iterable/i);
  });

  it('classifies JSON-RPC -32602 invalid params and -32601 method not found distinctly', async t => {
    for (const [code, pattern] of [
      [-32602, /rejected the ACP request parameters/i],
      [-32601, /does not support the required ACP method/i],
    ] as const) {
      const peer = `#!${process.execPath}
const { createInterface } = require('node:readline');
const args = process.argv.slice(2).join(' ');
if (args === '--version') { console.log('${SUPPORTED_VERSIONS.antigravity}'); process.exit(0); }
if (args === 'acp --help') { console.log('Usage: agy acp [flags]'); process.exit(0); }
if (args !== 'acp') process.exit(2);
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  const m = JSON.parse(line);
  if (m.method === 'initialize') send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: {} } });
  else if (m.method === 'session/new') send({ id: m.id, result: { sessionId: 'sess-err', configOptions: [] } });
  else if (m.method === 'session/prompt') send({ id: m.id, error: { code: ${code}, message: 'PRIVATE_ERROR' } });
});
`;
      const { dir, binaryPath } = await writePeer(t, 'agy', peer);
      const registry = createDefaultRegistry({ binaryPath, defaultTimeoutSeconds: 5, killGraceMs: 200 });
      const result = await registry.run('antigravity', {
        prompt: 'test',
        cwd: dir,
        extraEnv: { PATH: `${dir}:/usr/bin` },
      });
      assert.equal(result.status, 'error');
      assert.match(result.error ?? '', pattern);
      assert.doesNotMatch(result.error ?? '', /PRIVATE_ERROR/);
    }
  });

  it('publishes MCP tool schemas without broken $ref aliases and returns compact JSON', async t => {
    const server = createHarnessMcpServer({
      probe: async () => ({ installed: false, source: 'path' }),
    });
    const client = new Client({ name: 'schema-check', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    t.after(async () => {
      await client.close();
      await server.close();
    });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const { tools } = await client.listTools();
    assert.equal(tools.length, 13);
    const serialized = JSON.stringify(tools);
    assert.doesNotMatch(serialized, /"\$ref"\s*:\s*"#\/properties\/provider"/);

    const listRes = await client.callTool({ name: 'harness_list', arguments: {} });
    const rawText = (listRes.content as Array<{ type: string; text: string }>)[0]!.text;
    assert.equal(rawText.includes('\n  '), false, 'Expected compact JSON without indentation');
    const parsed = JSON.parse(rawText) as { policy: { mandatoryAgentLabeling: boolean } };
    assert.equal(parsed.policy.mandatoryAgentLabeling, true);
  });

  it('omits redundant clean-run audit fields while preserving them on subdir or policy violations', () => {
    const base: GitPostRunAudit = {
      isGitRepo: true,
      repoRoot: '/repo',
      headBefore: 'a'.repeat(40),
      headAfter: 'a'.repeat(40),
      branchBefore: 'main',
      branchAfter: 'main',
      dirtyBefore: false,
      headChanged: false,
      refsChanged: false,
      refsVerified: true,
      policyViolation: false,
      changedFiles: ['index.ts'],
      diffStat: '',
      blockedGitCommands: [],
      unauthorizedCommits: [],
      attributionFindings: [],
    };
    const clean = publicAudit(base, '/repo') as Record<string, unknown>;
    assert.equal(clean.repoRoot, undefined);
    assert.equal(clean.headBefore, undefined);
    assert.equal(clean.headAfter, undefined);
    assert.equal(clean.headChanged, false);
    assert.equal(clean.recordedBlockedGitAttempts, 0);

    const subdir = publicAudit(base, '/repo/packages/a') as Record<string, unknown>;
    assert.equal(subdir.repoRoot, '/repo');

    const violated = publicAudit({ ...base, headAfter: 'b'.repeat(40), headChanged: true, policyViolation: true }, '/repo') as Record<string, unknown>;
    assert.equal(violated.headBefore, 'a'.repeat(40));
    assert.equal(violated.headAfter, 'b'.repeat(40));
  });

  it('filters harness_models catalogs via query and raises waitSeconds default/cap to cut polling round-trips', async t => {
    const peer = `#!${process.execPath}
const args = process.argv.slice(2).join(' ');
if (args === '--version') { console.log('${SUPPORTED_VERSIONS.antigravity}'); process.exit(0); }
if (args === 'acp --help') { console.log('Usage: agy acp [flags]'); process.exit(0); }
if (args === 'models') {
  console.log('gemini-4-neon\tGemini 4 Neon');
  console.log('gemini-4-neon-high\tGemini 4 Neon High');
  console.log('gemini-4-pro\tGemini 4 Pro');
  console.log('gemini-4-flash\tGemini 4 Flash');
  process.exit(0);
}
process.exit(2);
`;
    const { binaryPath } = await writePeer(t, 'agy', peer);
    const server = createHarnessMcpServer({
      registry: createDefaultRegistry({ binaryPath }),
      probe: async b => ({ installed: b === binaryPath, source: 'path' }),
    });
    const client = new Client({ name: 'discovery-check', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    t.after(async () => {
      await client.close();
      await server.close();
    });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const { tools } = await client.listTools();
    const waitTool = tools.find(x => x.name === 'harness_wait')!;
    const waitProp = (waitTool.inputSchema.properties as Record<string, { default?: number; maximum?: number }>).waitSeconds!;
    assert.equal(waitProp.default, 25);
    assert.equal(waitProp.maximum, 60);

    const filteredRes = await client.callTool({ name: 'harness_models', arguments: { provider: 'antigravity', query: 'neon' } });
    const filtered = JSON.parse((filteredRes.content as Array<{ type: string; text: string }>)[0]!.text) as {
      count: number; totalCount: number; models: Array<{ id: string }>;
    };
    assert.equal(filtered.count, 2);
    assert.equal(filtered.totalCount, 4);
    assert.deepEqual(filtered.models.map(m => m.id), ['gemini-4-neon', 'gemini-4-neon-high']);
  });
});
