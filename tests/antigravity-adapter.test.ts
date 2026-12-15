import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  AntigravityAdapter, createDefaultRegistry, formatHarnessAgentTitle,
  parseAgyModelsOutput, UnknownProviderError,
} from '../src/adapters/index.js';

describe('Antigravity discovery', () => {
  it('parses tab-separated CLI model IDs and discards diagnostics', () => {
    assert.deepEqual(parseAgyModelsOutput('Fetching models\nnoise\n\na\tModel A\r\nb invalid\tBad\n'), [
      { provider: 'antigravity', id: 'a', displayName: 'Model A', raw: 'a\tModel A' },
    ]);
  });

  it('exposes the CLI and ACP contract without a separate execution entry point', async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'fbe-discovery-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const binaryPath = join(dir, 'agy');
    const registry = createDefaultRegistry({ binaryPath });
    const adapter = registry.get('antigravity');
    assert.equal((await adapter.checkAvailability()).status, 'missing_binary');
    await writeFile(binaryPath, `#!/bin/sh
[ "$AGY_CLI_DISABLE_AUTO_UPDATE" = true ] || exit 9
echo "$*" >> "$0.log"
case "$*" in
  --version) echo "1.5.29" ;;
  "acp --help") echo "Usage: agy acp [flags]" ;;
  models) printf 'example\\tExample\\n' ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
    const availability = await adapter.checkAvailability();
    assert.equal(await readFile(binaryPath + '.log', 'utf8'), '--version\nacp --help\n');
    assert.equal(availability.available, true);
    assert.equal(availability.version, '1.5.29');
    assert.equal(availability.protocol, 'acp');
    assert.deepEqual(availability.launch, { command: 'agy', args: ['acp'] });
    assert.equal(availability.resolvedPath, binaryPath);
    assert.equal('run' in adapter, false);
    assert.equal((await adapter.listModels())[0]?.id, 'example');
    assert.throws(() => registry.get('unknown'), UnknownProviderError);
    assert.equal(formatHarnessAgentTitle(adapter.agentLabel, 'Fix parser'), '[Antigravity] Fix parser');
    assert.equal(formatHarnessAgentTitle(adapter.agentLabel, '[Antigravity] Fix parser'), '[Antigravity] Fix parser');
  });

  it('rejects non-ACP binaries, misleading help, invalid versions and failed probes', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'fbe-stale-agy-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const binaryPath = join(dir, 'agy');
    const adapter = new AntigravityAdapter({ binaryPath });
    for (const [version, help] of [
      ['echo unknown', 'echo "Usage: agy acp [flags]"'],
      ['echo agy 1.5.29', 'echo "Usage: agy acp [flags]"'],
      ['echo 1.5.29; echo 1.5.30', 'echo "Usage: agy acp [flags]"'],
      ['echo 1.5.29; exit 1', 'echo "Usage: agy acp [flags]"'],
      ['echo 1.5.29', 'echo "Usage: agy [flags]"'],
      ['echo 1.5.29', 'echo "Usage: agy acp-old [flags]"'],
      ['echo 1.5.29', 'echo "Usage: agy acp [flags]"; exit 1'],
      ['echo 1.5.29', 'echo "Usage: agy acp [flags]" >&2; exit 1'],
      ['echo 1.5.29', 'echo "Usage: agy acp-old [flags]" >&2'],
      ['echo 1.5.29', 'echo "Usage: agy acp [flags]" >&2; echo "Usage: agy [flags]" >&2'],
      ['echo 1.5.29', 'echo "Usage: agy acp [flags]" >&2; echo "Usage: agy acp [flags]" >&2'],
      ['echo 1.5.29', 'echo "Usage: agy [flags]"; echo "Usage: agy acp [flags]" >&2'],
      ['echo 1.5.29', 'echo "error: Usage: agy acp [flags]" >&2'],
    ]) {
      await writeFile(binaryPath, `#!/bin/sh
echo PRIVATE >&2
case "$*" in
  --version) ${version} ;;
  "acp --help") ${help} ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
      const availability = await adapter.checkAvailability();
      assert.equal(availability.available, false);
      assert.equal(availability.status, 'error');
      assert.doesNotMatch(JSON.stringify(availability), /PRIVATE/);
    }
  });

  it('reports the actual version for compatible ACP help, including stderr-only usage', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'fbe-compatible-agy-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const binaryPath = join(dir, 'agy');
    const adapter = new AntigravityAdapter({ binaryPath });
    for (const version of ['1.5.27', '1.5.30', '1.5.29-alpha', '1.5.29+build']) {
      for (const help of ['echo "Usage: agy acp [flags]"', 'echo "Usage: agy acp [flags] --other" >&2',
        'echo "Usage: agy acp" >&2']) {
        await writeFile(binaryPath, `#!/bin/sh
case "$*" in
  --version) echo '${version}' ;;
  "acp --help") ${help} ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 });
        const info = await adapter.checkAvailability();
        assert.equal(info.available, true);
        assert.equal(info.version, version);
      }
    }
  });

  it('recognizes a single exact ACP usage line on stderr only after successful empty-stdout help', async t => {
    const root = await mkdtemp(join(tmpdir(), 'fbe-agy-stderr-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const binaryPath = join(root, 'agy');
    await writeFile(binaryPath, `#!/bin/sh
[ "$AGY_CLI_DISABLE_AUTO_UPDATE" = true ] || exit 9
case "$*" in
  --version) echo '1.5.29' ;;
  "acp --help") printf 'Start ACP\\r\\nUsage: agy acp [flags]\\r\\nFlags:\\r\\n' >&2 ;;
  *) exit 2 ;;
esac
`, { mode: 0o700 });
    const info = await new AntigravityAdapter({ binaryPath }).checkAvailability();
    assert.equal(info.available, true);
    assert.equal(info.version, '1.5.29');
  });

  it('distinguishes a sign-in request from a missing binary without exposing diagnostics', async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'fbe-models-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const binaryPath = join(dir, 'agy');
    await writeFile(binaryPath, `#!/bin/sh
case "$*" in
  --version) echo "1.5.29" ;;
  "acp --help") echo "Usage: agy acp [flags]" ;;
  models) echo "authentication required PRIVATE" >&2; exit 1 ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 });
    await assert.rejects(new AntigravityAdapter({ binaryPath }).listModels(), (err: Error) =>
      /authorized local account/.test(err.message) && !/PRIVATE|sign in|interactively/.test(err.message));
  });
});
