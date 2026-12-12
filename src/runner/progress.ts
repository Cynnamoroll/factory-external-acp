import type { HarnessEvent, HarnessToolCall } from '../adapters/types.js';
import type { GitPostRunAudit } from '../git-guard/audit.js';

export function gitChange(audit: Pick<GitPostRunAudit, 'headChanged' | 'branchBefore' | 'branchAfter'>): string {
  if (audit.branchBefore !== audit.branchAfter) {
    return audit.headChanged ? 'HEAD and branch changed' : 'branch changed (HEAD unchanged)';
  }
  return audit.headChanged ? 'HEAD changed' : 'HEAD unchanged';
}

export function activity(name: string, parameters?: Record<string, unknown>): string {
  const command = parameters?.command ?? parameters?.CommandLine;
  if (typeof command === 'string') {
    const match = /^(?:(?:npm|pnpm|yarn|bun)(?: run)? (?:test|build|lint|typecheck)|node --test|pytest|go test|cargo (?:test|check|build))(?=\s|$)/.exec(command.trim());
    if (match) return match[0];
  }
  if (/^(?:read|view|list|search|find|grep|inspect)\b/i.test(name.replaceAll('_', ' '))) return 'Inspect files';
  if (/^(?:edit|write|replace|patch|create|delete|move|update)\b/i.test(name.replaceAll('_', ' '))) return 'Edit files';
  if (/^(?:execute|bash|command|run|shell|terminal)\b/i.test(name.replaceAll('_', ' '))) return 'Run command';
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
