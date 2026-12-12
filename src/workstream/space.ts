import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface ExecCommandOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

export interface ExecCommandResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  error?: NodeJS.ErrnoException;
}

export type ExecCommandFn = (
  command: string,
  args: readonly string[],
  options?: ExecCommandOptions,
) => Promise<ExecCommandResult>;

export interface SpaceClientOptions {
  droidBinary?: string;
  execCommand?: ExecCommandFn;
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  sessionId?: string;
  timeoutMs?: number;
}

export interface SpaceDocument {
  documentId: string;
  version: string;
  path: string;
  body: string;
  raw?: unknown;
}

export interface OptimisticWriteParams {
  documentId: string;
  expectedVersion: string;
}

export interface WriteSpaceDocResult {
  documentId: string;
  version: string;
  path: string;
  raw?: unknown;
}

export interface UpdateJsonSpaceDocResult<T> {
  value: T;
  writeResult: WriteSpaceDocResult;
  attempts: number;
}

interface DroidCliJsonError {
  ok?: boolean;
  error?: string;
  reason?: string;
  metadata?: {
    reason?: string;
    documentId?: string;
    baseVersion?: string | number;
    currentVersion?: string | number;
    savedEditPath?: string;
    [key: string]: unknown;
  };
  documentId?: string;
  baseVersion?: string | number;
  currentVersion?: string | number;
  savedEditPath?: string;
  [key: string]: unknown;
}

export class RevisionConflictError extends Error {
  public readonly spaceId: string;
  public readonly path: string;
  public readonly documentId?: string;
  public readonly baseVersion?: string;
  public readonly currentVersion?: string;
  public readonly savedEditPath?: string;
  public readonly rawMetadata?: Record<string, unknown>;

  constructor(params: {
    spaceId: string;
    path: string;
    message?: string;
    documentId?: string;
    baseVersion?: string;
    currentVersion?: string;
    savedEditPath?: string;
    rawMetadata?: Record<string, unknown>;
  }) {
    super(
      params.message ??
        `Revision conflict writing '${params.path}' in space '${params.spaceId}'` +
          (params.baseVersion || params.currentVersion
            ? ` (expected version ${params.baseVersion ?? '?'}, current version ${params.currentVersion ?? '?'})`
            : ''),
    );
    this.name = 'RevisionConflictError';
    this.spaceId = params.spaceId;
    this.path = params.path;
    this.documentId = params.documentId;
    this.baseVersion = params.baseVersion;
    this.currentVersion = params.currentVersion;
    this.savedEditPath = params.savedEditPath;
    this.rawMetadata = params.rawMetadata;
  }
}

export function defaultExecCommand(
  command: string,
  args: readonly string[],
  options: ExecCommandOptions = {},
): Promise<ExecCommandResult> {
  return new Promise((resolve) => {
    execFile(
      command,
      [...args],
      {
        cwd: options.cwd,
        env: options.env ?? process.env,
        timeout: options.timeoutMs ?? 30_000,
        maxBuffer: 10 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (!err) {
          resolve({
            exitCode: 0,
            stdout: stdout ?? '',
            stderr: stderr ?? '',
          });
          return;
        }
        const execErr = err as NodeJS.ErrnoException & {
          code?: number | string;
        };
        const numericExit =
          typeof execErr.code === 'number' ? execErr.code : null;
        resolve({
          exitCode: numericExit,
          stdout: stdout ?? '',
          stderr: stderr ?? '',
          error: numericExit === null ? execErr : undefined,
        });
      },
    );
  });
}

function tryParseJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    // Fallback: try parsing the last JSON object line if prefixes exist.
    const lines = trimmed.split(/\r?\n/).reverse();
    for (const line of lines) {
      const candidate = line.trim();
      if (!candidate.startsWith('{')) continue;
      try {
        return JSON.parse(candidate);
      } catch {
        // continue
      }
    }
    return null;
  }
}

function extractCliErrorPayload(
  res: ExecCommandResult,
): DroidCliJsonError | null {
  const fromStdout = tryParseJson(res.stdout);
  if (fromStdout && typeof fromStdout === 'object') {
    return fromStdout as DroidCliJsonError;
  }
  const fromStderr = tryParseJson(res.stderr);
  if (fromStderr && typeof fromStderr === 'object') {
    return fromStderr as DroidCliJsonError;
  }
  return null;
}

function getErrorReason(payload: DroidCliJsonError | null): string | undefined {
  if (!payload) return undefined;
  const metaReason = payload.metadata?.reason;
  if (typeof metaReason === 'string' && metaReason) return metaReason;
  if (typeof payload.reason === 'string' && payload.reason) return payload.reason;
  return undefined;
}

function isNotFoundError(
  res: ExecCommandResult,
  payload: DroidCliJsonError | null,
): boolean {
  const reason = (getErrorReason(payload) ?? '').toLowerCase();
  if (
    reason === 'not_found' ||
    reason === 'document_not_found' ||
    reason === 'doc_not_found' ||
    reason === 'missing'
  ) {
    return true;
  }
  const combined = `${payload?.error ?? ''}\n${res.stderr}\n${res.stdout}`;
  return /\b(?:not\s+found|no\s+such\s+document|document\s+does\s+not\s+exist|404)\b/i.test(
    combined,
  );
}

function isRevisionConflict(
  res: ExecCommandResult,
  payload: DroidCliJsonError | null,
): boolean {
  const reason = (getErrorReason(payload) ?? '').toLowerCase();
  if (reason === 'revision_conflict' || reason === 'version_conflict') {
    return true;
  }
  const combined = `${payload?.error ?? ''}\n${res.stderr}\n${res.stdout}`;
  return /revision_conflict|version\s+conflict|expected\s+version/i.test(
    combined,
  );
}

function runDroidSpace(
  args: readonly string[],
  options: SpaceClientOptions = {},
): Promise<ExecCommandResult> {
  const binary = options.droidBinary ?? 'droid';
  const runner = options.execCommand ?? defaultExecCommand;
  return runner(binary, ['space', ...args], {
    cwd: options.cwd,
    env: options.env ?? process.env,
    timeoutMs: options.timeoutMs ?? 30_000,
  });
}

export async function discoverActiveSpaceId(
  explicitSpaceId?: string,
  options: SpaceClientOptions = {},
): Promise<string | null> {
  const explicit = explicitSpaceId?.trim();
  if (explicit) {
    return explicit;
  }

  const env = options.env ?? process.env;
  const fromEnv = env.FBE_SPACE_ID?.trim();
  if (fromEnv) {
    return fromEnv;
  }

  const statusArgs = ['status'];
  const sessionId = options.sessionId?.trim();
  if (sessionId) {
    statusArgs.push('--session', sessionId);
  }

  const res = await runDroidSpace(statusArgs, options);
  if (res.error || res.exitCode !== 0) {
    const payload = extractCliErrorPayload(res);
    const reason = getErrorReason(payload);
    if (reason === 'session_unknown') {
      return null;
    }
    return null;
  }

  const parsed = tryParseJson(res.stdout) as
    | {
        sessionId?: string;
        spaceId?: string;
        spaces?: Array<{ spaceId?: string; id?: string }>;
      }
    | null;

  if (!parsed || typeof parsed !== 'object') {
    return null;
  }

  if (sessionId && parsed.sessionId !== undefined && parsed.sessionId !== sessionId) return null;
  if (parsed.spaces !== undefined && !Array.isArray(parsed.spaces)) return null;
  const candidates = new Set<string>();
  if (typeof parsed.spaceId === 'string' && parsed.spaceId.trim()) candidates.add(parsed.spaceId.trim());
  for (const space of parsed.spaces ?? []) {
    const candidate = space?.spaceId ?? space?.id;
    if (typeof candidate !== 'string' || !candidate.trim()) return null;
    candidates.add(candidate.trim());
  }
  return candidates.size === 1 ? [...candidates][0]! : null;
}

export async function getSpaceDoc(
  spaceId: string,
  path: string,
  options: SpaceClientOptions = {},
): Promise<SpaceDocument | null> {
  const res = await runDroidSpace(['doc', 'get', spaceId, '--path', path], options);

  if (res.error) {
    throw new Error(
      `Failed to invoke droid space doc get for '${path}': ${res.error.message}`,
    );
  }

  const payload = extractCliErrorPayload(res);
  if (res.exitCode !== 0) {
    if (isNotFoundError(res, payload)) {
      return null;
    }
    const detail =
      payload?.error ??
      (res.stderr.trim() || res.stdout.trim() || `exit code ${res.exitCode}`);
    throw new Error(
      `droid space doc get failed for '${path}' in space '${spaceId}': ${detail}`,
    );
  }

  const parsed = tryParseJson(res.stdout) as {
    id?: string;
    spaceId?: string;
    documentId?: string;
    version?: string | number;
    path?: string;
    body?: string;
  } | null;

  if (!parsed || typeof parsed !== 'object') {
    throw new Error(
      `droid space doc get returned non-JSON output for '${path}' in space '${spaceId}'.`,
    );
  }
  if ((parsed.spaceId !== undefined && parsed.spaceId !== spaceId) ||
      (parsed.path !== undefined && parsed.path !== path)) {
    throw new Error('The document does not match the requested space and path.');
  }

  const documentId = String(parsed.documentId ?? parsed.id ?? '');
  const version =
    parsed.version !== undefined && parsed.version !== null
      ? String(parsed.version)
      : '';
  const body = typeof parsed.body === 'string' ? parsed.body : '';

  if (!documentId || !version) {
    throw new Error(
      `droid space doc get response missing id or version for '${path}'.`,
    );
  }

  return {
    documentId,
    version,
    path: parsed.path ?? path,
    body,
    raw: parsed,
  };
}

export async function writeSpaceDoc(
  spaceId: string,
  path: string,
  content: string,
  optimistic?: OptimisticWriteParams,
  options: SpaceClientOptions = {},
): Promise<WriteSpaceDocResult> {
  const tempDir = await mkdtemp(join(tmpdir(), 'fbe-space-doc-'));
  const tempFile = join(tempDir, 'payload.txt');

  try {
    await writeFile(tempFile, content, 'utf8');

    const args = ['doc', 'write', spaceId, path, '--file', tempFile];
    if (content.length === 0) {
      args.push('--allow-empty');
    }
    if (optimistic) {
      args.push(
        '--document-id',
        optimistic.documentId,
        '--expected-version',
        String(optimistic.expectedVersion),
      );
    }

    const res = await runDroidSpace(args, options);
    if (res.error) {
      throw new Error(
        `Failed to invoke droid space doc write for '${path}': ${res.error.message}`,
      );
    }

    const payload = extractCliErrorPayload(res);
    if (res.exitCode !== 0) {
      if (isRevisionConflict(res, payload)) {
        const meta = payload?.metadata;
        const docId =
          meta?.documentId ?? payload?.documentId ?? optimistic?.documentId;
        const baseVer =
          meta?.baseVersion ??
          payload?.baseVersion ??
          optimistic?.expectedVersion;
        const curVer = meta?.currentVersion ?? payload?.currentVersion;
        const savedPath = meta?.savedEditPath ?? payload?.savedEditPath;
        throw new RevisionConflictError({
          spaceId,
          path,
          message: payload?.error,
          documentId: docId !== undefined ? String(docId) : undefined,
          baseVersion: baseVer !== undefined ? String(baseVer) : undefined,
          currentVersion: curVer !== undefined ? String(curVer) : undefined,
          savedEditPath:
            typeof savedPath === 'string' ? savedPath : undefined,
          rawMetadata: meta,
        });
      }

      const detail =
        payload?.error ??
        (res.stderr.trim() || res.stdout.trim() || `exit code ${res.exitCode}`);
      throw new Error(
        `droid space doc write failed for '${path}' in space '${spaceId}': ${detail}`,
      );
    }

    const parsed = tryParseJson(res.stdout) as {
      id?: string;
      documentId?: string;
      version?: string | number;
      path?: string;
    } | null;

    const documentId = String(
      parsed?.documentId ?? parsed?.id ?? optimistic?.documentId ?? '',
    );
    const version =
      parsed?.version !== undefined && parsed?.version !== null
        ? String(parsed.version)
        : '';

    return {
      documentId,
      version,
      path: parsed?.path ?? path,
      raw: parsed ?? undefined,
    };
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

export async function updateJsonSpaceDoc<T>(
  spaceId: string,
  path: string,
  mutator: (current: T | null) => T | Promise<T>,
  maxRetries = 3,
  options: SpaceClientOptions = {},
): Promise<UpdateJsonSpaceDocResult<T>> {
  const totalAttempts = Math.max(1, maxRetries + 1);
  let lastError: unknown;

  for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
    const existing = await getSpaceDoc(spaceId, path, options);
    let current: T | null = null;
    if (existing !== null) {
      try {
        current = JSON.parse(existing.body) as T;
      } catch (err) {
        throw new Error(
          `Existing space document '${path}' in space '${spaceId}' is not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const nextValue = await mutator(current);
    const serialized = `${JSON.stringify(nextValue, null, 2)}\n`;

    try {
      const writeResult = await writeSpaceDoc(
        spaceId,
        path,
        serialized,
        existing
          ? {
              documentId: existing.documentId,
              expectedVersion: existing.version,
            }
          : undefined,
        options,
      );
      return { value: nextValue, writeResult, attempts: attempt };
    } catch (err) {
      if (err instanceof RevisionConflictError && attempt < totalAttempts) {
        lastError = err;
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`Failed to update JSON document '${path}' after ${totalAttempts} attempts.`);
}
