import { classifyToolKind, safeCheckLabel } from '../acp/diagnostics.js';
import type { HarnessEvent, HarnessToolCall } from '../adapters/types.js';
import type { GitPostRunAudit } from '../git-guard/audit.js';

export function gitChange(
  audit: Pick<GitPostRunAudit, 'headChanged' | 'branchBefore' | 'branchAfter' | 'refsChanged'>,
): string {
  if (audit.branchBefore !== audit.branchAfter) {
    return audit.headChanged ? 'HEAD and branch changed' : 'branch changed (HEAD unchanged)';
  }
  if (audit.headChanged) return 'HEAD changed';
  if (audit.refsChanged) return 'refs changed (HEAD unchanged)';
  return 'HEAD unchanged';
}

export function redactSecrets(text: string): string {
  return text
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED]')
    .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|xai-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{16,}|AIza[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16})\b/g, '[REDACTED]')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]')
    .replace(/([a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)[^@\s/]+@/gi, '$1[REDACTED]@')
    .replace(/((?:^|[\W_])(?:api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|secret[_-]?key|secret|password)['"]?\s*[=:]\s*)['"]?[^\s'",}]+['"]?/gi, '$1[REDACTED]');
}

export function activity(name: string, parameters?: Record<string, unknown>): string {
  const command = parameters?.command ?? parameters?.CommandLine;
  if (typeof command === 'string') {
    const label = safeCheckLabel(command);
    if (label) return label;
  }
  const kind = classifyToolKind(name);
  if (kind === 'read') return 'Inspect files';
  if (kind === 'edit') return 'Edit files';
  if (kind === 'execute') return 'Run command';
  return 'Tool action';
}

export function summarizeTool(call: HarnessToolCall): HarnessToolCall {
  return {
    name: activity(call.name, call.parameters),
    stepIndex: call.stepIndex,
    status: call.status,
    durationSeconds: call.durationSeconds,
  };
}

export function summarizeEvent(event: HarnessEvent): HarnessEvent | undefined {
  const base = { timestamp: event.timestamp, provider: event.provider };
  switch (event.type) {
    case 'init':
    case 'checkpoint':
      return { ...base, type: event.type };
    case 'tool_start':
    case 'tool_end':
      return {
        ...base,
        type: event.type,
        toolName: activity(event.toolName, event.parameters),
        stepIndex: event.stepIndex,
        ...(event.type === 'tool_end' && event.error ? { error: { message: 'Action failed' } } : {}),
      };
    case 'status':
      if (event.stepType === 'permission' && ['waiting', 'denied', 'allowed'].includes(event.state ?? '')) {
        return { ...base, type: 'status', stepType: 'permission', state: event.state };
      }
      return;
    case 'result':
      return { ...base, type: 'result', status: event.status, response: '' };
    case 'stderr':
    case 'text_delta':
      return;
  }
}

export function summarizeAudit(audit: GitPostRunAudit): GitPostRunAudit {
  const findings = (items: GitPostRunAudit['attributionFindings']) =>
    items.map(({ kind, lineNumber }) => ({
      kind, lineNumber, line: '', match: '', reason: 'Forbidden third-party attribution',
    }));
  return {
    ...audit,
    blockedGitCommands: audit.blockedGitCommands.map((attempt) => ({
      ...attempt, argv: [], cwd: '', reason: 'Blocked by the edit-only Git guard',
      subcommand: attempt.blockedTarget ?? attempt.subcommand,
    })),
    attributionFindings: findings(audit.attributionFindings),
    unauthorizedCommits: audit.unauthorizedCommits.map((commit) => ({
      hash: commit.hash, authorEmail: '', authorName: '', message: '',
      attributionFindings: findings(commit.attributionFindings),
    })),
  };
}
