/**
 * Cloudflare microVM sandbox.
 *
 * Each project session gets its own Cloudflare Container (a lightweight VM
 * managed by a Durable Object, see infra/cloudflare). This module is the
 * host-side client: it implements the AI SDK `HarnessV1NetworkSandboxSession`
 * contract over the gateway Worker's HTTP API, so every `@ai-sdk/harness-*`
 * adapter can run inside it unchanged. Bridge ports are reached through the
 * Worker, which proxies HTTP and WebSocket traffic into the container.
 */
import type { SandboxAcquireOptions, SandboxConfig, SandboxPlugin, SandboxSession } from '@/core/types';

type Config = { baseUrl: string; token: string };

function config(c: SandboxConfig): Config {
  const baseUrl = c.url?.replace(/\/$/, '');
  const token = c.token;
  if (!baseUrl || !token) throw new Error('Cloudflare is not set up yet: add the gateway URL and token in Environments → Providers');
  return { baseUrl, token };
}

class CloudflareSandboxClient {
  constructor(
    private readonly cfg: Config,
    readonly id: string,
  ) {}

  url(path: string, query?: Record<string, string>) {
    const u = new URL(`${this.cfg.baseUrl}/v1/sandboxes/${encodeURIComponent(this.id)}${path}`);
    for (const [k, v] of Object.entries(query ?? {})) u.searchParams.set(k, v);
    return u.toString();
  }

  get authHeaders() {
    return { authorization: `Bearer ${this.cfg.token}` };
  }

  async call(path: string, init: RequestInit & { query?: Record<string, string> } = {}) {
    const { query, ...rest } = init;
    const res = await fetch(this.url(path, query), {
      ...rest,
      headers: { ...this.authHeaders, ...(rest.headers ?? {}) },
    });
    return res;
  }

  async json<T>(path: string, init: RequestInit & { query?: Record<string, string> } = {}): Promise<T> {
    const res = await this.call(path, {
      ...init,
      headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
    });
    if (!res.ok) throw new Error(`Cloudflare sandbox ${path} failed: ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  }
}

function decodeB64(s: string): Uint8Array {
  return Uint8Array.from(Buffer.from(s, 'base64'));
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function createSession(
  client: CloudflareSandboxClient,
  info: { cwd: string; ports: number[] },
): SandboxSession {
  const cwd = info.cwd;
  let ports = [...info.ports];
  const abs = (p: string) => (p.startsWith('/') ? p : `${cwd}/${p}`);

  const readBinaryFile = async ({ path }: { path: string }) => {
    const res = await client.call('/files', { query: { path: abs(path) } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`read ${path}: ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  };

  const writeBinaryFile = async ({ path, content }: { path: string; content: Uint8Array }) => {
    const res = await client.call('/files', {
      method: 'PUT',
      query: { path: abs(path) },
      body: Buffer.from(content),
    });
    if (!res.ok) throw new Error(`write ${path}: ${res.status} ${await res.text()}`);
  };

  const spawn = async (opts: {
    command: string;
    workingDirectory?: string;
    env?: Record<string, string>;
    abortSignal?: AbortSignal;
    stdin?: boolean;
  }) => {
    if (opts.stdin) throw new Error('Cloudflare sandbox spawn does not support stdin over HTTP');
    const controller = new AbortController();
    opts.abortSignal?.addEventListener('abort', () => controller.abort(opts.abortSignal?.reason));
    const res = await client.call('/spawn', {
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

  const description = [
      `Cloudflare Container microVM "${client.id}" (Linux, isolated per project session).`,
      `Working directory: ${cwd}. Harness CLIs (claude, codex, copilot, opencode) are preinstalled.`,
  ].join('\n');

  // File + process surface only – what `restricted()` hands to tools.
  type Base = ReturnType<SandboxSession['restricted']>;
  const base: Base = {
    description,
    run: async ({ command, workingDirectory, env }: { command: string; workingDirectory?: string; env?: Record<string, string> }) =>
      client.json('/exec', {
        method: 'POST',
        body: JSON.stringify({ command, cwd: workingDirectory ? abs(workingDirectory) : cwd, env }),
      }),
    spawn: spawn as Base['spawn'],

    readFile: async ({ path }) => {
      const res = await client.call('/files', { query: { path: abs(path) } });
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
    writeTextFile: async ({ path, content }) =>
      writeBinaryFile({ path, content: new TextEncoder().encode(content) }),
    stat: async ({ path }) => {
      const res = await client.call('/stat', { query: { path: abs(path) } });
      if (res.status === 404) return null;
      return (await res.json()) as { type: 'file' | 'directory' | 'other'; size: number };
    },
    listDirectory: async ({ path }) => {
      const res = await client.call('/list', { query: { path: abs(path) } });
      if (res.status === 404) return null;
      return (await res.json()) as any;
    },
    deleteFile: async ({ path }) => {
      const res = await client.json<{ deleted: boolean }>('/files', {
        method: 'DELETE',
        query: { path: abs(path) },
      });
      return res.deleted;
    },
  };

  const session: SandboxSession = {
    ...base,
    id: client.id,
    defaultWorkingDirectory: cwd,
    get ports() {
      return ports;
    },
    restricted: () => base,
    setPorts: async (next: ReadonlyArray<number>) => {
      for (const port of next.filter((p) => !ports.includes(p))) {
        await client.json('/ports', { method: 'POST', body: JSON.stringify({ port }) });
      }
      ports = [...next];
    },
    getPortEndpoint: async ({ port, protocol }) => {
      if (!ports.includes(port)) {
        await client.json('/ports', { method: 'POST', body: JSON.stringify({ port }) });
        ports = [...ports, port];
      }
      const http = client.url(`/ports/${port}`);
      const url = protocol === 'ws' ? http.replace(/^http/, 'ws') : http;
      return { url, headers: client.authHeaders };
    },
    getPortUrl: async ({ port, protocol }) => {
      const http = client.url(`/ports/${port}`);
      return protocol === 'ws' ? http.replace(/^http/, 'ws') : http;
    },
    stop: async () => {
      await client.call('/stop', { method: 'POST' });
    },
    destroy: async () => {
      await client.call('', { method: 'DELETE' });
    },
  };

  return session;
}

export const cloudflareSandbox: SandboxPlugin = {
  id: 'cloudflare',
  name: 'Cloudflare',
  tagline: 'Tiny VMs on Cloudflare’s network. Boot in seconds, sleep when idle.',
  description:
    'One Cloudflare Container (lightweight VM behind a Durable Object) per project session, with agent CLIs preinstalled. Deploy infra/cloudflare once, then paste its URL and token here.',
  kind: 'microvm',
  isolation: 'VM per project',
  fields: [
    { name: 'url', label: 'Gateway URL', placeholder: 'https://harnessengine-sandbox.<you>.workers.dev', env: 'CLOUDFLARE_SANDBOX_URL' },
    { name: 'token', label: 'Gateway token', secret: true, env: 'CLOUDFLARE_SANDBOX_TOKEN', help: 'The GATEWAY_TOKEN secret you set with wrangler.' },
  ],
  status(c) {
    return c.url && c.token ? { ready: true } : { ready: false, reason: 'Add the gateway URL and token' };
  },
  async create(options: SandboxAcquireOptions, c) {
    const client = new CloudflareSandboxClient(config(c), options.sandboxId);
    const info = await client.json<{ cwd: string; ports: number[]; created: boolean }>('', {
      method: 'PUT',
      body: JSON.stringify({ env: options.env ?? {}, ports: options.ports ?? [] }),
    });
    const session = createSession(client, info);
    // `created` = the container booted from a clean image (first start, or
    // after a stop/idle timeout, which wipes the disk): bootstrap and
    // re-provision.
    if (info.created && options.bootstrap) {
      await options.bootstrap.prepare({ session, abortSignal: options.abortSignal });
    }
    return Object.assign(session, { meta: { fresh: info.created } });
  },
  async resume({ sandboxId }, c) {
    const client = new CloudflareSandboxClient(config(c), sandboxId);
    const info = await client.json<{ cwd: string; ports: number[]; created?: boolean }>('', { method: 'GET' });
    return Object.assign(createSession(client, info), { meta: { fresh: !!info.created } });
  },
  lifecycle: {
    async stop(id, c) {
      await new CloudflareSandboxClient(config(c), id).json('/stop', { method: 'POST' });
    },
    async start(id, c) {
      await new CloudflareSandboxClient(config(c), id).json('', { method: 'PUT', body: '{}' });
    },
    async snapshot(id, c, _ctx, name) {
      return new CloudflareSandboxClient(config(c), id).json('/snapshots', { method: 'POST', body: JSON.stringify({ name }) });
    },
    async restore(id, c, _ctx, snapshotId) {
      await new CloudflareSandboxClient(config(c), id).json('/restore', { method: 'POST', body: JSON.stringify({ snapshotId }) });
    },
    async destroy(id, c) {
      await new CloudflareSandboxClient(config(c), id).json('', { method: 'DELETE' });
    },
  },
};
