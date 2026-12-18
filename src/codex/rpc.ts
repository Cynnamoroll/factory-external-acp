import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { RequestError } from '@agentclientprotocol/sdk/unstable';

export type Fields = Record<string, unknown>;
type Id = string | number;

export function fields(value: unknown): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid Codex response.');
  return value as Fields;
}

export function identifier(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Invalid Codex identifier.');
  return value;
}

// App Server uses JSON lines without the JSON-RPC version field. Only
// responses to our own in-flight calls may settle the matching promises.
export class AppServer {
  private sequence = 0;
  private pending = new Map<number, { resolve(value: Fields): void; reject(error: Error): void }>();
  private stopped = false;
  onNotification?: (method: string, params: Fields) => void;
  onRequest?: (method: string, params: Fields) => Promise<Fields>;
  onDisconnect?: () => void;

  constructor(private readonly child: ChildProcessWithoutNullStreams) {
    const lines = createInterface({ input: child.stdout });
    const stop = () => {
      if (this.stopped) return;
      this.stopped = true;
      for (const pending of this.pending.values()) pending.reject(new Error('Codex disconnected.'));
      this.pending.clear();
      this.onDisconnect?.();
    };
    child.once('error', stop);
    child.stdin.once('error', stop);
    // A turn/start response and its first notifications can share a data
    // chunk. Yield between frames so the response handler binds the turn ID.
    const consume = async () => {
      for await (const line of lines) {
        if (this.stopped) break;
        if (!line.trim()) continue;
        this.receive(fields(JSON.parse(line)));
      }
    };
    void consume().then(stop, stop);
  }

  private send(frame: Fields) {
    if (!this.stopped && !this.child.stdin.writableEnded) {
      this.child.stdin.write(JSON.stringify(frame) + '\n');
    }
  }

  private receive({ id, method, params, result, error }: Fields) {
    if (typeof method === 'string') {
      const payload = fields(params ?? {});
      if (id === undefined) return this.onNotification?.(method, payload);
      if (typeof id !== 'number' && typeof id !== 'string') throw new Error('Invalid request ID.');
      void this.answer(id, method, payload);
      return;
    }
    if (typeof id !== 'number') return;
    const request = this.pending.get(id);
    if (!request) return;
    if (error) {
      request.reject(fields(error).code === -32000 ? RequestError.authRequired() : new Error('Codex request failed.'));
    } else {
      request.resolve(fields(result ?? {}));
    }
    this.pending.delete(id);
  }

  private async answer(id: Id, method: string, params: Fields) {
    try {
      if (!this.onRequest) throw new Error();
      const result = await this.onRequest(method, params);
      this.send({ id, result });
    } catch {
      this.send({ id, error: { code: -32601, message: 'Unsupported request.' } });
    }
  }

  request(method: string, params: Fields): Promise<Fields> {
    return new Promise((resolve, reject) => {
      if (this.stopped) throw new Error('Codex disconnected.');
      const id = ++this.sequence;
      this.pending.set(id, { resolve, reject });
      this.send({ id, method, params });
    });
  }

  async initialize(capabilities?: { experimentalApi: true; requestAttestation: false }) {
    const result = await this.request('initialize', {
      clientInfo: { name: 'factory_external_acp', title: 'Factory External ACP', version: '0.5.5' },
      capabilities,
    });
    identifier(result.userAgent);
    this.send({ method: 'initialized' });
  }
}
