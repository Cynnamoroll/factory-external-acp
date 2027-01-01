import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { Socket } from 'node:net';
import { join, relative } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { AntigravityAdapter } from '../src/adapters/antigravity.js';
import { GrokAdapter } from '../src/adapters/grok.js';
import { createDefaultRegistry, HarnessRegistry } from '../src/adapters/registry.js';
import { runCli } from '../src/cli/main.js';
import {
  detectInstallation, inspectProviders, matchesRelease, selectProvider,
  type InstallationProbe,
} from '../src/discovery/index.js';
import { createHarnessMcpServer } from '../src/mcp/server.js';
import { RunStore } from '../src/runner/index.js';
import { isolatedBinaries, ready, UNIFIED_GROK_VERSION } from './discovery-fixture.js';
import { canonicalTempDir } from './temp-dir.js';

async function workspace(t: TestContext) {
  const root = await canonicalTempDir('fbe-discovery-');
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

describe('Quiet installation detection', () => {
  it('accepts different native client versions without a bridge marker', () => {
    for (const [provider, version, older, newer] of [
      ['antigravity', '1.5.29', '1.5.27', '1.5.30'],
      ['grok', '2.0.15', '1.0.106', '2.0.16'],
    ] as const) {
      assert.equal(matchesRelease(provider, { version }), true);
      assert.equal(matchesRelease(provider, { version, acpBridge: 'local-agent-sdk' }), false);
      for (const supported of [older, newer, `${version}-rc.1`, `${version}+build`]) {
        assert.equal(matchesRelease(provider, { version: supported }), true);
      }
      for (const invalid of [undefined, '', 'not-a-version', `${version}\nother`]) {
        assert.equal(matchesRelease(provider, { version: invalid }), false);
      }
    }
    assert.equal(matchesRelease('unregistered', {}), false);
  });

  it('checks only the installed Antigravity CLI, not account launchers, candidates or workspace shadows', async (t) => {
    const root = await workspace(t);
    const bin = await isolatedBinaries(root);
    const wrapper = join(root, 'omarchy', 'agent-accounts', 'bin');
    await mkdir(wrapper, { recursive: true });
    await symlink(join(bin, 'agy'), join(wrapper, 'agy'));
    const probes: string[][] = [];
    const check = async (name: string, directory?: string) => {
      probes.push([name, directory ?? '']);
      return true;
    };
    assert.deepEqual(await detectInstallation('agy', root, `${wrapper}:${bin}`, check),
      { installed: true, source: 'omarchy' });
    assert.deepEqual(probes, [['agy', bin]]);
    assert.equal((await detectInstallation('agy', root, wrapper, check)).installed, false);
    assert.deepEqual(await detectInstallation('agy', root, bin, async () => false),
      { installed: false, source: 'omarchy' });
    assert.deepEqual(await detectInstallation('agy', root, bin, async () => null),
      { installed: true, source: 'path' });
    assert.deepEqual(await detectInstallation(join(bin, 'agy'), root, '', check),
      { installed: true, source: 'path' });
    assert.equal((await detectInstallation('agy', bin, bin, check)).installed, null);
    assert.equal((await detectInstallation('unsupported-acp', root, bin, check)).installed, null);
    assert.equal(probes.length, 2);
  });

  it('honors an Omarchy negative before version checks, but falls back to PATH on timeout or unsupported hosts', async (t) => {
    const root = await workspace(t);
    const bin = await isolatedBinaries(root);
    const registry = createDefaultRegistry();
    let calls = 0;
    for (const adapter of registry.listAdapters()) {
      adapter.checkAvailability = async () => { calls++; throw new Error('must not run'); };
    }
    const negative: InstallationProbe = (binary, cwd) =>
      detectInstallation(binary, cwd, bin, async () => false);
    assert.deepEqual(await negative('agy', root), { installed: false, source: 'omarchy' });
    assert.deepEqual(await inspectProviders(registry, negative), []);
    assert.equal(calls, 0);
    for (const check of [
      async () => null,
      async () => { throw new Error('ETIMEDOUT'); },
      async () => { throw new Error('ENOENT'); },
    ]) {
      assert.deepEqual(await detectInstallation('grok', root, bin, check), { installed: true, source: 'path' });
      assert.deepEqual(await detectInstallation('grok', root, '', check), { installed: false, source: 'path' });
    }
  });

  it('distinguishes stale launchers from real executables and rejects workspace shadows', async (t) => {
    const root = await workspace(t);
    const bin = await isolatedBinaries(root);
    const wrapper = join(root, 'omarchy', 'agent-accounts', 'bin');
    const repo = join(root, 'repo');
    await mkdir(wrapper, { recursive: true });
    await mkdir(join(repo, '.git'), { recursive: true });
    const marker = join(root, 'unexpected');
    for (const path of [join(wrapper, 'grok'), join(repo, 'grok'), join(repo, 'omarchy')]) {
      await writeFile(path, `#!/bin/sh\ntouch "${marker}"\n`, { mode: 0o700 });
    }
    assert.equal((await detectInstallation('grok', root, wrapper, async () => null)).installed, false);
    assert.equal((await detectInstallation('grok', root, wrapper, async () => true)).installed, false);
    assert.deepEqual(await detectInstallation('grok', root, `${wrapper}:${bin}`, async () => true),
      { installed: true, source: 'omarchy' });
    assert.equal((await detectInstallation('grok', root, `${repo}:${bin}`)).installed, null);
    assert.equal((await detectInstallation('grok', repo, `.:${bin}`)).installed, null);
    const links = join(root, 'links');
    await mkdir(links);
    await symlink(join(repo, 'grok'), join(links, 'grok'));
    assert.equal((await detectInstallation('grok', root, links)).installed, null);
    const localLink = join(root, 'local-link');
    await mkdir(localLink);
    await symlink(join(bin, 'grok'), join(localLink, 'grok'));
    assert.equal((await detectInstallation('grok', bin, localLink, async () => true)).installed, null);
    assert.equal(existsSync(marker), false);
  });

  it('rejects inward and outward executable symlinks under a PATH-directory alias and symlinked workspaces', async t => {
    const root = await workspace(t);
    const nonGitWs = join(root, 'ws');
    const outsideDir = join(root, 'outside');
    const outsideBin = join(root, 'outside-bin');
    await mkdir(nonGitWs, { mode: 0o700 });
    await mkdir(outsideDir, { mode: 0o700 });
    await mkdir(outsideBin, { mode: 0o700 });
    await writeFile(join(outsideBin, 'agy'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
    await writeFile(join(nonGitWs, 'real-agy'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });

    // Outward symlink: PATH alias -> non-Git workspace, workspace/agy -> outside-bin/agy
    await symlink(join(outsideBin, 'agy'), join(nonGitWs, 'agy'));
    const pathAliasToWs = join(root, 'path-alias-to-ws');
    await symlink(nonGitWs, pathAliasToWs);
    const wsAlias = join(root, 'ws-alias');
    await symlink(nonGitWs, wsAlias);
    assert.equal((await detectInstallation('agy', nonGitWs, pathAliasToWs, async () => true)).installed, null);
    assert.equal((await detectInstallation('agy', wsAlias, pathAliasToWs, async () => true)).installed, null);

    // Inward symlink: PATH alias -> outsideDir, outsideDir/agy -> non-Git workspace/real-agy
    await symlink(join(nonGitWs, 'real-agy'), join(outsideDir, 'agy'));
    const pathAliasToOutside = join(root, 'path-alias-to-outside');
    await symlink(outsideDir, pathAliasToOutside);
    assert.equal((await detectInstallation('agy', nonGitWs, pathAliasToOutside, async () => true)).installed, null);
    assert.equal((await detectInstallation('agy', wsAlias, pathAliasToOutside, async () => true)).installed, null);

    // Legitimate non-shadow binary outside workspace still resolves cleanly.
    assert.deepEqual(
      await detectInstallation('agy', wsAlias, outsideBin, async () => null),
      { installed: true, source: 'path' },
    );
  });

  it('verifies Grok behind the Omarchy dispatcher when HOME is a symlink, including when process.cwd() is physical HOME', async t => {
    const root = await workspace(t);
    const realHome = join(root, 'real-home');
    const aliasHome = join(root, 'alias-home');
    await mkdir(realHome, { mode: 0o700 });
    await symlink(realHome, aliasHome);

    const dispatcher = join(realHome, '.local/state/omarchy/agent-accounts/bin');
    const local = join(realHome, '.local/bin');
    const repo = join(realHome, 'repo');
    for (const dir of [dispatcher, local, repo]) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await writeFile(join(dir, 'grok'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
    }
    await mkdir(join(repo, '.git'));

    const aliasDispatcher = join(aliasHome, '.local/state/omarchy/agent-accounts/bin');
    const aliasLocal = join(aliasHome, '.local/bin');
    const { stdout } = await promisify(execFile)(process.execPath, ['--import', import.meta.resolve('tsx'), '--input-type=module', '-e', `
      import { detectInstallation } from '${new URL('../src/discovery/index.ts', import.meta.url).href}';
      const [repoDir, aliasHomeDir] = process.argv.slice(1);
      const path = process.env.PATH;
      const checked = [];
      const check = async (binary, dir) => { checked.push([binary, dir]); return true; };
      const fromDefaultPhysicalHome = await detectInstallation('grok', undefined, path, check);
      const fromAliasHome = await detectInstallation('grok', aliasHomeDir, path, check);
      const fromRepo = await detectInstallation('grok', repoDir, path, check);
      const shadow = await detectInstallation('grok', repoDir, repoDir + ':' + path, check);
      console.log(JSON.stringify({ fromDefaultPhysicalHome, fromAliasHome, fromRepo, shadow, checked }));
    `, repo, aliasHome], {
      cwd: realHome,
      env: { HOME: aliasHome, PATH: `${aliasDispatcher}:/usr/bin:/bin` },
    });
    assert.deepEqual(JSON.parse(stdout), {
      fromDefaultPhysicalHome: { installed: true, source: 'omarchy' },
      fromAliasHome: { installed: true, source: 'omarchy' },
      fromRepo: { installed: true, source: 'omarchy' },
      shadow: { installed: null, source: 'path' },
      checked: [['grok', aliasLocal], ['grok', aliasLocal], ['grok', aliasLocal]],
    });
  });

  it('checks the scoped Grok install behind the Omarchy dispatcher and refuses workspace shadows', async t => {
    const home = await workspace(t);
    const dispatcher = join(home, '.local/state/omarchy/agent-accounts/bin');
    const local = join(home, '.local/bin');
    const repo = join(home, 'repo');
    const marker = join(home, 'unexpected');
    for (const dir of [dispatcher, local, repo]) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await writeFile(join(dir, 'grok'), `#!/bin/sh\n: > "${marker}"\n`, { mode: 0o700 });
    }
    await mkdir(join(repo, '.git'));
    // Isolate HOME and PATH so even the presence of another user installation cannot affect routing.
    const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
      import { detectInstallation } from '${new URL('../src/discovery/index.ts', import.meta.url).href}';
      const [repo, local] = process.argv.slice(1);
      const path = process.env.PATH;
      const checked = [];
      const check = async (binary, dir) => { checked.push([binary, dir]); return true; };
      const normal = await detectInstallation('grok', repo, path, check);
      const shadow = await detectInstallation('grok', repo, repo + ':' + path, check);
      const conflicting = await detectInstallation('grok', local, path, check);
      console.log(JSON.stringify({ normal, shadow, conflicting, checked, unchanged: process.env.PATH === path }));
    `, repo, local], {
      env: { HOME: home, PATH: `${dispatcher}:/usr/bin:/bin` },
    });
    assert.deepEqual(JSON.parse(stdout), {
      normal: { installed: true, source: 'omarchy' },
      shadow: { installed: null, source: 'path' },
      conflicting: { installed: null, source: 'path' },
      checked: [['grok', local]],
      unchanged: true,
    });
    assert.equal(existsSync(marker), false);
  });

  it('requires official version and ACP help for native providers even when both executables exist', async (t) => {
    const root = await workspace(t);
    const bin = await isolatedBinaries(root);
    const registry = new HarnessRegistry([
      new AntigravityAdapter({ binaryPath: join(bin, 'agy') }),
      new GrokAdapter({ binaryPath: join(bin, 'grok') }),
    ]);
    const available = async () => (await inspectProviders(registry)).map(p => p.provider);
    assert.deepEqual(await available(), ['antigravity', 'grok']);
    await writeFile(join(bin, 'grok'), `#!/bin/sh\necho "${UNIFIED_GROK_VERSION}"\n`);
    assert.deepEqual(await available(), ['antigravity']);
    await writeFile(join(bin, 'agy'), '#!/bin/sh\necho "1.5.29"\n');
    assert.deepEqual(await available(), []);
  });

  it('keeps installed providers whose version or help probe is slow on a cold start', async t => {
    const root = await workspace(t);
    const bin = await isolatedBinaries(root);
    // Real delays: execFile timeouts do not use the mockable global timers.
    await writeFile(join(bin, 'agy'), `#!/bin/sh
case "$*" in
  "--version") sleep 3.5 && echo '1.5.29' ;;
  "acp --help") echo 'Usage: agy acp [flags]' ;;
  *) exit 2 ;;
esac
`);
    await writeFile(join(bin, 'grok'), `#!/bin/sh
case "$*" in
  "--no-auto-update --version") echo '${UNIFIED_GROK_VERSION}' ;;
  "--no-auto-update agent stdio --help") sleep 3.5 && echo 'Usage: grok agent stdio [OPTIONS]' ;;
  *) exit 2 ;;
esac
`);
    const registry = new HarnessRegistry([
      new AntigravityAdapter({ binaryPath: join(bin, 'agy') }),
      new GrokAdapter({ binaryPath: join(bin, 'grok') }),
    ]);
    assert.deepEqual((await inspectProviders(registry)).map(p => p.provider), ['antigravity', 'grok']);
  });

  it('stops slow probes on cancellation without searching for alternatives', async t => {
    const root = await workspace(t);
    const bin = await isolatedBinaries(root);
    await writeFile(join(bin, 'agy'), '#!/bin/sh\nexec sleep 8\n');
    await writeFile(join(bin, 'grok'), '#!/bin/sh\necho called >> "$0.log"\nexit 2\n');
    const registry = new HarnessRegistry([
      new AntigravityAdapter({ binaryPath: join(bin, 'agy') }),
      new GrokAdapter({ binaryPath: join(bin, 'grok') }),
    ]);
    const started = Date.now();
    await assert.rejects(selectProvider(registry, 'antigravity', undefined, undefined, AbortSignal.timeout(300)),
      { name: 'TimeoutError' });
    assert.ok(Date.now() - started < 5000);
    assert.equal(existsSync(join(bin, 'grok.log')), false);
  });

  it('does not report an unfinished search for alternatives as a verified absence', async t => {
    const installed: InstallationProbe = async () => ({ installed: true, source: 'path' });
    const agy = new AntigravityAdapter();
    const grok = new GrokAdapter();
    const registry = new HarnessRegistry([agy, grok]);
    agy.checkAvailability = async () => { throw new Error('unusable'); };
    grok.checkAvailability = async () => { throw new Error('unusable'); };
    await assert.rejects(selectProvider(registry, 'antigravity', installed),
      { message: 'No supported ACP harnesses are available.' });
    const deadline = new AbortController();
    t.mock.method(AbortSignal, 'timeout', () => deadline.signal);
    grok.checkAvailability = async options => {
      deadline.abort();
      options?.signal?.throwIfAborted();
      return assert.fail('The search deadline must reach each probe');
    };
    await assert.rejects(selectProvider(registry, 'antigravity', installed),
      { message: 'The check for available ACP harnesses did not finish in time.' });
  });

  it('reports actual native versions, not historical baselines, with standard ACP help', async t => {
    const root = await workspace(t);
    const bin = await isolatedBinaries(root);
    for (const [binary, version, prefix, helpArgs, help] of [
      ['agy', '1.5.30-rc.1+build', '', 'acp --help', 'Usage: agy acp [OPTIONS]'],
      ['grok', '2.0.16', 'grok ', '--no-auto-update agent stdio --help', 'Usage: grok agent stdio [OPTIONS]'],
      ['grok', '1.9.9', 'grok ', '--no-auto-update agent stdio --help', 'Usage: grok agent stdio [OPTIONS]'],
      ['grok', '2.0.16-rc.1+build', 'grok ', '--no-auto-update agent stdio --help', 'Usage: grok agent stdio [OPTIONS]'],
    ]) {
      const versionArgs = binary === 'grok' ? '--no-auto-update --version' : '--version';
      const banner = `${prefix}${version}${binary === 'grok' ? ' (f5c6f2a85b5a, public 1.0.106) [unified]' : ''}`;
      await writeFile(join(bin, binary!), `#!/bin/sh
case "$*" in
  "${versionArgs}") echo '${banner}' ;;
  "${helpArgs}") echo '${help}' ${binary === 'agy' ? '>&2' : ''} ;;
  *) exit 2 ;;
esac
`, { mode: 0o700 });
      const adapter = binary === 'agy' ? new AntigravityAdapter({ binaryPath: join(bin, binary) })
        : new GrokAdapter({ binaryPath: join(bin, binary!) });
      const info = await adapter.checkAvailability();
      assert.equal(info.available, true);
      assert.equal(info.version, version);
    }
  });
});

async function discoveryFixture(t: TestContext, registry = createDefaultRegistry()) {
  const cwd = await workspace(t);
  const runStore = new RunStore({ baseDir: join(cwd, 'data') });
  const installed = new Set<string>();
  const probes: string[] = [];
  const actions: string[] = [];
  const probe: InstallationProbe = async binary => {
    probes.push(binary);
    return { installed: installed.has(binary), source: 'omarchy' };
  };
  for (const adapter of registry.listAdapters()) {
    ready(adapter);
    const check = adapter.checkAvailability.bind(adapter);
    const verified = new WeakSet();
    adapter.checkAvailability = async () => {
      actions.push(`${adapter.binary}:availability`);
      const info = Object.freeze(await check());
      verified.add(info);
      return info;
    };
    adapter.listModels = async availability => {
      assert.ok(availability && verified.delete(availability), 'Models must receive the original availability object once');
      actions.push(`${adapter.binary}:models`);
      return [];
    };
  }
  registry.run = async (provider, options, emit) => {
    actions.push(`${provider}:run`);
    const conversationId = options.conversationId ?? 'acp-session';
    emit?.({ type: 'init', provider, timestamp: new Date().toISOString(), conversationId });
    return {
      provider, conversationId, status: 'success', exitCode: 0, durationSeconds: 0.1,
      toolCalls: [], warnings: [], deniedActions: [], rawEventsCount: 1, response: 'Done', stderr: '',
    };
  };
  return { cwd, installed, probes, actions, registry, runStore, ...await controls(t, registry, runStore, probe) };
}

async function controls(t: TestContext, registry: HarnessRegistry, runStore: RunStore, probe?: InstallationProbe) {
  const deps = { registry, runStore, probe, spaceOptions: {
    execCommand: async () => ({ exitCode: 1, stdout: '', stderr: '' }),
  } };
  const server = createHarnessMcpServer(deps);
  const [local, remote] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'discovery', version: '1' });
  await server.connect(remote);
  await client.connect(local);
  t.after(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const reply = await client.callTool({ name, arguments: args });
    const body = (reply.content as { text: string }[])[0]!.text;
    return JSON.parse(body);
  };
  const cli = async (...args: string[]) => {
    let out = '', err = '';
    const code = await runCli(args, {
      stdout: s => { out += s; }, stderr: s => { err += s; },
    }, deps);
    return { code, out, err };
  };
  return { cli, call };
}

describe('Installed ACP choices', () => {

  it('CLI and MCP list models once using the verified launcher despite a cwd-relative PATH entry', async t => {
    const home = await workspace(t);
    const cwd = fileURLToPath(new URL('../', import.meta.url));
    const verified = join(home, 'verified');
    const other = join(home, 'relative');
    const trace = join(home, 'trace');
    for (const dir of [verified, other]) {
      await mkdir(dir);
      await writeFile(join(dir, 'grok'), `#!/bin/sh
echo "$0 $*" >> "${trace}"
case "$*" in
  "--no-auto-update --version") echo '${UNIFIED_GROK_VERSION}' ;;
  "--no-auto-update agent stdio --help") echo 'Usage: grok agent stdio [OPTIONS]' ;;
  "--no-auto-update models") printf 'Available models:\\n * grok-fixture\\n' ;;
  *) exit 2 ;;
esac
`, { mode: 0o700 });
    }
    // A second lookup with cwd '/' would resolve the relative directory instead.
    const env = { HOME: home, PATH: `${relative('/', other)}:${verified}`, DROID_PLUGIN_DATA: join(home, 'data') };
    const cli = await promisify(execFile)(process.execPath,
      ['--import', 'tsx', join(cwd, 'src/cli/main.ts'), 'models', '--provider', 'grok', '--json'], { cwd, env });
    assert.equal(JSON.parse(cli.stdout).models[0].id, 'grok-fixture');
    const client = new Client({ name: 'model-routing', version: '1' });
    t.after(() => client.close());
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: ['--import', 'tsx', join(cwd, 'src/mcp/server.ts')], cwd, env,
    }));
    const reply = await client.callTool({ name: 'harness_models', arguments: { provider: 'grok' } });
    assert.notEqual(reply.isError, true);
    assert.equal(JSON.parse((reply.content as { text: string }[])[0]!.text).models[0].id, 'grok-fixture');
    const calls = ['--version', 'agent stdio --help', 'models']
      .map(args => `${join(verified, 'grok')} --no-auto-update ${args}\n`).join('');
    assert.equal(await readFile(trace, 'utf8'), calls.repeat(2));
  });

  it('rejects mismatched bridge, provider and launcher metadata before model lookup', async (t) => {
    const { installed, call, registry, actions } = await discoveryFixture(t);
    installed.add('grok');
    const grok = registry.get('grok');
    const check = grok.checkAvailability.bind(grok);
    for (const mismatch of [{ acpBridge: 'local-agent-sdk' }, { provider: 'other' }, { binary: 'other' }] as const) {
      grok.checkAvailability = async () => ({ ...await check(), ...mismatch });
      assert.deepEqual((await call('harness_list')).providers, []);
      const rejected = await call('harness_models', { provider: 'grok' });
      assert.equal(rejected.error, 'No supported ACP harnesses are available.');
    }
    assert.ok(actions.every(a => a === 'grok:availability'));
  });

  it('performs installation-only startup, refreshes on demand and suppresses all unready providers', async (t) => {
    const unexpected = () => { throw new Error('Discovery must stay local'); };
    const fetch = t.mock.method(globalThis, 'fetch', unexpected);
    const connect = t.mock.method(Socket.prototype, 'connect', unexpected);
    const { installed, probes, actions, call, cli, registry } = await discoveryFixture(t);
    assert.deepEqual(probes.sort(), registry.listAdapters().map(adapter => adapter.binary).sort());
    assert.equal(actions.length, 0);
    const empty = await call('harness_list');
    assert.deepEqual(empty.providers, []);
    assert.equal(empty.defaultProvider, null);
    assert.equal(empty.message, 'No supported ACP harnesses are available.');
    installed.add('grok');
    const one = await call('harness_list');
    assert.deepEqual(one.providers.map((p: { provider: string }) => p.provider), ['grok']);
    assert.deepEqual(one.providers[0].installation, { installed: true, source: 'omarchy' });
    assert.doesNotMatch(JSON.stringify(one), /antigravity|planned|setup/i);
    installed.add('agy');
    const both = await call('harness_list');
    assert.equal(both.providers.length, 2);
    assert.equal(both.defaultProvider, 'antigravity');
    assert.doesNotMatch(JSON.stringify(both.providers), /permissionNotice|approvalPolicy/i);
    registry.get('grok').checkAvailability = async () => { throw new Error('unusable'); };
    const report = await cli('doctor', '--json');
    assert.equal(report.code, 0);
    assert.equal(JSON.parse(report.out).providers.length, 1);
    assert.doesNotMatch(report.out, /grok|unusable|setup/i);
    assert.ok(actions.every(a => a.endsWith(':availability')));
    assert.equal(fetch.mock.callCount(), 0);
    assert.equal(connect.mock.callCount(), 0);
  });

  it('rechecks missing or malformed versions on models, new turns and resumes without dispatch or fallback', async (t) => {
    const { cwd, installed, actions, cli, call, registry, runStore } = await discoveryFixture(t);
    installed.add('agy');
    installed.add('grok');
    const args = { provider: 'grok', cwd, prompt: 'Scoped edit' };
    const first = await call('harness_run', args);
    assert.equal(first.status, 'success');
    const grok = registry.get('grok');
    const check = grok.checkAvailability.bind(grok);
    for (const version of ['unknown', '2.0', '2.0.15\nother', undefined]) {
      grok.checkAvailability = async () => ({ ...await check(), version });
      const list = await call('harness_list');
      assert.deepEqual(list.providers.map((p: { provider: string }) => p.provider), ['antigravity']);
      const report = await cli('doctor', '--json');
      assert.deepEqual(JSON.parse(report.out).providers, list.providers);
      const message = 'Available ACP harnesses: [Antigravity].';
      assert.equal((await call('harness_models', { provider: args.provider })).error, message);
      assert.equal((await call('harness_run', args)).error, message);
      assert.equal((await call('harness_continue', { ...args, conversationId: first.conversationId })).error, message);
      for (const [command, ...params] of [
        ['models'], ['run', args.prompt], ['continue', '-c', first.conversationId, args.prompt],
      ] as const) {
        const rejected = await cli(command, '--provider', args.provider, '--cwd', cwd, ...params);
        assert.equal(rejected.code, 1);
        assert.equal(rejected.err.trim(), message);
      }
    }
    assert.deepEqual(actions.filter(a => !a.endsWith(':availability')), ['grok:run']);
    assert.equal((await runStore.listRuns()).length, 1);
  });

  it('retains a compatible older default and never replaces an incompatible one', async (t) => {
    const { cwd, installed, actions, cli, call, registry } = await discoveryFixture(t);
    installed.add('agy');
    installed.add('grok');
    const agy = registry.get('antigravity');
    const check = agy.checkAvailability.bind(agy);
    agy.checkAvailability = async () => ({ ...await check(), version: '1.5.27' });
    assert.equal((await call('harness_list')).defaultProvider, 'antigravity');
    agy.checkAvailability = async () => ({ ...await check(), version: '1.5.27', available: false });
    const list = await call('harness_list');
    assert.equal(list.defaultProvider, null);
    assert.deepEqual(list.providers.map((p: { provider: string }) => p.provider), ['grok']);
    const message = 'Available ACP harnesses: [Grok].';
    assert.equal((await call('harness_run', { cwd, prompt: 'Scoped edit' })).error, message);
    assert.equal((await cli('run', '--cwd', cwd, 'Scoped edit')).err.trim(), message);
    assert.ok(actions.every(a => a.endsWith(':availability')));
  });

  it('rejects missing requests with only verified labels, with no invocation, fallback or task', async (t) => {
    const { cwd, installed, actions, cli, call, runStore } = await discoveryFixture(t);
    const absent = { provider: 'grok', prompt: 'Scoped edit', cwd, createWorkstreamTask: true };
    assert.equal((await call('harness_run', absent)).error, 'No supported ACP harnesses are available.');
    installed.add('agy');
    const message = 'Available ACP harnesses: [Antigravity].';
    for (const [name, args] of [
      ['harness_run', absent],
      ['harness_continue', { ...absent, conversationId: 'nonexistent' }],
      ['harness_models', { provider: 'grok' }],
      ['harness_run', { ...absent, provider: 'agy' }],
      ['harness_continue', { ...absent, provider: 'agy', conversationId: 'nonexistent' }],
      ['harness_models', { provider: 'agy' }],
      ['harness_models', { provider: 'not-registered' }],
    ] as const) {
      const response = await call(name, args);
      assert.equal(response.error, message);
      assert.doesNotMatch(JSON.stringify(response), /grok|agy|not-registered|install|prompt|login/i);
    }
    for (const provider of ['grok', 'agy']) {
      const rejected = await cli('run', '--provider', provider, '--cwd', cwd, 'Scoped edit');
      assert.equal(rejected.err.trim(), message);
      assert.equal(rejected.code, 1);
    }
    assert.ok(actions.every(a => a === 'agy:availability'));
    assert.deepEqual(await runStore.listRuns(), []);
  });

  it('dispatches explicit Grok models, turns and follow-ups without changing providers', async (t) => {
    const { installed, actions, call, cli, cwd } = await discoveryFixture(t);
    installed.add('grok');
    const args = { provider: 'grok', cwd, prompt: 'Scoped edit' };
    assert.equal((await call('harness_models', { provider: 'grok' })).agentLabel, '[Grok]');
    const denied = await call('harness_run', { ...args, mode: 'default' });
    assert.match(denied.error, /mode/i);
    const first = await call('harness_run', args);
    assert.equal(first.agentLabel, '[Grok]');
    assert.equal(first.status, 'success');
    const more = await call('harness_continue', { ...args, conversationId: first.conversationId });
    assert.equal(more.conversationId, first.conversationId);
    assert.equal(more.provider, 'grok');
    const response = await cli('continue', '--provider', 'grok', '-c', first.conversationId, '--cwd', cwd, 'More');
    assert.equal(response.code, 0);
    assert.match(response.out, /^\[Grok\] Run/);
    assert.deepEqual(actions.filter(a => !a.endsWith(':availability')), ['grok:models', 'grok:run', 'grok:run', 'grok:run']);
  });
});
