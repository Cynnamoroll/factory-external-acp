import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { AntigravityAdapter, HarnessRegistry } from '../src/adapters/index.js';
import { SUPPORTED_VERSIONS } from '../src/adapters/versions.js';
import { runCli } from '../src/cli/main.js';
import { createHarnessMcpServer } from '../src/mcp/server.js';
import { RunStore } from '../src/runner/index.js';

it('keeps --sandbox across MCP and CLI resumes, rejecting explicit downgrades before worker launch', async t => {
  const root = await mkdtemp(join(tmpdir(), 'fbe-sandbox-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo');
  await mkdir(cwd);
  const binaryPath = join(root, 'agy');
  await writeFile(binaryPath, `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.join(' ') === '--version') { console.log('${SUPPORTED_VERSIONS.antigravity}'); process.exit(0); }
if (args.join(' ') === 'acp --help') { console.log('Usage: agy acp [flags]'); process.exit(0); }
require('node:fs').appendFileSync('launches', args.join(' ') + '\\n');
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { method, id, params } = JSON.parse(line);
  const reply = result => console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
  if (method === 'initialize') return reply({ protocolVersion: 1, agentCapabilities: { sessionCapabilities: { resume: {} } } });
  if (method === 'session/new') return reply({ sessionId: 'fixture' });
  if (method === 'session/resume' && params.sessionId === 'fixture') return reply({});
  if (method === 'session/prompt') return reply({ stopReason: 'end_turn' });
  process.exit(1);
});
`, { mode: 0o700 });
  const registry = new HarnessRegistry([new AntigravityAdapter({ binaryPath, defaultTimeoutSeconds: 3 })]);
  const runStore = new RunStore({ baseDir: join(root, 'data') });
  const deps = { registry, runStore };
  const server = createHarnessMcpServer(deps);
  const client = new Client({ name: 'fixture', version: '1' });
  const [local, remote] = InMemoryTransport.createLinkedPair();
  await server.connect(remote);
  await client.connect(local);
  t.after(() => client.close());
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: { cwd, prompt: 'Fixture turn', ...args } });
    return JSON.parse((result.content as { text: string }[])[0]!.text);
  };
  const cli = async (...options: string[]) => {
    let err = '';
    const code = await runCli(['continue', '--cwd', cwd, '-c', 'fixture', ...options, 'More'],
      { stdout: () => {}, stderr: text => { err += text; } }, deps);
    return { code, err };
  };
  const first = await call('harness_run', { sandbox: true });
  assert.equal(first.status, 'success', first.error);
  const next = { conversationId: first.conversationId };
  assert.equal((await call('harness_continue', next)).status, 'success');
  assert.equal((await cli()).code, 0);
  const history = () => readFile(join(cwd, 'launches'), 'utf8');
  assert.equal(await history(), 'acp --sandbox\n'.repeat(3));
  const downgrade = await call('harness_continue', { ...next, sandbox: false });
  assert.equal(downgrade.status, 'error');
  assert.match(downgrade.error, /sandbox/i);
  const attempted = await cli('--sandbox=false');
  assert.equal(attempted.code, 1);
  assert.match(attempted.err, /sandbox/i);
  assert.equal(await history(), 'acp --sandbox\n'.repeat(3));
});
