import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, cp, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SUPPORTED_VERSIONS } from '../src/adapters/versions.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function parseFrontmatter(content: string): Record<string, string> {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(content);
  assert.ok(match, 'Expected YAML frontmatter delimited by --- lines');
  const fields: Record<string, string> = {};
  for (const rawLine of match[1]!.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const field = /^([\w-]+):\s+(.+)$/.exec(trimmed);
    assert.ok(field && !field[2]!.includes(': '), `Malformed plain frontmatter field: ${rawLine}`);
    const key = field[1]!;
    assert.ok(!Object.hasOwn(fields, key), `Duplicate field: ${key}`);
    fields[key] = field[2]!;
  }
  return fields;
}

async function readJson(relPath: string): Promise<Record<string, unknown>> {
  const raw = await readFile(join(repoRoot, relPath), 'utf8');
  return JSON.parse(raw) as Record<string, unknown>;
}

function assertMentions(content: string | undefined, ...terms: string[]) {
  assert.ok(content, 'Expected non-empty content');
  for (const term of terms) assert.ok(content.includes(term), `Missing ${term}`);
}

describe('Droid plugin manifests, commands, skill, droid, MCP, and hooks', () => {
  it('validates marketplace.json and plugin.json manifests', async () => {
    const marketplace = await readJson('.factory-plugin/marketplace.json');
    assert.equal(marketplace.name, 'factory-byok-extended');
    assert.equal(typeof marketplace.description, 'string');
    const plugins = marketplace.plugins as Array<Record<string, unknown>>;
    assert.ok(Array.isArray(plugins) && plugins.length === 1);
    assert.equal(plugins[0]!.name, 'factory-byok-extended');
    assert.equal(plugins[0]!.source, './plugin');

    const pluginManifest = await readJson('plugin/.factory-plugin/plugin.json');
    assert.equal(pluginManifest.name, 'factory-byok-extended');
    assert.equal(pluginManifest.version, '0.2.0');
    assert.equal(marketplace.version, pluginManifest.version);
    assert.equal(plugins[0]!.version, pluginManifest.version);
    assert.equal(plugins[0]!.description, pluginManifest.description);
    assert.ok(typeof pluginManifest.description === 'string');
    assertMentions(pluginManifest.description, 'installed ACP harnesses');
    assert.doesNotMatch(JSON.stringify([marketplace, pluginManifest]), /antigravity|grok|codex|setup/i);
    assert.ok(Array.isArray(pluginManifest.keywords) && pluginManifest.keywords.length > 0);
  });

  it('validates plugin/mcp.json and plugin/hooks/hooks.json and bundled artifacts', async () => {
    const mcp = await readJson('plugin/mcp.json');
    const servers = mcp.mcpServers as Record<string, { command: string; args: string[] }>;
    assert.ok(servers && servers['factory-byok-extended']);
    assert.equal(servers['factory-byok-extended']!.command, 'node');
    assert.deepEqual(servers['factory-byok-extended']!.args, [
      '${DROID_PLUGIN_ROOT}/bin/mcp-server.mjs',
    ]);

    const hooks = await readJson('plugin/hooks/hooks.json');
    assert.deepEqual(Object.keys(hooks), ['PreToolUse']);
    const preToolUse = hooks.PreToolUse as Array<{
      matcher: string;
      hooks: Array<{ type: string; command: string; timeout: number }>;
    }>;
    assert.ok(Array.isArray(preToolUse) && preToolUse.length === 1);
    assert.equal(preToolUse[0]!.matcher, 'Execute');
    assert.ok(
      preToolUse[0]!.hooks.some(
        (h) =>
          h.type === 'command' &&
          h.command.includes('${DROID_PLUGIN_ROOT}/hooks/check-commit-guard.mjs'),
      ),
    );

    await Promise.all([
      access(join(repoRoot, 'plugin', 'bin', 'mcp-server.mjs')),
      access(join(repoRoot, 'plugin', 'bin', 'cli.mjs')),
      access(join(repoRoot, 'plugin', 'hooks', 'check-commit-guard.mjs')),
    ]);
  });

  it('exposes only generic commands and one worker, with no provider shortcuts or installers', async () => {
    const dir = join(repoRoot, 'plugin/commands');
    const commands = (await readdir(dir)).sort();
    assert.deepEqual(commands, ['harness-models.md', 'harness-stop.md', 'harness.md']);
    assert.deepEqual(await readdir(join(repoRoot, 'plugin/droids')), ['harness-worker.md']);

    for (const name of commands) {
      const content = await readFile(join(dir, name), 'utf8');
      assert.ok(parseFrontmatter(content).description, `${name} needs a description`);
      assertMentions(content, '$ARGUMENTS', 'external-harness');
      assert.doesNotMatch(content, /antigravity|grok|codex|setup|install/i);
      if (name === 'harness-stop.md') {
        assertMentions(content, 'harness_cancel', 'harness_wait');
        assert.doesNotMatch(content, /harness_(run|continue|decide)/);
        continue;
      }
      assertMentions(content, 'harness_list', 'only available names',
        'No supported ACP harnesses are available.', 'without prompting, switching or invoking');
      if (name === 'harness-models.md') {
        assertMentions(content, 'defaultProvider', 'harness_models');
        assert.doesNotMatch(content, /harness_(run|continue)/);
      } else {
        assertMentions(content, 'agentLabel', 'SpawnAgent', 'taskId', 'session_id', 'UpdateTask',
          'Contribution exception');
      }
    }
  });

  it('routes natural requests to a linked ACP wrapper and preserves conversation ownership', async () => {
    const skill = await readFile(join(repoRoot, 'plugin/skills/external-harness/SKILL.md'), 'utf8');
    const fm = parseFrontmatter(skill);
    assert.equal(fm.name, 'external-harness');
    assertMentions(fm.description, 'delegate', 'models', 'follow-ups', 'stop');
    assertMentions(skill, 'Have Antigravity', 'Ask Grok Build', 'harness-worker', 'defaultProvider',
      'Available ACP harnesses:', 'No supported ACP harnesses are available.');
    assertMentions(skill, 'harness_list', 'protocol: "acp"', 'agy acp', 'agentLabel', '[Antigravity]',
      'CreateTask', 'SpawnAgent', 'UpdateTask', 'session_id', 'agentSessionId', 'workstreamTaskId',
      'harness_run', 'harness_continue', 'conversationId', 'harness_status', 'Preserve prior logs');
    assert.match(skill, /never simulate .*droid space session register/);
    assert.match(skill, /without prompting/);
    assert.match(skill, /Do not delegate read-only/);
    assert.doesNotMatch(skill, /agy -p\b|mode:\s*"edit-and-run"/);
    assertMentions(skill, 'changesVerified', 'deniedActions', 'gitAudit', 'harness_audit_git',
      'Ready for review', 'harness-run.md', 'SSH signing', 'factory-droid[bot]');
  });

  it('checks the real task link before forwarding and keeps the full binding on resume', async () => {
    const [skill, worker, readme] = await Promise.all([
      readFile(join(repoRoot, 'plugin/skills/external-harness/SKILL.md'), 'utf8'),
      readFile(join(repoRoot, 'plugin/droids/harness-worker.md'), 'utf8'),
      readFile(join(repoRoot, 'README.md'), 'utf8'),
    ]);
    const routing = skill.split('## Contribution exception')[0];
    assertMentions(routing, 'ReadTask', 'links', 'session_id', 'ListAgents', 'before forwarding',
      'ambiguous', 'missing or mismatched');
    assertMentions(skill, 'Never guess among attached spaces', 'stop before delegation',
      'on every linked `harness_run` and `harness_continue`');
    for (const content of [skill, worker, readme]) {
      assertMentions(content, 'workstreamSpaceId', 'workstreamTaskId', 'agentSessionId',
        'Shared File Space notice', 'sandbox', 'addDirs');
    }
    const continuation = skill.split('## Start or continue')[1]?.split('## Handle each response')[0];
    assertMentions(continuation, 'harness_continue', 'conversationId', 'workstreamSpaceId',
      'workstreamTaskId', 'agentSessionId', 'provider', 'cwd', 'sandbox: true', 'addDirs',
      'mode', 'harness_status', 'spaceId', 'taskId');
  });

  it('keeps one-shot decisions and cancellation tied to the owning wrapper', async () => {
    const skill = await readFile(join(repoRoot, 'plugin/skills/external-harness/SKILL.md'), 'utf8');
    assertMentions(skill, 'interactive: true', 'permission_required', 'permission.expiresAt',
      'AskUser', 'Allow once', 'Deny', 'allow_once', 'deny', 'Never offer forbidden Git',
      'harness_decide({runId, conversationId, requestId, toolCallId, decision})',
      'harness_cancel({runId})', 'harness_wait({runId})', 'cancelling');

    const worker = await readFile(join(repoRoot, 'plugin/droids/harness-worker.md'), 'utf8');
    const fm = parseFrontmatter(worker);
    assert.equal(fm.name, 'harness-worker');
    assert.equal(fm.model, 'inherit');
    assertMentions(fm.description, 'Non-interactive');
    assertMentions(worker, 'external-harness', 'SpawnAgent', 'agentLabel', 'harness_list', 'ACP',
      'before every new or continued turn', 'exact release version', 'offline discovery',
      'No supported ACP harnesses are available.', 'without prompting, switching or invoking',
      'interactive: false', 'Never call `AskUser`', 'interactive parent', 'harness_continue',
      'harness_cancel', 'harness_audit_git');
    assert.doesNotMatch(worker, /interactive:\s*true|allow_once|harness_decide|antigravity|grok|codex/i);
  });

  it('limits a non-interactive denial handoff to an optional safe live description', async () => {
    const [skill, worker] = await Promise.all([
      readFile(join(repoRoot, 'plugin/skills/external-harness/SKILL.md'), 'utf8'),
      readFile(join(repoRoot, 'plugin/droids/harness-worker.md'), 'utf8'),
    ]);
    for (const content of [skill, worker]) {
      assertMentions(content, 'deniedActions[].displayName', 'live MCP', 'eligible', 'unsafe',
        'details unavailable', 'fresh', 'never authorization');
    }
    assertMentions(worker, 'action: "execute"', 'fixed command', 'private inputs', 'untrusted output',
      'tokens', 'IDs', 'control characters', 'Never retry', 'task logs');
  });

  it('separates the no-escalation policy and guard logging from one-time approval and Git audit', async () => {
    const [rules, readme, skill, worker] = await Promise.all([
      readFile(join(repoRoot, 'AGENTS.md'), 'utf8'),
      readFile(join(repoRoot, 'README.md'), 'utf8'),
      readFile(join(repoRoot, 'plugin/skills/external-harness/SKILL.md'), 'utf8'),
      readFile(join(repoRoot, 'plugin/droids/harness-worker.md'), 'utf8'),
    ]);
    for (const content of [rules, readme, skill, worker]) {
      assertMentions(content, 'acpBridge: "local-app-server"', 'approvalPolicy: "no-escalation"',
        'permissionNotice', 'interactive: false', 'start, resume and every turn', '`workspace-write`',
        'sandbox network access disabled', 'all granular approval categories disabled',
        'may run without prompting', 'temporary guard log', 'Git audit', 'branch, refs and working tree',
        '“no attempts logged”, not “no attempts”');
      assert.doesNotMatch(content, /`untrusted`|all use the same workflow for edits, one-time decisions/i);
    }
    for (const content of [rules, readme, skill]) {
      assertMentions(content, 'Codex has no escalation approvals', 'Antigravity and Grok only',
        'builds and tests', 'interception separately', 'For Grok, only strictly verified command requests');
      assert.match(content, /read and edit requests (?:are denied )?without prompting/i);
    }
    const before = skill.split('## Before delegating any turn')[1]?.split('## Native Factory')[0];
    assertMentions(before, 'permissionNotice', "Blocked actions can't be approved");
    const controls = skill.split('## Handle each response')[1]?.split('## Close the turn')[0];
    assertMentions(controls, 'Deny every Codex permission request', 'Never use `harness_decide` for Codex', 'Never ask',
      'replay or offer a retry', '`allow_once` only for an eligible Antigravity or Grok action');
    assertMentions(controls, '`permission.kind` must be `execute`', 'Deny Grok read and edit requests');
    assertMentions(skill, 'empty `gitAudit.blockedGitCommands`');
    assertMentions(worker, 'Deny all permission requests', 'without forwarding for approval, retry or replay',
      'Only for providers supporting one-time decisions');
  });

  it('routes supported Codex through discovery and the local bridge, never by default or contribution', async () => {
    const [rules, readme, skill] = await Promise.all([
      readFile(join(repoRoot, 'AGENTS.md'), 'utf8'),
      readFile(join(repoRoot, 'README.md'), 'utf8'),
      readFile(join(repoRoot, 'plugin/skills/external-harness/SKILL.md'), 'utf8'),
    ]);
    for (const content of [rules, readme, skill]) {
      assertMentions(content, '[Codex]', 'codex app-server --stdio', 'JSON-RPC', 'native ACP',
        'project-owned local bridge', "Factory's native BYOK",
        'App Server help', '`--stdio`', 'weaker');
      assert.match(content, /personal local use/i);
      assert.doesNotMatch(content, /--scope (?:project|local|system)|Codex (?:stays )?unavailable until|only after the pilot/i);
    }
    assertMentions(rules, 'Codex is an approved provider', 'user-scope installation only', 'No `codex exec`');
    assertMentions(readme, 'Ask Codex', '/harness codex', '--scope user', 'never defaults',
      'The bridge denies every permission request', 'no **Allow once**');
    const routing = skill.split('## Contribution exception')[0];
    assertMentions(routing, 'Ask Codex', '`codex` (`[Codex]`)', 'Use it only when `harness_list`', 'never a contribution',
      'never a default', 'only available names');
    assertMentions(skill, 'Reject Codex `mode`, `sandbox` and `addDirs`', 'Never run `codex exec`');
  });

  it('keeps standing rules and the user guide aligned with the release boundaries', async () => {
    const [rules, readme, skill] = await Promise.all([
      readFile(join(repoRoot, 'AGENTS.md'), 'utf8'),
      readFile(join(repoRoot, 'README.md'), 'utf8'),
      readFile(join(repoRoot, 'plugin/skills/external-harness/SKILL.md'), 'utf8'),
    ]);
    for (const content of [rules, readme, skill]) {
      assertMentions(content, 'exact latest stable upstream Linux x86-64 CLI versions at plugin release',
        `Antigravity ${SUPPORTED_VERSIONS.antigravity}`, `unified Grok Build ${SUPPORTED_VERSIONS.grok}`,
        `Codex ${SUPPORTED_VERSIONS.codex}`, 'user-managed installations', 'offline',
        'prerelease', 'No automatic updates');
      assertMentions(content, 'For Grok only', 'Omarchy dispatcher first', '`$HOME/.local/bin` before `/usr/bin`',
        'child process', 'global PATH', 'account settings');
      assertMentions(content, '[Antigravity]', 'Grok Build CLI', '[Grok]', 'agy acp',
        'agentLabel', 'AskUser', 'Only Droid', 'SSH signing',
        'factory-droid[bot]', 'installed, ACP-ready', 'No supported ACP harnesses are available.',
        'Grok has no mode selector');
      assert.doesNotMatch(content, /\[(?:Claude|Copilot)\]|planned only|(?:^|[\s`])\/(?:antigravity|grok|codex)\b|omarchy install|setup/i);
    }
    for (const content of [rules, readme]) {
      assertMentions(content, 'github.com/e2e-inc/e2e', 'pnpm test:e2e', 'Omarchy', 'PATH');
    }
    assertMentions(skill, 'Never switch providers', 'explicit `provider`', 'cancelled', 'end_turn');
    assertMentions(readme, 'pilot passed with no grants', 'not the installed plugin or full release',
      'temporary guard log had no entry', 'exit code 126', 'exact guard diagnostic',
      '/harness antigravity', '/harness grok', '/harness-stop', 'Allow once', 'Deny', 'Ready for review',
      'without asking Factory', 'not a rollback', 'harness_cancel');
  });
});

describe('Adapter contribution gates in an isolated copy of the plugin skill', () => {
  let cache: string;
  let helper: string;
  const request = {
    origin: 'user', interactive: true, request: 'named-delegation',
    provider: 'unregistered', installation: 'verified', acp: 'official',
  };
  const accepted = { ...request, choice: 'build-and-validate' };
  const local = { ...accepted, source: 'verified', terms: 'permitted', isolated: true };
  const checks = {
    typecheck: true, build: true, offline: true, liveAuthorized: true,
    liveCli: true, e2e: true, review: true, signed: true,
  };
  const validated = { ...local, checks };
  const previewed = { ...validated, preview: ['fork', 'push', 'pr'] };
  const approval = { origin: 'user', unchanged: true, actions: previewed.preview };

  before(async () => {
    cache = await mkdtemp(join(tmpdir(), 'fbe skill-'));
    const relative = 'skills/external-harness';
    await cp(join(repoRoot, 'plugin', relative), join(cache, relative), { recursive: true });
    helper = join(cache, relative, 'scripts/contribution.mjs');
  });

  it('keeps installed paths in the SKILL.md body and ships both referenced files', async () => {
    const dir = join(cache, 'skills/external-harness');
    const body = (await readFile(join(dir, 'SKILL.md'), 'utf8')).split(/^---\r?$/m)[2];
    assertMentions(body, 'Contribution exception', '${DROID_PLUGIN_ROOT}/skills/external-harness/contributions.md',
      'node "${DROID_PLUGIN_ROOT}/skills/external-harness/scripts/contribution.mjs"', 'unexpanded');
    const guide = await readFile(join(dir, 'contributions.md'), 'utf8');
    assert.doesNotMatch(guide, /DROID_PLUGIN_ROOT/);
    assertMentions(guide, 'AskUser', 'Build and validate', 'Not now',
      'https://github.com/Cynnamoroll/factory-external-acp', 'LICENSE', 'isolated checkout',
      'pnpm test:e2e', 'confirmed-actions-only');
    await access(helper);
  });

  after(async () => {
    if (cache) await rm(cache, { recursive: true, force: true });
  });

  function step(facts: unknown): string {
    return execFileSync(process.execPath, [helper], {
      cwd: tmpdir(),
      env: { PATH: '' },
      input: typeof facts === 'string' ? facts : JSON.stringify(facts),
      timeout: 3000,
      encoding: 'utf8',
    }).trim();
  }

  it('offers only for an interactive, explicitly named, verified third-party CLI', () => {
    assert.equal(step(request), 'offer');
    assert.equal(step({ ...request, request: 'named-adapter' }), 'offer');
    for (const change of [
      { origin: 'repository' }, { origin: 'model' }, { interactive: false },
      { request: 'inventory' }, { request: 'models' }, { request: 'follow-up' },
      { provider: 'registered' }, { provider: 'unknown' }, { provider: 'binary; echo injected' },
      { installation: 'missing' }, { installation: 'launcher' }, { acp: 'unverified' },
    ]) {
      assert.equal(step({ ...request, ...change }), 'available-only', JSON.stringify(change));
    }
    assert.equal(step('{'), 'available-only');
  });

  it('stops on refusal and requires actual upstream source, terms and an isolated checkout', () => {
    assert.equal(step({ ...local, choice: 'not-now' }), 'stop');
    assert.equal(step({ ...local, choice: 'yes' }), 'stop');
    assert.equal(step(accepted), 'check-prerequisites');
    for (const change of [{ source: 'license-only' }, { terms: 'unknown' }, { isolated: false }]) {
      assert.equal(step({ ...local, ...change }), 'check-prerequisites');
    }
    assert.equal(step(local), 'build-locally');
  });

  it('blocks publication for skipped, unauthorized or failed checks even with an approval', () => {
    for (const key of Object.keys(checks)) {
      const incomplete = { ...checks, [key]: false };
      assert.equal(step({ ...previewed, checks: incomplete, approval }), 'blocked', key);
    }
    assert.equal(step({ ...validated, checks: {} }), 'blocked');
    assert.equal(step(validated), 'show-preview');
    assert.equal(step(previewed), 'ask-publication');
  });

  it('requires separate human consent matching the unchanged proposed actions', () => {
    for (const change of [
      { origin: 'model' }, { unchanged: false }, { actions: [] },
      { actions: ['push', 'pr'] }, { actions: ['push', 'pr', 'merge'] },
    ]) {
      assert.equal(step({ ...previewed, approval: { ...approval, ...change } }), 'stop');
    }
    assert.equal(step({ ...previewed, preview: ['push', 'pr'], approval }), 'stop');
    assert.equal(step({ ...previewed, approval }), 'confirmed-actions-only');
    assert.equal(step({ ...validated, preview: ['pr'], approval: { ...approval, actions: ['pr'] } }),
      'confirmed-actions-only');
  });
});
