import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  chmod,
  copyFile,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { AntigravityAdapter, HarnessRegistry } from '../src/adapters/index.js';
import type {
  HarnessPermissionRequest, HarnessRunOptions, HarnessRunResult, HarnessRunStatus,
} from '../src/adapters/types.js';
import { createHarnessMcpServer } from '../src/mcp/server.js';
import { RunStore } from '../src/runner/index.js';
import { isolatedBinaries, ready } from './discovery-fixture.js';
import { writeCodexPeer } from './fixtures/codex-peer.js';

const execFileAsync = promisify(execFile);
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function createTempGitRepo(): Promise<{ dir: string; cleanup: () => Promise<void> }> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'fbe-mcp-repo-')));
  await execFileAsync('/usr/bin/git', ['init', '-b', 'main'], { cwd: dir });
  return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

function parseToolText(result: Record<string, unknown>): Record<string, unknown> {
  const blocks = result.content as Array<{ type: string; text?: string }>;
  assert.ok(Array.isArray(blocks) && blocks.length > 0);
  const first = blocks[0]!;
  assert.equal(first.type, 'text');
  assert.equal(typeof first.text, 'string');
  return JSON.parse(first.text!) as Record<string, unknown>;
}

it('runs the Codex bridge across MCP and CLI processes and refuses escalation without replay', async t => {
  const home = await mkdtemp(join(tmpdir(), 'fbe-codex-controls-'));
  const repo = await createTempGitRepo();
  const client = new Client({ name: 'codex-controls', version: '1' });
  t.after(async () => {
    await client.close();
    await repo.cleanup();
    await rm(home, { recursive: true, force: true });
  });
  const bin = await isolatedBinaries(home);
  await writeCodexPeer(bin);
  const env = { HOME: home, PATH: bin, DROID_PLUGIN_DATA: join(home, 'data') };
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ['--import', 'tsx', join(repoRoot, 'src/mcp/server.ts')], cwd: repoRoot, env,
  }));
  const call = async (name: string, args: Record<string, unknown>) =>
    parseToolText(await client.callTool({ name, arguments: args }));
  const cli = (...args: string[]) => execFileAsync(process.execPath,
    ['--import', 'tsx', join(repoRoot, 'src/cli/main.ts'), ...args, '--provider', 'codex', '--json'],
    { cwd: repoRoot, env, timeout: 10_000 });

  const models = await call('harness_models', { provider: 'codex' });
  assert.deepEqual((models.models as Array<{ id: string }>).map(m => m.id), ['a', 'b']);
  assert.deepEqual(JSON.parse((await cli('models')).stdout).models, models.models);
  const args = { provider: 'codex', cwd: repo.dir, prompt: 'Fixture', interactive: false, timeoutSeconds: 5 };
  const first = await call('harness_run', args);
  assert.equal(first.status, 'success', String(first.error));
  assert.equal(first.agentLabel, '[Codex]');
  assert.equal(first.conversationId, 'thread-1');
  assert.equal(first.response, 'Ready now');
  const more = await cli('continue', '-c', first.conversationId, '--cwd', repo.dir, 'Continue');
  const resumed = JSON.parse(more.stdout);
  assert.equal(resumed.record.conversationId, first.conversationId);
  assert.equal(resumed.record.protocol, 'acp');
  assert.equal(resumed.adapterResult.response, 'Ready now');
  assert.match(more.stderr, /without prompting.*All permission requests are denied/);

  await writeFile(join(bin, 'case'), 'denied');
  const denied = await call('harness_continue', { ...args, conversationId: first.conversationId, interactive: true });
  assert.equal(denied.status, 'denied');
  assert.equal(denied.permission, undefined);
  assert.match(String(denied.nextStep), /Do not seek approval or replay/);
  const status = await call('harness_status', { runId: denied.runId });
  const history = await call('harness_status', {});
  const warning = /Codex sandbox.*temporary.*log.*empty log is inconclusive/i;
  for (const data of [first, denied, status.run as Call]) {
    assert.match(String(data.warnings), warning);
    assert.deepEqual((data.gitAudit as Call).blockedGitCommands, []);
    assert.equal((data.gitAudit as Call).recordedBlockedGitAttempts, 0);
  }
  assert.equal(history.count, 3);
  for (const item of history.runs as Call[]) {
    assert.match(String(item.warnings), warning);
    assert.equal(item.recordedBlockedGitAttempts, 0);
  }
  assert.doesNotMatch(JSON.stringify([first, more, denied]), /PRIVATE|OLD|allow_once|harness_decide/);
  const trace = (await readFile(join(bin, 'trace'), 'utf8')).trim().split('\n');
  assert.deepEqual(trace.filter(line => !/^\d+$|^initialize[d]?$/.test(line)), [
    'model/list', 'model/list', 'model/list', 'model/list',
    'thread/start', 'turn/start', 'thread/unsubscribe',
    'thread/resume', 'turn/start', 'thread/unsubscribe',
    'thread/resume', 'turn/start', 'cancel', 'thread/unsubscribe',
  ]);
});

describe('Bundled MCP stdio server & standalone CLI (isolated /tmp, zero node_modules)', () => {
  it('runs bundled plugin/bin/mcp-server.mjs from /tmp with no node_modules and serves all 13 tools', async () => {
    const isolatedDir = await mkdtemp(join(tmpdir(), 'fbe-isolated-mcp-'));
    const dataDir = await mkdtemp(join(tmpdir(), 'fbe-isolated-data-'));
    const tempRepo = await createTempGitRepo();

    const bundledServerSrc = join(repoRoot, 'plugin', 'bin', 'mcp-server.mjs');
    const isolatedServerPath = join(isolatedDir, 'mcp-server.mjs');
    await copyFile(bundledServerSrc, isolatedServerPath);
    await chmod(isolatedServerPath, 0o755);
    const bin = await isolatedBinaries(isolatedDir);

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [isolatedServerPath],
      cwd: isolatedDir,
      env: {
        PATH: bin,
        DROID_PLUGIN_DATA: dataDir,
      },
      stderr: 'pipe',
    });

    const client = new Client({
      name: 'fbe-test-client',
      version: '0.1.0',
    });

    try {
      await client.connect(transport);
      assert.equal(client.getServerVersion()?.version, '0.5.5');

      const toolsList = await client.listTools();
      const toolNames = toolsList.tools.map((t) => t.name).sort();
      assert.deepEqual(toolNames, [
        'harness_audit_git',
        'harness_cancel',
        'harness_continue',
        'harness_decide',
        'harness_diagnose',
        'harness_list',
        'harness_models',
        'harness_permissions',
        'harness_route',
        'harness_run',
        'harness_status',
        'harness_switch',
        'harness_wait',
      ]);

      // 1. harness_list
      const listRes = await client.callTool({
        name: 'harness_list',
        arguments: {},
      });
      assert.notEqual(listRes.isError, true);
      const listData = parseToolText(listRes);
      assert.equal(listData.defaultProvider, 'antigravity');
      const providers = listData.providers as Array<{
        provider: string;
        agentLabel: string;
        status: string;
        acpBridge?: string;
        approvalPolicy?: string;
        permissionNotice?: string;
      }>;
      assert.ok(
        providers.some(
          (p) => p.provider === 'antigravity' && p.agentLabel === '[Antigravity]',
        ),
      );
      assert.ok(
        providers.some(
          (p) =>
            p.provider === 'grok' &&
            p.status === 'available' &&
            p.agentLabel === '[Grok]',
        ),
      );
      assert.deepEqual(providers.map((p) => p.provider).sort(), ['antigravity', 'codex', 'grok']);
      const codex = providers.find(p => p.provider === 'codex')!;
      assert.equal(codex.agentLabel, '[Codex]');
      assert.equal(codex.acpBridge, 'local-app-server');
      assert.equal(codex.approvalPolicy, 'no-escalation');
      assert.match(codex.permissionNotice ?? '', /without prompting/);
      assert.equal(
        (listData.policy as { mandatoryAgentLabeling: boolean }).mandatoryAgentLabeling,
        true,
      );

      // 2. harness_status (empty store)
      const statusRes = await client.callTool({
        name: 'harness_status',
        arguments: { limit: 5 },
      });
      assert.notEqual(statusRes.isError, true);
      const statusData = parseToolText(statusRes);
      assert.equal(statusData.count, 0);
      assert.equal(statusData.storeDir, dataDir);

      // 3. harness_audit_git (forbidden attribution + signing bypass vs clean Droid commit)
      const badAuditRes = await client.callTool({
        name: 'harness_audit_git',
        arguments: {
          cwd: tempRepo.dir,
          commitMessage: 'Feat: add parser\n\nCo-authored-by: Claude <noreply@anthropic.com>',
          commitCommand: 'git commit --no-gpg-sign -m "bad"',
        },
      });
      assert.notEqual(badAuditRes.isError, true);
      const badAudit = parseToolText(badAuditRes);
      assert.equal(badAudit.allChecksPassed, false);
      assert.equal((badAudit.commitMessageAudit as { clean: boolean }).clean, false);
      assert.equal((badAudit.commitCommandAudit as { allowed: boolean }).allowed, false);

      const cleanAuditRes = await client.callTool({
        name: 'harness_audit_git',
        arguments: {
          cwd: tempRepo.dir,
          commitMessage:
            'Add feature\n\nCo-authored-by: factory-droid[bot] <138933559+factory-droid[bot]@users.noreply.github.com>',
          commitCommand: 'git commit -m "Add feature"',
        },
      });
      const cleanAudit = parseToolText(cleanAuditRes);
      assert.equal(cleanAudit.allChecksPassed, true);
    } finally {
      await client.close();
      await Promise.all([
        rm(isolatedDir, { recursive: true, force: true }),
        rm(dataDir, { recursive: true, force: true }),
        tempRepo.cleanup(),
      ]);
    }
  });

  it('exposes the startup SHA-256 of the loaded MCP server bundle in harness_list even after the bundle is replaced on disk', async (t) => {
    const isolatedDir = await mkdtemp(join(tmpdir(), 'fbe-mcp-fingerprint-'));
    const dataDir = await mkdtemp(join(tmpdir(), 'fbe-mcp-fingerprint-data-'));
    const clients = new Set<Client>();
    const closeClient = async (client: Client) => {
      clients.delete(client);
      await client.close();
    };
    t.after(async () => {
      await Promise.allSettled([...clients].map((client) => client.close()));
      clients.clear();
      await Promise.all([
        rm(isolatedDir, { recursive: true, force: true }),
        rm(dataDir, { recursive: true, force: true }),
      ]);
    });

    const bundledServerSrc = join(repoRoot, 'plugin', 'bin', 'mcp-server.mjs');
    const bundledBytes = await readFile(bundledServerSrc);
    const expectedBundledSha256 = createHash('sha256').update(bundledBytes).digest('hex');
    assert.match(expectedBundledSha256, /^[0-9a-f]{64}$/);

    const bin = await isolatedBinaries(isolatedDir);
    const connectBundle = async (entryPath: string) => {
      const client = new Client({ name: 'fbe-fingerprint-client', version: '0.1.0' });
      clients.add(client);
      await client.connect(new StdioClientTransport({
        command: process.execPath,
        args: [entryPath],
        cwd: isolatedDir,
        env: { PATH: bin, DROID_PLUGIN_DATA: dataDir },
        stderr: 'pipe',
      }));
      return client;
    };
    const fetchServerSha256 = async (client: Client) => {
      const res = await client.callTool({ name: 'harness_list', arguments: {} });
      assert.notEqual(res.isError, true);
      const data = parseToolText(res);
      return data.serverSha256;
    };

    const bundledClient = await connectBundle(bundledServerSrc);
    assert.equal(await fetchServerSha256(bundledClient), expectedBundledSha256);
    await closeClient(bundledClient);

    const fixtureBundle = join(isolatedDir, 'mcp-server.mjs');
    await copyFile(bundledServerSrc, fixtureBundle);
    await chmod(fixtureBundle, 0o755);

    const runningClient = await connectBundle(fixtureBundle);
    assert.equal(await fetchServerSha256(runningClient), expectedBundledSha256);

    const replacementBytes = Buffer.concat([bundledBytes, Buffer.from('\n// replaced fixture bundle\n')]);
    const replacementStage = join(isolatedDir, 'mcp-server.next.mjs');
    await writeFile(replacementStage, replacementBytes);
    await chmod(replacementStage, 0o755);
    await rename(replacementStage, fixtureBundle);

    const replacedSha256 = createHash('sha256').update(await readFile(fixtureBundle)).digest('hex');
    assert.notEqual(replacedSha256, expectedBundledSha256);
    assert.equal(await fetchServerSha256(runningClient), expectedBundledSha256);

    const restartedClient = await connectBundle(fixtureBundle);
    assert.equal(await fetchServerSha256(restartedClient), replacedSha256);

    const overwrittenBytes = Buffer.concat([replacementBytes, Buffer.from('// overwritten fixture bundle\n')]);
    await writeFile(fixtureBundle, overwrittenBytes);
    const overwrittenSha256 = createHash('sha256').update(await readFile(fixtureBundle)).digest('hex');
    assert.notEqual(overwrittenSha256, replacedSha256);
    assert.equal(await fetchServerSha256(runningClient), expectedBundledSha256);
    assert.equal(await fetchServerSha256(restartedClient), replacedSha256);
  });

  it('routes multiple Antigravity denials through bundled plugin/bin/mcp-server.mjs across polling, final reply, status, records and activity logs without leaking request data', async (t) => {
    const isolatedDir = await mkdtemp(join(tmpdir(), 'fbe-bundled-denials-'));
    const dataDir = await mkdtemp(join(tmpdir(), 'fbe-bundled-denials-data-'));
    const tempRepo = await createTempGitRepo();
    const client = new Client({ name: 'fbe-bundled-denials-client', version: '0.1.0' });
    t.after(async () => {
      await client.close();
      await Promise.all([
        rm(isolatedDir, { recursive: true, force: true }),
        rm(dataDir, { recursive: true, force: true }),
        tempRepo.cleanup(),
      ]);
    });

    const bundledServerSrc = join(repoRoot, 'plugin', 'bin', 'mcp-server.mjs');
    const isolatedServerPath = join(isolatedDir, 'mcp-server.mjs');
    await copyFile(bundledServerSrc, isolatedServerPath);
    await chmod(isolatedServerPath, 0o755);

    const bin = await isolatedBinaries(isolatedDir);
    const agyPeer = `#!${process.execPath}
const { createInterface } = require('node:readline');
const args = process.argv.slice(2).join(' ');
if (args === '--version') { console.log('1.5.29'); process.exit(0); }
if (args === 'acp --help') { console.log('Usage: agy acp [flags]'); process.exit(0); }
if (args !== 'acp') process.exit(2);

const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\\n');
const sessionId = 'session-synthetic-denials';
const options = [
  { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'reject-once', name: 'Reject once', kind: 'reject_once' },
];
const requests = [
  {
    id: 'perm-1',
    toolCall: {
      toolCallId: 'WIRE_CALL_SENTINEL_1',
      kind: 'edit',
      title: 'TITLE_SENTINEL_EDIT',
      rawInput: { Path: 123, Content: 'EDIT_TEXT_SENTINEL' },
    },
  },
  {
    id: 'perm-2',
    toolCall: {
      toolCallId: 'WIRE_CALL_SENTINEL_2',
      kind: 'execute',
      title: 'TITLE_SENTINEL_CMD',
      rawInput: { CommandLine: 'date CMD_SENTINEL_ARG' },
    },
  },
  {
    id: 'perm-3',
    toolCall: {
      toolCallId: 'WIRE_CALL_SENTINEL_3',
      kind: 'execute',
      title: 'TITLE_SENTINEL_PWD',
      rawInput: { CommandLine: 'pwd' },
    },
  },
];
let promptId = null;
let step = 0;

function sendNext() {
  if (step < requests.length) {
    const req = requests[step++];
    send({
      jsonrpc: '2.0',
      id: req.id,
      method: 'session/request_permission',
      params: { sessionId, toolCall: req.toolCall, options },
    });
    return;
  }
  if (promptId !== null) {
    const id = promptId;
    promptId = null;
    send({ jsonrpc: '2.0', id, result: { stopReason: 'end_turn' } });
  }
}

createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: { protocolVersion: 1, agentCapabilities: { sessionCapabilities: { close: {} } } },
    });
    return;
  }
  if (msg.method === 'session/new') {
    send({ jsonrpc: '2.0', id: msg.id, result: { sessionId, configOptions: [] } });
    return;
  }
  if (msg.method === 'session/prompt') {
    promptId = msg.id;
    sendNext();
    return;
  }
  if (msg.method === 'session/close') {
    send({ jsonrpc: '2.0', id: msg.id, result: {} });
    return;
  }
  if (msg.id && !msg.method) sendNext();
});
`;
    await writeFile(join(bin, 'agy'), agyPeer, { mode: 0o700 });

    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [isolatedServerPath],
      cwd: isolatedDir,
      env: { HOME: isolatedDir, PATH: bin, DROID_PLUGIN_DATA: dataDir },
      stderr: 'pipe',
    }));

    const call = async (name: string, args: Record<string, unknown>) =>
      parseToolText(await client.callTool({ name, arguments: args }));

    const sentinelPattern =
      /PROMPT_SENTINEL_TEXT|EDIT_TEXT_SENTINEL|TITLE_SENTINEL|CMD_SENTINEL_ARG|WIRE_CALL_SENTINEL|CommandLine|"Path"|"Content"/;
    const detailCodePattern = /unrecognized_file_fields|ineligible_command_restriction|editShape|"s2"/;

    // 1. Start interactive turn; first two denials occur before the 3rd request pauses for review.
    const liveRun = await call('harness_run', {
      provider: 'antigravity',
      cwd: tempRepo.dir,
      prompt: 'PROMPT_SENTINEL_TEXT',
      interactive: true,
      waitSeconds: 5,
    });
    assert.equal(liveRun.status, 'permission_required');
    assert.deepEqual(liveRun.permissionDiagnostics, ['request_unrecognized', 'request_ineligible']);
    assert.equal(liveRun.deniedActions, undefined);
    assert.doesNotMatch(JSON.stringify(liveRun), detailCodePattern);
    assert.doesNotMatch(JSON.stringify(liveRun), sentinelPattern);

    const runId = String(liveRun.runId);
    const livePoll = await call('harness_wait', { runId, waitSeconds: 0 });
    assert.equal(livePoll.status, 'permission_required');
    assert.deepEqual(livePoll.permissionDiagnostics, ['request_unrecognized', 'request_ineligible']);
    assert.doesNotMatch(JSON.stringify(livePoll), detailCodePattern);
    assert.doesNotMatch(JSON.stringify(livePoll), sentinelPattern);

    const liveStatus = await call('harness_status', { runId });
    assert.equal((liveStatus.run as Call).status, 'running');
    assert.deepEqual((liveStatus.run as Call).permissionDiagnostics, ['request_unrecognized', 'request_ineligible']);
    assert.doesNotMatch(JSON.stringify(liveStatus), detailCodePattern);
    assert.doesNotMatch(JSON.stringify(liveStatus), sentinelPattern);

    // 2. Decline the 3rd action so the turn finishes with all 3 denials.
    const permission = liveRun.permission as Call;
    const finalReply = await call('harness_decide', {
      runId,
      conversationId: permission.conversationId,
      requestId: permission.requestId,
      toolCallId: permission.toolCallId,
      decision: 'deny',
      waitSeconds: 5,
    });
    assert.equal(finalReply.status, 'denied');
    assert.deepEqual(finalReply.deniedActions, [
      { action: 'edit', reason: 'request_unrecognized', check: 'unrecognized_file_fields', editShape: 's2' },
      { action: 'execute', reason: 'request_ineligible', check: 'ineligible_command_restriction' },
      { action: 'execute', reason: 'review_not_approved' },
    ]);
    assert.ok(Array.isArray(finalReply.permissionDiagnostics));
    assert.ok((finalReply.permissionDiagnostics as string[]).includes('request_unrecognized'));
    assert.ok((finalReply.permissionDiagnostics as string[]).includes('request_ineligible'));
    assert.ok((finalReply.permissionDiagnostics as string[]).includes('review_not_approved'));
    assert.doesNotMatch(JSON.stringify(finalReply.permissionDiagnostics), detailCodePattern);
    assert.doesNotMatch(JSON.stringify(finalReply.diagnosis), detailCodePattern);
    assert.doesNotMatch(JSON.stringify([finalReply.deniedActions, finalReply.permissionDiagnostics, finalReply.diagnosis]), sentinelPattern);

    // 3. Persisted single-run status exposes anonymized deniedActions; list status stays aggregate-only.
    const persistedStatus = await call('harness_status', { runId });
    const persistedRun = persistedStatus.run as Call;
    assert.deepEqual(persistedRun.deniedActions, [
      { action: 'Denied action', reason: 'request_unrecognized', check: 'unrecognized_file_fields', editShape: 's2' },
      { action: 'Denied action', reason: 'request_ineligible', check: 'ineligible_command_restriction' },
      { action: 'Denied action', reason: 'review_not_approved' },
    ]);
    assert.doesNotMatch(JSON.stringify(persistedRun.permissionDiagnostics), detailCodePattern);
    assert.doesNotMatch(JSON.stringify(persistedStatus), sentinelPattern);

    const statusList = await call('harness_status', {});
    assert.equal(statusList.count, 1);
    assert.equal(((statusList.runs as Call[])[0]!).deniedActions, undefined);
    assert.doesNotMatch(JSON.stringify(statusList), detailCodePattern);
    assert.doesNotMatch(JSON.stringify(statusList), sentinelPattern);

    // 4. Persisted JSON record and JSONL activity log stay privacy-clean; activity log has no per-request detail.
    const rawRecordText = await readFile(join(dataDir, 'runs', `${runId}.json`), 'utf8');
    const rawRecord = JSON.parse(rawRecordText) as { deniedActions?: unknown; permissionDiagnostics?: unknown };
    assert.deepEqual(rawRecord.deniedActions, persistedRun.deniedActions);
    assert.doesNotMatch(JSON.stringify(rawRecord.permissionDiagnostics), detailCodePattern);
    assert.doesNotMatch(rawRecordText, sentinelPattern);

    const rawActivityLog = await readFile(join(dataDir, 'logs', `${runId}.jsonl`), 'utf8');
    assert.ok(rawActivityLog.trim().length > 0);
    assert.doesNotMatch(rawActivityLog, detailCodePattern);
    assert.doesNotMatch(rawActivityLog, sentinelPattern);
  });

  it('runs bundled plugin/bin/cli.mjs doctor and audit from /tmp with no node_modules', async () => {
    const isolatedDir = await mkdtemp(join(tmpdir(), 'fbe-isolated-cli-'));
    const dataDir = await mkdtemp(join(tmpdir(), 'fbe-isolated-cli-data-'));
    const tempRepo = await createTempGitRepo();

    try {
      const bundledCliSrc = join(repoRoot, 'plugin', 'bin', 'cli.mjs');
      const isolatedCliPath = join(isolatedDir, 'cli.mjs');
      await copyFile(bundledCliSrc, isolatedCliPath);
      await chmod(isolatedCliPath, 0o755);
      const bin = await isolatedBinaries(isolatedDir);

      const doctorExec = await execFileAsync(
        process.execPath,
        [isolatedCliPath, 'doctor', '--json'],
        {
          cwd: isolatedDir,
          env: { PATH: bin, DROID_PLUGIN_DATA: dataDir, FBE_SPACE_ID: 'fixture' },
        },
      );
      const doctorJson = JSON.parse(doctorExec.stdout) as {
        version: string;
        providers: Array<{ provider: string; approvalPolicy?: string }>;
        binaries: { git: string | null };
      };
      assert.equal(doctorJson.version, '0.5.5');
      assert.ok(doctorJson.binaries.git);
      assert.deepEqual(doctorJson.providers.map(p => p.provider).sort(), ['antigravity', 'codex', 'grok']);
      assert.equal(doctorJson.providers.find(p => p.provider === 'codex')?.approvalPolicy, 'no-escalation');

      const auditExec = await execFileAsync(
        process.execPath,
        [isolatedCliPath, 'audit', '--cwd', tempRepo.dir, '--json'],
        { cwd: isolatedDir, env: { PATH: '/usr/bin', DROID_PLUGIN_DATA: dataDir } },
      );
      const auditJson = JSON.parse(auditExec.stdout) as {
        allChecksPassed: boolean;
        repoAudit: { isGitRepo: boolean; hasChanges: boolean };
      };
      assert.equal(auditJson.allChecksPassed, true);
      assert.equal(auditJson.repoAudit.isGitRepo, true);
      assert.equal(auditJson.repoAudit.hasChanges, false);
    } finally {
      await Promise.all([
        rm(isolatedDir, { recursive: true, force: true }),
        rm(dataDir, { recursive: true, force: true }),
        tempRepo.cleanup(),
      ]);
    }
  });

});

type Call = Record<string, unknown>;

async function fixture(t: TestContext, run?: HarnessRegistry['run']) {
  const tempRepo = await createTempGitRepo();
  const storeDir = await realpath(await mkdtemp(join(tmpdir(), 'fbe-inmem-store-')));
  const runStore = new RunStore({ baseDir: storeDir });
  const adapter = new AntigravityAdapter();
  ready(adapter);
  adapter.listModels = async () => [{ provider: adapter.id, id: 'model', displayName: 'Model' }];
  const registry = new HarnessRegistry([adapter]);
  const turns: HarnessRunOptions[] = [];
  registry.run = async (provider, options, onEvent) => {
    turns.push(options);
    const conversationId = options.conversationId ?? `conv-${turns.length}`;
    onEvent?.({ type: 'init', provider, timestamp: new Date().toISOString(), conversationId });
    if (run) return run(provider, options, onEvent);
    await writeFile(join(options.cwd, 'sample.txt'), `turn-${turns.length}\n`);
    return {
      ...result(),
      conversationId,
      response: `Completed turn ${turns.length}`,
      toolCalls: [{ name: 'edit', status: 'done', output: 'PRIVATE-OUTPUT' }],
    };
  };
  const spaceCalls: string[][] = [];
  const docs = new Map<string, { body: string; version: number }>();
  const spaces: string[] = [];
  const server = createHarnessMcpServer({
    registry, runStore,
    probe: async () => ({ installed: true, source: 'path' }),
    spaceOptions: {
      env: {},
      execCommand: async (_, args) => {
        spaceCalls.push([...args]);
        if (args[1] === 'status') {
          const status = { spaces: spaces.map(spaceId => ({ spaceId })) };
          return { exitCode: 0, stdout: JSON.stringify(status), stderr: '' };
        }
        const path = args[2] === 'get' ? args[5]! : args[4]!;
        const key = `${args[3]}/${path}`;
        const current = docs.get(key);
        if (args[2] === 'get') {
          if (current) {
            return { exitCode: 0, stdout: JSON.stringify({ id: key, path, ...current }), stderr: '' };
          }
          return { exitCode: 1, stdout: '{"metadata":{"reason":"document_not_found"}}', stderr: '' };
        }
        const body = await readFile(args[args.indexOf('--file') + 1]!, 'utf8');
        const version = (current?.version ?? 0) + 1;
        docs.set(key, { body, version });
        return { exitCode: 0, stdout: JSON.stringify({ documentId: key, path, version }), stderr: '' };
      },
    },
  });
  const [local, remote] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'fixture', version: '1' });
  await server.connect(remote);
  await client.connect(local);
  t.after(async () => {
    await client.close();
    await server.close();
    await tempRepo.cleanup();
    await rm(storeDir, { recursive: true, force: true });
  });
  const call = async (name: string, args: Call) =>
    parseToolText(await client.callTool({ name, arguments: args }));
  const start = (args: Call = {}) =>
    call('harness_run', { prompt: 'Private task', cwd: tempRepo.dir, ...args });
  return { client, turns, runStore, spaceCalls, docs, spaces, call, start, cwd: tempRepo.dir };
}

function result(status: HarnessRunStatus = 'success'): HarnessRunResult {
  return {
    provider: 'antigravity', status, exitCode: 0, durationSeconds: 1,
    toolCalls: [], warnings: [], deniedActions: [], rawEventsCount: 1, response: '', stderr: '',
  };
}

function action(cwd: string, toolCallId = 'call-1'): HarnessPermissionRequest {
  return {
    cwd, conversationId: 'conv-1', toolCallId,
    kind: 'execute', command: 'pnpm test', paths: [], title: 'Run project tests',
  };
}

function reply(snapshot: Call, decision = 'allow_once') {
  const { requestId, toolCallId, conversationId } = snapshot.permission as Call;
  return { requestId, toolCallId, conversationId, decision, runId: snapshot.runId };
}

describe('Factory MCP control', () => {
  it('exposes the loaded server module SHA-256 in harness_list', async (t) => {
    const { call } = await fixture(t);
    const expected = createHash('sha256')
      .update(await readFile(join(repoRoot, 'src', 'mcp', 'server.ts')))
      .digest('hex');
    const list = await call('harness_list', {});
    assert.equal(list.serverSha256, expected);
  });

  it('requires explicit sandbox protection for older ACP records with unknown flags', async (t) => {
    const { call, runStore, cwd, turns } = await fixture(t);
    await runStore.saveRun({
      runId: 'older', protocol: 'acp', provider: 'antigravity',
      cwd, conversationId: 'older-acp', status: 'success', startedAt: new Date().toISOString(),
      toolCalls: [], logPath: runStore.getLogPath('older'),
    });
    const args = { cwd, conversationId: 'older-acp', prompt: 'More' };
    for (const option of [{}, { sandbox: false }]) {
      const rejected = await call('harness_continue', { ...args, ...option });
      assert.match(String(rejected.error), /sandbox/i);
    }
    assert.equal(turns.length, 0);
    const resumed = await call('harness_continue', { ...args, sandbox: true });
    assert.equal(resumed.status, 'success');
    assert.equal(turns[0]?.sandbox, true);
  });

  it('refuses missing explicit tasks before any agent action or task write', async (t) => {
    const { start, turns, docs } = await fixture(t);
    const result = await start({ workstreamTaskId: 'TASK-ABSENT', workstreamSpaceId: 'one' });
    assert.equal(result.status, 'error');
    assert.equal(turns.length, 0);
    assert.equal(docs.size, 0);
  });

  it('refuses missing or ambiguous task destinations and restores the bound space on resume', async (t) => {
    const { start, cwd, call, spaces, turns, spaceCalls, docs } = await fixture(t);
    const target = { agentSessionId: 'wrapper', createWorkstreamTask: true };
    assert.match(String((await start(target)).error), /space/i);
    spaces.push('one', 'two');
    assert.match(String((await start(target)).error), /space/i);
    assert.equal(turns.length, 0);
    assert.equal(docs.size, 0);
    assert.ok(spaceCalls.every(args => args.join(' ') === 'space status --session wrapper'));
    spaces.pop();
    const first = await start(target);
    assert.equal(first.status, 'success');
    const sync = first.workstreamSync as Call;
    assert.equal(sync.spaceId, 'one');
    spaces.unshift('two');
    const before = spaceCalls.length;
    const second = await call('harness_continue', { cwd, prompt: 'More', conversationId: first.conversationId });
    assert.equal(second.status, 'success');
    assert.equal((second.workstreamSync as Call).taskId, sync.taskId);
    assert.equal((second.workstreamSync as Call).spaceId, 'one');
    assert.ok(spaceCalls.slice(before).every(args => args[1] === 'doc' && args[3] === 'one'));
    assert.equal(docs.size, 2);
  });

  it('returns only fixed eligible denial labels to the noninteractive parent, never the logs', async (t) => {
    const { start, call, runStore, docs } = await fixture(t, async () => ({
      ...result('denied'),
      deniedActions: [
        { action: 'execute', displayName: 'pnpm test' },
        { action: 'execute', displayName: 'node --test PRIVATE.cjs' },
        { action: 'execute', displayName: 'git push' },
        { action: 'execute', displayName: 'pwd\nPRIVATE' },
        { action: 'PRIVATE', displayName: 'pwd' },
      ],
    }));
    const denied = await start({ interactive: false, workstreamSpaceId: 'one', createWorkstreamTask: true });
    assert.deepEqual(denied.deniedActions, [
      { action: 'execute', displayName: 'pnpm test' },
      { action: 'execute' }, { action: 'execute' }, { action: 'execute' }, { action: 'Denied action' },
    ]);
    assert.match(String(denied.nextStep), /not approval/);
    const runId = String(denied.runId);
    const status = await call('harness_status', { runId });
    const interactive = await start({ interactive: true });
    const outputs = [
      status, interactive, await runStore.getRun(runId), await runStore.readEventLog(runId),
      ...docs.values(),
    ];
    assert.doesNotMatch(JSON.stringify(outputs), /pnpm test|PRIVATE|git push|displayName/);
  });

  it('never substitutes another provider and labels authentication guidance from the registry', async (t) => {
    const { start, turns } = await fixture(t, async () => ({
      ...result('auth_required'), authRequired: true,
    }));
    const unknown = await start({ provider: 'not-enabled' });
    assert.equal(unknown.status, 'error');
    assert.equal(turns.length, 0);
    const response = await start({ provider: 'ANTIGRAVITY' });
    assert.equal(response.status, 'auth_required');
    assert.equal(response.provider, 'antigravity');
    assert.equal(response.agentLabel, '[Antigravity]');
    assert.match(String(response.nextStep), /^\[Antigravity\] requires authentication/);
    assert.equal(turns.length, 1);
  });

  it('resumes in the original workspace, agent and task; never replays private content', async (t) => {
    const { start, call, cwd, turns, spaceCalls } = await fixture(t);
    const models = await call('harness_models', {});
    assert.equal(models.count, 1);
    assert.equal(models.agentLabel, '[Antigravity]');
    const first = await start({
      agentSessionId: 'wrapper', workstreamSpaceId: 'space', createWorkstreamTask: true,
    });
    assert.equal(first.status, 'success');
    assert.equal(first.agentLabel, '[Antigravity]');
    assert.equal(first.conversationId, 'conv-1');
    assert.equal((first.gitAudit as Call).headChanged, false);
    assert.doesNotMatch(JSON.stringify(first), /PRIVATE-OUTPUT/);
    const taskId = (first.workstreamSync as Call).taskId;
    assert.match(String(taskId), /^TASK-AGY-/);
    const follow = { cwd, prompt: 'Next edit', conversationId: first.conversationId };
    const before = spaceCalls.length;
    for (const mismatch of [
      { cwd: tmpdir() }, { agentSessionId: 'other' }, { workstreamTaskId: 'other' },
      { workstreamSpaceId: 'other' }, { conversationId: 'unknown' },
    ]) {
      const rejected = await call('harness_continue', { ...follow, ...mismatch });
      assert.equal(rejected.status, 'error');
    }
    assert.equal(spaceCalls.length, before);
    assert.equal(turns.length, 1);
    const second = await call('harness_continue', follow);
    assert.equal(second.response, 'Completed turn 2');
    assert.equal(second.conversationId, first.conversationId);
    assert.equal(turns[1]?.conversationId, first.conversationId);
    assert.equal((second.workstreamSync as Call).taskId, taskId);
    assert.equal((second.workstreamSync as Call).spaceId, 'space');
    assert.ok(spaceCalls.length > before);
    const detail = await call('harness_status', { runId: second.runId });
    assert.equal((detail.run as Call).agentSessionId, 'wrapper');
    assert.doesNotMatch(JSON.stringify(detail), /PRIVATE-OUTPUT|Next edit|Completed turn/);
  });

  it('returns bounded progress and allows exactly the selected action once', async (t) => {
    const decisions: string[] = [];
    const { start, call, cwd } = await fixture(t, async (_, options) => {
      for (const id of ['first', 'second']) {
        decisions.push(await options.onPermission!(action(options.cwd, id), options.signal!));
      }
      return { ...result('partial'), deniedActions: [{ action: 'Denied test' }] };
    });
    const first = await start({ interactive: true, waitSeconds: 0 });
    assert.equal(first.status, 'running');
    const ask = await call('harness_wait', { runId: first.runId });
    assert.equal(ask.status, 'permission_required');
    assert.equal((ask.permission as Call).command, 'pnpm test');
    assert.equal((ask.permission as Call).cwd, cwd);
    const allow = reply(ask);
    for (const mismatch of [
      { toolCallId: 'wrong' }, { conversationId: 'wrong' },
      { requestId: randomUUID() }, { runId: randomUUID() },
    ]) {
      assert.ok((await call('harness_decide', { ...allow, ...mismatch })).error);
    }
    assert.deepEqual(decisions, []);
    const second = await call('harness_decide', allow);
    assert.equal(second.status, 'permission_required');
    assert.notEqual((second.permission as Call).requestId, allow.requestId);
    assert.ok((await call('harness_decide', allow)).error);
    const deny = reply(second, 'deny');
    const final = await call('harness_decide', deny);
    assert.equal(final.status, 'partial');
    assert.equal(final.permissionExpired, undefined);
    assert.ok((await call('harness_decide', deny)).error);
    assert.deepEqual(decisions, ['allow_once', 'deny']);
  });

  it('reports a permission expiry separately from a canceled turn or explicit denial', async (t) => {
    let decision: string | undefined;
    const { start, call } = await fixture(t, async (_, options) => {
      decision = await options.onPermission!(action(options.cwd), options.signal!);
      return { ...result('denied'), deniedActions: [{ action: 'execute' }] };
    });
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
    const pending = await start({ interactive: true });
    assert.equal(pending.status, 'permission_required');
    t.mock.timers.tick(120_000);
    const final = await call('harness_wait', { runId: pending.runId });
    assert.equal(decision, 'deny');
    assert.equal(final.status, 'denied');
    assert.equal(final.permissionExpired, true);
    assert.match(String(final.permissionReason), /expired and was denied/);
    assert.ok((await call('harness_decide', reply(pending))).error);
  });

  it('stops pending work and rejects late approvals', async (t) => {
    let decision: string | undefined;
    const { start, call } = await fixture(t, async (_, options) => {
      decision = await options.onPermission!(action(options.cwd), options.signal!);
      return result();
    });
    const pending = await start({ interactive: true });
    assert.equal(pending.status, 'permission_required');
    const stop = await call('harness_cancel', { runId: pending.runId });
    assert.equal(stop.status, 'cancelled');
    assert.equal(stop.permissionExpired, undefined);
    assert.equal(decision, 'deny');
    assert.ok((await call('harness_decide', reply(pending))).error);
    assert.equal((stop.gitAudit as Call).headChanged, false);
  });

  it('fails closed without a human and rejects legacy restrictions before dispatch', async (t) => {
    const { start, client, cwd, turns } = await fixture(t);
    for (const args of [{ mode: 'ask' }, { mode: 'edit-and-run' }, { jsonSchema: '{}' }]) {
      assert.equal((await start(args)).status, 'error');
    }
    const unknown = await client.callTool({
      name: 'harness_run', arguments: { cwd, prompt: 'test', allowShell: false },
    });
    assert.equal(unknown.isError, true);
    assert.equal(turns.length, 0);
    assert.equal((await start()).status, 'success');
    assert.equal(turns[0]?.mode, undefined);
    assert.equal(turns[0]?.onPermission, undefined);
  });

  it('rejects unsupported legacy continuations without touching their logs', async (t) => {
    const { cwd, call, runStore, turns } = await fixture(t);
    const legacy = {
      provider: 'antigravity', runId: 'old', conversationId: 'legacy', cwd,
      status: 'success' as const, startedAt: new Date().toISOString(), logPath: 'old.jsonl',
      prompt: 'PRIVATE-PROMPT', response: 'PRIVATE-REPLY', toolCalls: [],
    };
    await runStore.saveRun(legacy);
    const error = await call('harness_continue', { cwd, conversationId: 'legacy', prompt: 'More' });
    assert.match(String(error.error), /legacy.*start a new/i);
    const status = await call('harness_status', { runId: 'old' });
    assert.doesNotMatch(JSON.stringify(status), /PRIVATE-/);
    assert.deepEqual(await runStore.getRun('old'), legacy);
    assert.equal(turns.length, 0);
  });

  for (const end of ['disconnect', 'abort']) {
    it(`aborts the worker on MCP ${end}`, async (t) => {
      const abort = new AbortController();
      let begin!: () => void;
      const started = new Promise<void>((resolve) => { begin = resolve; });
      const { start, client, runStore } = await fixture(t, async (_, options) => {
        begin();
        if (!options.signal!.aborted) {
          await new Promise<void>((done) => options.signal!.addEventListener('abort', () => done(), { once: true }));
        }
        return result('cancelled');
      });
      let done!: () => void;
      const saved = new Promise<void>((resolve) => { done = resolve; });
      const save = runStore.saveRun.bind(runStore);
      runStore.saveRun = async (record) => {
        await save(record);
        if (record.status === 'cancelled') done();
      };
      const running = await start({ waitSeconds: 0 });
      assert.equal(running.status, 'running');
      await started;
      if (end === 'disconnect') await client.close();
      else {
        const wait = client.callTool({
          name: 'harness_wait', arguments: { runId: running.runId },
        }, undefined, { signal: abort.signal });
        setImmediate(() => abort.abort());
        await assert.rejects(wait);
      }
      await saved;
    });
  }
});
