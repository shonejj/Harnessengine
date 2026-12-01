/**
 * Harnessengine sandbox gateway (Cloudflare Worker + Containers).
 *
 * Every project session maps to one `Sandbox` Durable Object, which owns one
 * Cloudflare Container – a lightweight VM that boots in seconds and stops when
 * idle. The Next.js app talks to this Worker over HTTP (see
 * src/core/sandboxes/cloudflare.ts), which is enough to satisfy the AI SDK
 * `HarnessV1NetworkSandboxSession` contract:
 *
 *   PUT    /v1/sandboxes/:id                 create / ensure running   → { cwd, ports, created }
 *   GET    /v1/sandboxes/:id                 describe (resume)
 *   DELETE /v1/sandboxes/:id                 destroy VM
 *   POST   /v1/sandboxes/:id/stop            stop VM
 *   POST   /v1/sandboxes/:id/snapshots       { name } – snapshot the whole container disk
 *   POST   /v1/sandboxes/:id/restore         { snapshotId } – reboot the VM from a snapshot
 *   POST   /v1/sandboxes/:id/exec            run to completion          → { exitCode, stdout, stderr }
 *   POST   /v1/sandboxes/:id/spawn           stream NDJSON {s,d} … {exit}
 *   GET|PUT|DELETE /v1/sandboxes/:id/files?path=
 *   GET    /v1/sandboxes/:id/stat?path=      GET /v1/sandboxes/:id/list?path=
 *   POST   /v1/sandboxes/:id/ports           { port } – mark port exposed
 *   *      /v1/sandboxes/:id/ports/:port/*   HTTP + WebSocket proxy into the VM (harness bridges)
 */
import { DurableObject } from 'cloudflare:workers';
import { Files } from '@cloudflare/sandbox';

interface Env {
  SANDBOX: DurableObjectNamespace<Sandbox>;
  GATEWAY_TOKEN: string;
  IDLE_MINUTES?: string;
}

const CWD = '/workspace';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const b64 = (u8: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
};

export class Sandbox extends DurableObject<Env> {
  private get container() {
    const c = this.ctx.container;
    if (!c) throw new Error('Container binding is not configured');
    return c;
  }

  /** Start the container if needed; true when it booted from the clean image (empty disk). */
  private async ensureRunning(): Promise<boolean> {
    const c = this.container;
    if (c.running) return false;
    let fromImage = true;
    const env = ((await this.ctx.storage.get<Record<string, string>>('env')) ?? {}) as Record<string, string>;
    const image = c.images.sandbox ?? Object.values(c.images)[0];
    const restoreFrom = await this.ctx.storage.get<string>('restoreFrom');
    const base = { enableInternet: true, env: { ...env, HOME: '/home/agent' } };
    if (restoreFrom) {
      c.start({ ...base, containerSnapshot: { id: restoreFrom } });
      await this.ctx.storage.delete('restoreFrom');
      fromImage = false;
    } else {
      c.start({ ...base, image });
    }
    await c.setInactivityTimeout(Number(this.env.IDLE_MINUTES ?? 20) * 60_000);
    // Wait for the init process to accept exec.
    for (let i = 0; i < 50; i++) {
      try {
        const p = await c.exec(['true']);
        if ((await p.exitCode) === 0) break;
      } catch {
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    return fromImage;
  }

  private async exec(command: string, cwd = CWD, env?: Record<string, string>) {
    await this.ensureRunning();
    const p = await this.container.exec(['bash', '-lc', command], { cwd, env });
    const out = await p.output();
    const dec = new TextDecoder();
    return { exitCode: out.exitCode, stdout: dec.decode(out.stdout), stderr: dec.decode(out.stderr) };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const [, , , , action = '', ...rest] = url.pathname.split('/'); // /v1/sandboxes/:id/<action>/...
    const path = url.searchParams.get('path') ?? CWD;
    const files = () => new Files(this.container);

    try {
      switch (`${request.method} ${action}`) {
        case 'PUT ': {
          const body = (await request.json().catch(() => ({}))) as { env?: Record<string, string>; ports?: number[] };
          if (body.env) await this.ctx.storage.put('env', body.env);
          const ports = [...new Set([...((await this.ctx.storage.get<number[]>('ports')) ?? []), ...(body.ports ?? [])])];
          await this.ctx.storage.put('ports', ports);
          // `created` tells the client the disk is empty (first boot, or after a stop/idle timeout).
          const created = await this.ensureRunning();
          await this.ctx.storage.put('created', Date.now());
          return json({ cwd: CWD, ports, created });
        }
        case 'GET ': {
          if (!(await this.ctx.storage.get('created'))) return json({ error: 'not found' }, 404);
          const created = await this.ensureRunning();
          return json({ cwd: CWD, ports: (await this.ctx.storage.get<number[]>('ports')) ?? [], created });
        }
        case 'DELETE ':
          if (this.container.running) await this.container.destroy();
          await this.ctx.storage.deleteAll();
          return json({ ok: true });
        case 'POST stop':
          if (this.container.running) await this.container.destroy();
          return json({ ok: true });

        case 'POST snapshots': {
          const { name } = (await request.json().catch(() => ({}))) as { name?: string };
          await this.ensureRunning();
          const snap = await this.container.snapshotContainer({ name });
          const info = { id: snap.id, name: snap.name ?? name ?? snap.id, size: snap.size, createdAt: new Date().toISOString() };
          const list = (await this.ctx.storage.get<typeof info[]>('snapshots')) ?? [];
          await this.ctx.storage.put('snapshots', [...list, info]);
          return json(info);
        }
        case 'POST restore': {
          const { snapshotId } = (await request.json()) as { snapshotId: string };
          if (this.container.running) await this.container.destroy();
          await this.ctx.storage.put('restoreFrom', snapshotId);
          await this.ensureRunning();
          return json({ ok: true });
        }
        case 'POST exec': {
          const { command, cwd, env } = (await request.json()) as { command: string; cwd?: string; env?: Record<string, string> };
          return json(await this.exec(command, cwd, env));
        }
        case 'POST spawn': {
          const { command, cwd, env } = (await request.json()) as { command: string; cwd?: string; env?: Record<string, string> };
          await this.ensureRunning();
          const proc = await this.container.exec(['bash', '-lc', command], { cwd: cwd ?? CWD, env, stdout: 'pipe', stderr: 'pipe' });
          const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
          const writer = writable.getWriter();
          const enc = new TextEncoder();
          const frame = (o: unknown) => writer.write(enc.encode(JSON.stringify(o) + '\n'));
          request.signal.addEventListener('abort', () => proc.kill(15));
          const pump = async (stream: ReadableStream | null, s: 'out' | 'err') => {
            if (!stream) return;
            for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) await frame({ s, d: b64(chunk) });
          };
          this.ctx.waitUntil(
            (async () => {
              await frame({ pid: proc.pid });
              await Promise.all([pump(proc.stdout, 'out'), pump(proc.stderr, 'err')]);
              await frame({ exit: await proc.exitCode });
              await writer.close();
            })().catch(() => writer.abort()),
          );
          return new Response(readable, { headers: { 'content-type': 'application/x-ndjson' } });
        }

        case 'GET files': {
          await this.ensureRunning();
          try {
            return await files().readFile(path);
          } catch (e: any) {
            return e?.code === 'ENOENT' ? json({ error: 'ENOENT' }, 404) : Promise.reject(e);
          }
        }
        case 'PUT files': {
          await this.ensureRunning();
          const dir = path.slice(0, path.lastIndexOf('/')) || '/';
          await files().mkdir(dir, { recursive: true });
          await files().writeFile(path, new Uint8Array(await request.arrayBuffer()));
          return json({ ok: true });
        }
        case 'DELETE files': {
          await this.ensureRunning();
          try {
            await files().remove(path);
            return json({ deleted: true });
          } catch (e: any) {
            if (e?.code === 'ENOENT') return json({ deleted: false });
            throw e;
          }
        }
        case 'GET stat': {
          await this.ensureRunning();
          try {
            const st = await files().stat(path);
            const type = st.type === 'file' || st.type === 'directory' ? st.type : 'other';
            return json({ type, size: Number(st.size) });
          } catch (e: any) {
            return e?.code === 'ENOENT' ? json({ error: 'ENOENT' }, 404) : Promise.reject(e);
          }
        }
        case 'GET list': {
          await this.ensureRunning();
          try {
            const entries = await files().readDirectory(path);
            return json(entries.map((e: any) => ({ name: e.name, type: e.type })));
          } catch (e: any) {
            return e?.code === 'ENOENT' ? json({ error: 'ENOENT' }, 404) : Promise.reject(e);
          }
        }
        case 'POST ports': {
          const { port } = (await request.json()) as { port: number };
          const ports = new Set((await this.ctx.storage.get<number[]>('ports')) ?? []);
          ports.add(port);
          await this.ctx.storage.put('ports', [...ports]);
          return json({ ports: [...ports] });
        }
      }

      // Port proxy: /v1/sandboxes/:id/ports/:port/<rest>
      if (action === 'ports' && rest.length) {
        const port = Number(rest[0]);
        const allowed = (await this.ctx.storage.get<number[]>('ports')) ?? [];
        if (!allowed.includes(port)) return json({ error: `port ${port} not exposed` }, 403);
        await this.ensureRunning();
        const target = new URL(request.url);
        target.pathname = '/' + rest.slice(1).join('/');
        // `new Request(url, request)` keeps method, body and upgrade headers;
        // spreading a Request copies nothing (its fields are prototype getters).
        const forwarded = new Request(target, request);
        forwarded.headers.delete('authorization');
        return this.container.getTcpPort(port).fetch(forwarded);
      }
      return json({ error: 'not found' }, 404);
    } catch (e: any) {
      return json({ error: String(e?.message ?? e) }, 500);
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health') return json({ ok: true });

    const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!env.GATEWAY_TOKEN || token !== env.GATEWAY_TOKEN) return json({ error: 'unauthorized' }, 401);

    const m = url.pathname.match(/^\/v1\/sandboxes\/([\w.-]{1,128})(\/|$)/);
    if (!m) return json({ error: 'not found' }, 404);
    return env.SANDBOX.getByName(m[1]).fetch(request);
  },
} satisfies ExportedHandler<Env>;
