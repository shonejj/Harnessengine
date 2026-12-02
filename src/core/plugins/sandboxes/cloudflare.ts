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
import { createHttpSession } from './http-session';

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

function createSession(client: CloudflareSandboxClient, info: { cwd: string; ports: number[] }): SandboxSession {
  return createHttpSession((path, init) => client.call(path, init), {
    id: client.id,
    cwd: info.cwd,
    ports: info.ports,
    description: [
      `Cloudflare Container microVM "${client.id}" (Linux, isolated per project session).`,
      `Working directory: ${info.cwd}. Harness CLIs (claude, codex, copilot, opencode) are preinstalled.`,
    ].join('\n'),
    exposePort: async (port) => void (await client.json('/ports', { method: 'POST', body: JSON.stringify({ port }) })),
    portEndpoint: async (port, protocol) => {
      const http = client.url(`/ports/${port}`);
      return { url: protocol === 'ws' ? http.replace(/^http/, 'ws') : http, headers: client.authHeaders };
    },
    stop: async () => void (await client.call('/stop', { method: 'POST' })),
    destroy: async () => void (await client.call('', { method: 'DELETE' })),
  });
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
