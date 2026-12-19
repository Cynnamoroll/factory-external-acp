import { createHash, randomUUID } from 'node:crypto';
import {
  chmodSync, closeSync, constants, lstatSync, mkdirSync, openSync, readdirSync, realpathSync, rmdirSync, unlinkSync,
} from 'node:fs';
import { createConnection, createServer, type Socket } from 'node:net';
import { isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import type { HarnessPermissionDecision } from '../adapters/types.js';
import { bindingId } from '../routing/schema.js';
import type { WrapperScope } from '../routing/index.js';
import { investigation, type Investigation } from '../acp/diagnostics.js';

export interface ReviewBinding {
  workstreamSpaceId: string;
  orchestratorSessionId: string;
  workstreamTaskId: string;
  agentSessionId: string;
  reviewId: string;
}

const path = z.string().min(1).max(4096).regex(/^[^\p{Cc}\p{Cf}]+$/u);
const actionSchema = z.object({
  provider: z.enum(['antigravity', 'grok']),
  cwd: path.refine(isAbsolute),
  kind: z.enum(['execute', 'read', 'edit']),
  command: path.max(512).optional(),
  paths: z.array(path).max(16),
  expiresAt: z.string().datetime(),
}).refine(a => a.kind === 'execute' ? !!a.command :
  a.provider === 'antigravity' && !a.command && a.paths.length > 0);

export interface ReviewAction {
  provider: string;
  cwd: string;
  kind: string;
  command?: string;
  paths: string[];
  expiresAt: string;
}

const unavailable = () => new Error('Review unavailable, expired or not inspected by this owner.');
const uuid = z.string().uuid();

function reviewPath(root: string, ref: ReviewBinding, diagnostic = false) {
  const ids = [ref.workstreamSpaceId, ref.orchestratorSessionId, ref.workstreamTaskId, ref.agentSessionId];
  if (!isAbsolute(root) || root === '/' || resolve(root) !== root || /[\x00-\x1f$]/.test(root) ||
      !ids.every(id => bindingId.safeParse(id).success) ||
      !uuid.safeParse(ref.reviewId).success) throw unavailable();
  if (diagnostic) ids.unshift('terminal-diagnosis');
  const key = createHash('sha256').update(JSON.stringify([...ids, ref.reviewId])).digest('hex');
  return join(root, 'reviews', key);
}

function privateDirectory(root: string, directory: string, create: boolean) {
  for (const dir of [root, join(root, 'reviews'), directory]) {
    if (create) mkdirSync(dir, { recursive: dir !== directory, mode: 0o700 });
    const info = lstatSync(dir);
    if (!info.isDirectory() || info.uid !== process.getuid?.() || info.mode & (dir === root ? 0o022 : 0o077) ||
        realpathSync(dir) !== dir) throw unavailable();
  }
  // Unix socket paths are limited to ~104-107 bytes. On Linux pin the directory
  // via /proc/self/fd; on macOS/other POSIX bind/connect via a relative path in cwd.
  const fd = openSync(directory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  const useProcFd = process.platform === 'linux';
  return { fd, dir: directory, prefix: useProcFd ? `/proc/self/fd/${fd}` : directory, relative: !useProcFd };
}

function withCwd<T>(dir: string, fn: () => T): T {
  const prev = process.cwd();
  process.chdir(dir);
  try {
    return fn();
  } finally {
    process.chdir(prev);
  }
}

function remaining(action: ReviewAction) {
  const ms = Date.parse(action.expiresAt) - Date.now();
  if (!(ms > 0 && ms <= 120_000)) throw unavailable();
  return ms;
}

function frame(socket: Socket, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let bytes = Buffer.alloc(0);
    const closed = () => reject(unavailable());
    const data = (chunk: Buffer) => {
      if (bytes.length + chunk.length > limit) return void socket.destroy();
      bytes = Buffer.concat([bytes, chunk]);
      const end = bytes.indexOf(10);
      if (end < 0) return;
      if (end !== bytes.length - 1) return void socket.destroy();
      socket.off('data', data);
      socket.off('close', closed);
      resolve(bytes.toString('utf8', 0, end));
    };
    socket.once('close', closed);
    socket.on('data', data);
  });
}

export async function publishReview(
  root: string, binding: ReviewBinding, action: ReviewAction, signal: AbortSignal, onReady: () => void,
  report?: (code: 'review_declined' | 'review_lost') => void,
): Promise<HarnessPermissionDecision> {
  const server = createServer();
  let peer: Socket | undefined;
  let directory: string | undefined;
  let fullEndpoint: string | undefined;
  let fd: number | undefined;
  let timer: NodeJS.Timeout | undefined;
  let deny: () => void = () => {};
  try {
    signal.throwIfAborted();
    const snapshot = actionSchema.parse(action);
    const key = reviewPath(root, binding);
    const ms = remaining(snapshot);
    const channel = privateDirectory(root, key, true);
    directory = key;
    fd = channel.fd;
    const name = randomUUID();
    const endpoint = join(channel.prefix, name);
    fullEndpoint = endpoint;
    return await new Promise<HarnessPermissionDecision>(resolve => {
      deny = () => resolve('deny');
      timer = setTimeout(deny, ms);
      signal.addEventListener('abort', deny, { once: true });
      server.once('error', deny);
      server.maxConnections = 1;
      // Expiry and cancellation have their own codes. Only an unexpected
      // failure of a live review connection is reported as lost.
      const lost = () => {
        if (!signal.aborted && Date.parse(snapshot.expiresAt) > Date.now()) report?.('review_lost');
        deny();
      };
      server.once('connection', socket => {
        peer = socket;
        server.close();
        socket.on('error', lost);
        const receipt = randomUUID();
        socket.write(`${JSON.stringify({ receipt, action: snapshot })}\n`);
        frame(socket, 64).then(reply => {
          remaining(snapshot);
          if (signal.aborted || socket.destroyed) throw unavailable();
          const decision = reply === `${receipt}:allow_once` ? 'allow_once' : reply === `${receipt}:deny` ? 'deny' : null;
          if (!decision) throw unavailable();
          socket.end('ok\n');
          socket.destroySoon();
          if (decision === 'deny') report?.('review_declined');
          resolve(decision);
        }).catch(lost);
      });
      const onListen = () => {
        try {
          remaining(snapshot);
          signal.throwIfAborted();
          chmodSync(endpoint, 0o600);
          onReady();
        } catch { deny(); }
      };
      if (channel.relative) withCwd(channel.dir, () => server.listen(`./${name}`, onListen));
      else server.listen(endpoint, onListen);
    });
  } catch {
    return 'deny';
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', deny);
    if (server.listening) server.close();
    if (peer && !peer.writableEnded) peer.destroy();
    if (fullEndpoint) {
      try { unlinkSync(fullEndpoint); } catch { /* Socket already unlinked or never created. */ }
    }
    if (fd !== undefined) closeSync(fd);
    if (directory) rmdirSync(directory);
  }
}

// A separate one-shot channel. No approval receipt, decision or action is
// accepted on this socket. Its opaque name is not sufficient caller proof.
export async function offerDiagnosis(
  root: string, scope: WrapperScope, proof: Investigation, signal: AbortSignal, current: () => Promise<boolean>,
): Promise<string | undefined> {
  const ref = randomUUID();
  const directory = reviewPath(root, { ...scope, reviewId: ref }, true);
  const snapshot = investigation.parse(proof);
  if (signal.aborted || !await current() || signal.aborted) return;
  const channel = privateDirectory(root, directory, true);
  const name = randomUUID();
  const endpoint = join(channel.prefix, name);
  const expires = Date.now() + 120_000;
  const server = createServer();
  return new Promise(resolve => {
    let peer: Socket | undefined;
    let done = false;
    const close = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', close);
      if (server.listening) server.close();
      if (!peer?.writableEnded) peer?.destroy();
      try { unlinkSync(endpoint); } catch { /* Socket already unlinked or never created. */ }
      closeSync(channel.fd);
      try { rmdirSync(directory); } catch { /* Never remove unexpected files. */ }
      resolve(undefined);
    };
    const timer = setTimeout(close, 120_000).unref();
    signal.addEventListener('abort', close, { once: true });
    server.once('error', close);
    server.maxConnections = 1;
    server.once('connection', socket => {
      peer = socket;
      server.close();
      socket.on('error', close);
      void current().then(ok => {
        if (ok && !done && !signal.aborted && Date.now() < expires) {
          socket.end(`${JSON.stringify(snapshot)}\n`);
          socket.destroySoon();
        }
      }).catch(close).finally(close);
    });
    const onListen = () => {
      try {
        chmodSync(endpoint, 0o600);
        server.unref();
        resolve(ref);
      } catch { close(); }
    };
    if (channel.relative) withCwd(channel.dir, () => server.listen(`./${name}`, onListen));
    else server.listen(endpoint, onListen);
  });
}

export async function redeemDiagnosis(
  root: string, scope: WrapperScope, ref: string, signal: AbortSignal,
): Promise<Investigation> {
  signal.throwIfAborted();
  const channel = privateDirectory(root, reviewPath(root, { ...scope, reviewId: ref }, true), false);
  let peer: Socket | undefined;
  const close = () => { peer?.destroy(); };
  try {
    const names = readdirSync(channel.prefix);
    if (names.length !== 1) throw unavailable();
    const name = uuid.parse(names[0]);
    const endpoint = join(channel.prefix, name);
    const info = lstatSync(endpoint);
    if (!info.isSocket() || info.uid !== process.getuid?.() || info.mode & 0o077) throw unavailable();
    peer = channel.relative ? withCwd(channel.dir, () => createConnection(`./${name}`)) : createConnection(endpoint);
    peer.on('error', close);
    peer.setTimeout(5000, close);
    signal.addEventListener('abort', close, { once: true });
    const proof = investigation.parse(JSON.parse(await frame(peer, 512)));
    signal.throwIfAborted();
    return proof;
  } finally {
    signal.removeEventListener('abort', close);
    close();
    closeSync(channel.fd);
  }
}

// The public review reference only locates a private socket. The one-use
// receipt stays on the inspecting MCP process and is never a tool argument.
const inspections = new Map<string, {
  socket: Socket; receipt: string; action: ReviewAction; ownerLifetimeSignal?: AbortSignal;
}>();

export async function inspectReview(
  root: string, binding: ReviewBinding, ownerLifetimeSignal?: AbortSignal,
): Promise<ReviewAction> {
  let socket: Socket | undefined;
  let fd: number | undefined;
  try {
    ownerLifetimeSignal?.throwIfAborted();
    const key = reviewPath(root, binding);
    const current = inspections.get(key);
    if (current) {
      remaining(current.action);
      if (current.socket.destroyed || current.ownerLifetimeSignal !== ownerLifetimeSignal) throw unavailable();
      return structuredClone(current.action);
    }
    const channel = privateDirectory(root, key, false);
    fd = channel.fd;
    const names = readdirSync(channel.prefix);
    if (names.length !== 1) throw unavailable();
    const name = uuid.parse(names[0]);
    const endpoint = join(channel.prefix, name);
    const info = lstatSync(endpoint);
    if (!info.isSocket() || info.uid !== process.getuid?.() || info.mode & 0o077) throw unavailable();
    const client = channel.relative ? withCwd(channel.dir, () => createConnection(`./${name}`)) : createConnection(endpoint);
    socket = client;
    const close = () => { client.destroy(); };
    ownerLifetimeSignal?.addEventListener('abort', close, { once: true });
    client.once('close', () => ownerLifetimeSignal?.removeEventListener('abort', close));
    client.on('error', close);
    client.setTimeout(5000, close);
    const { receipt, action } = z.object({ receipt: uuid, action: actionSchema })
      .parse(JSON.parse(await frame(client, 256 * 1024)));
    client.setTimeout(0);
    const timer = setTimeout(() => client.destroy(), remaining(action)).unref();
    inspections.set(key, { socket: client, receipt, action, ownerLifetimeSignal });
    client.once('close', () => {
      clearTimeout(timer);
      if (inspections.get(key)?.socket === client) inspections.delete(key);
    });
    client.unref();
    return structuredClone(action);
  } catch {
    socket?.destroy();
    throw unavailable();
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export async function decideReview(
  root: string, binding: ReviewBinding, decision: HarnessPermissionDecision, ownerLifetimeSignal?: AbortSignal,
): Promise<void> {
  const key = reviewPath(root, binding);
  const current = inspections.get(key);
  if (!current || current.ownerLifetimeSignal !== ownerLifetimeSignal || ownerLifetimeSignal?.aborted ||
      (decision !== 'allow_once' && decision !== 'deny')) throw unavailable();
  inspections.delete(key);
  const { socket, receipt, action } = current;
  try {
    remaining(action);
    if (socket.destroyed) throw unavailable();
    socket.ref().setTimeout(5000);
    socket.write(`${receipt}:${decision}\n`);
    if (await frame(socket, 8) !== 'ok') throw unavailable();
  } finally {
    socket.destroy();
  }
}
