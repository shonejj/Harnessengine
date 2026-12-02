/**
 * A `SandboxSession` over a small HTTP API that runs next to the sandbox.
 * Two providers speak it: the Cloudflare gateway Worker (infra/cloudflare)
 * and the agent inside every Lambda MicroVM (infra/lambda-microvm/sandbox-agent.mjs).
 *
 *   POST   /exec                 { command, cwd?, env? }   → { exitCode, stdout, stderr }
 *   POST   /spawn                { command, cwd?, env? }   → NDJSON {pid} {s:"out"|"err",d:<b64>} … {exit}
 *   GET|PUT|DELETE /files?path=  raw bytes in and out; GET 404 when missing; DELETE → { deleted }
 *   GET    /stat?path=           { type, size }, 404 when missing
 *   GET    /list?path=           [{ name, type }], 404 when missing
 *
 * Ports, stop and destroy differ per provider and are passed in.
 */
import type { SandboxSession } from '@/core/types';

/** Sends one request to the sandbox API; `path` is one of the routes above. */
export type SandboxApi = (path: string, init?: RequestInit & { query?: Record<string, string> }) => Promise<Response>;

export async function apiJson<T>(api: SandboxApi, path: string, init: RequestInit & { query?: Record<string, string> } = {}): Promise<T> {
  const res = await api(path, { ...init, headers: { 'content-type': 'application/json', ...(init.headers ?? {}) } });
  if (!res.ok) throw new Error(`sandbox ${path || '/'} failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

export interface HttpSessionOptions {
  id: string;
  cwd: string;
  ports: number[];
  description: string;
  /** Make a port reachable; called once for each port not yet in `ports`. */
  exposePort(port: number): Promise<void>;
  /** How to reach an exposed port from this process. */
  portEndpoint(port: number, protocol: 'http' | 'https' | 'ws'): Promise<{ url: string; headers?: Record<string, string> }>;
  stop(): Promise<void>;
  destroy(): Promise<void>;
}

function decodeB64(s: string): Uint8Array {
  return Uint8Array.from(Buffer.from(s, 'base64'));
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function createHttpSession(api: SandboxApi, o: HttpSessionOptions): SandboxSession {
  const cwd = o.cwd;
  let ports = [...o.ports];
  const abs = (p: string) => (p.startsWith('/') ? p : `${cwd}/${p}`);

  const expose = async (port: number) => {
    if (ports.includes(port)) return;
    await o.exposePort(port);
    ports = [...ports, port];
  };

  const readBinaryFile = async ({ path }: { path: string }) => {
    const res = await api('/files', { query: { path: abs(path) } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`read ${path}: ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  };

  const writeBinaryFile = async ({ path, content }: { path: string; content: Uint8Array }) => {
    const res = await api('/files', { method: 'PUT', query: { path: abs(path) }, body: Buffer.from(content) });
    if (!res.ok) throw new Error(`write ${path}: ${res.status} ${await res.text()}`);
  };

  const spawn = async (opts: {
    command: string;
    workingDirectory?: string;
    env?: Record<string, string>;
    abortSignal?: AbortSignal;
    stdin?: boolean;
  }) => {
    if (opts.stdin) throw new Error('This sandbox does not support stdin for spawned processes');
    const controller = new AbortController();
    opts.abortSignal?.addEventListener('abort', () => controller.abort(opts.abortSignal?.reason));
    const res = await api('/spawn', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ command: opts.command, cwd: opts.workingDirectory ? abs(opts.workingDirectory) : cwd, env: opts.env }),
      signal: controller.signal,
    });
    if (!res.ok || !res.body) throw new Error(`spawn failed: ${res.status}`);

    let out!: ReadableStreamDefaultController<Uint8Array>;
    let err!: ReadableStreamDefaultController<Uint8Array>;
    const stdout = new ReadableStream<Uint8Array>({ start: (c) => void (out = c) });
    const stderr = new ReadableStream<Uint8Array>({ start: (c) => void (err = c) });

    // NDJSON frames: {"s":"out"|"err","d":"<b64>"} … {"exit":0,"pid":123}
    let pid: number | undefined;
    const exited = (async () => {
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buf = '';
      let exitCode = 1;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += value;
          let nl;
          while ((nl = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (!line) continue;
            const frame = JSON.parse(line);
            if (frame.pid) pid = frame.pid;
            if (frame.s === 'out') out.enqueue(decodeB64(frame.d));
            else if (frame.s === 'err') err.enqueue(decodeB64(frame.d));
            if (typeof frame.exit === 'number') exitCode = frame.exit;
          }
        }
      } finally {
        out.close();
        err.close();
      }
      return { exitCode };
    })();
    exited.catch(() => {});

    return {
      get pid() {
        return pid;
      },
      stdout,
      stderr,
      wait: () => exited,
      kill: async () => controller.abort(),
    } as any;
  };

  // File + process surface only – what `restricted()` hands to tools.
  type Base = ReturnType<SandboxSession['restricted']>;
  const base: Base = {
    description: o.description,
    run: async ({ command, workingDirectory, env }: { command: string; workingDirectory?: string; env?: Record<string, string> }) =>
      apiJson(api, '/exec', {
        method: 'POST',
        body: JSON.stringify({ command, cwd: workingDirectory ? abs(workingDirectory) : cwd, env }),
      }),
    spawn: spawn as Base['spawn'],

    readFile: async ({ path }) => {
      const res = await api('/files', { query: { path: abs(path) } });
      if (res.status === 404) return null;
      if (!res.ok || !res.body) throw new Error(`read ${path}: ${res.status}`);
      return res.body as ReadableStream<Uint8Array>;
    },
    readBinaryFile,
    readTextFile: async ({ path, encoding, startLine, endLine }) => {
      const bytes = await readBinaryFile({ path });
      if (!bytes) return null;
      const text = new TextDecoder(encoding ?? 'utf-8').decode(bytes);
      if (!startLine && !endLine) return text;
      const lines = text.split('\n');
      return lines.slice((startLine ?? 1) - 1, endLine ?? lines.length).join('\n');
    },
    writeFile: async ({ path, content }) => writeBinaryFile({ path, content: await collect(content) }),
    writeBinaryFile,
    writeTextFile: async ({ path, content }) => writeBinaryFile({ path, content: new TextEncoder().encode(content) }),
    stat: async ({ path }) => {
      const res = await api('/stat', { query: { path: abs(path) } });
      if (res.status === 404) return null;
      return (await res.json()) as { type: 'file' | 'directory' | 'other'; size: number };
    },
    listDirectory: async ({ path }) => {
      const res = await api('/list', { query: { path: abs(path) } });
      if (res.status === 404) return null;
      return (await res.json()) as any;
    },
    deleteFile: async ({ path }) => {
      const res = await apiJson<{ deleted: boolean }>(api, '/files', { method: 'DELETE', query: { path: abs(path) } });
      return res.deleted;
    },
  };

  return {
    ...base,
    id: o.id,
    defaultWorkingDirectory: cwd,
    get ports() {
      return ports;
    },
    restricted: () => base,
    setPorts: async (next: ReadonlyArray<number>) => {
      for (const port of next) await expose(port);
      ports = [...next];
    },
    getPortEndpoint: async ({ port, protocol }) => {
      await expose(port);
      return o.portEndpoint(port, protocol ?? 'http');
    },
    getPortUrl: async ({ port, protocol }) => (await o.portEndpoint(port, protocol ?? 'http')).url,
    stop: () => o.stop(),
    destroy: () => o.destroy(),
  };
}
