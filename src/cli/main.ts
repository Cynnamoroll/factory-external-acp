import { accessSync, constants, realpathSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createDefaultRegistry,
  type HarnessRegistry,
} from '../adapters/registry.js';
import {
  NONE_AVAILABLE, UnavailableProvider, approvalRestrictions, inspectProviders, listProviderModels, type InstallationProbe,
} from '../discovery/index.js';
import {
  auditRepoForDroidCommit,
  findForbiddenAttribution,
  validateDroidCommitCommand,
} from '../git-guard/index.js';
import { RunStore, executeHarnessRun } from '../runner/index.js';
import { CODEX_LOG_WARNING, prepareDelegation, publicAudit, publicRecord, runWarnings } from '../mcp/delegation.js';
import {
  discoverActiveSpaceId,
  type SpaceClientOptions,
} from '../workstream/index.js';

export const CLI_VERSION = '0.5.5';

export interface CliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

export interface CliDependencies {
  registry?: HarnessRegistry;
  runStore?: RunStore;
  spaceOptions?: SpaceClientOptions;
  signal?: AbortSignal;
  probe?: InstallationProbe;
  factoryHome?: string;
}

const DEFAULT_IO: CliIO = {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
};

function findBinaryOnPath(name: string): string | null {
  const pathVal = process.env.PATH ?? '';
  for (const dir of pathVal.split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, name);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // continue
    }
  }
  return null;
}

function getHelpText(): string {
  return `fbe (factory-external-acp v${CLI_VERSION})
Delegate scoped edits over ACP with Git guards and Factory Workstreams task sync.
Vendor rules may permit edits or commands without asking. CLI permission requests
are denied. Only supported providers can request one-time decisions in Factory.
No-escalation providers deny every request. Use Droid for read-only work.

Usage:
  fbe <command> [options]

Commands:
  doctor                          Check harness binaries, git, droid CLI, and active Workstream space
  models [--provider <id>]        List models for an available harness
  run [options] <prompt>          Run a delegated task with edit-only git guard active
  continue -c <id> [opts] <prompt> Continue an existing harness conversation
  status [runId] [--limit <n>]    Show details for one run or list recent runs
  audit [options]                 Audit git working tree and optional commit message/command

Run / Continue Options:
  --provider <id>                 Provider ID from doctor; keep it on follow-ups
  --cwd <dir>                     Workspace directory (default: current directory)
  --model <id>                    Model ID (see \`fbe models\`)
  --effort <level>                Only if supported by the ACP session
  --mode <mode>                   Only if supported. Omit for ordinary edits. No read-only, ask, auto or edit-and-run.
  --conversation, -c <id>         Conversation ID to resume (required for \`continue\`)
  --add-dir <dir>                 Request an additional directory if supported (repeatable)
  --timeout <seconds>             Timeout in seconds
  --sandbox[=true|false]          Request a supported CLI sandbox. Omit to inherit. No downgrades.
  --skill <name>                  Forward an installed Factory skill for this turn (repeatable)
  --no-skills                     Disable automatic acp-default Factory skill forwarding
  --space-id <id>                 Explicit Workstream space ID
  --task-id <id>                  Workstream task ID to attach run status/logs to
  --create-task                   Auto-create a new Workstream task in the active space
  --task-title <title>            Title for auto-created Workstream task
  --prompt, -p <text>             Explicit prompt text (alternative to positional args)
  --json                          Emit machine-readable JSON output

Audit Options:
  --cwd <dir>                     Repository directory to audit (default: current directory)
  --recent <n>                    Number of recent commits to scan (default: 5)
  --message <text>                Validate a candidate commit message for 3rd-party attribution
  --command <cmd>                 Validate a candidate git commit command
  --json                          Emit machine-readable JSON output

Global Flags:
  -h, --help                      Show help
  -v, --version                   Show version
`;
}

interface ParsedArgs {
  flags: Map<string, string[]>;
  booleans: Set<string>;
  positionals: string[];
}

const VALUE_FLAGS = new Set([
  '--provider',
  '--cwd',
  '--model',
  '--effort',
  '--mode',
  '--conversation',
  '-c',
  '--add-dir',
  '--timeout',
  '--json-schema',
  '--skill',
  '--space-id',
  '--task-id',
  '--task-title',
  '--prompt',
  '-p',
  '--limit',
  '--recent',
  '--message',
  '--command',
]);
const BOOLEAN_FLAGS = new Set(['-h', '--help', '--json', '--create-task', '--no-skills']);

function parseArgs(args: readonly string[]): ParsedArgs {
  const flags = new Map<string, string[]>();
  const booleans = new Set<string>();
  const positionals: string[] = [];

  const pushFlag = (key: string, value: string) => {
    if (key === '--sandbox') {
      if (value !== 'true' && value !== 'false') throw new Error('Expected --sandbox=true or --sandbox=false.');
    } else if (!VALUE_FLAGS.has(key)) {
      throw new Error(`Unsupported option '${key}'. See fbe --help.`);
    }
    if (!value.trim()) throw new Error(`Flag '${key}' requires a value.`);
    const list = flags.get(key) ?? [];
    if (key !== '--add-dir' && key !== '--skill' && list.length) throw new Error(`Duplicate flag '${key}'.`);
    list.push(value);
    flags.set(key, list);
  };

  let afterDoubleDash = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (afterDoubleDash) {
      positionals.push(arg);
      continue;
    }
    if (arg === '--') {
      afterDoubleDash = true;
      continue;
    }
    if (arg === '--sandbox') {
      pushFlag(arg, 'true');
      continue;
    }
    if (arg.startsWith('--') && arg.includes('=')) {
      const eqIdx = arg.indexOf('=');
      const name = arg.slice(0, eqIdx);
      const val = arg.slice(eqIdx + 1);
      pushFlag(name, val);
      continue;
    }
    if (VALUE_FLAGS.has(arg)) {
      const next = args[i + 1];
      if (next === undefined || next.startsWith('--')) {
        throw new Error(`Flag '${arg}' requires a value.`);
      }
      pushFlag(arg, next);
      i += 1;
      continue;
    }
    if (arg.startsWith('-')) {
      if (!BOOLEAN_FLAGS.has(arg)) throw new Error(`Unsupported option '${arg}'. See fbe --help.`);
      booleans.add(arg);
      continue;
    }
    positionals.push(arg);
  }

  return { flags, booleans, positionals };
}

function getLastFlag(parsed: ParsedArgs, ...names: string[]): string | undefined {
  for (const name of names) {
    const vals = parsed.flags.get(name);
    if (vals && vals.length > 0) {
      return vals[vals.length - 1];
    }
  }
  return undefined;
}

function getAllFlags(parsed: ParsedArgs, ...names: string[]): string[] {
  const out: string[] = [];
  for (const name of names) {
    const vals = parsed.flags.get(name);
    if (vals) out.push(...vals);
  }
  return out;
}

export async function runCli(
  argv: readonly string[],
  io: CliIO = DEFAULT_IO,
  deps: CliDependencies = {},
): Promise<number> {
  const registry = deps.registry ?? createDefaultRegistry();
  const runStore = deps.runStore ?? new RunStore();
  const spaceOptions = deps.spaceOptions;

  if (
    argv.length === 0 ||
    argv[0] === '-h' ||
    argv[0] === '--help' ||
    argv[0] === 'help'
  ) {
    io.stdout(getHelpText());
    return 0;
  }

  if (argv[0] === '-v' || argv[0] === '--version' || argv[0] === 'version') {
    io.stdout(`${CLI_VERSION}\n`);
    return 0;
  }

  const command = argv[0]!;
  let parsed: ParsedArgs;
  try {
    parsed = parseArgs(argv.slice(1));
  } catch (err) {
    io.stderr(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    return 2;
  }

  if (parsed.booleans.has('-h') || parsed.booleans.has('--help')) {
    io.stdout(getHelpText());
    return 0;
  }

  const asJson = parsed.booleans.has('--json');

  try {
    if (command === 'doctor') {
      const providers = await inspectProviders(registry, deps.probe, undefined, undefined, deps.signal);
      const gitPath = findBinaryOnPath('git');
      const droidPath = findBinaryOnPath('droid');
      const activeSpaceId = await discoverActiveSpaceId(undefined, spaceOptions);
      const report = {
        version: CLI_VERSION,
        node: process.version,
        binaries: {
          git: gitPath,
          droid: droidPath,
        },
        workstream: {
          activeSpaceId,
          attached: Boolean(activeSpaceId),
        },
        runStoreDir: runStore.baseDir,
        providers,
        ...(!providers.length ? { message: NONE_AVAILABLE } : {}),
      };

      if (asJson) {
        io.stdout(`${JSON.stringify(report, null, 2)}\n`);
      } else {
        io.stdout(`factory-external-acp v${CLI_VERSION} (Node ${process.version})\n`);
        io.stdout(`  git:        ${gitPath ?? 'NOT FOUND'}\n`);
        io.stdout(`  droid:      ${droidPath ?? 'NOT FOUND'}\n`);
        io.stdout(
          `  workstream: ${activeSpaceId ? `attached (${activeSpaceId})` : 'not attached (standalone)'}\n`,
        );
        io.stdout(`  run store:  ${runStore.baseDir}\n`);
        io.stdout(providers.length ? 'Providers:\n' : `${NONE_AVAILABLE}\n`);
        for (const p of providers) {
          const detail = p.available
            ? `${p.version ?? 'available'} (${p.resolvedPath ?? p.binary})`
            : `${p.status}${p.reason ? ` — ${p.reason}` : ''}`;
          const installed = p.installation.installed === null ? 'unknown' : p.installation.installed ? 'yes' : 'no';
          const route = p.acpBridge === 'local-agent-sdk'
            ? 'ACP via local Agent SDK bridge'
            : p.acpBridge
              ? 'ACP via local App Server bridge'
              : 'ACP';
          io.stdout(`  - ${p.provider} ${p.agentLabel} (${p.displayName}): installed=${installed} (${p.installation.source}), ${route}=${detail}\n`);
          if (p.permissionNotice) io.stdout(`    ${p.permissionNotice}\n`);
        }
      }
      return 0;
    }

    if (command === 'models') {
      const { adapter, models } = await listProviderModels(registry, getLastFlag(parsed, '--provider'), deps.probe,
        deps.signal);
      if (asJson) {
        io.stdout(
          `${JSON.stringify({ provider: adapter.id, agentLabel: adapter.agentLabel, count: models.length, models }, null, 2)}\n`,
        );
      } else {
        if (models.length === 0) {
          io.stdout(`No models returned for provider '${adapter.id}'.\n`);
        } else {
          for (const m of models) {
            io.stdout(`${m.id}\t${m.displayName}\n`);
          }
        }
      }
      return 0;
    }

    if (command === 'run' || command === 'continue') {
      const provider = getLastFlag(parsed, '--provider');
      const cwd = resolve(getLastFlag(parsed, '--cwd') ?? process.cwd());
      const model = getLastFlag(parsed, '--model');
      const effort = getLastFlag(parsed, '--effort');
      const mode = getLastFlag(parsed, '--mode');
      if (getAllFlags(parsed, '--conversation', '-c').length > 1) {
        throw new Error('Specify exactly one conversation.');
      }
      const conversationId = getLastFlag(parsed, '--conversation', '-c');
      const addDirs = parsed.flags.get('--add-dir');
      const timeoutRaw = getLastFlag(parsed, '--timeout');
      const timeoutSeconds =
        timeoutRaw !== undefined ? Number(timeoutRaw) : undefined;
      const jsonSchema = getLastFlag(parsed, '--json-schema');
      const sandbox = parsed.flags.has('--sandbox') ? getLastFlag(parsed, '--sandbox') === 'true' : undefined;
      const skillFlags = parsed.flags.get('--skill');
      const noSkills = parsed.booleans.has('--no-skills');
      const spaceId = getLastFlag(parsed, '--space-id');
      const taskId = getLastFlag(parsed, '--task-id');
      const createTask = parsed.booleans.has('--create-task');
      const taskTitle = getLastFlag(parsed, '--task-title');
      const prompt =
        getLastFlag(parsed, '--prompt', '-p') ?? parsed.positionals.join(' ').trim();

      if (command === 'continue' && !conversationId) {
        io.stderr('Error: `fbe continue` requires `--conversation <id>` (or `-c <id>`).\n');
        return 2;
      }
      if (!prompt) {
        io.stderr(`Error: \`fbe ${command}\` requires a prompt.\n`);
        return 2;
      }
      if (
        timeoutSeconds !== undefined &&
        (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0 || timeoutSeconds > 2_147_483)
      ) {
        io.stderr(`Error: invalid --timeout value '${timeoutRaw}'.\n`);
        return 2;
      }

      if (noSkills && skillFlags?.length) {
        io.stderr('Error: Cannot combine --no-skills with --skill.\n');
        return 2;
      }
      const skills = noSkills ? [] : skillFlags;

      const { target, sync, agentLabel } = await prepareDelegation({
        provider, prompt, cwd, conversationId, model, effort, mode, jsonSchema, addDirs, sandbox,
        workstreamSpaceId: spaceId,
        workstreamTaskId: taskId,
        createWorkstreamTask: createTask,
        workstreamTaskTitle: taskTitle,
      }, registry, runStore, spaceOptions, deps.probe, false, deps.signal);
      const notice = approvalRestrictions(target.provider)?.permissionNotice ??
        'Vendor rules may allow edits or commands without prompting. Additional permission requests are denied here. Use Factory for interactive decisions.';
      io.stderr(`${agentLabel} ${notice}\n`);
      if (target.provider === 'codex') io.stderr(`Warning: ${CODEX_LOG_WARNING}\n`);

      const result = await executeHarnessRun(
        {
          ...target,
          prompt,
          model,
          effort,
          mode,
          conversationId,
          addDirs,
          timeoutSeconds,
          sandbox,
          skills,
          signal: deps.signal,
        },
        {
          registry,
          runStore,
          taskSync: sync?.hooks,
          factoryHome: deps.factoryHome,
        },
      );

      const syncSummary = sync?.getSummary() ?? null;
      const gitAudit = publicAudit(result.gitAudit);

      if (asJson) {
        const { stderr, ...adapterResult } = result.adapterResult;
        io.stdout(`${JSON.stringify({
          ...result,
          agentLabel,
          gitAudit,
          record: publicRecord(result.record),
          adapterResult: {
            ...adapterResult,
            warnings: runWarnings(target.provider, adapterResult.warnings),
            toolCalls: result.record.toolCalls,
            deniedActions: result.record.deniedActions ?? [],
          },
          workstreamSync: syncSummary,
        }, null, 2)}\n`);
      } else {
        io.stdout(
          `${agentLabel} Run ${result.runId} [${result.status}] (${result.adapterResult.durationSeconds.toFixed(2)}s)\n`,
        );
        if (result.record.conversationId) {
          io.stdout(`Conversation: ${result.record.conversationId}\n`);
        }
        if (result.gitAudit.isGitRepo) {
          const { headChanged, branchBefore, branchAfter, policyViolation } = gitAudit;
          io.stdout(
            `Git audit: HEAD changed=${headChanged ? 'yes' : 'no'}, branch changed=${branchBefore !== branchAfter ? 'yes' : 'no'}, policy violation=${policyViolation ? 'yes' : 'no'}, changed files=${gitAudit.changedFiles.length}, recorded blocked Git attempts=${gitAudit.recordedBlockedGitAttempts}\n`,
          );
        }
        if (syncSummary?.enabled) {
          io.stdout(
            `Workstream sync: space=${syncSummary.spaceId} task=${syncSummary.taskId}\n`,
          );
        }
        for (const warning of result.adapterResult.warnings) io.stderr(`Warning: ${warning}\n`);
        if (result.record.error) {
          io.stderr(`Error: ${result.record.error}\n`);
        }
        if (result.adapterResult.deniedActions.length > 0) {
          io.stderr('Some actions were denied. Review partial work. Do not retry forbidden Git operations.\n');
        }
        if (result.adapterResult.response) {
          io.stdout(`\n${result.adapterResult.response}\n`);
        }
      }

      return result.status === 'success' ? 0 : 1;
    }

    if (command === 'status') {
      const runId = parsed.positionals[0];
      if (runId) {
        const record = await runStore.getRun(runId);
        if (!record) {
          io.stderr(`Run '${runId}' not found.\n`);
          return 1;
        }
        if (asJson) {
          io.stdout(`${JSON.stringify(publicRecord(record), null, 2)}\n`);
        } else {
          io.stdout(`Run:          ${record.runId}\n`);
          io.stdout(`Provider:     ${record.provider}\n`);
          io.stdout(`Status:       ${record.status}\n`);
          io.stdout(`Model:        ${record.model ?? '(default)'}\n`);
          io.stdout(`Mode:         ${record.mode ?? '(default)'}\n`);
          io.stdout(`Conversation: ${record.conversationId ?? '(none)'}\n`);
          io.stdout(`Workspace:    ${record.cwd}\n`);
          io.stdout(`Started:      ${record.startedAt}\n`);
          if (record.finishedAt) {
            io.stdout(`Finished:     ${record.finishedAt}\n`);
          }
          io.stdout(`Log:          ${record.logPath}\n`);
          if (record.provider === 'codex') io.stderr(`Warning: ${CODEX_LOG_WARNING}\n`);
        }
        return 0;
      }

      const limitRaw = getLastFlag(parsed, '--limit');
      const limit = limitRaw ? Number(limitRaw) : 10;
      const runs = await runStore.listRuns(
        Number.isFinite(limit) && limit > 0 ? limit : 10,
      );
      if (asJson) {
        io.stdout(`${JSON.stringify({ count: runs.length, runs: runs.map(publicRecord) }, null, 2)}\n`);
      } else if (runs.length === 0) {
        io.stdout('No harness runs recorded yet.\n');
      } else {
        for (const r of runs) {
          io.stdout(
            `${r.runId}\t${r.provider}\t${r.status}\t${r.startedAt}\t${r.cwd}\n`,
          );
        }
        if (runs.some(r => r.provider === 'codex')) io.stderr(`Warning: ${CODEX_LOG_WARNING}\n`);
      }
      return 0;
    }

    if (command === 'audit') {
      const cwd = resolve(getLastFlag(parsed, '--cwd') ?? process.cwd());
      const recentRaw = getLastFlag(parsed, '--recent');
      const recent = recentRaw !== undefined ? Number(recentRaw) : 5;
      const commitMessage = getLastFlag(parsed, '--message');
      const commitCommand = getLastFlag(parsed, '--command');

      const repoAudit = await auditRepoForDroidCommit(
        cwd,
        Number.isFinite(recent) && recent >= 0 ? recent : 5,
      );
      const commitMessageAudit =
        commitMessage !== undefined
          ? (() => {
              const findings = findForbiddenAttribution(commitMessage);
              return { clean: findings.length === 0, findings };
            })()
          : undefined;
      const commitCommandAudit =
        commitCommand !== undefined
          ? validateDroidCommitCommand(commitCommand)
          : undefined;

      const allChecksPassed =
        repoAudit.recentCommitFindings.length === 0 &&
        (commitMessageAudit?.clean ?? true) &&
        (commitCommandAudit?.allowed ?? true);

      const payload = {
        cwd,
        allChecksPassed,
        repoAudit,
        ...(commitMessageAudit ? { commitMessageAudit } : {}),
        ...(commitCommandAudit ? { commitCommandAudit } : {}),
      };

      if (asJson) {
        io.stdout(`${JSON.stringify(payload, null, 2)}\n`);
      } else {
        io.stdout(`${repoAudit.summary}\n`);
        if (repoAudit.changedFiles.length > 0) {
          io.stdout(`Changed files (${repoAudit.changedFiles.length}):\n`);
          for (const f of repoAudit.changedFiles) {
            io.stdout(`  - ${f}\n`);
          }
        }
        if (commitMessageAudit) {
          io.stdout(
            `Commit message attribution check: ${commitMessageAudit.clean ? 'PASS' : 'FAIL'}\n`,
          );
          for (const f of commitMessageAudit.findings) {
            io.stderr(`  - ${f.reason}\n`);
          }
        }
        if (commitCommandAudit) {
          io.stdout(
            `Commit command validation: ${commitCommandAudit.allowed ? 'PASS' : 'FAIL'}\n`,
          );
          for (const v of commitCommandAudit.violations) {
            io.stderr(`  - [${v.code}] ${v.message}\n`);
          }
        }
      }

      return allChecksPassed ? 0 : 1;
    }

    io.stderr(`Unknown command '${command}'. Run \`fbe --help\` for usage.\n`);
    return 2;
  } catch (err) {
    if (err instanceof UnavailableProvider) {
      io.stderr(`${err.message}\n`);
      return 1;
    }
    io.stderr(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  }
}

function isDirectEntry(metaUrl: string): boolean {
  const argv1 = process.argv[1];
  if (!argv1) return false;
  try {
    return realpathSync(fileURLToPath(metaUrl)) === realpathSync(argv1);
  } catch {
    return resolve(fileURLToPath(metaUrl)) === resolve(argv1);
  }
}

if (isDirectEntry(import.meta.url)) {
  const controller = new AbortController();
  process.once('SIGINT', () => controller.abort());
  process.once('SIGTERM', () => controller.abort());
  runCli(process.argv.slice(2), DEFAULT_IO, { signal: controller.signal })
    .then((code) => {
      process.exit(code);
    })
    .catch((err: unknown) => {
      process.stderr.write(
        `Fatal error: ${err instanceof Error ? err.message : String(err)}\n`,
      );
      process.exit(1);
    });
}
