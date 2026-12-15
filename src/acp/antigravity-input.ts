import type { ToolCallUpdate } from '@agentclientprotocol/sdk/unstable';
import { lstatSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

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

export function nativeEdit(call: ToolCallUpdate) {
  const raw = call.rawInput;
  if (call.kind !== 'edit' || !fields(raw, ['Path', 'Target', 'Replacement', 'Content', 'Overwrite']) ||
      typeof raw.Path !== 'string' || !raw.Path.trim()) return;
  if (fields(raw, ['Path', 'Target', 'Replacement']) && text(raw.Target) && raw.Target && text(raw.Replacement)) {
    return { path: raw.Path, create: false, replace: true };
  }
  if (!fields(raw, ['Path', 'Content', 'Overwrite']) || !text(raw.Content) ||
      ('Overwrite' in raw && typeof raw.Overwrite !== 'boolean')) return;
  if (call.content?.length) {
    const [diff] = call.content;
    if (call.content.length !== 1 || diff?.type !== 'diff' || diff.path !== raw.Path ||
        diff._meta != null || diff.newText !== raw.Content ||
        (diff.oldText != null && !text(diff.oldText))) return;
  }
  return { path: raw.Path, create: true, replace: raw.Overwrite === true };
}

// Called only after workspace and symlink checks. Bind creation to a missing
// entry in the same directory, never to a file that appeared during review.
export function editIdentity(cwd: string, edit: NonNullable<ReturnType<typeof nativeEdit>>) {
  const path = resolve(cwd, edit.path);
  try {
    const file = lstatSync(path, { bigint: true, throwIfNoEntry: false });
    if (file) return edit.replace && file.isFile() && file.nlink === 1n ? `file:${file.dev}:${file.ino}` : undefined;
    if (!edit.create) return;
    const parent = lstatSync(dirname(path), { bigint: true });
    if (parent.isDirectory()) return `new:${parent.dev}:${parent.ino}`;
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
