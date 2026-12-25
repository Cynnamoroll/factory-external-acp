import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type {
  RequestPermissionRequest, RequestPermissionResponse, ToolCallUpdate,
} from '@agentclientprotocol/sdk/unstable';
import type { HarnessPermissionRequest, HarnessRunOptions } from '../adapters/types.js';
import {
  editIdentity, multiLocationCheck, multiPreviewCheck, nativeEdit, nativeInput, replacementPreviewCheck,
} from './antigravity-input.js';
import {
  permissionDenialDetailOf,
  type FileContentEvidence,
  type IneligibleDenialCheck,
  type PermissionDenialCheck,
  type PermissionDenialDetail,
  type PermissionDenialReason,
  type UnrecognizedDenialCheck,
  type UnrecognizedEditShape,
} from './diagnostics.js';
import { isClaudeSettingsPath } from './protected-paths.js';

const sensitive= /(?:\b(?:git|gh|sudo|token|password|secret|authorization|credentials?)\b|\.env\b|\.ssh\b|\.git\b|api[_-]?key|private[_-]?key|[\p{Cc}\p{Cf}])/iu;
const controls = /[\p{Cc}\p{Cf}]/u;
const sensitiveFile = /(?:\.(?:git|ssh|env)\b|api[\s_-]?key|private[\s_-]?key|(?:^|[\W_])(?:sudo|authorization|credentials?|secrets?|tokens?|passwords?)(?:[\W_]|$)|^(?:\.npmrc|\.netrc|id_(?:rsa|ed25519))$|\.(?:pem|p12|pfx|key)$)/i;

// Retry hints can only contain complete fixed commands, never a path, literal
// argument, tool title or an abbreviated version of a different command.
export function isSafeDeniedLabel(value: unknown): value is string {
  return typeof value === 'string' &&
    /^(?:pwd|(?:npm|pnpm|yarn) (?:run )?(?:test|lint|typecheck|build)|node --test)$/.test(value);
}

function workspaceRelative(cwd: string, path: string): string | undefined {
  if (!path || path.length > 4096 || controls.test(path) ||
      path.split(/[\\/]/).some(p => p === '..' || sensitiveFile.test(p))) return;
  const rel = relative(cwd, resolve(cwd, path));
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return;
  return rel;
}

function safePath(cwd: string, path: string, rootRead = false): boolean {
  const rel = workspaceRelative(cwd, path);
  if (rel === undefined) return false;
  let current = cwd;
  try {
    if (realpathSync(cwd) !== cwd) return false;
    if (!rel) return rootRead && lstatSync(cwd).isDirectory();
    for (const part of rel.split(sep)) {
      current = join(current, part);
      if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function safeWrite(cwd: string, path: string): boolean {
  return safePath(cwd, path) && !isClaudeSettingsPath(cwd, path);
}

function words(command: string): string[] | undefined {
  if (!command || command.length > 512 || /[;&|`$<>\\]|[^\S ]/u.test(command) || controls.test(command)) return;
  const result: string[] = [];
  let rest = command.trim();
  while (rest) {
    const token = /^(?:(--[A-Za-z][A-Za-z-]*=)?(?:'([^']*)'|"([^"]*)")|([A-Za-z0-9_./:@%+=,-]+))(?=\s|$)/.exec(rest);
    if (!token) return;
    result.push(token[4] ?? `${token[1] ?? ''}${token[2] ?? token[3] ?? ''}`);
    if (result.length > 32) return;
    rest = rest.slice(token[0].length).trimStart();
  }
  return result;
}

function safeFile(cwd: string, path: string): boolean {
  if (!safePath(cwd, path)) return false;
  try { return lstatSync(resolve(cwd, path)).isFile(); } catch { return false; }
}

function testArgs(cwd: string, args: string[], node: boolean): boolean {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '--') continue;
    if ((node ? ['--test-only'] : ['--run', '--runInBand', '--watch=false', '--watchAll=false']).includes(arg)) continue;
    const name = arg.split('=')[0]!;
    if ((node ? ['--test-name-pattern'] : ['-t', '--testNamePattern', '--testPathPattern']).includes(name)) {
      const value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : args[++i];
      if (!value || value.length > 128 || !/^[\w][\w .:-]*$/.test(value)) return false;
      continue;
    }
    if (node && /^--test-concurrency=(?:[1-9]|[1-5]\d|6[0-4])$/.test(arg)) continue;
    if (arg.startsWith('-') || !/^[\w./ -]+\.(?:[cm]?[jt]sx?)$/.test(arg) || !safePath(cwd, arg)) return false;
  }
  return true;
}

function routineCommand(cwd: string, args: string[]): boolean {
  const [binary, ...tail] = args;
  if (binary === 'pwd') return !tail.length;
  if (binary === 'ls') {
    if (!safePath(cwd, '.', true)) return false;
    let paths = false;
    return tail.every(arg => {
      if (!paths && arg === '--') { paths = true; return true; }
      if (!paths && /^-[alh1]+$/.test(arg)) return true;
      paths = true;
      return !arg.startsWith('-') && safePath(cwd, arg, true);
    });
  }
  if (binary === 'rg') {
    // User ripgrep configuration may inject preprocessors or hidden-file access.
    if (tail[0] !== '--no-config') return false;
    let files = false;
    let pattern = false;
    let paths = false;
    let count = 0;
    for (let i = 1; i < tail.length; i++) {
      const arg = tail[i]!;
      if (!paths && arg === '--files' && !pattern && !files) { files = true; continue; }
      if (!paths && ['-n', '--line-number', '-l', '--files-with-matches', '-F', '--fixed-strings'].includes(arg) && !files) continue;
      if (!paths && arg === '-e' && !files && !pattern) {
        const value = tail[++i];
        if (!value || value.length > 128) return false;
        pattern = true;
        continue;
      }
      if (!paths && arg === '--') { paths = true; continue; }
      if (arg.startsWith('-')) return false;
      if (!files && !pattern) { pattern = !!arg && arg.length <= 128; if (!pattern) return false; continue; }
      paths = true;
      if (!safeFile(cwd, arg)) return false;
      count++;
    }
    return count > 0 && count <= 16 && (files || pattern);
  }
  if (binary === 'node') return tail[0] === '--test' && testArgs(cwd, tail.slice(1), true);
  if (['npm', 'pnpm', 'yarn'].includes(binary ?? '')) {
    if (tail[0] === 'run') tail.shift();
    return ['test', 'lint', 'typecheck', 'build'].includes(tail.shift() ?? '') &&
      (!tail.length || testArgs(cwd, tail, false));
  }
  return false;
}

// Only expose single, recognizable commands. A substring denylist cannot
// distinguish shell programs, substitutions or aliases from literal arguments.
function safeCommand(cwd: string, command: string): boolean {
  const args = words(command);
  if (args && routineCommand(cwd, args)) return true;
  if (sensitive.test(command) || command.length > 512 || command.includes('..')) return false;
  const write = /^(?:echo|printf) [\w .%'"\\-]+(?: *> *>? *([\w./-]+))?$/.exec(command);
  if (write) return !write[1] || safeWrite(cwd, write[1]);
  const touch = /^touch ([\w./-]+)$/.exec(command);
  if (touch) return !touch[1]!.startsWith('-') && safeWrite(cwd, touch[1]!);
  return false;
}

function isValidLabel(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 512 && !controls.test(value);
}

function ineligibleCheck(request: HarnessPermissionRequest): IneligibleDenialCheck | undefined {
  const { command, paths, cwd, kind } = request;
  if (!isAbsolute(cwd)) return 'ineligible_cwd';
  if (!Array.isArray(paths) || paths.length > 16) return 'ineligible_path_count';
  if (!isValidLabel(request.conversationId) || !isValidLabel(request.toolCallId)) return 'ineligible_identifier';
  if (!isValidLabel(request.title)) return 'ineligible_title';
  if (!paths.every((path) => typeof path === 'string' &&
      (kind === 'edit' ? safeWrite(cwd, path) : safePath(cwd, path, kind === 'read')))) {
    return 'ineligible_path_safety';
  }
  if (kind === 'execute') {
    if (paths.length !== 0) return 'ineligible_path_count';
    if (typeof command !== 'string') return 'ineligible_command_fields';
    if (!safeCommand(cwd, command)) return 'ineligible_command_restriction';
    return;
  }
  if (kind !== 'edit' && kind !== 'read') return 'ineligible_kind';
  if (paths.length === 0) return 'ineligible_path_count';
  if (command !== undefined) return 'ineligible_command_fields';
  return;
}

export function isEligiblePermission(request: HarnessPermissionRequest): boolean {
  return ineligibleCheck(request) === undefined;
}

function fileLocationCheck(
  location: unknown, target: string,
): 'unrecognized_location_shape' | 'unrecognized_location_path' | 'unrecognized_location_line' | undefined {
  if (!onlyFields(location, ['path', 'line'])) return 'unrecognized_location_shape';
  if (location.path !== target) return 'unrecognized_location_path';
  // ACP lines are 1-based. The SDK can turn a malformed uint32 into a present undefined.
  const { line } = location;
  if (Object.hasOwn(location, 'line') && line !== null &&
      !(typeof line === 'number' && Number.isInteger(line) && line >= 1 && line <= 4294967295)) {
    return 'unrecognized_location_line';
  }
  return;
}

function matchesFileLocation(location: unknown, target: string): boolean {
  return fileLocationCheck(location, target) === undefined;
}

const UNRECOGNIZED_EDIT_SHAPE_BY_KEYS = new Map<string, UnrecognizedEditShape>([
  [JSON.stringify(['Path']), 's1'],
  [JSON.stringify(['Content', 'Path']), 's2'],
  [JSON.stringify(['Content', 'Overwrite', 'Path']), 's3'],
  [JSON.stringify(['Path', 'Replacement', 'Target']), 's4'],
  [JSON.stringify(['Replacement', 'Target']), 's5'],
]);

/**
 * Classifies complete, case-sensitive, order-independent own key sets for an
 * Antigravity edit denied for unrecognized file fields into opaque fixed codes
 * (s1-s5 for known sets, s0 fallback). Never reads property values, never
 * invokes accessors and never emits raw input.
 */
export function classifyUnrecognizedEditShape(rawInput: unknown): UnrecognizedEditShape {
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) return 's0';
  const ownKeys = Reflect.ownKeys(rawInput);
  if (ownKeys.length === 0 || ownKeys.length > 3) return 's0';
  const stringKeys: string[] = [];
  for (const key of ownKeys) {
    if (typeof key !== 'string') return 's0';
    stringKeys.push(key);
  }
  stringKeys.sort();
  return UNRECOGNIZED_EDIT_SHAPE_BY_KEYS.get(JSON.stringify(stringKeys)) ?? 's0';
}

const fileFields = ['TargetFile', 'AbsolutePath', 'path', 'file_path'];

// Only after a denial. Never follow references, read the file or interpret either text.
export function inspectFileContent(
  call: ToolCallUpdate, cwd: string, gate: FileContentEvidence['gate'] = 'file_content',
): FileContentEvidence | undefined {
  try {
    const raw = call.rawInput as Record<string, unknown>;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    const targets = [...fileFields, 'Path'].filter(field => Object.hasOwn(raw, field));
    const proto = Object.getPrototypeOf(raw);
    const writeShape = targets[0] === 'Path' && Object.hasOwn(raw, 'Content') &&
      Object.keys(raw).every(key => ['Path', 'Content', 'Overwrite'].includes(key));
    const multiShape = targets[0] === 'Path' && Object.hasOwn(raw, 'Edits') &&
      Object.keys(raw).every(key => ['Path', 'Edits'].includes(key));
    const replacementShape = gate !== 'file_shape' &&
      (proto === Object.prototype || proto === null) &&
      targets.length === 1 && targets[0] === 'Path' &&
      Object.hasOwn(raw, 'Target') && Object.hasOwn(raw, 'Replacement') &&
      Reflect.ownKeys(raw).length === 3;
    const simpleShape = gate !== 'file_shape' || writeShape ||
      (targets.length === 1 && Object.keys(raw).length === 2 &&
      Object.hasOwn(raw, 'content') && typeof raw.content === 'string');
    const value = targets.length === 1 ? raw[targets[0]!] : undefined;
    const { content, locations } = call;
    const target = typeof value === 'string' && workspaceRelative(cwd, value) && value.trim() ? value : undefined;
    if ((content == null || (Array.isArray(content) && !content.length)) && gate === 'file_content' && !multiShape) return;
    const locationStatus = (): FileContentEvidence['location'] => {
      if (locations == null || (Array.isArray(locations) && !locations.length)) return 'absent';
      if (!Array.isArray(locations) || locations.length > 1) return 'conflicting';
      if (!Object.hasOwn(locations, 0)) return 'conflicting';
      const loc = locations[0];
      if (!target || !onlyFields(loc, ['path', 'line']) || loc.path !== target) return 'conflicting';
      return matchesFileLocation(loc, target) ? 'matching' : loc.line === undefined ? 'unsupported_line' : 'conflicting';
    };
    const previewStatus = (): FileContentEvidence['preview'] => {
      if (content == null || (Array.isArray(content) && !content.length)) return 'absent';
      if (!Array.isArray(content)) return 'other';
      if (content.length > 1) {
        if (!multiShape || content.length > 64) return 'multiple';
        let otherDiff = false;
        for (let i = 0; i < content.length; i++) {
          if (!Object.hasOwn(content, i)) return 'other';
          const item = content[i];
          if (!item || typeof item !== 'object' || item.type !== 'diff') return 'other';
          if (!target || item.path !== target || !isAbsolute(target) || typeof item.oldText !== 'string') {
            otherDiff = true;
          }
        }
        return otherDiff ? 'other_diff' : 'multiple';
      }
      if (!Object.hasOwn(content, 0)) return 'other';
      const item = content[0];
      if (!item || typeof item !== 'object' || item.type !== 'diff') return 'other';
      return target && item.path === target && isAbsolute(target) && typeof item.oldText === 'string'
        ? 'same_target_diff' : 'other_diff';
    };
    const hasItemMeta = (list: unknown): boolean => {
      if (!Array.isArray(list)) return false;
      const limit = Math.min(list.length, 65);
      for (let i = 0; i < limit; i++) {
        const entry = Object.hasOwn(list, i) ? list[i] : undefined;
        if (entry != null && typeof entry === 'object' && (entry as { _meta?: unknown })._meta != null) {
          return true;
        }
      }
      return false;
    };
    return {
      gate,
      target: target && simpleShape ? 'single' : 'invalid',
      location: locationStatus(),
      preview: previewStatus(),
      output: call.rawOutput != null,
      metadata: call._meta != null || hasItemMeta(content) || hasItemMeta(locations),
      directory: 'Cwd' in raw || 'cwd' in raw,
      ...(target && replacementShape ? { replacement: true as const } : {}),
    };
  } catch {
    return;
  }
}

interface ActionRejection {
  readonly check: UnrecognizedDenialCheck;
  readonly fileGate?: FileContentEvidence['gate'];
}

function describeAction(
  sessionId: string,
  cwd: string,
  call: ToolCallUpdate,
): { ok: true; request: HarnessPermissionRequest } | { ok: false; rejection: ActionRejection } {
  const fail = (
    check: UnrecognizedDenialCheck,
    fileGate?: FileContentEvidence['gate'],
  ) => ({
    ok: false as const,
    rejection: { check, ...(fileGate && { fileGate }) },
  });
  const raw = call.rawInput as Record<string, unknown> | undefined;
  if (raw != null && (typeof raw !== 'object' || Array.isArray(raw))) return fail('unrecognized_input_shape');
  if (![sessionId, call.toolCallId].every(value =>
    typeof value === 'string' && value.trim() && value.length <= 512 && !controls.test(value))) {
    return fail('unrecognized_identifier');
  }
  if (call.title != null && (typeof call.title !== 'string' || call.title.length > 512 || controls.test(call.title))) {
    return fail('unrecognized_title');
  }
  if (call.kind === 'read' || call.kind === 'edit') {
    if (!onlyFields(raw, [...fileFields, 'Cwd', 'cwd'])) {
      if (!raw) return fail('unrecognized_input_shape');
      return fail('unrecognized_file_fields', 'file_shape');
    }
    if ('Cwd' in raw && 'cwd' in raw) return fail('unrecognized_cwd');
    if (call.content?.length) return fail('unrecognized_preview', 'file_content');
    if (call.rawOutput != null) return fail('unrecognized_output');
    if (call._meta != null) return fail('unrecognized_metadata');
    const targets = fileFields.filter(field => field in raw);
    if (targets.length !== 1) return fail('unrecognized_target_count');
    const target = raw[targets[0]!];
    if (typeof target !== 'string' || !target.trim()) return fail('unrecognized_target_type');
    if ((call.locations?.length ?? 0) > 1) return fail('unrecognized_location_count');
    if (call.locations) {
      for (let i = 0; i < call.locations.length; i++) {
        if (!Object.hasOwn(call.locations, i)) continue;
        const locCheck = fileLocationCheck(call.locations[i], target);
        if (locCheck) return fail(locCheck, 'file_location');
      }
    }
  }
  const actionFields = ['CommandLine', 'command', 'command_line', 'Cwd', 'cwd', ...fileFields];
  if (call.kind === 'execute' && !onlyFields(raw, [
    ...actionFields, 'SafeToAutoRun', 'WaitMsBeforeAsync', 'Blocking', 'description',
  ])) {
    return fail(raw ? 'unrecognized_execute_fields' : 'unrecognized_input_shape');
  }
  const commands = [raw?.CommandLine, raw?.command, raw?.command_line].filter((x) => x !== undefined);
  if (commands.length > 1 || (commands.length && typeof commands[0] !== 'string')) {
    return fail('unrecognized_command_fields');
  }
  for (const dir of [raw?.Cwd, raw?.cwd]) {
    if (dir !== undefined && (typeof dir !== 'string' || !dir.trim() || !safePath(cwd, dir, true) || resolve(cwd, dir) !== cwd)) {
      return fail('unrecognized_cwd');
    }
  }
  const paths = (call.locations ?? []).map(({ path }) => path);
  const rawPaths = [raw?.TargetFile, raw?.AbsolutePath, raw?.path, raw?.file_path].filter(path => path !== undefined);
  if (new Set(rawPaths).size > 1) return fail('unrecognized_target_conflict');
  for (const path of [raw?.TargetFile, raw?.AbsolutePath, raw?.path, raw?.file_path]) {
    if (path !== undefined && (typeof path !== 'string' || !path.trim())) return fail('unrecognized_target_type');
    if (path) paths.push(path);
  }
  // Wire labels may contain private text. Keep replay keys untouched, but give
  // the reviewer a local ID and only the validated operation.
  return {
    ok: true,
    request: {
      conversationId: sessionId, cwd, kind: call.kind ?? '', toolCallId: randomUUID(),
      title: 'Review workspace action', command: commands[0] as string | undefined, paths: [...new Set(paths)],
    },
  };
}

function onlyFields(value: unknown, fields: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => fields.includes(key));
}

function grokExecute(params: RequestPermissionRequest, cwd: string): HarnessPermissionRequest | undefined {
  const { toolCall: call, options, _meta: meta } = params;
  if (call.kind !== 'execute') return;
  if (call.title != null && (typeof call.title !== 'string' || call.title.length > 512 || controls.test(call.title))) return;
  const { rawInput: raw, toolCallId: id, _meta: toolMeta } = call;
  if (typeof id !== 'string' || !id.trim() || id.length > 512 ||
      controls.test(id.replace(/[\r\n]/g, ''))) return;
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
    title: 'Review workspace command', command: raw.command, paths: [] };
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
  onDenied?: (
    reason: PermissionDenialReason,
    check?: FileContentEvidence['gate'],
    detail?: PermissionDenialDetail,
  ) => void,
): Promise<RequestPermissionResponse> {
  const cancelled = { outcome: { outcome: 'cancelled' } } as const;
  const { options: choices, toolCall, sessionId } = params;
  const allow = choices.find(x => x.kind === 'allow_once');
  const reject = choices.find(x => x.kind === 'reject_once');
  const deny = (
    reason: PermissionDenialReason,
    validOptions = true,
    fileGate?: FileContentEvidence['gate'],
    check?: PermissionDenialCheck,
  ): RequestPermissionResponse => {
    if (onDenied) {
      try {
        if (signal.aborted) onDenied('request_cancelled');
        else if (provider === 'antigravity') {
          const gate = fileGate && toolCall.kind === 'edit' ? fileGate : undefined;
          const candidate: PermissionDenialDetail | undefined = check
            ? (toolCall.kind === 'edit' && reason === 'request_unrecognized' && check === 'unrecognized_file_fields'
              ? { check, editShape: classifyUnrecognizedEditShape(toolCall.rawInput) }
              : { check })
            : undefined;
          const verified = permissionDenialDetailOf(reason, candidate, toolCall.kind ?? 'unknown', { provider });
          if (verified) onDenied(reason, gate, verified);
          else if (gate) onDenied(reason, gate);
          else onDenied(reason);
        } else {
          onDenied(reason);
        }
      } catch {
        // Diagnostic delivery cannot change a denial or report it twice.
      }
    }
    return signal.aborted || !validOptions || !reject
      ? cancelled
      : { outcome: { outcome: 'selected', optionId: reject.optionId } };
  };
  if (signal.aborted) return deny('request_cancelled', false);
  if (!allow || !reject || choices.length > 4 ||
      choices.some(x => typeof x.optionId !== 'string' || !x.optionId.trim() || x.optionId.length > 512 ||
        controls.test(x.optionId) || !['allow_once', 'reject_once', 'allow_always', 'reject_always'].includes(x.kind)) ||
      new Set(choices.map(x => x.optionId)).size !== choices.length ||
      new Set(choices.map(x => x.kind)).size !== choices.length ||
      (provider === 'grok' && (reject.optionId !== 'reject-once' || allow.optionId !== 'allow-once' ||
        choices.some(x => x._meta != null)))) return deny('options_invalid', false);
  const fresh = !seen.has(toolCall.toolCallId);
  seen.add(toolCall.toolCallId);
  if (!fresh) return deny('request_repeated');
  if ((toolCall.kind === 'read' || toolCall.kind === 'edit') && params._meta != null) {
    return deny('request_unrecognized', true, undefined, 'unrecognized_request_metadata');
  }
  const native = provider === 'antigravity' && params._meta == null;
  const edit = native ? nativeEdit(toolCall) : undefined;
  if (edit && !edit.create) {
    const previewFailure = edit.edits
      ? multiPreviewCheck(toolCall, edit.path, edit.edits.length)
      : replacementPreviewCheck(toolCall, edit.path);
    if (previewFailure) return deny('request_unrecognized', true, 'file_content', previewFailure);
    if (edit.edits) {
      const locationFailure = multiLocationCheck(toolCall, edit.path);
      if (locationFailure) return deny('request_unrecognized', true, 'file_location', locationFailure);
    }
  }
  const call = edit ? { ...toolCall, rawInput: { TargetFile: edit.path }, content: [] }
    : native ? { ...toolCall, rawInput: nativeInput(toolCall) } : toolCall;
  let request: HarnessPermissionRequest;
  if (provider === 'grok') {
    const grok = grokExecute(params, options.cwd);
    if (!grok) return deny('request_unrecognized');
    request = grok;
  } else {
    const described = describeAction(sessionId, options.cwd, call);
    if (!described.ok) {
      return deny('request_unrecognized', true, described.rejection.fileGate, described.rejection.check);
    }
    request = described.request;
  }
  const ineligible = ineligibleCheck(request);
  if (ineligible) return deny('request_ineligible', true, undefined, ineligible);
  const identity = edit && editIdentity(options.cwd, edit, toolCall);
  if (edit && !identity) return deny('request_ineligible', true, undefined, 'ineligible_path_safety');
  if (!options.onPermission && request.kind === 'execute' &&
      !request.paths.length && isSafeDeniedLabel(request.command)) {
    onBlocked?.(request.command);
  }
  if (!options.onPermission) return deny('review_disabled');
  {
    const timer = AbortSignal.timeout(120_000);
    const decision = AbortSignal.any([signal, timer]);
    permissionTimers.set(decision, timer);
    let stop: () => void = () => {};
    const aborted = new Promise<void>(done => {
      stop = () => done();
      if (decision.aborted) done();
      else decision.addEventListener('abort', stop, { once: true });
    });
    try {
      const answer = await Promise.race([
        options.onPermission(request, decision),
        aborted,
      ]);
      if (signal.aborted) return deny('request_cancelled');
      if (isPermissionExpiry(decision)) return deny('review_expired');
      if (answer === 'allow_once' && !decision.aborted) {
        if (edit && (!safePath(options.cwd, edit.path) || editIdentity(options.cwd, edit, toolCall) !== identity)) {
          return deny('request_ineligible', true, undefined, 'ineligible_path_safety');
        }
        return { outcome: { outcome: 'selected', optionId: allow.optionId } };
      }
      return deny('review_not_approved');
    } catch {
      return deny('review_failed');
    } finally {
      decision.removeEventListener('abort', stop);
    }
  }
}
