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

async function readGuide() {
  const parts = await Promise.all(['README.md', 'docs/reference.md'].map(path => readFile(join(repoRoot, path), 'utf8')));
  return parts.join('\n');
}

describe('Droid plugin manifests, commands, skill, droid, MCP, and hooks', () => {
  it('validates marketplace.json and plugin.json manifests', async () => {
    const marketplace = await readJson('.factory-plugin/marketplace.json');
    assert.equal(marketplace.name, 'factory-external-acp');
    assert.equal(typeof marketplace.description, 'string');
    const plugins = marketplace.plugins as Array<Record<string, unknown>>;
    assert.ok(Array.isArray(plugins) && plugins.length === 1);
    assert.equal(plugins[0]!.name, 'factory-external-acp');
    assert.equal(plugins[0]!.source, './plugin');

    const pluginManifest = await readJson('plugin/.factory-plugin/plugin.json');
    assert.equal(pluginManifest.name, 'factory-external-acp');
    assert.equal(pluginManifest.version, '0.5.5');
    assert.equal((await readJson('package.json')).name, 'factory-external-acp');
    assert.equal((await readJson('package.json')).version, pluginManifest.version);
    assert.equal(marketplace.version, pluginManifest.version);
    assert.equal(plugins[0]!.version, pluginManifest.version);
    assert.equal(plugins[0]!.description, pluginManifest.description);
    assert.ok(typeof pluginManifest.description === 'string');
    assertMentions(pluginManifest.description, 'installed ACP harnesses', 'model and effort',
      'Switch models on the next turn', 'orchestrator or human review');
    assert.doesNotMatch(JSON.stringify([marketplace, pluginManifest]), /antigravity|grok|codex|setup/i);
    assert.ok(Array.isArray(pluginManifest.keywords) && pluginManifest.keywords.length > 0);
  });

  it('validates plugin/mcp.json and plugin/hooks/hooks.json and bundled artifacts', async () => {
    const mcp = await readJson('plugin/mcp.json');
    const servers = mcp.mcpServers as Record<string, {
      command: string;
      args: string[];
      env: Record<string, string>;
    }>;
    assert.ok(servers && servers['factory-external-acp']);
    assert.equal(servers['factory-external-acp']!.command, 'node');
    assert.deepEqual(servers['factory-external-acp']!.args, [
      '${DROID_PLUGIN_ROOT}/bin/mcp-server.mjs',
    ]);
    assert.deepEqual(servers['factory-external-acp']!.env, {
      FBE_ROUTE_DATA: '${DROID_PLUGIN_DATA}',
    });

    const hooks = await readJson('plugin/hooks/hooks.json');
    assert.deepEqual(Object.keys(hooks).sort(), ['PreToolUse', 'SessionStart', 'UserPromptSubmit']);
    const pre = hooks.PreToolUse as Array<{ matcher: string; hooks: unknown[] }>;
    assert.deepEqual(pre.filter(group => group.matcher === 'Execute'), [{
      matcher: 'Execute',
      hooks: [{
        type: 'command',
        command: '"${DROID_PLUGIN_ROOT}/hooks/check-commit-guard.mjs"',
        timeout: 15,
      }],
    }]);

    await Promise.all([
      access(join(repoRoot, 'plugin', 'bin', 'mcp-server.mjs')),
      access(join(repoRoot, 'plugin', 'bin', 'cli.mjs')),
      access(join(repoRoot, 'plugin', 'hooks', 'check-commit-guard.mjs')),
    ]);
  });

  it('checks each Script or MCP owner and wrapper operation exactly once and no unrelated tools', async () => {
    const hooks = await readJson('plugin/hooks/hooks.json');
    const pre = hooks.PreToolUse as Array<{ matcher: string; hooks: unknown[] }>;
    const groups = pre.filter(group => group.matcher !== 'Execute');
    const matches = (name: string) => groups.filter(({ matcher }) => new RegExp(matcher).test(name));
    for (const prefix of ['factory-external-acp__', 'factory-external-acp___', 'mcp__factory-external-acp__']) {
      for (const tool of ['harness_route', 'harness_permissions', 'harness_switch', 'harness_run', 'harness_continue']) {
        const name = prefix + tool;
        assert.equal(matches(name).length, 1, name);
        assert.equal(matches(`other-${name}`).length, 0);
        assert.equal(matches(`${name}_other`).length, 0);
      }
      for (const tool of ['list', 'models', 'wait', 'status', 'cancel', 'decide', 'audit_git']) {
        assert.equal(matches(`${prefix}harness_${tool}`).length, 0);
      }
    }
    for (const name of ['Execute', 'Task', 'SpawnAgent', 'Script', 'harness_route', 'harness_run',
      'another-plugin__harness_route', 'factory-external-acp_harness_route',
      'factory-external-acp____harness_run', 'mcp__factory-external-acp___harness_run']) {
      assert.equal(matches(name).length, 0, name);
    }
    assert.equal(groups.length, 1);
    assert.match(groups[0]!.matcher, /^\^.*\$$/);
    assert.deepEqual(groups[0]!.hooks, [{
      type: 'command',
      command: 'node "${DROID_PLUGIN_ROOT}/hooks/route-context.mjs"',
      timeout: 2,
      onFailure: 'block',
    }]);
  });

  it('adds advisory context reminders at startup, resume, compaction and prompt submission, not clear', async () => {
    const hooks = await readJson('plugin/hooks/hooks.json');
    const reminders = [{
      type: 'command',
      command: 'node "${DROID_PLUGIN_ROOT}/hooks/route-context.mjs"',
      timeout: 2,
    }];
    assert.deepEqual(hooks.UserPromptSubmit, [{ hooks: reminders }]);
    assert.deepEqual(hooks.SessionStart, [{ matcher: '^(startup|resume|compact)$', hooks: reminders }]);
    const build = await readFile(join(repoRoot, 'scripts/build-bundles.mjs'), 'utf8');
    assertMentions(build, 'src/hooks/route-context.ts', 'plugin/hooks/route-context.mjs');
    await access(join(repoRoot, 'src/hooks/route-context.ts'));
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
        assert.doesNotMatch(content, /harness_(run|continue|decide|permissions|switch)/);
        continue;
      }
      assertMentions(content, 'harness_list', 'only available names',
        'No supported ACP harnesses are available.', 'without prompting, switching or invoking');
      if (name === 'harness-models.md') {
        assertMentions(content, 'defaultProvider', 'harness_models', 'advertised effort');
        assert.doesNotMatch(content, /harness_(run|continue|route|permissions|switch)/);
      } else {
        assertMentions(content, 'agentLabel', 'do not use `SpawnAgent`', 'taskId', 'session_id', 'UpdateTask',
          'Contribution exception', 'harness_route', 'one-task override', 'harness_permissions',
          'human review', 'orchestrator review (default)', 'A message is never consent',
          'harness_switch', 'next explicit follow-up', 'Workstream default unchanged');
      }
    }
  });

  it('keeps installation, same-thread examples and essential limits on the front page', async () => {
    const readme = await readFile(join(repoRoot, 'README.md'), 'utf8');
    assertMentions(readme, '# Factory External ACP', 'Factory Droid', 'Linux x86-64', 'Node.js 22+', 'Git', 'authorized CLI',
      'Antigravity', 'unified Grok Build', 'Codex', 'no exact-version pin', 'actual version',
      'droid plugin marketplace add "$PWD"',
      'droid plugin install factory-external-acp@factory-external-acp --scope user',
      '/harness', '/harness-models grok', '/harness-stop', 'Factory UI limitation',
      'model picker can’t change the external model', 'orchestrator’s displayed model', 'identifies the harness, not the model',
      'Use neon high for all subagents', 'Use Grok 4.7 for this task only',
      'Switch the parser agent to Grok 4.6 on its next turn', 'same agent', 'doesn’t interrupt',
      'Ask me about ACP requests in this Workstream', 'trusted workspace', 'without asking Factory',
      'Grok edits can be blocked', 'Non-interactive workers cannot approve any request',
      'personal local use only', 'no escalation', 'blocked actions can’t be approved');
    assert.doesNotMatch(readme, /harness_\w+|pnpm test|^\|/m);
    for (const path of ['docs/reference.md', 'docs/tos-safety.md', 'docs/adding-adapters.md']) {
      assertMentions(readme, `](${path})`);
      await access(join(repoRoot, path));
    }
  });

  it('covers standing preferences, overrides and ordinary new Workstream assignments', async () => {
    const [rules, guide, skill] = await Promise.all([
      readFile(join(repoRoot, 'AGENTS.md'), 'utf8'),
      readGuide(),
      readFile(join(repoRoot, 'plugin/skills/external-harness/SKILL.md'), 'utf8'),
    ]);
    for (const content of [rules, guide, skill]) {
      assertMentions(content, 'Use neon high for all subagents', 'harness_route', 'same machine',
        'requested and confirmed', 'native', 'resume');
    }
    assertMentions(guide, 'Split the parser and tests between two agents', 'Use Grok 4.7 for this task only',
      'Clear the subagent preference', 'private local storage', 'Factory UI limitation',
      'supplementary `PreToolUse`', 'linked `harness_run` and `harness_continue`', "doesn't authenticate direct MCP clients");
    assertMentions(parseFrontmatter(skill).description, 'subagent model and effort',
      'before any new Workstream coding handoff', 'even without a harness name');
    const preferences = skill.split('## Workstream model preferences')[1]?.split('## Contribution exception')[0];
    assertMentions(preferences, '`set`', '`show`', '`clear`', '`resolve`', 'orchestratorSessionId',
      'workstreamSpaceId', 'direct human instruction', 'never raw prompts', 'not a task',
      'model: "neon", effort: "high"', 'gemini-4-neon', 'Neon XHigh', 'Orchestrator Neon',
      'ambiguous', 'choices', 'one-task', 'grok-4.7', 'never silently drop effort', 'required native tools');
  });

  it('queues changes only for an identified thread, separate from defaults and active work', async () => {
    const [rules, skill, adapters, safety] = await Promise.all([
      readFile(join(repoRoot, 'AGENTS.md'), 'utf8'),
      readFile(join(repoRoot, 'plugin/skills/external-harness/SKILL.md'), 'utf8'),
      readFile(join(repoRoot, 'docs/adding-adapters.md'), 'utf8'),
      readFile(join(repoRoot, 'docs/tos-safety.md'), 'utf8'),
    ]);
    assertMentions(parseFrontmatter(skill).description, 'switch models or effort');
    const owner = skill.split('## Next-turn switches')[1]?.split('## Workstream permission review')[0];
    assertMentions(owner, 'Switch the parser agent to Neon High', 'working or idle',
      'Only the verified Workstream orchestrator', 'harness_switch', 'direct human instruction',
      'ReadTask', 'ListAgents', 'Clarify ambiguous targets', 'workstreamSpaceId', 'orchestratorSessionId',
      'workstreamTaskId', 'agentSessionId', 'action: "show"', 'status: "current"', 'busy',
      '`revision` as `expectedRevision`', 'action: "set"', 'action: "clear"', 'stale',
      'confirmed', 'applying', 'pending', 'cleared', 'queued', 'ambiguous', 'choices',
      'Workstream default', 'starts no work', 'terminal and audited', 'next explicit follow-up',
      'transfer approvals', 'Keep IDs and revisions private');
    assert.doesNotMatch(owner!, /harness_(route|run|continue)|conversationId|runId|SpawnAgent/);
    assertMentions(rules, 'harness_switch', 'expectedRevision', 'never interrupts an active turn');
    assertMentions(adapters, 'harness_switch', 'same session', 'permission wait', 'before');
    assertMentions(safety, 'next-turn switch', 'permissions', 'other threads unchanged', 'explicit recovery');
  });

  it('requires explicit recovery and leaves pending application to the verified continuation', async () => {
    const skill = await readFile(join(repoRoot, 'plugin/skills/external-harness/SKILL.md'), 'utf8');
    const owner = skill.split('## Next-turn switches')[1]?.split('## Workstream permission review')[0];
    assertMentions(owner, 'pending model first', 'otherwise the confirmed model',
      'refuse while applying or uncertain', 'Never carry old effort', 'vendor reset',
      'stop work until the user explicitly chooses', 'recovery: true', 'revalidation',
      'Never report a queued choice as confirmed');
    const continuation = skill.split('4. Use `harness_continue`')[1]?.split('## Handle each response')[0];
    assertMentions(continuation, 'Do not send `handoff`, `model` or `effort`', 'fresh owner verification',
      'same session before sending work', 'later turns', 'last verified settings', 'Stop on mismatch');
  });

  it('binds a separate handoff per task and uses confirmed settings, not prompt text or the picker', async () => {
    const [skill, worker] = await Promise.all([
      readFile(join(repoRoot, 'plugin/skills/external-harness/SKILL.md'), 'utf8'),
      readFile(join(repoRoot, 'plugin/droids/harness-worker.md'), 'utf8'),
    ]);
    const orchestration = skill.split('## Direct Factory ownership')[1]?.split('## Start or continue')[0];
    assertMentions(orchestration, 'Resolve before naming the task', 'action: "resolve"',
      '`workstreamTaskId` before `harness_run`', 'orchestratorSessionId', 'routeId',
      'Bind each parallel task separately', 'Never put handoff IDs in an external prompt',
      'Never launch a duplicate native worker', 'your own `agentSessionId`', 'UpdateTask',
      'Do not create a second Droid wrapper', 'Legacy wrapper transfer');
    const turns = skill.split('## Start or continue')[1]?.split('## Handle each response')[0];
    assertMentions(turns, 'handoff: {orchestratorSessionId, routeId}', 'Do not send `handoff`',
      'requestedModel', 'requestedEffort', '`model` and `effort` for confirmed values',
      'model-only request needs no effort selector', 'supportedEfforts', 'defaultEffort',
      'Stop on mismatch or reported drift');
    assertMentions(worker, 'Never manage', '`handoff`', '`model`', '`effort`', 'never in the external prompt',
      'On `harness_continue` omit `handoff`', 'requested and confirmed');
  });

  it('routes natural requests to an orchestrator-owned ACP conversation', async () => {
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
    const [skill, worker, guide] = await Promise.all([
      readFile(join(repoRoot, 'plugin/skills/external-harness/SKILL.md'), 'utf8'),
      readFile(join(repoRoot, 'plugin/droids/harness-worker.md'), 'utf8'),
      readGuide(),
    ]);
    const routing = skill.split('## Contribution exception')[0];
    assertMentions(routing, 'ReadTask', 'links', 'session_id', 'ListAgents', 'before forwarding',
      'ambiguous', 'missing or mismatched');
    assertMentions(skill, 'Never guess among attached spaces', 'stop before delegation',
      'on every linked `harness_run` and `harness_continue`');
    for (const content of [skill, worker, guide]) {
      assertMentions(content, 'workstreamSpaceId', 'workstreamTaskId', 'agentSessionId',
        'Shared File Space notice', 'sandbox', 'addDirs');
    }
    const continuation = skill.split('## Start or continue')[1]?.split('## Handle each response')[0];
    assertMentions(continuation, 'harness_continue', 'conversationId', 'workstreamSpaceId',
      'workstreamTaskId', 'agentSessionId', 'provider', 'cwd', 'sandbox: true', 'addDirs',
      'mode', 'harness_status', 'spaceId', 'taskId');
  });

  it('separates owner-only inspection and one-time decisions from wrapper notifications', async () => {
    const [rules, reference, skill, safety, adapters] = await Promise.all([
      'AGENTS.md', 'docs/reference.md', 'plugin/skills/external-harness/SKILL.md', 'docs/tos-safety.md', 'docs/adding-adapters.md',
    ].map(path => readFile(join(repoRoot, path), 'utf8')));
    for (const content of [rules, reference, skill, safety, adapters]) {
      assertMentions(content?.toLowerCase(), 'orchestrator', 'human review', 'linked interactive wrapper', 'standalone');
    }
    assertMentions(reference, 'with or without a model preference',
      'A message is never consent', 'at most 120 seconds', 'single-use proof', 'same OS user');
    const table = reference!.split('| MCP tools | Role |')[1]!.split('\n\n')[0]!;
    assert.deepEqual(table.match(/harness_\w+/g)?.sort(), [
      'harness_audit_git', 'harness_cancel', 'harness_continue', 'harness_decide', 'harness_diagnose', 'harness_list',
      'harness_models', 'harness_permissions', 'harness_route', 'harness_run', 'harness_status', 'harness_switch', 'harness_wait',
    ]);
    assertMentions(parseFrontmatter(skill!).description, 'ACP permission review');
    const owner = skill!.split('## Workstream permission review')[1]!.split('## Workstream model preferences')[0]!;
    assertMentions(owner, 'Only the verified orchestrator', 'harness_permissions', 'workstreamSpaceId',
      'orchestratorSessionId', 'action: "show"', 'action: "set"', 'direct human instruction',
      'mode: "human"', 'mode: "orchestrator"', 'ReadTask', 'ListAgents', 'workstreamTaskId',
      'agentSessionId', 'reviewId', 'action: "inspect"', 'status: "pending"', 'expiresAt', 'cwd',
      'command', 'paths', 'same MCP connection', 'action: "decide"', 'decision: "allow_once"',
      'decision: "deny"', 'submitted, not executed');
    assert.ok(owner.indexOf('action: "inspect"') < owner.indexOf('action: "decide"'));
    const wrapper = skill!.split('**Legacy linked wrapper:**')[1]!.split('**Human review only**')[0]!;
    assertMentions(wrapper, 'approvalMode: "orchestrator"', 'reviewId', 'expiresAt', 'SendMessage',
      'not a grant', 'never request details', 'bounded `harness_wait', 'Never self-approve');
    assert.doesNotMatch(wrapper, /AskUser|allow_once/);
    assertMentions(skill, 'at most 120 seconds', 'switch reviewers on failure', 'replay automatically');
    assertMentions(safety, 'destructive actions', 'publication', 'purchases', 'separate human authorization');
  });

  it('keeps human decisions and cancellation tied to the conversation owner', async () => {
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
    assertMentions(worker, 'external-harness', 'directly owns interactive ACP conversations', 'agentLabel', 'harness_list', 'ACP',
      'before every new or continued turn', 'protocol and capability compatibility', 'offline discovery',
      'No supported ACP harnesses are available.', 'without prompting, switching or invoking',
      'interactive: false', 'Never call `AskUser`', 'interactive parent', 'harness_continue',
      'harness_cancel', 'harness_audit_git');
    assertMentions(worker, 'even in a linked Workstream', 'Never manage review mode');
    assert.doesNotMatch(worker, /interactive:\s*true|allow_once|harness_decide|harness_permissions|antigravity|grok|codex/i);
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
    const [rules, guide, skill, worker] = await Promise.all([
      readFile(join(repoRoot, 'AGENTS.md'), 'utf8'),
      readGuide(),
      readFile(join(repoRoot, 'plugin/skills/external-harness/SKILL.md'), 'utf8'),
      readFile(join(repoRoot, 'plugin/droids/harness-worker.md'), 'utf8'),
    ]);
    for (const content of [rules, guide, skill, worker]) {
      assertMentions(content, 'acpBridge: "local-app-server"', 'approvalPolicy: "no-escalation"',
        'permissionNotice', 'interactive: false', 'start, resume and every turn', '`workspace-write`',
        'sandbox network access disabled', 'all granular approval categories disabled',
        'may run without prompting', 'temporary guard log', 'Git audit', 'branch, refs and working tree',
        '“no attempts logged”, not “no attempts”');
      assert.doesNotMatch(content, /`untrusted`|all use the same workflow for edits, one-time decisions/i);
    }
    for (const content of [rules, guide, skill]) {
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
    const [rules, guide, skill] = await Promise.all([
      readFile(join(repoRoot, 'AGENTS.md'), 'utf8'),
      readGuide(),
      readFile(join(repoRoot, 'plugin/skills/external-harness/SKILL.md'), 'utf8'),
    ]);
    for (const content of [rules, guide, skill]) {
      assertMentions(content, '[Codex]', 'codex app-server --stdio', 'JSON-RPC', 'native ACP',
        'project-owned local bridge', "Factory's native BYOK",
        'App Server help', '`--stdio`', 'weaker');
      assert.match(content, /personal local use/i);
      assert.doesNotMatch(content, /--scope (?:project|local|system)|Codex (?:stays )?unavailable until|only after the pilot/i);
    }
    assertMentions(rules, 'Codex is an approved provider', 'user-scope installation only', 'No `codex exec`');
    assertMentions(guide, 'Ask Codex', '/harness codex', '--scope user', 'never defaults',
      'The bridge denies every permission request', 'no **Allow once**');
    const routing = skill.split('## Contribution exception')[0];
    assertMentions(routing, 'Ask Codex', '`codex` (`[Codex]`)', 'Use it only when `harness_list`', 'never a contribution',
      'never a default', 'only available names');
    assertMentions(skill, 'Reject Codex `mode`, `sandbox` and `addDirs`', 'Never run `codex exec`');
  });

  it('keeps standing rules and the user guide aligned with the release boundaries', async () => {
    const [rules, guide, skill] = await Promise.all([
      readFile(join(repoRoot, 'AGENTS.md'), 'utf8'),
      readGuide(),
      readFile(join(repoRoot, 'plugin/skills/external-harness/SKILL.md'), 'utf8'),
    ]);
    for (const content of [rules, guide, skill]) {
      assertMentions(content, 'protocol and capability compatibility', 'not exact client-version pins',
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
    for (const content of [rules, guide]) {
      assertMentions(content, 'github.com/e2e-inc/e2e', 'pnpm test:e2e', 'Omarchy', 'PATH');
    }
    assertMentions(skill, 'Never switch providers', 'explicit `provider`', 'cancelled', 'end_turn');
    assertMentions(guide, 'pilot passed with no grants', 'not the installed plugin or full release',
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
