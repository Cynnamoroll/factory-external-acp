import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { AntigravityAdapter, CodexAdapter, HarnessRegistry, type HarnessRunOptions } from '../src/adapters/index.js';
import { runCli } from '../src/cli/main.js';
import { RunStore } from '../src/runner/index.js';
import { ready } from './discovery-fixture.js';

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'fbe-test-cli-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const registry = new HarnessRegistry([new AntigravityAdapter()]);
  ready(registry.get('antigravity'));
  const runStore = new RunStore({ baseDir: join(dir, 'runs') });
  const turns: HarnessRunOptions[] = [];
  registry.run = async (provider, options) => {
    turns.push(options);
    return {
      provider, conversationId: 'session', status: 'success', durationSeconds: 1, exitCode: 0,
      model: options.model, effort: options.effort,
      response: 'Done', rawEventsCount: 1, stderr: 'PRIVATE-STDERR', warnings: [], deniedActions: [],
      toolCalls: [{ name: 'read', output: 'PRIVATE-OUTPUT', status: 'done' }],
    };
  };
  const run = async (...args: string[]) => {
    let out = '';
    let err = '';
    const code = await runCli(args, {
      stdout: (s) => { out += s; },
      stderr: (s) => { err += s; },
    }, { registry, runStore, probe: async () => ({ installed: true, source: 'path' }) });
    return { code, out, err };
  };
  return { dir, turns, run, registry, runStore };
}

describe('Standalone ACP CLI', () => {
  it('reports the package version for every version alias and help without starting a turn', async t => {
    const { run, turns } = await fixture(t);
    const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
    for (const alias of ['-v', '--version', 'version']) {
      assert.deepEqual(await run(alias), { code: 0, out: `${version}\n`, err: '' });
    }
    const help = await run('--help');
    assert.equal(help.code, 0);
    assert.equal(help.out.split('\n')[0], `fbe (factory-byok-extended v${version})`);
    assert.equal(turns.length, 0);
  });

  it('reports only recorded Git attempts and qualifies Codex logs in results and history', async t => {
    const { dir, run, registry, runStore } = await fixture(t);
    execFileSync('/usr/bin/git', ['init', '-q', '-b', 'main'], { cwd: dir });
    const codex = new CodexAdapter();
    ready(codex);
    registry.register(codex);
    const warning = /Codex sandbox.*temporary.*log.*empty log is inconclusive/i;
    const args = ['run', '--cwd', dir, '--provider', 'codex', 'Check'];
    const result = await run(...args);
    assert.equal(result.code, 0);
    assert.match(result.out, /recorded blocked Git attempts=0/);
    assert.doesNotMatch(result.out, /blocked git commands=0/i);
    assert.match(result.err, warning);
    const data = JSON.parse((await run(...args, '--json')).out);
    assert.equal(data.gitAudit.recordedBlockedGitAttempts, 0);
    assert.match(data.adapterResult.warnings.join(' '), warning);
    assert.match(data.record.warnings.join(' '), warning);
    for (const ids of [[data.runId], []]) {
      const human = await run('status', ...ids);
      assert.match(human.out + human.err, warning);
      const json = JSON.parse((await run('status', ...ids, '--json')).out);
      for (const item of json.runs ?? [json]) {
        assert.match(item.warnings.join(' '), warning);
        assert.equal(item.gitAudit.recordedBlockedGitAttempts, 0);
      }
    }
    const saved = await runStore.getRun(data.runId);
    assert.ok(saved?.gitAudit);
    saved.gitAudit.blockedGitCommands.push({
      timestamp: saved.startedAt, subcommand: 'probe', argv: [], cwd: '', reason: 'Blocked',
    });
    saved.warnings = ['Earlier warning'];
    await runStore.saveRun(saved);
    const history = JSON.parse((await run('status', data.runId, '--json')).out);
    assert.equal(history.gitAudit.recordedBlockedGitAttempts, 1);
    assert.equal(history.warnings[0], 'Earlier warning');
    assert.match(history.warnings[1], warning);
  });

  it('forwards explicit false distinctly from omission and omits transient denial details', async (t) => {
    const { run, dir, turns, registry } = await fixture(t);
    const original = registry.run;
    registry.run = async (...args) => ({
      ...await original(...args), status: 'denied',
      deniedActions: [{ action: 'execute', displayName: 'pnpm test' }],
    });
    const denied = await run('run', '--cwd', dir, '--sandbox=false', '--json', 'Try');
    assert.equal(denied.code, 1);
    assert.equal(turns[0]?.sandbox, false);
    assert.doesNotMatch(denied.out + denied.err, /pnpm test|displayName/);
    assert.equal(JSON.parse(denied.out).adapterResult.deniedActions.length, 1);
  });

  it('distinguishes a changed branch from a changed HEAD hash', async (t) => {
    const { run, dir, registry } = await fixture(t);
    execFileSync('/usr/bin/git', ['init', '-q', '-b', 'main'], { cwd: dir });
    const original = registry.run;
    registry.run = async (...args) => {
      await writeFile(join(dir, '.git', 'HEAD'), 'ref: refs/heads/other\n');
      return original(...args);
    };
    const changed = await run('run', '--cwd', dir, 'Check');
    assert.equal(changed.code, 1);
    assert.match(changed.out, /HEAD changed=no, branch changed=yes, policy violation=yes/);
    assert.match(changed.out, /recorded blocked Git attempts=0/);
    assert.doesNotMatch(changed.out + changed.err, /Codex sandbox/);
  });

  it('preserves run and continuation aliases without granting permissions or forcing a mode', async (t) => {
    const { run, dir, turns } = await fixture(t);
    const first = await run('run', '--cwd', dir, '--json', '-p', 'First');
    assert.equal(first.code, 0);
    assert.match(first.err, /without prompting/);
    assert.doesNotMatch(first.out, /PRIVATE-/);
    const data = JSON.parse(first.out);
    assert.equal(data.agentLabel, '[Antigravity]');
    assert.equal(data.record.protocol, 'acp');
    assert.equal(data.adapterResult.response, 'Done');
    assert.equal(turns[0]?.mode, undefined);
    assert.equal(turns[0]?.sandbox, undefined);
    assert.equal(turns[0]?.addDirs, undefined);
    assert.equal(turns[0]?.onPermission, undefined);
    const more = await run('continue', '-c', data.record.conversationId, '--cwd', dir, 'Next');
    assert.equal(more.code, 0);
    assert.match(more.out, /^\[Antigravity\] Run/);
    assert.equal(turns[1]?.conversationId, 'session');
    const bad = await run('continue', '-c', 'session', '--cwd', tmpdir(), 'Next');
    assert.equal(bad.code, 1);
    assert.match(bad.err, /different workspace/);
    assert.equal(turns.length, 2);
  });

  it('keeps the selected provider and explicit settings without fallback', async (t) => {
    const { run, dir, turns } = await fixture(t);
    const denied = await run('run', '--provider', 'not-enabled', '--cwd', dir, 'Do work');
    assert.equal(denied.code, 1);
    assert.equal(turns.length, 0);
    const first = await run('run', '--provider', 'ANTIGRAVITY', '--cwd', dir,
      '--sandbox', '--add-dir', dir, '--model', 'model', '--effort', 'high', 'Do work');
    assert.equal(first.code, 0);
    assert.equal(turns[0]?.sandbox, true);
    assert.deepEqual(turns[0]?.addDirs, [dir]);
    assert.equal(turns[0]?.model, 'model');
    assert.equal(turns[0]?.effort, 'high');
  });

  it('rejects ignored, ambiguous or legacy restrictions before dispatch', async (t) => {
    const { run, dir, turns } = await fixture(t);
    for (const args of [
      ['--mode', 'ask'], ['--mode=edit-and-run'], ['--mode', 'ask', '--mode', 'default'],
      ['--sandbox=invalid'], ['--sandbox', '--sandbox=false'], ['--no-shell'], ['--json-schema', '{}'], ['--timeout', 'NaN'],
      ['--conversation', 'one', '-c', 'two'],
    ]) {
      const result = await run('run', '--cwd', dir, ...args, 'Do work');
      assert.notEqual(result.code, 0);
      assert.match(result.err, /Error/);
    }
    assert.equal(turns.length, 0);
  });
});
