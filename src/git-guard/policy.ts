export const BLOCKED_GIT_SUBCOMMANDS = [
  'commit',
  'push',
  'branch',
  'checkout',
  'switch',
  'reset',
  'revert',
  'symbolic-ref',
  'fetch',
  'pull',
  'reflog',
  'stash',
  'worktree',
  'remote',
  'tag',
  'am',
  'merge',
  'rebase',
  'cherry-pick',
  'notes',
  'commit-tree',
  'filter-branch',
  'filter-repo',
  'replace',
  'send-email',
  'update-ref',
  'fast-import',
] as const;

export const BLOCKED_GIT_SUBCOMMAND_SET: ReadonlySet<string> = new Set(
  BLOCKED_GIT_SUBCOMMANDS,
);

export const GIT_GLOBAL_FLAGS_WITH_VALUE = [
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--super-prefix',
  '--config-env',
  '--exec-path',
  '--attr-source',
  '--list-cmds',
] as const;

export const GIT_GLOBAL_FLAGS_WITH_VALUE_SET: ReadonlySet<string> = new Set(
  GIT_GLOBAL_FLAGS_WITH_VALUE,
);

// The standalone PATH shim embeds this function. Keep it free of module references.
export function isAllowedGitCommand(
  subcommand: string,
  args: readonly string[],
  blocked: ReadonlySet<string>,
): boolean {
  const first = args[0];
  switch (subcommand) {
    case 'branch':
    case 'tag': {
      // A bare operand creates a ref unless a listing mode has been selected.
      let listing = false;
      for (const arg of args) {
        if (arg === '--list' || arg === '-l' || /^--(?:no-)?(?:contains|merged)(?:=|$)/.test(arg)
          || /^--points-at(?:=|$)/.test(arg)) {
          listing = true;
        } else if (/^--(?:format|sort|color|column|abbrev)=/.test(arg)
          || /^(?:--(?:no-)?(?:color|column|abbrev)|--ignore-case|--omit-empty)$/.test(arg)) {
          continue;
        } else if (subcommand === 'branch' && /^(?:-[arv]+|--(?:all|remotes|verbose|show-current))$/.test(arg)) {
          continue;
        } else if (arg.startsWith('-') || !listing) {
          return false;
        }
      }
      return true;
    }
    case 'symbolic-ref':
      return args.filter(arg => !arg.startsWith('-')).length === 1
        && args.every(arg => !arg.startsWith('-') || /^(?:-q|--quiet|--short|--no-recurse|--recurse)$/.test(arg));
    case 'config': {
      const query = args.filter(arg => !/^--(?:global|local|system|worktree|show-origin|show-scope|includes|null)$/.test(arg));
      const op = query[0] ?? '';
      if (query.some(arg => /^--(?:add|replace-all|unset|unset-all|rename-section|remove-section|edit)$/.test(arg))) return false;
      return /^(?:get|list|-l|--list|--get(?:-all|-regexp|-urlmatch)?)$/.test(op)
        || (query.length === 1 && /^[a-z][a-z0-9-]*\..+/i.test(op));
    }
    case 'reflog':
      return !args.length || ['show', 'list', 'exists'].includes(first!);
    case 'stash':
      return first === 'list' || first === 'show';
    case 'worktree':
      return first === 'list';
    case 'remote':
      return !args.length || first === 'show' || first === 'get-url'
        || (args.length === 1 && (first === '-v' || first === '--verbose'));
    case 'notes':
      return !args.length || first === 'list' || first === 'show' || first === 'get-ref';
    case 'replace':
      return !args.length || first === '--list' || first === '-l';
  }

  // Unknown verbs may be configured aliases or external Git commands.
  return !blocked.has(subcommand) && [
    'add', 'annotate', 'apply', 'archive', 'blame', 'cat-file', 'check-attr',
    'check-ignore', 'check-mailmap', 'check-ref-format', 'cherry', 'clean',
    'count-objects', 'describe', 'diff', 'diff-files', 'diff-index', 'diff-tree',
    'difftool', 'for-each-ref', 'format-patch', 'fsck', 'grep', 'hash-object',
    'help', 'interpret-trailers', 'log', 'ls-files', 'ls-remote', 'ls-tree',
    'merge-base', 'merge-tree', 'mv', 'name-rev', 'patch-id', 'range-diff',
    'restore', 'rev-list', 'rev-parse', 'rm', 'shortlog', 'show', 'show-branch',
    'show-ref', 'status', 'var', 'verify-commit', 'verify-tag', 'version', 'whatchanged',
  ].includes(subcommand);
}

export const ALLOWED_DROID_TRAILER =
  'Co-authored-by: factory-droid[bot] <138933559+factory-droid[bot]@users.noreply.github.com>';

export interface ParsedGitInvocation {
  subcommand: string | null;
  subcommandIndex: number;
  globalFlags: string[];
  configOverrides: Array<{ key: string; value: string }>;
  isBlocked: boolean;
  blockedTarget?: string;
  reason?: string;
}

export interface AttributionFinding {
  kind: 'trailer' | 'phrase' | 'email';
  match: string;
  line: string;
  lineNumber: number;
  reason: string;
}

export interface CommitViolation {
  code:
    | 'forbidden_attribution'
    | 'identity_override'
    | 'signing_bypass'
    | 'hook_bypass';
  message: string;
  detail?: string;
}

export interface CommitValidationResult {
  isGitCommit: boolean;
  allowed: boolean;
  violations: CommitViolation[];
}

function parseConfigEntry(raw: string): { key: string; value: string } {
  const eqIdx = raw.indexOf('=');
  if (eqIdx === -1) {
    return { key: raw.trim().toLowerCase(), value: 'true' };
  }
  return {
    key: raw.slice(0, eqIdx).trim().toLowerCase(),
    value: raw.slice(eqIdx + 1),
  };
}

function aliasValueInvokesBlockedCommand(
  aliasValue: string,
  blockedSet: ReadonlySet<string>,
): string | null {
  const trimmed = aliasValue.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('!')) {
    const shellBody = trimmed.slice(1);
    for (const cmd of blockedSet) {
      const escaped = cmd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`\\bgit\\b[^\\n;|&]*\\b${escaped}\\b`, 'i');
      if (re.test(shellBody)) {
        return cmd;
      }
    }
    return null;
  }

  const firstWord = trimmed.split(/\s+/)[0]?.toLowerCase();
  if (firstWord && blockedSet.has(firstWord)) {
    return firstWord;
  }
  return null;
}

export function parseGitSubcommand(
  argv: readonly string[],
  blockedSubcommands: ReadonlySet<string> = BLOCKED_GIT_SUBCOMMAND_SET,
): ParsedGitInvocation {
  const globalFlags: string[] = [];
  const configOverrides: Array<{ key: string; value: string }> = [];

  let i = 0;
  while (i < argv.length) {
    const arg = argv[i]!;

    if (arg === '--') {
      return {
        subcommand: null,
        subcommandIndex: -1,
        globalFlags,
        configOverrides,
        isBlocked: false,
      };
    }

    if (!arg.startsWith('-') || arg === '-') {
      const subcommand = arg.toLowerCase();

      // Guard against inline alias bypasses such as `git -c alias.ci=commit ci`.
      for (const entry of configOverrides) {
        if (entry.key === `alias.${subcommand}`) {
          const target = aliasValueInvokesBlockedCommand(
            entry.value,
            blockedSubcommands,
          );
          if (target) {
            return {
              subcommand,
              subcommandIndex: i,
              globalFlags,
              configOverrides,
              isBlocked: true,
              blockedTarget: target,
              reason: `Blocked git alias '${subcommand}' targeting '${target}': third-party harnesses run edit-only; leave changes in the working tree for Droid to review and commit.`,
            };
          }
        }
      }

      if (!isAllowedGitCommand(subcommand, argv.slice(i + 1), blockedSubcommands)) {
        return {
          subcommand,
          subcommandIndex: i,
          globalFlags,
          configOverrides,
          isBlocked: true,
          blockedTarget: subcommand,
          reason: `Blocked git ${subcommand}: third-party harnesses run edit-only; leave changes in the working tree for Droid to review and commit.`,
        };
      }

      return {
        subcommand,
        subcommandIndex: i,
        globalFlags,
        configOverrides,
        isBlocked: false,
      };
    }

    // Handle attached short forms: -C/path or -ckey=value
    if (arg.startsWith('-C') && arg.length > 2) {
      globalFlags.push(arg);
      i += 1;
      continue;
    }
    if (arg.startsWith('-c') && arg.length > 2) {
      globalFlags.push(arg);
      configOverrides.push(parseConfigEntry(arg.slice(2)));
      i += 1;
      continue;
    }

    // Handle --flag=value form
    const eqIndex = arg.indexOf('=');
    if (eqIndex !== -1) {
      const flagName = arg.slice(0, eqIndex);
      const flagValue = arg.slice(eqIndex + 1);
      globalFlags.push(arg);
      if (flagName === '--config-env') {
        configOverrides.push(parseConfigEntry(flagValue));
      }
      i += 1;
      continue;
    }

    // Handle separate-argument global flags (-C <dir>, -c <k=v>, --git-dir <dir>, etc.)
    if (GIT_GLOBAL_FLAGS_WITH_VALUE_SET.has(arg)) {
      globalFlags.push(arg);
      const nextValue = argv[i + 1];
      if (nextValue !== undefined) {
        globalFlags.push(nextValue);
        if (arg === '-c' || arg === '--config-env') {
          configOverrides.push(parseConfigEntry(nextValue));
        }
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }

    // Single-token global flag (e.g. -p, -P, --no-pager, --bare, --version)
    globalFlags.push(arg);
    i += 1;
  }

  return {
    subcommand: null,
    subcommandIndex: -1,
    globalFlags,
    configOverrides,
    isBlocked: false,
  };
}

const TRAILER_LINE_RE =
  /^\s*(?:co-authored-by|signed-off-by|authored-by|committed-by|helped-by|reviewed-by)\s*:\s*(.+)$/i;

const THIRD_PARTY_HARNESS_TOKEN =
  '(?:claude(?:\\s+code)?|anthropic|grok|xai|x\\.ai|antigravity|google\\s+antigravity|gemini(?:\\s+cli)?|codex|openai|cursor|windsurf|codeium|aider|(?:github\\s+)?copilot|cline|roo[\\s-]?code|devin|amazon\\s+q|qodo|(?:sourcegraph\\s+)?cody|\\bagy\\b)';

const HARNESS_NAME_RE = new RegExp(`\\b${THIRD_PARTY_HARNESS_TOKEN}\\b`, 'i');

const FORBIDDEN_EMAIL_RE =
  /\b(?:noreply@(?:anthropic\.com|x\.ai|google\.com|openai\.com|cursor\.sh|codeium\.com)|(?:claude|anthropic)@anthropic\.com|grok@x\.ai|antigravity@google\.com|codex@openai\.com|aider@aider\.chat|cursoragent@cursor\.com)\b/i;

export function findForbiddenAttribution(text: string): AttributionFinding[] {
  if (!text) return [];
  const findings: AttributionFinding[] = [];
  const lines = text.split(/\r?\n/);

  lines.forEach((line, index) => {
    const lineNumber = index + 1;
    if (line === ALLOWED_DROID_TRAILER) {
      return;
    }

    const emailMatch = FORBIDDEN_EMAIL_RE.exec(line);
    const reference = emailMatch ?? HARNESS_NAME_RE.exec(line);
    if (reference) {
      findings.push({
        kind: TRAILER_LINE_RE.test(line) ? 'trailer' : emailMatch ? 'email' : 'phrase',
        match: reference[0],
        line: line.trim(),
        lineNumber,
        reason: `Forbidden third-party harness reference '${reference[0]}'`,
      });
    }
  });

  return findings;
}

const IDENTITY_ENV_VARS = new Set([
  'GIT_AUTHOR_NAME',
  'GIT_AUTHOR_EMAIL',
  'GIT_AUTHOR_DATE',
  'GIT_COMMITTER_NAME',
  'GIT_COMMITTER_EMAIL',
  'GIT_COMMITTER_DATE',
]);

const IDENTITY_CONFIG_KEYS = new Set([
  'user.name',
  'user.email',
  'user.signingkey',
  'author.name',
  'author.email',
  'committer.name',
  'committer.email',
]);

// Optional -S/--gpg-sign and -u/--untracked-files values must be attached.
// Consuming a separate token for them can swallow the following -m.
const COMMIT_FLAGS_WITH_VALUE = new Set([
  '-F',
  '--file',
  '-C',
  '--reuse-message',
  '-c',
  '--reedit-message',
  '--fixup',
  '--squash',
  '--date',
  '--template',
  '-t',
  '--cleanup',
  '--pathspec-from-file',
]);

/**
 * Strip heredoc body lines so shell command tokenization does not mistake
 * prose inside a commit message heredoc for shell commands or git flags.
 */
function stripHeredocBodies(command: string, bodies: string[]): string {
  const lines = command.split(/\r?\n/);
  const kept: string[] = [];
  let activeTerminator: string | null = null;
  let stripLeadingTabs = false;

  for (const line of lines) {
    if (activeTerminator !== null) {
      const candidate = stripLeadingTabs ? line.replace(/^\t+/, '') : line;
      if (candidate === activeTerminator) {
        activeTerminator = null;
        stripLeadingTabs = false;
      } else {
        bodies.push(line);
      }
      continue;
    }

    kept.push(line);
    // Match <<EOF, <<'EOF', <<"EOF", <<-EOF (ignore <<< here-strings)
    const heredocMatch = /<<(-?)\s*(?:'([^']+)'|"([^"]+)"|\\?([A-Za-z0-9_.-]+))/.exec(
      line.replace(/<<</g, ''),
    );
    if (heredocMatch) {
      stripLeadingTabs = heredocMatch[1] === '-';
      activeTerminator =
        heredocMatch[2] ?? heredocMatch[3] ?? heredocMatch[4] ?? null;
    }
  }

  return kept.join('\n');
}

function splitShellSegments(script: string): string[][] {
  const segments: string[][] = [];
  let currentTokens: string[] = [];
  let currentToken = '';
  let inSingle = false;
  let inDouble = false;
  let escaped = false;

  const pushToken = () => {
    if (currentToken.length > 0) {
      currentTokens.push(currentToken);
      currentToken = '';
    }
  };

  const pushSegment = () => {
    pushToken();
    if (currentTokens.length > 0) {
      segments.push(currentTokens);
      currentTokens = [];
    }
  };

  for (let i = 0; i < script.length; i += 1) {
    const ch = script[i]!;
    const next = script[i + 1];

    if (escaped) {
      currentToken += ch;
      escaped = false;
      continue;
    }

    if (inSingle) {
      if (ch === "'") {
        inSingle = false;
      } else {
        currentToken += ch;
      }
      continue;
    }

    if (inDouble) {
      if (ch === '\\' && next !== undefined && /["\\$`\n]/.test(next)) {
        escaped = true;
      } else if (ch === '"') {
        inDouble = false;
      } else {
        currentToken += ch;
      }
      continue;
    }

    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }

    if (ch === '\n' || ch === ';') {
      pushSegment();
      continue;
    }
    if ((ch === '&' && next === '&') || (ch === '|' && next === '|')) {
      pushSegment();
      i += 1;
      continue;
    }
    if (ch === '|') {
      pushSegment();
      continue;
    }
    if (/\s/.test(ch)) {
      pushToken();
      continue;
    }

    currentToken += ch;
  }

  pushSegment();
  return segments;
}

function isEnvAssignment(token: string): string | null {
  const match = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(token);
  return match ? match[1]! : null;
}

function isGitBinaryToken(token: string): boolean {
  return token === 'git' || token.endsWith('/git');
}

function isFalseBooleanValue(val: string): boolean {
  const lower = val.trim().toLowerCase();
  return lower === 'false' || lower === '0' || lower === 'no' || lower === 'off';
}

export function validateDroidCommitCommand(command: string): CommitValidationResult {
  const messageParts: string[] = [];
  const stripped = stripHeredocBodies(command, messageParts);
  const segments = splitShellSegments(stripped);

  let isGitCommit = false;
  const violations: CommitViolation[] = [];
  const exportedIdentityVars = new Set<string>();

  for (const rawTokens of segments) {
    if (rawTokens.length === 0) continue;

    // Track `export GIT_AUTHOR_NAME=...` in earlier segments of the same command
    if (rawTokens[0] === 'export') {
      for (const tok of rawTokens.slice(1)) {
        const varName = isEnvAssignment(tok);
        if (varName && IDENTITY_ENV_VARS.has(varName)) {
          exportedIdentityVars.add(varName);
        }
      }
      continue;
    }

    let idx = 0;
    const inlineEnvVars: string[] = [];
    while (idx < rawTokens.length) {
      const tok = rawTokens[idx]!;
      const varName = isEnvAssignment(tok);
      if (varName) {
        inlineEnvVars.push(varName);
        idx += 1;
        continue;
      }
      if (tok === 'env') {
        idx += 1;
        while (idx < rawTokens.length) {
          const envTok = rawTokens[idx]!;
          if (envTok.startsWith('-')) {
            idx += 1;
            continue;
          }
          const envVar = isEnvAssignment(envTok);
          if (envVar) {
            inlineEnvVars.push(envVar);
            idx += 1;
            continue;
          }
          break;
        }
        continue;
      }
      if (tok === 'command') {
        idx += 1;
        continue;
      }
      break;
    }

    const cmdToken = rawTokens[idx];
    if (!cmdToken || !isGitBinaryToken(cmdToken)) {
      continue;
    }

    const gitArgs = rawTokens.slice(idx + 1);
    const parsed = parseGitSubcommand(gitArgs);
    if (parsed.subcommand !== 'commit') {
      continue;
    }

    isGitCommit = true;

    for (const varName of [...exportedIdentityVars, ...inlineEnvVars]) {
      if (IDENTITY_ENV_VARS.has(varName)) {
        violations.push({
          code: 'identity_override',
          message: `Git identity environment override '${varName}' is forbidden. Use the configured user git identity.`,
          detail: varName,
        });
      }
    }

    for (const cfg of parsed.configOverrides) {
      if (IDENTITY_CONFIG_KEYS.has(cfg.key)) {
        violations.push({
          code: 'identity_override',
          message: `Git config identity override '-c ${cfg.key}=...' is forbidden. Use the configured user git identity.`,
          detail: `${cfg.key}=${cfg.value}`,
        });
      }
      if (cfg.key === 'commit.gpgsign' && isFalseBooleanValue(cfg.value)) {
        violations.push({
          code: 'signing_bypass',
          message: `Disabling commit signing via '-c ${cfg.key}=${cfg.value}' is forbidden.`,
          detail: `${cfg.key}=${cfg.value}`,
        });
      }
    }

    const commitArgs = gitArgs.slice(parsed.subcommandIndex + 1);
    for (let j = 0; j < commitArgs.length; j += 1) {
      const arg = commitArgs[j]!;
      if (arg === '--') break;

      if (arg === '-m' || arg === '--message' || arg === '--trailer' || arg === '<<<') {
        messageParts.push(commitArgs[++j] ?? '');
        continue;
      }
      if (arg.startsWith('<<<')) {
        messageParts.push(arg.slice(3));
        continue;
      }
      if (arg.startsWith('--message=') || arg.startsWith('--trailer=')) {
        messageParts.push(arg.slice(arg.indexOf('=') + 1));
        continue;
      }
      if (arg === '--file=-' || arg === '-F-' ||
        ((arg === '-F' || arg === '--file') && commitArgs[j + 1] === '-')) {
        // A pipe can supply the message without any literal -m argument.
        const pipe = stripped.lastIndexOf('|');
        if (pipe >= 0) messageParts.push(stripped.slice(0, pipe));
      }

      if (arg === '--no-gpg-sign') {
        violations.push({
          code: 'signing_bypass',
          message: `Bypassing commit signing with '--no-gpg-sign' is forbidden.`,
          detail: arg,
        });
        continue;
      }

      if (arg === '--no-verify') {
        violations.push({
          code: 'hook_bypass',
          message: `Bypassing git hooks with '--no-verify' is forbidden.`,
          detail: arg,
        });
        continue;
      }

      if (arg === '--author' || arg.startsWith('--author=')) {
        violations.push({
          code: 'identity_override',
          message: `Overriding commit author with '${arg}' is forbidden. Use the configured user git identity.`,
          detail: arg,
        });
        if (arg === '--author') j += 1;
        continue;
      }

      if (arg === '-n') {
        violations.push({
          code: 'hook_bypass',
          message: `Bypassing git hooks with '-n' (--no-verify) is forbidden.`,
          detail: arg,
        });
        continue;
      }

      // Combined short flags like -an or -nm (stop before m/F/C/c/t/u/S since those take attached values)
      if (arg.startsWith('-') && !arg.startsWith('--') && arg.length > 2) {
        const chars = arg.slice(1);
        for (let k = 0; k < chars.length; k += 1) {
          const c = chars[k]!;
          if (c === 'n') {
            violations.push({
              code: 'hook_bypass',
              message: `Bypassing git hooks with '${arg}' (-n / --no-verify) is forbidden.`,
              detail: arg,
            });
            break;
          }
          if (c === 'm') {
            messageParts.push(chars.slice(k + 1) || commitArgs[++j] || '');
            break;
          }
          if ('FCctuS'.includes(c)) {
            break;
          }
        }
        continue;
      }

      if (COMMIT_FLAGS_WITH_VALUE.has(arg)) {
        j += 1;
      }
    }
  }

  if (!isGitCommit) {
    return { isGitCommit: false, allowed: true, violations: [] };
  }

  const attributionFindings = findForbiddenAttribution(messageParts.join('\n'));
  for (const finding of attributionFindings) {
    violations.push({
      code: 'forbidden_attribution',
      message: `${finding.reason} (line ${finding.lineNumber}). Omit third-party harness names from commits.`,
      detail: finding.line,
    });
  }

  return {
    isGitCommit: true,
    allowed: violations.length === 0,
    violations,
  };
}
