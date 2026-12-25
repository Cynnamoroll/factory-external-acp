import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chmod, link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { AntigravityAdapter } from '../src/adapters/antigravity.js';
import { CodexAdapter } from '../src/adapters/index.js';
import { grokPath } from '../src/adapters/grok-path.js';
import {
  ClaudeAdapter,
  createDefaultRegistry,
  GrokAdapter,
  HarnessRegistry,
  InvalidAgentLabelError,
  parseGrokModelsOutput,
  SUPPORTED_VERSIONS,
  UnknownProviderError,
} from '../src/adapters/registry.js';
import type { HarnessAdapter } from '../src/adapters/types.js';
import { selectProvider } from '../src/discovery/index.js';

const grokBanner = 'grok 2.0.15 (f5c6f2a85b5a, public 1.0.106) [unified]';

function fixture(): HarnessAdapter {
  return {
    id: 'antigravity',
    displayName: 'Antigravity',
    agentLabel: '[Antigravity]',
    binary: 'agy',
    protocol: 'acp',
    launch: { command: 'agy', args: ['acp'] },
    async checkAvailability() {
      return {
        provider: this.id,
        displayName: this.displayName,
        agentLabel: this.agentLabel,
        binary: this.binary,
        protocol: this.protocol,
        available: false,
        status: 'missing_binary',
      };
    },
    async listModels() {
      return [];
    },
  };
}

describe('ACP provider eligibility', () => {
  it('does not accept stderr-only protocol help from Grok or Codex', async t => {
    const root = await mkdtemp(join(tmpdir(), 'fbe-no-stderr-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    for (const adapter of [new CodexAdapter({ binaryPath: join(root, 'codex') }),
      new GrokAdapter({ binaryPath: join(root, 'grok') })]) {
      await writeFile(adapter.binary, `#!/bin/sh
case "$*" in
  --version) echo 'codex-cli 0.177.3' ;;
  "--no-auto-update --version") echo '${grokBanner}' ;;
  "app-server --help") printf 'Usage: codex app-server [OPTIONS]\\n  --stdio\\n' >&2 ;;
  "--no-auto-update agent stdio --help") echo 'Usage: grok agent stdio [OPTIONS]' >&2 ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 });
      assert.equal((await adapter.checkAvailability()).available, false);
    }
  });

  it('checks the Codex CLI and explicit App Server stdio flag without starting a server or model', async t => {
    const root = await mkdtemp(join(tmpdir(), 'fbe-codex-discovery-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const binaryPath = join(root, 'codex');
    const codex = new CodexAdapter({ binaryPath });
    assert.equal((await codex.checkAvailability()).status, 'missing_binary');
    const writeCli = (version: string, help: string, exit = 0) => writeFile(binaryPath, `#!/bin/sh
echo "$*" >> "$0.log"
case "$*" in
  "--version") echo '${version}' ;;
  "app-server --help") printf '%s\\n' '${help}'; exit ${exit} ;;
  *) exit 7 ;;
esac
`, { mode: 0o700 });
    const version = 'codex-cli 0.177.3';
    const help = 'Usage: codex app-server [OPTIONS] [COMMAND]\n      --stdio\n          Use stdio as the transport';
    for (const unsupported of [
      `${version}.1`, `${version} (custom)`,
      'other 0.177.3', `codex-cli 0.176.0\n${version}`,
    ]) {
      await writeCli(unsupported, help);
      const rejected = await codex.checkAvailability();
      assert.equal(rejected.available, false, unsupported);
      assert.equal(rejected.status, 'error');
    }
    assert.deepEqual(new Set((await readFile(`${binaryPath}.log`, 'utf8')).trim().split('\n')), new Set(['--version']));
    for (const supported of ['0.175.0', '0.177.4', '1.0.0', '0.177.3-rc.1', '0.177.3+build']) {
      await writeCli(`codex-cli ${supported}`, help);
      const info = await codex.checkAvailability();
      assert.equal(info.available, true, supported);
      assert.equal(info.version, supported);
    }
    await writeFile(`${binaryPath}.log`, '');
    await writeCli(version, help);
    const entry = await codex.checkAvailability();
    assert.equal(entry.provider, 'codex');
    assert.equal(entry.agentLabel, '[Codex]');
    assert.equal(entry.displayName, 'Codex');
    assert.equal(entry.protocol, 'acp');
    assert.equal(entry.acpBridge, 'local-app-server');
    assert.deepEqual(entry.launch, { command: 'codex', args: ['app-server', '--stdio'] });
    assert.equal(entry.version, '0.177.3');
    assert.equal(entry.available, true);
    assert.equal(await readFile(`${binaryPath}.log`, 'utf8'), '--version\napp-server --help\n');
    for (const invalid of ['Usage: codex [OPTIONS]\n  --stdio', 'Usage: codex app-server\n  --stdio-extra',
      'Usage: codex app-server\n  --listen <URL> (default: stdio://)']) {
      await writeCli(version, invalid);
      assert.equal((await codex.checkAvailability()).available, false);
    }
    await writeCli(version, help, 1);
    assert.equal((await codex.checkAvailability()).available, false);
    const registry = createDefaultRegistry(undefined, undefined, { binaryPath });
    assert.equal(registry.get('codex').binary, binaryPath);
    assert.deepEqual(await registry.listAllProviders(async name => ({ installed: name === binaryPath, source: 'path' })), []);
    await writeCli(version, help);
    const rows = await registry.listAllProviders(async name => ({ installed: name === binaryPath, source: 'path' }));
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.acpBridge, 'local-app-server');
    registry.get('codex').checkAvailability = async () => ({ ...entry, acpBridge: undefined });
    assert.equal((await registry.run('codex', { cwd: root, prompt: 'fixture' })).status, 'error');
    assert.equal((await registry.run('codex', { cwd: root, prompt: 'fixture', conversationId: 'existing' })).status, 'error');
  });

  it('uses only the local App Server catalog for an explicit Codex model request', async t => {
    const root = await mkdtemp(join(tmpdir(), 'fbe-codex-models-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const binaryPath = join(root, 'codex');
    const path = `${root}:/nonexistent`;
    await writeFile(binaryPath, `#!${process.execPath}
const { appendFileSync } = require('node:fs');
const { createInterface } = require('node:readline');
if (process.env.PATH !== '${path}') process.exit(4);
const args = process.argv.slice(2).join(' ');
if (args === '--version') { console.log('codex-cli 0.177.3'); process.exit(0); }
if (args === 'app-server --help') { console.log('Usage: codex app-server\\n  --stdio'); process.exit(0); }
if (args !== 'app-server --stdio') process.exit(2);
createInterface({ input: process.stdin }).on('line', line => {
  const { method, id, params } = JSON.parse(line);
  appendFileSync(process.argv[1] + '.log', method + '\\n');
  if (method === 'initialized') return;
  const result = method === 'initialize' ? { userAgent: 'codex-cli/0.177.3' }
    : method === 'model/list' && params.includeHidden === false
      ? { data: [{ id: 'example', displayName: 'Example' }, { id: 'hidden', hidden: true }] }
      : process.exit(3);
  console.log(JSON.stringify({ id, result }));
});
`, { mode: 0o700 });
    const codex = new CodexAdapter({ binaryPath });
    const info = await codex.checkAvailability({ path, cwd: root });
    assert.equal(info.available, true);
    assert.deepEqual(await codex.listModels(info), [{ provider: 'codex', id: 'example', displayName: 'Example' }]);
    assert.equal(await readFile(`${binaryPath}.log`, 'utf8'), 'initialize\ninitialized\nmodel/list\n');
  });

  it('lists models through the probed launcher and PATH, not a relative shadow from the child cwd', async t => {
    const root = await mkdtemp(join(tmpdir(), 'fbe-model-launcher-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const verified = join(root, 'bin');
    const shadow = join(root, 'shadow');
    await mkdir(verified);
    await mkdir(shadow);
    const path = `${shadow.slice(1)}:${verified}`;
    const original = process.env.PATH;
    t.after(() => { process.env.PATH = original; });
    process.env.PATH = shadow;
    for (const Adapter of [AntigravityAdapter, GrokAdapter, CodexAdapter]) {
      const adapter = new Adapter();
      const launcher = join(verified, adapter.binary);
      await writeFile(join(shadow, adapter.binary), `#!/bin/sh
echo "unexpected" >> "${shadow}/calls"
exit 7
`, { mode: 0o700 });
      await writeFile(launcher, `#!/bin/sh
[ "$PATH" = "${path}" ] || exit 8
echo "$*" >> "$0.log"
case "$*" in
  --version) echo '1.5.29' ;;
  "acp --help") echo 'Usage: agy acp' ;;
  models) printf 'example\\tExample\\n' ;;
  "--no-auto-update --version") echo '${grokBanner}' ;;
  "--no-auto-update agent stdio --help") echo 'Usage: grok agent stdio' ;;
  "--no-auto-update models") printf 'Available models:\\n  * grok-example\\n' ;;
  *) exit 9 ;;
esac
`, { mode: 0o700 });
      if (adapter.id !== 'codex') {
        const info = await adapter.checkAvailability({ path, cwd: root });
        assert.equal(info.resolvedPath, launcher);
        assert.equal((await adapter.listModels(info))[0]?.provider, adapter.id);
        assert.equal((await readFile(`${launcher}.log`, 'utf8')).trim().split('\n').length, 3);
        await assert.rejects(adapter.listModels({ ...info, resolvedPath: join(shadow, adapter.binary) }));
      }
      await writeFile(launcher, '#!/bin/sh\necho "$*" >> "$0.stale"\necho 0.0.1\n');
      const failed = await adapter.checkAvailability({ path, cwd: root });
      assert.equal(failed.available, false);
      await assert.rejects(adapter.listModels(failed), /Unable to list models/);
      await assert.rejects(new Adapter({ binaryPath: launcher }).listModels(), /Unable to list models/);
      const probes = adapter.id === 'antigravity' ? ['--version', 'acp --help'] :
        [adapter.id === 'grok' ? '--no-auto-update --version' : '--version'];
      assert.deepEqual((await readFile(`${launcher}.stale`, 'utf8')).trim().split('\n'), [...probes, ...probes]);
    }
    await assert.rejects(readFile(join(shadow, 'calls')), { code: 'ENOENT' });
  });

  it('does not probe a launcher or open a catalog for an already cancelled model request', async t => {
    const root = await mkdtemp(join(tmpdir(), 'fbe-cancelled-models-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    for (const [Adapter, name] of [
      [AntigravityAdapter, 'agy'], [GrokAdapter, 'grok'], [CodexAdapter, 'codex'], [ClaudeAdapter, 'claude'],
    ] as const) {
      const binaryPath = join(root, name);
      await writeFile(binaryPath, '#!/bin/sh\necho "$*" >> "$0.log"\nexit 1\n', { mode: 0o700 });
      const adapter = new Adapter({ binaryPath });
      await assert.rejects(adapter.listModels(undefined, AbortSignal.abort()), { name: 'AbortError' });
      await assert.rejects(readFile(`${binaryPath}.log`), { code: 'ENOENT' });
    }
  });

  it('rejects a Codex catalog cancelled while its worker is closing', async t => {
    const root = await mkdtemp(join(tmpdir(), 'fbe-codex-cleanup-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const binaryPath = join(root, 'codex');
    await writeFile(binaryPath, `#!${process.execPath}
const { writeFileSync } = require('node:fs');
const args = process.argv.slice(2).join(' ');
if (args === '--version') { console.log('codex-cli 0.177.3'); process.exit(0); }
if (args === 'app-server --help') { console.log('Usage: codex app-server\\n  --stdio'); process.exit(0); }
setInterval(() => {}, 1000);
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { method, id } = JSON.parse(line);
  if (id === undefined) return;
  const result = method === 'initialize' ? { userAgent: 'codex-cli/0.177.3' }
    : { data: [{ id: 'example', displayName: 'Example' }] };
  console.log(JSON.stringify({ id, result }));
}).on('close', () => writeFileSync(process.argv[1] + '.closing', ''));
`, { mode: 0o700 });
    const controller = new AbortController();
    const listing = assert.rejects(new CodexAdapter({ binaryPath }).listModels(undefined, controller.signal),
      { name: 'AbortError' });
    // The bridge closes stdin only after it has received the catalog.
    const deadline = Date.now() + 5000;
    while (!existsSync(`${binaryPath}.closing`) && Date.now() < deadline) await setTimeout(10);
    assert.ok(existsSync(`${binaryPath}.closing`));
    controller.abort();
    await listing;
  });

  it('registers the two native ACP harnesses and the local Codex bridge', t => {
    const original = process.env.FBE_EXPERIMENTAL_CLAUDE;
    t.after(() => {
      if (original === undefined) delete process.env.FBE_EXPERIMENTAL_CLAUDE;
      else process.env.FBE_EXPERIMENTAL_CLAUDE = original;
    });
    delete process.env.FBE_EXPERIMENTAL_CLAUDE;
    const registry = createDefaultRegistry();
    assert.deepEqual(registry.listAdapters().map(x => x.id), ['antigravity', 'grok', 'codex']);
    assert.deepEqual(registry.listPlanned(), []);
    const grok = registry.get('GROK');
    assert.equal(grok.displayName, 'Grok Build CLI');
    assert.equal(grok.agentLabel, '[Grok]');
    assert.equal(grok.binary, 'grok');
    assert.equal(grok.protocol, 'acp');
    assert.deepEqual(grok.launch, { command: 'grok', args: ['--no-auto-update', 'agent', 'stdio'] });
    const codex = registry.get('CODEX');
    assert.ok(codex instanceof CodexAdapter);
    assert.equal(codex.agentLabel, '[Codex]');
    assert.equal(codex.protocol, 'acp');
    assert.deepEqual(codex.launch, { command: 'codex', args: ['app-server', '--stdio'] });
    for (const args of [['exec'], ['app-server'], ['app-server', '--stdio', '--extra']]) {
      assert.throws(() => registry.register(Object.assign(new CodexAdapter(), {
        launch: { command: 'codex', args },
      })), /ACP launch/);
    }
    assert.throws(() => registry.get('unapproved'), UnknownProviderError);
  });

  it('checks local Grok ACP support before reporting availability, listing models only on demand', async t => {
    const root = await mkdtemp(join(tmpdir(), 'fbe-grok-discovery-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const binaryPath = join(root, 'grok');
    const registry = createDefaultRegistry({ binaryPath: join(root, 'agy') }, { binaryPath },
      { binaryPath: join(root, 'codex') }, { binaryPath: join(root, 'claude') });
    const grok = registry.get('grok');
    assert.equal((await grok.checkAvailability()).status, 'missing_binary');
    await writeFile(binaryPath, `#!/bin/sh
echo "$*" >> "$0.log"
case "$*" in
  "--no-auto-update --version") echo '${grokBanner}' ;;
  "--no-auto-update agent stdio --help") echo 'Usage: grok agent stdio [OPTIONS]' ;;
  "--no-auto-update models") printf 'Default model: grok-example\\nAvailable models:\\n  * grok-example (default)\\n  - grok-example-build-fast\\n' ;;
  *) exit 7 ;;
esac
`, { mode: 0o755 });
    const providers = await registry.listAllProviders();
    assert.deepEqual(providers.map(p => [p.provider, p.available]), [['grok', true]]);
    assert.equal(providers[0]?.version, '2.0.15');
    assert.equal('acpBridge' in providers[0]!, false);
    assert.equal(await readFile(`${binaryPath}.log`, 'utf8'), '--no-auto-update --version\n--no-auto-update agent stdio --help\n');
    assert.deepEqual((await grok.listModels()).map(m => m.id), ['grok-example', 'grok-example-build-fast']);
    assert.deepEqual(parseGrokModelsOutput('unrelated output\n- grok-example'), []);
    await writeFile(binaryPath, `#!/bin/sh
echo '${grokBanner}'
`);
    const stale = await grok.checkAvailability();
    assert.equal(stale.available, false);
    assert.equal(stale.status, 'error');
    assert.deepEqual(await registry.listAllProviders(), []);
    await assert.rejects(grok.listModels(), /Unable to list models/);
  });

  it('keeps the Git guard and account launcher ahead of a verified user Grok without changing global PATH', async t => {
    const home = await mkdtemp(join(tmpdir(), 'fbe-grok-home-'));
    t.after(() => rm(home, { recursive: true, force: true }));
    const guard = join(home, 'guard');
    const dispatcher = join(home, '.local/state/omarchy/agent-accounts/bin');
    const user = join(home, '.local/bin');
    const install = join(home, 'downloads');
    const workspace = join(home, 'workspace');
    for (const dir of [guard, dispatcher, user, install, workspace]) await mkdir(dir, { recursive: true });
    const inert = (file: string) => writeFile(file, '#!/bin/sh\nexit 1\n', { mode: 0o700 });
    await inert(join(dispatcher, 'grok'));
    await inert(join(guard, 'git'));
    const original = process.env.PATH;
    const path = [guard, dispatcher, '/usr/bin', '/bin', user].join(':');
    const scoped = [guard, dispatcher, user, '/usr/bin', '/bin'].join(':');
    assert.equal(grokPath(path, workspace, home), path);
    await inert(join(install, 'agent-host'));
    await symlink(join(install, 'agent-host'), join(user, 'grok'));
    assert.equal(grokPath(path, workspace, home), scoped);
    assert.equal(grokPath(scoped, workspace, home), scoped);
    assert.equal(grokPath(path, install, home), path);
    assert.equal(grokPath('/usr/bin:/bin', workspace, home), '/usr/bin:/bin');
    await chmod(join(install, 'agent-host'), 0o777);
    assert.equal(grokPath(path, workspace, home), path);
    await chmod(join(install, 'agent-host'), 0o700);
    await mkdir(join(install, '.git'));
    assert.equal(grokPath(path, workspace, home), path);
    await rm(join(install, '.git'), { recursive: true });
    await inert(join(workspace, 'grok'));
    const shadowed = `${workspace}:${path}`;
    assert.equal(grokPath(shadowed, workspace, home), shadowed);
    assert.equal(process.env.PATH, original);
  });

  it('preserves trusted Grok aliases before the user and system directories without skipping other launchers', async t => {
    const home = await mkdtemp(join(tmpdir(), 'fbe-grok-alias-'));
    t.after(() => rm(home, { recursive: true, force: true }));
    const dispatcher = join(home, '.local/state/omarchy/agent-accounts/bin');
    const user = join(home, '.local/bin');
    const guard = join(home, 'guard');
    const alias = join(home, 'alias');
    const second = join(home, 'second');
    const other = join(home, 'other');
    const workspace = join(home, 'workspace');
    for (const dir of [dispatcher, user, guard, alias, second, other, workspace]) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
    }
    for (const dir of [dispatcher, user, other]) {
      await writeFile(join(dir, 'grok'), 'inert\n', { mode: 0o700 });
    }
    await symlink(join(user, 'grok'), join(alias, 'grok'));
    await link(join(user, 'grok'), join(second, 'grok'));
    const path = (...dirs: string[]) => [guard, dispatcher, ...dirs, '/usr/bin', user].join(':');
    const scoped = [guard, dispatcher, alias, user, '/usr/bin'].join(':');
    assert.equal(grokPath(path(alias), workspace, home), scoped);
    assert.equal(grokPath(scoped, workspace, home), scoped);
    assert.equal(grokPath(path(alias, second), workspace, home),
      [guard, dispatcher, alias, second, user, '/usr/bin'].join(':'));
    for (const blocked of [path(other), path(alias, other), path(other, alias), path(dispatcher), path('../alias')]) {
      assert.equal(grokPath(blocked, workspace, home), blocked);
    }
    assert.equal(grokPath(path(alias), alias, home), path(alias));
    await chmod(alias, 0o770);
    assert.equal(grokPath(path(alias), workspace, home), path(alias));
    await chmod(alias, 0o700);
    await mkdir(join(alias, '.git'));
    assert.equal(grokPath(path(alias), workspace, home), path(alias));
  });

  it('rechecks the unified Grok banner and stdio capability at public dispatch', async t => {
    const root = await mkdtemp(join(tmpdir(), 'fbe-grok-release-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const binaryPath = join(root, 'grok');
    const registry = createDefaultRegistry(undefined, { binaryPath });
    const put = (version: string, help = 'Usage: grok agent stdio [OPTIONS]') => writeFile(binaryPath, `#!/bin/sh
echo "$*" >> "$0.log"
case "$*" in
  "--no-auto-update --version") echo '${version}' ;;
  "--no-auto-update agent stdio --help") echo '${help}' ;;
  *) exit 9 ;;
esac
`, { mode: 0o700 });
    await put(grokBanner);
    assert.equal((await registry.get('grok').checkAvailability()).available, true);
    await writeFile(`${binaryPath}.log`, '');
    const options = { prompt: 'fixture', cwd: root };
    for (const banner of [
      'grok 1.0.106 (f5c6f2a85b5a)', 'grok 2.0.15', `${grokBanner} extra`,
    ]) {
      await put(banner);
      assert.equal((await registry.run('grok', options)).status, 'error');
      assert.equal((await registry.run('grok', { ...options, conversationId: 'opaque' })).status, 'error');
    }
    const log = await readFile(`${binaryPath}.log`, 'utf8');
    assert.deepEqual(new Set(log.trim().split('\n')), new Set(['--no-auto-update --version']));
    await put(grokBanner, 'Usage: grok agent stdio-old');
    assert.equal((await registry.run('grok', options)).status, 'error');
    assert.equal(await readFile(`${binaryPath}.log`, 'utf8'), `${log}--no-auto-update --version\n--no-auto-update agent stdio --help\n`);
    for (const version of ['2.0.14', '2.0.16', '2.0.15-beta', '2.0.15+custom']) {
      await put(grokBanner.replace('2.0.15', version));
      await writeFile(`${binaryPath}.log`, '');
      for (const conversationId of [undefined, 'opaque']) {
        // The compatible stub exits on the actual launch, not at discovery.
        assert.equal((await registry.run('grok', { ...options, conversationId })).status, 'error');
      }
      assert.equal(await readFile(`${binaryPath}.log`, 'utf8'),
        '--no-auto-update --version\n--no-auto-update agent stdio --help\n--no-auto-update agent stdio\n'.repeat(2));
    }
  });

  it('probes and starts the very same launcher on the guarded turn PATH', async t => {
    const root = await mkdtemp(join(tmpdir(), 'fbe-turn-launcher-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const guard = join(root, 'guard');
    const bin = join(root, 'bin');
    await mkdir(guard);
    await mkdir(bin);
    const shadow = join(guard, 'agy');
    const launcher = join(bin, 'agy');
    const log = `${launcher}.log`;
    const path = `${guard}:${bin}`;
    await writeFile(launcher, `#!/bin/sh
[ "$PATH" = "${path}" ] && [ "$AGY_CLI_DISABLE_AUTO_UPDATE" = true ] || exit 8
echo "$*" >> "$0.log"
case "$*" in
  --version) echo '1.5.29' ;;
  "acp --help") echo 'Usage: agy acp [flags]' ;;
  acp) exit 1 ;;
esac
`, { mode: 0o700 });
    const registry = createDefaultRegistry();
    const options = { prompt: 'fixture', cwd: root, extraEnv: { PATH: path }, timeoutSeconds: 2 };
    await registry.run('antigravity', options);
    assert.equal(await readFile(log, 'utf8'), '--version\nacp --help\nacp\n');
    await writeFile(shadow, '#!/bin/sh\necho "$*" >> "$0.log"\necho 1.5.27\n', { mode: 0o700 });
    const result = await registry.run('antigravity', { ...options, conversationId: 'opaque' });
    assert.equal(result.status, 'error');
    assert.equal(await readFile(`${shadow}.log`, 'utf8'), '--version\nacp --help\n');
    assert.equal(await readFile(log, 'utf8'), '--version\nacp --help\nacp\n');
  });

  it('rejects mismatched launch descriptors and cannot switch providers after registration', async () => {
    const registry = new HarnessRegistry();
    const grok = { ...fixture(), ...new GrokAdapter() };
    for (const change of [
      { agentLabel: '[Antigravity]' },
      { binary: 'agy' },
      { launch: { command: 'grok', args: ['agent', 'stdio'] } },
      { launch: { command: 'grok', args: ['--no-auto-update', '-p'] } },
      { launch: { command: 'grok', args: ['--no-auto-update', 'agent', 'stdio', '--always-approve'] } },
    ]) {
      assert.throws(() => registry.register({ ...grok, ...change }), /agentLabel|ACP/);
    }
    registry.register(grok);
    Object.assign(grok, fixture());
    await assert.rejects(
      registry.run('grok', { cwd: process.cwd(), prompt: 'Continue', conversationId: 'session-1' }),
      /provider changed/,
    );
  });

  it('offers only installed ACP harnesses without probing missing launchers, listing models or asking for setup', async () => {
    const registry = createDefaultRegistry();
    const checked: string[] = [];
    for (const adapter of registry.listAdapters()) {
      adapter.checkAvailability = async () => {
        checked.push(adapter.binary);
        return {
          provider: adapter.id, displayName: adapter.displayName, agentLabel: adapter.agentLabel,
          binary: adapter.binary, protocol: 'acp', available: true, status: 'available',
          version: SUPPORTED_VERSIONS[adapter.id as keyof typeof SUPPORTED_VERSIONS],
          ...(adapter.id === 'codex' ? { acpBridge: 'local-app-server' as const } : {}),
        };
      };
      adapter.listModels = async () => assert.fail('discovery cannot invoke model listing');
    }
    const labels = new Map([['agy', '[Antigravity]'], ['grok', '[Grok]'], ['codex', '[Codex]']]);
    for (const installed of [['agy', 'grok', 'codex'], ['agy', 'grok'], ['agy'], ['grok'], ['codex'], []]) {
      checked.length = 0;
      const entries = await registry.listAllProviders(async binary => ({
        installed: installed.includes(binary), source: 'omarchy',
      }));
      assert.deepEqual(checked, installed);
      assert.deepEqual(entries.map(x => x.binary), installed);
      for (const entry of entries) {
        assert.equal(entry.protocol, 'acp');
        assert.equal(entry.agentLabel, labels.get(entry.binary));
        assert.equal(entry.acpBridge, entry.binary === 'codex' ? 'local-app-server' : undefined);
        assert.equal(entry.launch?.command, entry.binary);
        assert.equal('setup' in entry, false);
      }
    }
    assert.deepEqual(await registry.listAllProviders(async () => ({ installed: null, source: 'path' })), []);
    assert.deepEqual(checked, []);
    await assert.rejects(selectProvider(registry, 'grok', async () => ({ installed: false, source: 'path' })), {
      message: 'No supported ACP harnesses are available.',
    });
    assert.deepEqual(checked, []);
    await assert.rejects(selectProvider(registry, 'grok', async binary => ({
      installed: binary === 'agy', source: 'omarchy',
    })), { message: 'Available ACP harnesses: [Antigravity].' });
    assert.deepEqual(checked, ['agy']);
    assert.deepEqual(await new HarnessRegistry([fixture()]).listAllProviders(
      async () => ({ installed: true, source: 'path' }),
    ), []);
  });

  it('rejects missing, malformed and mismatched agent labels', () => {
    const registry = new HarnessRegistry([], []);
    for (const agentLabel of [undefined, 'Antigravity', '[]', '[   ]']) {
      const adapter = Object.assign(fixture(), { agentLabel });
      assert.throws(() => registry.register(adapter), InvalidAgentLabelError);
    }
    assert.throws(() => registry.register({ ...fixture(), agentLabel: '[Wrong]' }), /agentLabel/);
    assert.equal(registry.has('antigravity'), false);
  });

  it('requires both ACP and an approved executable and argument list', () => {
    const registry = new HarnessRegistry([], []);
    for (const change of [
      { protocol: undefined },
      { protocol: 'print' },
      { id: 'unapproved' },
      { binary: 'other' },
      { binary: '/tmp/other' },
      { launch: undefined },
      { launch: { command: 'other', args: ['acp'] } },
      { launch: { command: 'agy', args: ['-p'] } },
      { launch: { command: 'agy', args: ['acp', '--extra'] } },
    ]) {
      const adapter = Object.assign(fixture(), change);
      assert.throws(() => registry.register(adapter), /ACP/);
    }
    assert.deepEqual(registry.listAdapters(), []);
  });

  it('rechecks a changed adapter on each turn without invoking a legacy run method', async () => {
    let called = false;
    const adapter = {
      ...fixture(),
      async run() {
        called = true;
      },
    };
    const registry = new HarnessRegistry([adapter], []);
    const options = { cwd: process.cwd(), prompt: 'Review parser' };
    adapter.launch = { command: 'agy', args: ['-p'] };
    await assert.rejects(registry.run('antigravity', options), /ACP/);
    adapter.launch = { command: 'agy', args: ['acp'] };
    adapter.agentLabel = 'Antigravity';
    await assert.rejects(
      registry.run('antigravity', { ...options, conversationId: 'session-1' }),
      InvalidAgentLabelError,
    );
    assert.equal(called, false);
  });
});
