import type { Stream, ToolCallUpdate } from '@agentclientprotocol/sdk/unstable';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

const minMultiHunks = 2;
const maxMultiHunks = 64;
const maxMultiFileBytes = 2 * 1024 * 1024;

interface EditChunk {
  readonly target: string;
  readonly replacement: string;
}

interface Span {
  readonly start: number;
  readonly end: number;
}

function fields(input: unknown, allowed: string[]): input is Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const proto = Object.getPrototypeOf(input);
  return (proto === Object.prototype || proto === null) &&
    Reflect.ownKeys(input).every(key => typeof key === 'string' && allowed.includes(key));
}

function integer(value: unknown, min = 0): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
}

function text(value: unknown): value is string {
  return typeof value === 'string' && !/(?![\r\n\t])[\p{Cc}\p{Cs}]/u.test(value);
}

function dense(value: unknown, min: number, max: number): value is unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) return false;
  for (let i = 0; i < value.length; i++) {
    if (!Object.hasOwn(value, i)) return false;
  }
  return true;
}

type PreviewFailureCheck = 'unrecognized_preview' | 'unrecognized_metadata' | 'unrecognized_output';
type LocationFailureCheck =
  | 'unrecognized_location_count'
  | 'unrecognized_location_shape'
  | 'unrecognized_location_path'
  | 'unrecognized_location_line';

const diffKeys = ['type', 'path', 'oldText', 'newText', '_meta'];
const invalidPreviews = new WeakMap<object, PreviewFailureCheck>();
const invalidLocations = new WeakMap<object, LocationFailureCheck>();

function validDiffItem(diff: unknown, path: string): boolean {
  return fields(diff, diffKeys) && diff.type === 'diff' &&
    diff.path === path && diff._meta == null && text(diff.oldText) && text(diff.newText);
}

function locationItemCheck(loc: unknown, path: string): Exclude<LocationFailureCheck, 'unrecognized_location_count'> | undefined {
  if (!fields(loc, ['path', 'line'])) return 'unrecognized_location_shape';
  if (loc.path !== path) return 'unrecognized_location_path';
  const { line } = loc;
  if (Object.hasOwn(loc, 'line') && line !== null &&
      !(typeof line === 'number' && Number.isInteger(line) && line >= 1 && line <= 4294967295)) {
    return 'unrecognized_location_line';
  }
  return;
}

// The SDK strips unknown diff and location keys before dispatch, but preserves
// the opaque rawInput object. Remember only a fixed rejection code, without retaining the message.
export function checkPreviewFields(stream: Stream): Stream {
  return { ...stream, readable: stream.readable.pipeThrough(new TransformStream({
    transform(message, controller) {
      if ('method' in message && message.method === 'session/request_permission') {
        const call = (message.params as { toolCall?: ToolCallUpdate } | undefined)?.toolCall;
        const raw = call?.rawInput;
        if (call?.kind === 'edit' && raw && typeof raw === 'object' && !Array.isArray(raw) &&
            'Path' in raw && typeof raw.Path === 'string') {
          if ('Replacement' in raw && !('Edits' in raw)) {
            const failure = replacementPreviewCheck(call, raw.Path);
            if (failure) invalidPreviews.set(raw, failure);
          }
          if ('Edits' in raw && !('Replacement' in raw) && !('Target' in raw)) {
            const expected = Array.isArray(raw.Edits) ? raw.Edits.length : -1;
            const previewFailure = multiPreviewCheck(call, raw.Path, expected);
            if (previewFailure) invalidPreviews.set(raw, previewFailure);
            const locationFailure = multiLocationCheck(call, raw.Path);
            if (locationFailure) invalidLocations.set(raw, locationFailure);
          }
        }
      }
      controller.enqueue(message);
    },
  })) };
}

export function replacementPreviewCheck(call: ToolCallUpdate, path: string): PreviewFailureCheck | undefined {
  const remembered = invalidPreviews.get(call.rawInput as object);
  if (remembered) return remembered;
  const { content } = call;
  if (content == null) return;
  if (!Array.isArray(content)) return 'unrecognized_preview';
  if (!content.length) return;
  if (call._meta != null) return 'unrecognized_metadata';
  if (call.rawOutput != null) return 'unrecognized_output';
  const [diff] = content;
  // Preview text may include surrounding context, not just the replaced snippet.
  if (content.length !== 1 || !validDiffItem(diff, path)) return 'unrecognized_preview';
  return;
}

export function validReplacementPreview(call: ToolCallUpdate, path: string): boolean {
  return replacementPreviewCheck(call, path) === undefined;
}

export function multiPreviewCheck(
  call: ToolCallUpdate, path: string, expectedCount: number,
): PreviewFailureCheck | undefined {
  const remembered = invalidPreviews.get(call.rawInput as object);
  if (remembered) return remembered;
  if (expectedCount < minMultiHunks || expectedCount > maxMultiHunks) return 'unrecognized_preview';
  if (call._meta != null) return 'unrecognized_metadata';
  if (call.rawOutput != null) return 'unrecognized_output';
  if (!dense(call.content, expectedCount, expectedCount)) return 'unrecognized_preview';
  if (!call.content.every(diff => validDiffItem(diff, path))) return 'unrecognized_preview';
  return;
}

export function validMultiPreview(call: ToolCallUpdate, path: string, expectedCount: number): boolean {
  return multiPreviewCheck(call, path, expectedCount) === undefined;
}

export function multiLocationCheck(call: ToolCallUpdate, path: string): LocationFailureCheck | undefined {
  const remembered = invalidLocations.get(call.rawInput as object);
  if (remembered) return remembered;
  if (call.locations == null) return 'unrecognized_location_count';
  if (!Array.isArray(call.locations)) return 'unrecognized_location_shape';
  if (call.locations.length !== 1) return 'unrecognized_location_count';
  if (!Object.hasOwn(call.locations, 0)) return 'unrecognized_location_shape';
  return locationItemCheck(call.locations[0], path);
}

export function validMultiLocation(call: ToolCallUpdate, path: string): boolean {
  return multiLocationCheck(call, path) === undefined;
}

export function nativeEdit(call: ToolCallUpdate) {
  const raw = call.rawInput;
  if (call.kind !== 'edit' || !fields(raw, ['Path', 'Target', 'Replacement', 'Edits', 'Content', 'Overwrite']) ||
      !Object.hasOwn(raw, 'Path') || typeof raw.Path !== 'string' || !raw.Path.trim()) return;
  if (fields(raw, ['Path', 'Target', 'Replacement']) &&
      Object.hasOwn(raw, 'Target') && Object.hasOwn(raw, 'Replacement') &&
      text(raw.Target) && raw.Target && text(raw.Replacement)) {
    return { path: raw.Path, create: false, replace: true };
  }
  if (fields(raw, ['Path', 'Edits']) && Object.hasOwn(raw, 'Edits') &&
      isAbsolute(raw.Path) && dense(raw.Edits, minMultiHunks, maxMultiHunks)) {
    const edits: EditChunk[] = [];
    for (const item of raw.Edits) {
      if (!fields(item, ['Target', 'Replacement']) || !Object.hasOwn(item, 'Target') ||
          !Object.hasOwn(item, 'Replacement') || !text(item.Target) || !item.Target.length || !text(item.Replacement)) {
        return;
      }
      edits.push({ target: item.Target, replacement: item.Replacement });
    }
    return { path: raw.Path, create: false, replace: true, edits: edits as readonly EditChunk[] };
  }
  if (!fields(raw, ['Path', 'Content', 'Overwrite']) || !Object.hasOwn(raw, 'Content') ||
      (Object.hasOwn(raw, 'Overwrite') && typeof raw.Overwrite !== 'boolean') || !text(raw.Content)) return;
  if (call.content?.length) {
    const [diff] = call.content;
    if (call.content.length !== 1 || diff?.type !== 'diff' || diff.path !== raw.Path ||
        diff._meta != null || diff.newText !== raw.Content ||
        (diff.oldText != null && !text(diff.oldText))) return;
  }
  return { path: raw.Path, create: true, replace: raw.Overwrite === true };
}

function readValidatedFile(cwd: string, path: string): { fileText: string; identity: string } | undefined {
  if (!isAbsolute(path) || resolve(cwd, path) !== path) return;
  let fd: number | undefined;
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const stat = fstatSync(fd, { bigint: true });
    if (!stat.isFile() || stat.nlink !== 1n || stat.size > BigInt(maxMultiFileBytes)) return;
    const entry = lstatSync(path, { bigint: true });
    if (!entry.isFile() || entry.dev !== stat.dev || entry.ino !== stat.ino || entry.nlink !== 1n) return;
    const size = Number(stat.size);
    const buf = Buffer.allocUnsafe(size);
    let offset = 0;
    while (offset < size) {
      const read = readSync(fd, buf, offset, size - offset, null);
      if (read <= 0) return;
      offset += read;
    }
    const probe = Buffer.allocUnsafe(1);
    if (readSync(fd, probe, 0, 1, null) !== 0) return;
    const fileText = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    const digest = createHash('sha256').update(buf).digest('hex');
    return { fileText, identity: `file:${stat.dev}:${stat.ino}:${digest}` };
  } catch {
    return;
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch { /* ignore */ }
    }
  }
}

function matchesChunkDiff(
  diff: { readonly oldText: string; readonly newText: string },
  chunk: EditChunk,
  span: Span,
  allSpans: readonly Span[],
  fileText: string,
): boolean {
  if (diff.oldText === chunk.target && diff.newText === chunk.replacement) return true;
  if (diff.oldText === fileText) {
    if (chunk.target === chunk.replacement) return false;
    return diff.newText.length === fileText.length - chunk.target.length + chunk.replacement.length &&
      diff.newText.startsWith(fileText.slice(0, span.start)) &&
      diff.newText.endsWith(fileText.slice(span.end)) &&
      diff.newText.slice(span.start, span.start + chunk.replacement.length) === chunk.replacement;
  }
  if (!diff.oldText.length) return false;
  const start = fileText.indexOf(diff.oldText);
  if (start < 0 || fileText.indexOf(diff.oldText, start + 1) !== -1) return false;
  const end = start + diff.oldText.length;
  if (start > span.start || end < span.end) return false;
  if (chunk.target === chunk.replacement &&
      allSpans.some(other => other !== span && start <= other.start && end >= other.end)) {
    return false;
  }
  const relStart = span.start - start;
  const relEnd = span.end - start;
  return diff.newText === diff.oldText.slice(0, relStart) + chunk.replacement + diff.oldText.slice(relEnd);
}

function verifyMultiCorrespondence(
  fileText: string,
  edits: readonly EditChunk[],
  content: ToolCallUpdate['content'],
): boolean {
  if (!Array.isArray(content) || content.length !== edits.length) return false;
  const diffs: Array<{ readonly oldText: string; readonly newText: string }> = [];
  for (let i = 0; i < content.length; i++) {
    if (!Object.hasOwn(content, i)) return false;
    const item = content[i];
    if (!item || typeof item !== 'object' || item.type !== 'diff' ||
        typeof item.oldText !== 'string' || typeof item.newText !== 'string') return false;
    diffs.push({ oldText: item.oldText, newText: item.newText });
  }
  const spans: Span[] = [];
  for (const chunk of edits) {
    const start = fileText.indexOf(chunk.target);
    if (start < 0 || fileText.indexOf(chunk.target, start + 1) !== -1) return false;
    spans.push({ start, end: start + chunk.target.length });
  }
  const entries = edits.map((chunk, i) => ({ chunk, span: spans[i]! }));
  const byOffset = [...entries].sort((a, b) => a.span.start - b.span.start);
  for (let i = 1; i < byOffset.length; i++) {
    if (byOffset[i - 1]!.span.end > byOffset[i]!.span.start) return false;
  }
  const matchesOrder = (ordered: ReadonlyArray<{ chunk: EditChunk; span: Span }>) =>
    ordered.every((entry, i) => matchesChunkDiff(diffs[i]!, entry.chunk, entry.span, spans, fileText));
  return matchesOrder(entries) || matchesOrder(byOffset);
}

// Called only after workspace and symlink checks. Bind creation to the full
// existing ancestor chain inside cwd plus any missing parent segments, never to
// a file or intermediate entry that appeared or changed during review.
export function editIdentity(
  cwd: string,
  edit: NonNullable<ReturnType<typeof nativeEdit>>,
  call?: ToolCallUpdate,
) {
  if (edit.edits) {
    const loaded = readValidatedFile(cwd, edit.path);
    if (!loaded || !verifyMultiCorrespondence(loaded.fileText, edit.edits, call?.content)) return;
    return loaded.identity;
  }
  const root = resolve(cwd);
  const path = resolve(root, edit.path);
  try {
    const file = lstatSync(path, { bigint: true, throwIfNoEntry: false });
    if (file) return edit.replace && file.isFile() && file.nlink === 1n ? `file:${file.dev}:${file.ino}` : undefined;
    if (!edit.create) return;
    if (!isAbsolute(cwd) || edit.path.split(/[\\/]/).includes('..')) return;
    const rel = relative(root, path);
    if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return;
    const rootStat = lstatSync(root, { bigint: true });
    if (!rootStat.isDirectory()) return;
    const ancestors = [`${rootStat.dev}:${rootStat.ino}`];
    const parentSegments = rel.split(sep).slice(0, -1);
    const missing: string[] = [];
    let current = root;
    for (const segment of parentSegments) {
      current = join(current, segment);
      const entry = lstatSync(current, { bigint: true, throwIfNoEntry: false });
      if (missing.length) {
        if (entry !== undefined) return;
        missing.push(segment);
        continue;
      }
      if (entry === undefined) {
        missing.push(segment);
        continue;
      }
      if (!entry.isDirectory()) return;
      ancestors.push(`${entry.dev}:${entry.ino}`);
    }
    if (lstatSync(path, { bigint: true, throwIfNoEntry: false }) !== undefined) return;
    const chain = ancestors.join('/');
    return missing.length ? `new:${chain}:missing:${JSON.stringify(missing)}` : `new:${chain}`;
  } catch {
    return;
  }
}

// Only project documented, inert parameters. Unknown keys must reach the
// strict parser unchanged, never disappear along with a summary or range.
export function nativeInput(call: ToolCallUpdate): unknown {
  const raw = call.rawInput;
  if (call.kind === 'execute' &&
      fields(raw, ['CommandLine', 'Cwd', 'WaitMsBeforeAsync', 'toolSummary', 'IsDaemon', 'BypassSandbox',
        'NotificationTimeoutSeconds']) &&
      typeof raw.CommandLine === 'string' && typeof raw.toolSummary === 'string' &&
      (!('WaitMsBeforeAsync' in raw) || integer(raw.WaitMsBeforeAsync)) &&
      (!('NotificationTimeoutSeconds' in raw) || integer(raw.NotificationTimeoutSeconds)) &&
      (!('IsDaemon' in raw) || raw.IsDaemon === false) &&
      (!('BypassSandbox' in raw) || raw.BypassSandbox === false) &&
      !call.content?.length && call.rawOutput == null && call._meta == null) {
    return { CommandLine: raw.CommandLine, Cwd: raw.Cwd };
  }
  if (call.kind === 'read' && fields(raw, ['Path', 'StartLine', 'EndLine', 'ByteOffset']) &&
      typeof raw.Path === 'string' &&
      (!('ByteOffset' in raw) || integer(raw.ByteOffset)) &&
      (!('StartLine' in raw) || integer(raw.StartLine, 1)) &&
      (!('EndLine' in raw) || integer(raw.EndLine, Number(raw.StartLine ?? 1)))) {
    return { AbsolutePath: raw.Path };
  }
  return raw;
}
