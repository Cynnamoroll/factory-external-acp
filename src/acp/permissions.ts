import { randomUUID } from 'node:crypto';
import { lstatSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type {
  RequestPermissionRequest, RequestPermissionResponse, ToolCallUpdate,
} from '@agentclientprotocol/sdk/unstable';
import type { HarnessPermissionRequest, HarnessRunOptions } from '../adapters/types.js';

const sensitive = /(?:\b(?:git|gh|sudo|token|password|secret|authorization|credentials?)\b|\.env\b|\.ssh\b|\.git\b|api[_-]?key|private[_-]?key|[\p{Cc}\p{Cf}])/iu;

// Retry hints can only contain complete fixed commands, never a path, literal
// argument, tool title or an abbreviated version of a different command.
export function isSafeDeniedLabel(value: unknown): value is string {
  return typeof value === 'string' &&
    /^(?:pwd|(?:npm|pnpm|yarn) (?:run )?(?:test|lint|typecheck|build)|node --test)$/.test(value);
}

function safePath(cwd: string, path: string): boolean {
  if (!path || sensitive.test(path)) return false;
  const rel = relative(cwd, resolve(cwd, path));
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return false;
  let current = cwd;
  try {
    for (const part of rel.split(sep)) {
      current = join(current, part);
      if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) return false;
    }
    return true;
  } catch {
    return false;
  }
}

// Only expose single, recognizable commands. A substring denylist cannot
// distinguish shell programs, substitutions or aliases from literal arguments.
function safeCommand(cwd: string, command: string): boolean {
  if (sensitive.test(command) || command.length > 512 || command.includes('..')) return false;
  const write = /^(?:echo|printf) [\w .%'"\\-]+(?: *> *>? *([\w./-]+))?$/.exec(command);
  if (write) return !write[1] || safePath(cwd, write[1]);
  const touch = /^touch ([\w./-]+)$/.exec(command);
  if (touch) return safePath(cwd, touch[1]!);
  return isSafeDeniedLabel(command) || /^node --test [\w.-]+(?:\/[\w.-]+)*$/.test(command);
}

export function isEligiblePermission(request: HarnessPermissionRequest): boolean {
  const { command, paths, cwd, kind } = request;
  if (!isAbsolute(cwd) || !Array.isArray(paths) || paths.length > 16 ||
      ![request.conversationId, request.toolCallId, request.title].every(
        (value) => typeof value === 'string' && value.trim() && value.length <= 512 && !sensitive.test(value),
      ) || !paths.every((path) => typeof path === 'string' && safePath(cwd, path))) return false;
  if (kind === 'execute') return typeof command === 'string' && safeCommand(cwd, command);
  return (kind === 'edit' || kind === 'read') && paths.length > 0 && command === undefined;
}

function describeAction(sessionId: string, cwd: string, call: ToolCallUpdate): HarnessPermissionRequest | undefined {
  const raw = call.rawInput as Record<string, unknown> | undefined;
  const commands = [raw?.CommandLine, raw?.command, raw?.command_line].filter((x) => x !== undefined);
  if (commands.length > 1 || (commands.length && typeof commands[0] !== 'string')) return;
  for (const dir of [raw?.Cwd, raw?.cwd]) {
    if (dir !== undefined && (typeof dir !== 'string' || resolve(cwd, dir) !== cwd)) return;
  }
  const paths = (call.locations ?? []).map(({ path }) => path);
  for (const path of [raw?.TargetFile, raw?.AbsolutePath, raw?.path, raw?.file_path]) {
    if (path !== undefined && typeof path !== 'string') return;
    if (path) paths.push(path);
  }
  return {
    conversationId: sessionId, cwd, kind: call.kind ?? '', toolCallId: call.toolCallId,
    title: call.title ?? '', command: commands[0] as string | undefined, paths: [...new Set(paths)],
  };
}

function onlyFields(value: unknown, fields: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => fields.includes(key));
}

function grokExecute(params: RequestPermissionRequest, cwd: string): HarnessPermissionRequest | undefined {
  const { toolCall: call, options, _meta: meta } = params;
  if (call.kind !== 'execute') return;
  const { rawInput: raw, toolCallId: id, _meta: toolMeta } = call;
  if (typeof id !== 'string' || !id.trim() || id.length > 512 ||
      id.split(/[\r\n]/).some(part => sensitive.test(part)) || sensitive.test(id.replace(/[\r\n]/g, ''))) return;
  if (new Set(options.map(o => o.kind)).size !== options.length ||
      options.some(o => o._meta != null) ||
      !options.some(o => o.kind === 'allow_once' && o.optionId === 'allow-once') ||
      !options.some(o => o.kind === 'reject_once' && o.optionId === 'reject-once')) return;
  if (call.locations?.length || call.content?.length || call.rawOutput != null ||
      !onlyFields(raw, ['command', 'variant', 'description', 'is_background']) ||
      typeof raw.command !== 'string') return;

  // The Bash variant carries a second, canonical command and a highlighted
  // selection. Neither can describe less (or more) than the requested action.
  if (raw.variant !== 'Bash' || typeof raw.description !== 'string' || raw.is_background !== false ||
      !onlyFields(meta, ['prefix', 'highlighted_words', 'suffix', 'approvalId']) ||
      typeof meta.approvalId !== 'string' || !meta.approvalId.trim() || meta.approvalId.length > 512 ||
      /[\p{Cc}\p{Cf}]/u.test(meta.approvalId) ||
      !Array.isArray(meta.prefix) || meta.prefix.length || !Array.isArray(meta.suffix) || meta.suffix.length ||
      !Array.isArray(meta.highlighted_words) || !meta.highlighted_words.every(x => typeof x === 'string' && /^\S+$/.test(x)) ||
      meta.highlighted_words.join(' ') !== raw.command) return;
  if (!onlyFields(toolMeta, ['x.ai/tool', 'x.ai/requestingSessionId']) ||
      toolMeta['x.ai/requestingSessionId'] !== params.sessionId) return;
  const tool = toolMeta['x.ai/tool'];
  if (!onlyFields(tool, ['version', 'name', 'kind', 'namespace', 'label', 'read_only', 'input']) ||
      tool.version !== 1 || tool.kind !== 'execute' || tool.namespace !== 'grok_build' || tool.read_only !== false ||
      tool.label !== 'Run Command' ||
      typeof tool.name !== 'string' || !['run_terminal_command', 'run_terminal_cmd', 'bash'].includes(tool.name) ||
      !onlyFields(tool.input, ['command', 'description']) || tool.input.command !== raw.command ||
      tool.input.description !== raw.description) return;

  // Grok's opaque wire ID may contain line breaks. Never expose or normalize it:
  // replay checks use the original string, and only this pending decision sees the UUID.
  return { conversationId: params.sessionId, cwd, kind: 'execute', toolCallId: randomUUID(),
    title: call.title ?? '', command: raw.command, paths: [] };
}

// The upstream turn can time out too. Identify just the permission timer
// by the exact abort reason propagated through AbortSignal.any.
const permissionTimers = new WeakMap<AbortSignal, AbortSignal>();

export function isPermissionExpiry(signal: AbortSignal): boolean {
  const timer = permissionTimers.get(signal);
  return timer?.aborted === true && timer.reason === signal.reason;
}

export async function decidePermission(
  params: RequestPermissionRequest,
  options: HarnessRunOptions,
  signal: AbortSignal,
  seen: Set<string>,
  onBlocked?: (label: string) => void,
  provider?: string,
): Promise<RequestPermissionResponse> {
  const cancelled = { outcome: { outcome: 'cancelled' } } as const;
  const { options: choices, toolCall, sessionId } = params;
  const allow = choices.find(x => x.kind === 'allow_once');
  const reject = choices.find(x => x.kind === 'reject_once');
  if (provider === 'grok' && reject?.optionId !== 'reject-once') return cancelled;
  if (signal.aborted || choices.some(x => !x.optionId) ||
      new Set(choices.map(x => x.optionId)).size !== choices.length) return cancelled;
  let selected = reject;
  const fresh = !seen.has(toolCall.toolCallId);
  seen.add(toolCall.toolCallId);
  const request = provider === 'grok'
    ? grokExecute(params, options.cwd)
    : describeAction(sessionId, options.cwd, toolCall);
  const eligible = allow && fresh && request && isEligiblePermission(request);
  if (eligible && !options.onPermission && reject && request.kind === 'execute' &&
      !request.paths.length && isSafeDeniedLabel(request.command)) {
    onBlocked?.(request.command);
  }
  if (eligible && options.onPermission) {
    const timer = AbortSignal.timeout(120_000);
    const decision = AbortSignal.any([signal, timer]);
    permissionTimers.set(decision, timer);
    try {
      const answer = await Promise.race([
        options.onPermission(request, decision),
        new Promise<void>(done => decision.addEventListener('abort', () => done(), { once: true })),
      ]);
      if (answer === 'allow_once' && !decision.aborted) selected = allow;
    } catch {
      // An unavailable decision surface cannot authorize this action.
    }
  }
  if (!selected || signal.aborted) return cancelled;
  return { outcome: { outcome: 'selected', optionId: selected.optionId } };
}
