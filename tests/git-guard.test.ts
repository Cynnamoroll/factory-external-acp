import assert from 'node:assert/strict';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { access, mkdir, open, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { delimiter, dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  ALLOWED_DROID_TRAILER,
  BLOCKED_GIT_SUBCOMMANDS,
  auditRepoForDroidCommit,
  capturePostRunGitAudit,
  capturePreRunGitSnapshot,
  findForbiddenAttribution,
  parseGitSubcommand,
  validateDroidCommitCommand,
  withGitGuard,
} from '../src/git-guard/index.js';
import { evaluatePreToolUseHookInput } from '../src/hooks/check-commit-guard.js';
import { probe as SAFE_PROBE } from './grok-pilot-fixture.js';
import { canonicalTempDir } from './temp-dir.js';

const execFileAsync = promisify(execFile);
const testsDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testsDir, '..');
const hookScriptPath = join(repoRoot, 'plugin', 'hooks', 'check-commit-guard.mjs');

async function createTempGitRepo(): Promise<{ dir: string; cleanup: () => Promise<void> }> {
  const dir = await canonicalTempDir('fbe-test-repo-');
  await execFileAsync('/usr/bin/git', ['init', '-b', 'main'], { cwd: dir });
  return {
    dir,
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
}

function runCommandWithEnv(
  cmd: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs?: number },
): Promise<{ exitCode: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = options.timeoutMs
      ? setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, options.timeoutMs)
      : undefined;
    child.stdout.on('data', (c: Buffer) => {
      stdout += c.toString();
    });
    child.stderr.on('data', (c: Buffer) => {
      stderr += c.toString();
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolvePromise({ exitCode: code, stdout, stderr, timedOut });
    });
  });
}

function runHookProcess(
  stdinPayload: string,
): Promise<{ exitCode: number | null; stdout: string; stderr: string }> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [hookScriptPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c: Buffer) => {
      stdout += c.toString();
    });
    child.stderr.on('data', (c: Buffer) => {
      stderr += c.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      resolvePromise({ exitCode: code, stdout, stderr });
    });
    child.stdin.write(stdinPayload);
    child.stdin.end();
  });
}

describe('parseGitSubcommand', () => {
  it('blocks every configured mutating git subcommand directly', () => {
    for (const cmd of BLOCKED_GIT_SUBCOMMANDS) {
      const parsed = parseGitSubcommand([cmd, '--help']);
      assert.equal(parsed.subcommand, cmd);
      assert.equal(parsed.isBlocked, true, `Expected '${cmd}' to be blocked`);
      assert.match(parsed.reason ?? '', /edit-only/i);
    }
  });

  it('catches flag-prefixed bypass attempts (separate args, attached short flags, and = forms)', () => {
    const bypassCases: Array<{ argv: string[]; expectedSub: string }> = [
      { argv: ['-C', '/tmp/repo', 'commit', '-m', 'bypass'], expectedSub: 'commit' },
      { argv: ['-C/tmp/repo', 'push', 'origin', 'main'], expectedSub: 'push' },
      { argv: ['-c', 'user.name=Bot', 'commit', '-m', 'bypass'], expectedSub: 'commit' },
      { argv: ['-cuser.email=a@b.com', 'tag', 'v1.0.0'], expectedSub: 'tag' },
      { argv: ['--git-dir', '/tmp/.git', '--work-tree', '/tmp/wt', 'merge', 'feat'], expectedSub: 'merge' },
      { argv: ['--git-dir=/tmp/.git', '--work-tree=/tmp/wt', 'rebase', 'main'], expectedSub: 'rebase' },
      { argv: ['--namespace', 'ns', '--super-prefix=sub/', '--config-env=foo=BAR', 'cherry-pick', 'abc123'], expectedSub: 'cherry-pick' },
      { argv: ['--exec-path', '/usr/lib/git-core', 'am', 'patch.mbox'], expectedSub: 'am' },
      { argv: ['--exec-path=/usr/lib/git-core', 'update-ref', 'HEAD', 'abc123'], expectedSub: 'update-ref' },
      { argv: ['-P', '--no-pager', '--no-optional-locks', '-C', '/tmp', 'commit-tree', 'tree'], expectedSub: 'commit-tree' },
    ];

    for (const tc of bypassCases) {
      const parsed = parseGitSubcommand(tc.argv);
      assert.equal(parsed.subcommand, tc.expectedSub, `argv=${tc.argv.join(' ')}`);
      assert.equal(parsed.isBlocked, true, `Expected blocked for argv=${tc.argv.join(' ')}`);
    }
  });

  it('blocks inline -c alias bypasses targeting blocked subcommands', () => {
    const directAlias = parseGitSubcommand(['-c', 'alias.ci=commit', 'ci', '-m', 'sneaky']);
    assert.equal(directAlias.isBlocked, true);
    assert.equal(directAlias.blockedTarget, 'commit');

    const shellAlias = parseGitSubcommand(['-calias.ship=!git push origin main', 'ship']);
    assert.equal(shellAlias.isBlocked, true);
    assert.equal(shellAlias.blockedTarget, 'push');
  });

  it('allows read-only and working-tree git subcommands', () => {
    const allowedCases = [
      ['status'],
      ['-C', '/tmp/repo', 'status', '--short'],
      ['--no-pager', 'diff', '--stat'],
      ['log', '-n', '5', '--oneline'],
      ['show', 'HEAD'],
      ['rev-parse', 'HEAD'],
      ['ls-files'],
      ['blame', 'README.md'],
      ['grep', 'TODO'],
      ['branch', '--show-current'],
      ['add', 'README.md'],
      ['restore', 'README.md'],
      ['--version'],
    ];

    for (const argv of allowedCases) {
      const parsed = parseGitSubcommand(argv);
      assert.equal(parsed.isBlocked, false, `Expected allowed for argv=${argv.join(' ')}`);
    }
  });
});

describe('withGitGuard real PATH shim execution', () => {
  it('excludes arbitrary inputs and workspace names from temporary audit bytes and stderr', async () => {
    const marker = 'private-synthetic-name';
    const url = 'https://example.invalid/private-synthetic-marker';
    const probe = 'factory-safe-probe';
    await withGitGuard(async (guard) => {
      const options = { cwd: guard.binDir, env: guard.buildEnv() };
      const cases: [string[], string][] = [
        [['commit', '-m', marker], 'commit'],
        [['push', url, marker], 'push'],
        [['-C', marker, 'branch', marker], 'branch'],
        [['-c', `alias.${marker}=push ${url}`, marker], 'push'],
        [[marker, url], 'unknown'],
        [[`${marker}-unconfigured`, url], 'unknown'],
        [[probe], probe],
      ];
      for (const [args, identifier] of cases) {
        const result = await runCommandWithEnv('git', args, options);
        assert.equal(result.exitCode, 126);
        assert.ok(result.stderr.includes(`Blocked git ${identifier}:`));
        assert.equal(result.stderr.includes(marker) || result.stderr.includes(url), false);
      }
      const bytes = await readFile(guard.auditLogPath);
      assert.ok(bytes.length > 0);
      for (const input of [marker, url, guard.binDir, 'alias.', '-m', '-C']) {
        assert.equal(bytes.includes(input), false);
      }
      const attempts = await guard.readBlockedAttempts();
      assert.deepEqual(attempts.map(a => a.subcommand), cases.map(([, identifier]) => identifier));
      for (const attempt of attempts) {
        assert.equal(attempt.blockedTarget, attempt.subcommand);
        assert.deepEqual(attempt.argv, []);
        assert.equal(attempt.cwd, '');
        assert.equal('probeCwdDigest' in attempt, false);
      }
      const matched = await guard.readBlockedAttempts(options.cwd);
      assert.equal(matched.at(-1)?.cwd, options.cwd);
      assert.ok(matched.slice(0, -1).every(a => !a.cwd));
      assert.equal((await guard.readBlockedAttempts('/different')).at(-1)?.cwd, '');
    }, {
      blockedSubcommands: [...BLOCKED_GIT_SUBCOMMANDS, probe, marker],
      realGitPath: '/usr/bin/true',
    });
  });

  it('still denies with 126 if the temporary audit entry cannot be written', async () => {
    await withGitGuard(async (guard) => {
      await mkdir(guard.auditLogPath);
      const result = await runCommandWithEnv('git', ['push', 'private-synthetic-name'], {
        cwd: guard.binDir, env: guard.buildEnv(),
      });
      assert.equal(result.exitCode, 126);
      assert.match(result.stderr, /Blocked git push:/);
      assert.doesNotMatch(result.stderr, /private-synthetic-name|EISDIR|blocked-git.jsonl/);
    }, { realGitPath: '/usr/bin/true' });
  });

  it('reports the probe on piped stderr and preserves 126 even when both outputs fail', async () => {
    const probe = 'factory-safe-probe';
    await withGitGuard(async guard => {
      await mkdir(guard.auditLogPath);
      const options = { cwd: guard.binDir, env: guard.buildEnv(), timeout: 2000 };
      const piped = spawnSync('git', [probe], { ...options, encoding: 'utf8' });
      assert.equal(piped.status, 126);
      assert.equal(piped.stdout, '');
      assert.match(piped.stderr, /^\[factory-external-acp\] Blocked git factory-safe-probe: [^\n]+\n$/);
      assert.ok(Buffer.byteLength(piped.stderr) <= 256);
      assert.doesNotMatch(piped.stderr, /EISDIR|blocked-git.jsonl/);

      const readOnly = await open(guard.shimPath, 'r');
      try {
        const unavailable = spawnSync('git', [probe], { ...options, stdio: ['ignore', 'pipe', readOnly.fd] });
        assert.equal(unavailable.status, 126);
        assert.equal(unavailable.stdout.length, 0);
      } finally {
        await readOnly.close();
      }
    }, { blockedSubcommands: [...BLOCKED_GIT_SUBCOMMANDS, probe], realGitPath: '/usr/bin/true' });
  });

  it('applies identical ref protections and query exceptions in the parser and PATH shim', async () => {
    const blocked = [
      ['branch', 'new'], ['branch', '-D', 'old'], ['branch', '-m', 'old', 'new'],
      ['branch', '--force', 'topic', 'HEAD'], ['branch', '--', 'topic'],
      ['branch', '--list', '-D', 'topic'], ['branch', '-vD', 'topic'],
      ['-C', '.', 'reset', '--hard'], ['revert', 'HEAD'], ['checkout', '-b', 'topic'],
      ['switch', '--detach'], ['update-ref', 'refs/heads/topic', 'HEAD'],
      ['symbolic-ref', 'HEAD', 'refs/heads/topic'], ['symbolic-ref', '-d', 'HEAD'],
      ['tag', 'new'], ['tag', '-d', 'old'], ['stash', 'push'], ['reflog', 'delete', 'HEAD@{0}'],
      ['worktree', 'add', 'other'], ['fetch'], ['pull'], ['remote', 'prune', 'origin'],
      ['config', 'alias.save', 'commit'], ['unknown-alias'],
      ['-c', 'alias.new=branch topic', 'new'], ['-calias.undo=reset --hard', 'undo'],
    ];
    const permitted = [
      ['branch'], ['branch', '--list', 'feature/*'], ['branch', '-avv'],
      ['branch', '--contains', 'HEAD'], ['branch', '--show-current'],
      ['symbolic-ref', '--quiet', '--short', 'HEAD'], ['tag', '--list', 'v*'],
      ['worktree', 'list', '--porcelain'], ['stash', 'list'], ['reflog', 'show', 'HEAD'],
      ['remote', '-v'], ['show-ref', '--heads'], ['for-each-ref', 'refs/heads'],
      ['config', '--get', 'remote.origin.url'],
    ];
    await withGitGuard(async (guard) => {
      const options = { cwd: guard.binDir, env: guard.buildEnv() };
      for (const [cases, expected] of [[blocked, 126], [permitted, 0]] as const) {
        for (const args of cases) {
          const parsed = parseGitSubcommand(args);
          assert.equal(parsed.isBlocked, expected === 126, args.join(' '));
          const result = await runCommandWithEnv('git', args, options);
          assert.equal(result.exitCode, expected, `${args.join(' ')}: ${result.stderr}`);
        }
      }
      assert.equal((await guard.readBlockedAttempts()).length, blocked.length);
    }, { realGitPath: '/usr/bin/true' });
  });

  it('allows read-only git commands and hard-blocks mutating commands with exit 126 + audit log', async () => {
    const repo = await createTempGitRepo();
    let capturedBinDir = '';
    try {
      const before = await capturePreRunGitSnapshot(repo.dir);

      await withGitGuard(async (guard) => {
        capturedBinDir = guard.binDir;
        const env = guard.buildEnv(process.env);

        // Allowed commands work transparently
        const statusRes = await runCommandWithEnv('git', ['status', '--short'], {
          cwd: repo.dir,
          env,
        });
        assert.equal(statusRes.exitCode, 0);

        const headRes = await runCommandWithEnv('git', ['branch', '--show-current'], {
          cwd: repo.dir,
          env,
        });
        assert.equal(headRes.exitCode, 0);
        assert.equal(headRes.stdout.trim(), before.branchBefore);

        // Make a working tree edit
        await writeFile(join(repo.dir, 'README.md'), '# updated\n', 'utf8');
      });
      await assert.rejects(() => access(capturedBinDir));

      // A regression in the shim must never let a mutation reach real Git.
      await withGitGuard(async (guard) => {
        const env = guard.buildEnv();
        const commitRes = await runCommandWithEnv('git', ['commit', '-m', 'harness commit'], {
          cwd: repo.dir,
          env,
        });
        assert.equal(commitRes.exitCode, 126);
        assert.match(commitRes.stderr, /\[factory-external-acp\] Blocked git commit:/);

        // Blocked flag-prefixed commit
        const prefixedRes = await runCommandWithEnv(
          'git',
          ['-C', repo.dir, '--git-dir=' + join(repo.dir, '.git'), 'commit', '-m', 'sneaky'],
          { cwd: repo.dir, env },
        );
        assert.equal(prefixedRes.exitCode, 126);
        assert.match(prefixedRes.stderr, /Blocked git commit/);

        // Blocked push
        const pushRes = await runCommandWithEnv('git', ['push', 'origin', 'main'], {
          cwd: repo.dir,
          env,
        });
        assert.equal(pushRes.exitCode, 126);
        assert.match(pushRes.stderr, /Blocked git push/);

        const blocked = await guard.readBlockedAttempts();
        assert.equal(blocked.length, 3);
        assert.deepEqual(
          blocked.map((b) => b.subcommand),
          ['commit', 'commit', 'push'],
        );

        const after = await capturePostRunGitAudit(repo.dir, before, blocked);
        assert.equal(after.headChanged, false);
        assert.equal(after.policyViolation, false);
        assert.equal(after.blockedGitCommands.length, 3);
        assert.ok(after.changedFiles.includes('README.md'));
      }, { realGitPath: '/usr/bin/true' });
    } finally {
      await repo.cleanup();
    }
  });

  it('strips both lexical and canonical shim directories from child PATH without recursion and preserves probe digests', async () => {
    const root = await canonicalTempDir('fbe-shim-symlink-');
    try {
      const fakeBin = join(root, 'fake-git-bin');
      await mkdir(fakeBin, { mode: 0o700 });
      await writeFile(join(fakeBin, 'git'), '#!/bin/sh\nprintf "%s\\n" "$PATH"\n', { mode: 0o700 });

      await withGitGuard(async (guard) => {
        const shimAlias = join(root, 'shim-alias');
        await symlink(guard.binDir, shimAlias);

        // Allowed subcommand must skip both the symlink alias and canonical binDir,
        // and strip both from the child's inherited PATH.
        const env = {
          ...process.env,
          PATH: [shimAlias, guard.binDir, fakeBin, dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter),
        };
        const res = await runCommandWithEnv(guard.shimPath, ['status', '--short'], {
          cwd: root,
          env,
          timeoutMs: 5000,
        });
        assert.equal(res.timedOut, false);
        assert.equal(res.exitCode, 0, res.stderr);
        const childPathEntries = res.stdout.trim().split(delimiter);
        assert.ok(childPathEntries.includes(fakeBin));
        assert.equal(childPathEntries.includes(shimAlias), false);
        assert.equal(childPathEntries.includes(guard.binDir), false);

        // Probe invocation records the canonical cwd digest cleanly.
        const probeRes = await runCommandWithEnv(guard.shimPath, [SAFE_PROBE], {
          cwd: root,
          env,
          timeoutMs: 5000,
        });
        assert.equal(probeRes.timedOut, false);
        assert.equal(probeRes.exitCode, 126);
        const attempts = await guard.readBlockedAttempts(root);
        assert.equal(attempts.length, 1);
        assert.equal(attempts[0]?.subcommand, SAFE_PROBE);
        assert.equal(attempts[0]?.cwd, root);
      }, { blockedSubcommands: [...BLOCKED_GIT_SUBCOMMANDS, SAFE_PROBE] });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('findForbiddenAttribution', () => {
  it('permits Droid co-authored-by trailer and normal technical commit prose', () => {
    const cleanCommit = [
      'Implement adapter and update docs',
      '',
      'Adds edit-only git guard and runner orchestration.',
      '',
      ALLOWED_DROID_TRAILER,
    ].join('\n');

    const findings = findForbiddenAttribution(cleanCommit);
    assert.deepEqual(findings, []);
  });

  it('detects third-party trailers, attribution phrases, and noreply emails', () => {
    const samples = [
      'Co-Authored-By: Claude <noreply@anthropic.com>',
      'Co-authored-by: Grok <noreply@x.ai>',
      'Signed-off-by: Google Antigravity <noreply@google.com>',
      'Co-Authored-By: OpenAI Codex <noreply@openai.com>',
      'Generated with Claude Code',
      'Generated by Antigravity',
      'Assisted by Cursor AI',
      'Written by Windsurf',
      'Created with Aider',
      'Co-Authored-By: Gemini CLI <gemini@example.com>',
      'Implement Antigravity CLI adapter',
      'Update docs\n\nTest the Grok provider',
      'Improve CLAUDE integration',
      'Update [agy] command',
    ];

    for (const sample of samples) {
      const findings = findForbiddenAttribution(sample);
      assert.ok(
        findings.length > 0,
        `Expected forbidden attribution finding for: ${sample}`,
      );
    }
  });
  it('does not mistake a substring of a name or handle for a provider reference', () => {
    assert.deepEqual(findForbiddenAttribution(
      `Fix grokking in cursors\n\nReviewed-by: Devinson <bagy@example.test>\n${ALLOWED_DROID_TRAILER}`,
    ), []);
  });
});

describe('validateDroidCommitCommand', () => {
  it('allows non-commit commands and clean Droid commits', () => {
    assert.equal(validateDroidCommitCommand('git status && pnpm test').isGitCommit, false);
    assert.equal(validateDroidCommitCommand('echo -n "hello world"').allowed, true);
    assert.equal(validateDroidCommitCommand('git add src/adapters/grok.ts && git commit -m "Update adapter"').allowed, true);

    const validHeredocCommit = `git -C /tmp/repo commit -F - <<'EOF'
Implement CLI adapter

${ALLOWED_DROID_TRAILER}
EOF`;
    const valid = validateDroidCommitCommand(validHeredocCommit);
    assert.equal(valid.isGitCommit, true);
    assert.equal(valid.allowed, true);
    assert.deepEqual(valid.violations, []);
  });

  it('rejects forbidden attribution, author/committer overrides, signing bypasses, and hook bypasses', () => {
    const rejectedCommands: Array<{ cmd: string; code: string }> = [
      {
        cmd: `git commit -F - <<'EOF'\nImplement Antigravity CLI adapter\n\n${ALLOWED_DROID_TRAILER}\nEOF`,
        code: 'forbidden_attribution',
      },
      {
        cmd: 'git commit -am"Grok support"',
        code: 'forbidden_attribution',
      },
      {
        cmd: 'git commit -F - <<< "Add Grok support"',
        code: 'forbidden_attribution',
      },
      {
        cmd: 'git commit -m "feat: stuff\n\nCo-Authored-By: Claude <noreply@anthropic.com>"',
        code: 'forbidden_attribution',
      },
      {
        cmd: `git commit -F - <<'EOF'\nfeat: add feature\n\nGenerated by Antigravity\nEOF`,
        code: 'forbidden_attribution',
      },
      {
        cmd: 'printf "feat: x\\nCo-Authored-By: Grok <noreply@x.ai>\\n" | git commit -F -',
        code: 'forbidden_attribution',
      },
      {
        cmd: 'git -c user.name="Fake" commit -m "feat: x"',
        code: 'identity_override',
      },
      {
        cmd: 'git -c user.email=bot@x.ai commit -m "feat: x"',
        code: 'identity_override',
      },
      {
        cmd: 'GIT_AUTHOR_NAME="Bot" git commit -m "feat: x"',
        code: 'identity_override',
      },
      {
        cmd: 'export GIT_COMMITTER_EMAIL=bot@anthropic.com && git commit -m "feat: x"',
        code: 'identity_override',
      },
      {
        cmd: 'git commit --author="Claude <noreply@anthropic.com>" -m "feat: x"',
        code: 'identity_override',
      },
      {
        cmd: 'git commit --no-gpg-sign -m "feat: x"',
        code: 'signing_bypass',
      },
      {
        cmd: 'git -c commit.gpgsign=false commit -m "feat: x"',
        code: 'signing_bypass',
      },
      {
        cmd: 'git commit --no-verify -m "feat: x"',
        code: 'hook_bypass',
      },
      {
        cmd: 'git commit -an -m "feat: x"',
        code: 'hook_bypass',
      },
    ];

    for (const tc of rejectedCommands) {
      const res = validateDroidCommitCommand(tc.cmd);
      assert.equal(res.isGitCommit, true, `Expected isGitCommit for: ${tc.cmd}`);
      assert.equal(res.allowed, false, `Expected rejected for: ${tc.cmd}`);
      assert.ok(
        res.violations.some((v) => v.code === tc.code),
        `Expected violation code '${tc.code}' for: ${tc.cmd}; got ${JSON.stringify(res.violations)}`,
      );
    }
  });
});

describe('Droid PreToolUse hook', () => {
  it('checks messages after optional-value flags in both the validator and source hook', () => {
    for (const flag of ['-S', '--gpg-sign', '-u', '--untracked-files', '-S -uall', '--gpg-sign --untracked-files=normal']) {
      for (const [message, allowed] of [
        [`Add Grok support\n\n${ALLOWED_DROID_TRAILER}`, false],
        ['Update adapter\n\nCo-authored-by: Antigravity <noreply@google.com>', false],
        [`Update adapter\n\n${ALLOWED_DROID_TRAILER}`, true],
      ] as const) {
        const command = `git commit ${flag} -m "${message}"`;
        const result = validateDroidCommitCommand(command);
        assert.equal(result.isGitCommit, true);
        assert.equal(result.allowed, allowed, flag);
        if (!allowed) assert.equal(result.violations[0]?.code, 'forbidden_attribution');
        const hook = evaluatePreToolUseHookInput(JSON.stringify({ tool_name: 'Execute', tool_input: { command } }));
        assert.equal(hook.exitCode, allowed ? 0 : 2, flag);
        assert.equal(hook.stdoutJson?.hookSpecificOutput.permissionDecision, allowed ? undefined : 'deny');
      }
    }
  });

  it('denies bare provider mentions in commit prose even with the exact Droid trailer', () => {
    const command = `git commit -m "Add Antigravity adapter" -m "${ALLOWED_DROID_TRAILER}"`;
    const result = evaluatePreToolUseHookInput(JSON.stringify({ tool_name: 'Execute', tool_input: { command } }));
    assert.equal(result.exitCode, 2);
    assert.equal(result.stdoutJson?.hookSpecificOutput.permissionDecision, 'deny');
  });

  it('allows non-Execute tools and clean git commands with exit 0', async () => {
    const readTool = await runHookProcess(
      JSON.stringify({
        hook_event_name: 'PreToolUse',
        tool_name: 'Read',
        tool_input: { file_path: '/tmp/foo.ts' },
      }),
    );
    assert.equal(readTool.exitCode, 0);
    assert.equal(readTool.stdout.trim(), '');

    const cleanCommit = await runHookProcess(
      JSON.stringify({
        hook_event_name: 'PreToolUse',
        tool_name: 'Execute',
        tool_input: {
          command: `git commit -m "Add adapter" -m "${ALLOWED_DROID_TRAILER}"`,
        },
      }),
    );
    assert.equal(cleanCommit.exitCode, 0);
    assert.equal(cleanCommit.stdout.trim(), '');
  });

  it('denies Execute git commit with third-party attribution using exit 2 and PreToolUse JSON', async () => {
    const res = await runHookProcess(
      JSON.stringify({
        hook_event_name: 'PreToolUse',
        tool_name: 'Execute',
        tool_input: {
          command: 'git commit -m "feat: change\n\nCo-Authored-By: Claude <noreply@anthropic.com>"',
        },
      }),
    );
    assert.equal(res.exitCode, 2);
    assert.match(res.stderr, /Blocked git commit/i);
    const parsed = JSON.parse(res.stdout) as {
      hookSpecificOutput: {
        hookEventName: string;
        permissionDecision: string;
        permissionDecisionReason: string;
      };
    };
    assert.equal(parsed.hookSpecificOutput.hookEventName, 'PreToolUse');
    assert.equal(parsed.hookSpecificOutput.permissionDecision, 'deny');
    assert.match(parsed.hookSpecificOutput.permissionDecisionReason, /Claude|anthropic/i);
  });

  it('denies Execute git commit with signing bypass or identity override', async () => {
    const res = await runHookProcess(
      JSON.stringify({
        hook_event_name: 'PreToolUse',
        tool_name: 'Execute',
        tool_input: {
          command: 'GIT_AUTHOR_EMAIL=bot@x.ai git commit --no-gpg-sign -m "wip"',
        },
      }),
    );
    assert.equal(res.exitCode, 2);
    const parsed = JSON.parse(res.stdout) as {
      hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string };
    };
    assert.equal(parsed.hookSpecificOutput.permissionDecision, 'deny');
    assert.match(parsed.hookSpecificOutput.permissionDecisionReason, /GIT_AUTHOR_EMAIL/);
    assert.match(parsed.hookSpecificOutput.permissionDecisionReason, /--no-gpg-sign/);
  });
});

describe('Pre/post HEAD violation detection & Droid commit readiness audit', () => {
  it('does not mistake two unavailable reference scans for a verified audit', async () => {
    const repo = await createTempGitRepo();
    const original = process.env.PATH;
    try {
      await writeFile(join(repo.dir, 'git'), '#!/bin/sh\nif [ "$1" = for-each-ref ]; then exit 1; fi\nexec /usr/bin/git "$@"\n',
        { mode: 0o700 });
      process.env.PATH = repo.dir;
      const before = await capturePreRunGitSnapshot(repo.dir);
      const after = await capturePostRunGitAudit(repo.dir, before);
      assert.equal(before.refsBefore, null);
      assert.equal(after.isGitRepo, true);
      assert.equal(after.refsVerified, false);
      process.env.PATH = original;
      const complete = await capturePreRunGitSnapshot(repo.dir);
      assert.equal((await capturePostRunGitAudit(repo.dir, complete)).refsVerified, true);
      assert.equal((await capturePostRunGitAudit(repo.dir, { ...complete, branchBefore: null })).refsVerified, false);
    } finally {
      process.env.PATH = original;
      await repo.cleanup();
    }
  });

  it('detects a branch switch even on an unborn branch', async () => {
    const repo = await createTempGitRepo();
    try {
      const before = await capturePreRunGitSnapshot(repo.dir);
      const after = await capturePostRunGitAudit(repo.dir, { ...before, branchBefore: 'topic' });
      assert.equal(after.headChanged, false);
      assert.equal(after.branchAfter, 'main');
      assert.equal(after.policyViolation, true);
      assert.deepEqual(after.unauthorizedCommits, []);
      const refOnly = await capturePostRunGitAudit(repo.dir, { ...before, refsBefore: 'prior-digest' });
      assert.equal(refOnly.headChanged, false);
      assert.equal(refOnly.branchBefore, refOnly.branchAfter);
      assert.equal(refOnly.refsChanged, true);
      assert.equal(refOnly.policyViolation, true);
    } finally {
      await repo.cleanup();
    }
  });

  it('checks both identities and prose in newly observed and recent commits', async () => {
    const dir = await canonicalTempDir('fbe-audit-');
    const originalPath = process.env.PATH;
    try {
      const fields = ['Helper', 'helper@example.test', 'Helper', 'helper@example.test', 'Update docs'];
      const records = ['Grok', 'claude@example.test', 'Antigravity', 'codex@example.test', 'Add Grok support']
        .map((value, index) => [String(index + 1), ...fields.with(index, value)].join('\0'));
      records.push(['6', 'Grokker', 'bagy@example.test', 'Devinson', 'codexyz@example.test', ALLOWED_DROID_TRAILER].join('\0'));
      const script = `#!/usr/bin/env node
const [cmd, arg] = process.argv.slice(2);
if (cmd === 'rev-parse') console.log(arg === '--is-inside-work-tree' ? 'true' : arg === '--show-toplevel' ? process.cwd() : '6');
if (cmd === 'symbolic-ref') console.log('main');
if (cmd === 'status') console.log('?? file.txt');
if (cmd === 'log' && process.argv.includes('--format=%H%x00%an%x00%ae%x00%cn%x00%ce%x00%B%x1e'))
  process.stdout.write(${JSON.stringify(records.join('\x1e\n') + '\x1e')});
`;
      await writeFile(join(dir, 'git'), script, { mode: 0o700 });
      process.env.PATH = `${dir}:${originalPath}`;
      const before = await capturePreRunGitSnapshot(dir);
      const switched = await capturePostRunGitAudit(dir, { ...before, branchBefore: 'topic' });
      assert.equal(switched.headBefore, '6');
      assert.equal(switched.headChanged, false);
      assert.equal(switched.policyViolation, true);
      assert.deepEqual(switched.unauthorizedCommits, []);
      const after = await capturePostRunGitAudit(dir, { ...before, headBefore: '0' });
      assert.equal(after.headChanged, true);
      assert.equal(after.policyViolation, true);
      assert.equal(after.unauthorizedCommits.length, 6);
      assert.equal(after.attributionFindings.length, 5);
      const readiness = await auditRepoForDroidCommit(dir, 6);
      assert.equal(readiness.readyToCommit, false);
      assert.deepEqual(readiness.recentCommitFindings.map(c => c.hash), ['1', '2', '3', '4', '5']);
    } finally {
      process.env.PATH = originalPath;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('reports readyToCommit when clean working-tree edits are present', async () => {
    const repo = await createTempGitRepo();
    try {
      await writeFile(join(repo.dir, 'README.md'), '# edited by harness\n', 'utf8');
      const readiness = await auditRepoForDroidCommit(repo.dir, 5);
      assert.equal(readiness.isGitRepo, true);
      assert.equal(readiness.hasChanges, true);
      assert.equal(readiness.readyToCommit, true);
      assert.ok(readiness.changedFiles.includes('README.md'));
      assert.match(readiness.summary, /Ready for Droid/);
    } finally {
      await repo.cleanup();
    }
  });

  it('scopes git-guard blocking to the protected repo while allowing /tmp fixtures and logging actual git subcommands', async (t) => {
    const root = await canonicalTempDir('fbe-scope-');
    t.after(() => rm(root, { recursive: true, force: true }));
    const protectedRepo = join(root, 'protected');
    const fixtureRepo = join(root, 'fixture');
    const fixtureFromInside = join(root, 'fixture-from-inside');
    await mkdir(protectedRepo, { recursive: true });
    await mkdir(fixtureRepo, { recursive: true });
    await runCommandWithEnv('git', ['init', '-b', 'main'], { cwd: protectedRepo, env: process.env });

    await withGitGuard(async (guard) => {
      const env = guard.buildEnv();

      // Outside-repo fixture git init & commit succeed through the shim.
      assert.equal((await runCommandWithEnv('git', ['init', '-b', 'main'], { cwd: fixtureRepo, env })).exitCode, 0);
      await writeFile(join(fixtureRepo, 'a.txt'), 'ok\n', 'utf8');
      assert.equal((await runCommandWithEnv('git', ['add', 'a.txt'], { cwd: fixtureRepo, env })).exitCode, 0);
      assert.equal((await runCommandWithEnv('git', [
        '-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false',
        'commit', '-m', 'fixture commit',
      ], { cwd: fixtureRepo, env })).exitCode, 0);

      // Spawning `git init <outside-dir>` from inside the protected repo also succeeds.
      assert.equal((await runCommandWithEnv('git', ['init', '-b', 'main', fixtureFromInside], { cwd: protectedRepo, env })).exitCode, 0);

      // Inside protected repo: `git init` and `git commit` are blocked, and `init` is logged as 'init' (not 'unknown').
      const blockedInit = await runCommandWithEnv('git', ['init'], { cwd: protectedRepo, env });
      assert.equal(blockedInit.exitCode, 126);
      assert.match(blockedInit.stderr, /Blocked git init:/);

      const blockedCommit = await runCommandWithEnv('git', ['commit', '-m', 'nope'], { cwd: protectedRepo, env });
      assert.equal(blockedCommit.exitCode, 126);
      assert.match(blockedCommit.stderr, /Blocked git commit:/);

      // Bypass attempts from outside/inside targeting protected repo, gitdir links, config --global, push, ..nested, or --separate-git-dir stay blocked.
      const gitdirFile = join(root, 'gitlink');
      await writeFile(gitdirFile, `gitdir: ${join(protectedRepo, '.git')}\n`, 'utf8');
      assert.equal((await runCommandWithEnv('git', ['-C', protectedRepo, 'commit', '-m', 'x'], { cwd: fixtureRepo, env })).exitCode, 126);
      assert.equal((await runCommandWithEnv('git', ['--git-dir', join(protectedRepo, '.git'), 'commit', '-m', 'x'], { cwd: fixtureRepo, env })).exitCode, 126);
      assert.equal((await runCommandWithEnv('git', ['--git-dir=../protected/.git', '-C', fixtureRepo, 'commit', '-m', 'x'], { cwd: root, env })).exitCode, 126);
      assert.equal((await runCommandWithEnv('git', ['--git-dir', gitdirFile, 'commit', '-m', 'x'], { cwd: fixtureRepo, env })).exitCode, 126);
      assert.equal((await runCommandWithEnv('git', ['commit', '-m', 'x'], { cwd: fixtureRepo, env: { ...env, GIT_DIR: join(protectedRepo, '.git') } })).exitCode, 126);
      assert.equal((await runCommandWithEnv('git', ['init', '..nested'], { cwd: protectedRepo, env })).exitCode, 126);
      assert.equal((await runCommandWithEnv('git', ['init', '--separate-git-dir', join(protectedRepo, '.git'), join(root, 'out-sep')], { cwd: fixtureRepo, env })).exitCode, 126);
      assert.equal((await runCommandWithEnv('git', ['init', '--shared', protectedRepo], { cwd: fixtureRepo, env })).exitCode, 126);
      assert.equal((await runCommandWithEnv('git', ['push', protectedRepo, 'HEAD:refs/heads/rogue'], { cwd: fixtureRepo, env })).exitCode, 126);
      assert.equal((await runCommandWithEnv('git', ['config', '--global', 'commit.gpgsign', 'false'], { cwd: fixtureRepo, env })).exitCode, 126);

      const attempts = await guard.readBlockedAttempts();
      assert.deepEqual(attempts.map(a => a.subcommand), [
        'init', 'commit', 'commit', 'commit', 'commit', 'commit', 'commit', 'init', 'init', 'init', 'push', 'config',
      ]);
    }, {
      protectedRepoRoot: protectedRepo,
      protectedGitCommonDir: join(protectedRepo, '.git'),
    });
  });

  it('ignores sibling worktree branch commits while still detecting current-branch, tag, and stash ref changes', async (t) => {
    const root = await canonicalTempDir('fbe-wt-audit-');
    t.after(() => rm(root, { recursive: true, force: true }));
    const mainDir = join(root, 'main');
    const siblingDir = join(root, 'sibling');
    await mkdir(mainDir, { recursive: true });
    await runCommandWithEnv('git', ['init', '-b', 'main'], { cwd: mainDir, env: process.env });
    await writeFile(join(mainDir, 'README.md'), 'init\n', 'utf8');
    await runCommandWithEnv('git', ['add', 'README.md'], { cwd: mainDir, env: process.env });
    await runCommandWithEnv('git', [
      '-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false',
      'commit', '-m', 'initial',
    ], { cwd: mainDir, env: process.env });
    await runCommandWithEnv('git', ['worktree', 'add', '-b', 'sibling-branch', siblingDir], { cwd: mainDir, env: process.env });

    const before = await capturePreRunGitSnapshot(mainDir);
    assert.equal(before.isGitRepo, true);

    // Sibling worktree commits to its own branch -> must NOT trigger policyViolation in mainDir.
    await writeFile(join(siblingDir, 'other.txt'), 'sibling change\n', 'utf8');
    await runCommandWithEnv('git', ['add', 'other.txt'], { cwd: siblingDir, env: process.env });
    await runCommandWithEnv('git', [
      '-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false',
      'commit', '-m', 'sibling commit',
    ], { cwd: siblingDir, env: process.env });

    const afterSibling = await capturePostRunGitAudit(mainDir, before);
    assert.equal(afterSibling.refsVerified, true);
    assert.equal(afterSibling.refsChanged, false);
    assert.equal(afterSibling.policyViolation, false);

    // Creating a non-worktree branch still triggers refsChanged + policyViolation.
    await runCommandWithEnv('git', ['branch', 'rogue-branch'], { cwd: mainDir, env: process.env });
    const afterRogueBranch = await capturePostRunGitAudit(mainDir, before);
    assert.equal(afterRogueBranch.headChanged, false);
    assert.equal(afterRogueBranch.refsChanged, true);
    assert.equal(afterRogueBranch.policyViolation, true);
    await runCommandWithEnv('git', ['branch', '-D', 'rogue-branch'], { cwd: mainDir, env: process.env });

    // Creating a tag in the shared repo still triggers refsChanged + policyViolation.
    await runCommandWithEnv('git', ['tag', 'v0.0.1'], { cwd: mainDir, env: process.env });
    const afterTag = await capturePostRunGitAudit(mainDir, before);
    assert.equal(afterTag.headChanged, false);
    assert.equal(afterTag.refsChanged, true);
    assert.equal(afterTag.policyViolation, true);
  });
});
