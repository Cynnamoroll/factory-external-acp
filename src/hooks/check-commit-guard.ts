import { ALLOWED_DROID_TRAILER, validateDroidCommitCommand } from '../git-guard/policy.js';

export interface PreToolUseHookInput {
  session_id?: string;
  transcript_path?: string;
  cwd?: string;
  permission_mode?: string;
  hook_event_name?: string;
  tool_name?: string;
  tool_input?: {
    command?: unknown;
    [key: string]: unknown;
  };
}

export interface PreToolUseHookEvaluation {
  exitCode: number;
  stdoutJson?: {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse';
      permissionDecision: 'deny';
      permissionDecisionReason: string;
    };
  };
  stderr?: string;
}

export function evaluatePreToolUseHookInput(
  rawStdin: string,
): PreToolUseHookEvaluation {
  const trimmed = rawStdin.trim();
  if (!trimmed) {
    return { exitCode: 0 };
  }

  let payload: PreToolUseHookInput;
  try {
    payload = JSON.parse(trimmed) as PreToolUseHookInput;
  } catch {
    return { exitCode: 0 };
  }

  if (payload.tool_name !== 'Execute') {
    return { exitCode: 0 };
  }

  const command = payload.tool_input?.command;
  if (typeof command !== 'string' || !command.trim()) {
    return { exitCode: 0 };
  }

  const result = validateDroidCommitCommand(command);
  if (!result.isGitCommit || result.allowed) {
    return { exitCode: 0 };
  }

  const reasonLines = result.violations.map((v) => `- ${v.message}`);
  const reason = [
    '[factory-byok-extended] Blocked git commit:',
    ...reasonLines,
    `Use the configured Git identity and SSH signing. Omit third-party harness names and include only the Droid trailer: ${ALLOWED_DROID_TRAILER}`,
  ].join('\n');

  return {
    exitCode: 2,
    stdoutJson: {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    },
    stderr: reason,
  };
}

async function readAllStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function main(): Promise<void> {
  const raw = await readAllStdin();
  const evaluation = evaluatePreToolUseHookInput(raw);
  if (evaluation.stdoutJson) {
    process.stdout.write(`${JSON.stringify(evaluation.stdoutJson)}\n`);
  }
  if (evaluation.stderr) {
    process.stderr.write(`${evaluation.stderr}\n`);
  }
  process.exit(evaluation.exitCode);
}

// Run when executed directly as a CLI/hook script (including bundled plugin/hooks/check-commit-guard.mjs).
const invokedPath = process.argv[1] ?? '';
if (
  invokedPath.endsWith('check-commit-guard.mjs') ||
  invokedPath.endsWith('check-commit-guard.ts') ||
  invokedPath.endsWith('check-commit-guard.js')
) {
  main().catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`[factory-byok-extended] Hook error: ${msg}\n`);
    process.exit(1);
  });
}
