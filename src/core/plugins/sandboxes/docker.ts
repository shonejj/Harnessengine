/**
 * Docker: one container per project, started from the project template's
 * pre-baked image (e.g. mcr.microsoft.com/dotnet/sdk:8.0 + Node.js for the
 * agent bridge). Everything goes through `docker exec`, so it works with a
 * local daemon or a remote one (DOCKER_HOST=ssh://user@server).
 */
import { execFile, spawn as nodeSpawn, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import type { SandboxConfig, SandboxPlugin, SandboxSession, TemplatePlugin } from '@/core/types';
import { freePort } from './local-session';

const execFileP = promisify(execFile);
const WORKDIR = '/workspace';
const BRIDGE_PORT = 4000;

const dockerEnv = (c: SandboxConfig) => ({ ...process.env, ...(c.host ? { DOCKER_HOST: c.host } : {}) });

async function docker(c: SandboxConfig, args: string[], input?: Uint8Array) {
  if (input) {
    return new Promise<{ code: number; stdout: Buffer; stderr: string }>((res, rej) => {
      const p = nodeSpawn('docker', args, { env: dockerEnv(c) });
      const out: Buffer[] = [];
      let err = '';
      p.stdout.on('data', (d: Buffer) => out.push(d));
      p.stderr.on('data', (d: Buffer) => (err += d));
      p.on('error', rej);
      p.on('close', (code) => res({ code: code ?? 1, stdout: Buffer.concat(out), stderr: err }));
      p.stdin.end(Buffer.from(input));
    });
  }
  try {
    const r = await execFileP('docker', args, { env: dockerEnv(c), maxBuffer: 64 * 1024 * 1024, encoding: 'buffer' });
    return { code: 0, stdout: r.stdout as Buffer, stderr: r.stderr.toString() };
  } catch (e: any) {
    return { code: typeof e.code === 'number' ? e.code : 1, stdout: (e.stdout as Buffer) ?? Buffer.alloc(0), stderr: e.stderr?.toString() ?? String(e.message) };
  }
}

async function must(c: SandboxConfig, args: string[]) {
  const r = await docker(c, args);
  if (r.code !== 0) throw new Error(`docker ${args[0]} failed: ${r.stderr.trim().slice(-400)}`);
  return r.stdout.toString().trim();
}

/** Corporate-proxy passthrough: forward the host's proxy variables into containers. */
function proxyArgs(c: SandboxConfig) {
  if (c.network !== 'host') return [];
  return ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy']
    .filter((k) => process.env[k])
    .flatMap((k) => ['-e', `${k}=${process.env[k]}`]);
}

/**
 * Template image + Node.js/pnpm/git (needed by the agent bridges). Built once
 * and cached by Docker. If the host trusts an extra CA (NODE_EXTRA_CA_CERTS,
 * e.g. a TLS-inspecting proxy) it is trusted inside the image too.
 */
export function dockerfileFor(base: string, extraCa: boolean) {
  const CA = '/usr/local/share/ca-certificates/harnessengine-extra.crt';
  const BUNDLE = '/etc/ssl/certs/ca-certificates.crt';
  return [
    'FROM node:22-bookworm-slim AS node',
    `FROM ${base}`,
    'USER root',
    ...(extraCa ? [`COPY extra-ca.crt ${CA}`] : []),
    'RUN (command -v git && command -v curl && test -f ' + BUNDLE + ') >/dev/null || (apt-get update -qq && apt-get install -y -qq git curl ca-certificates && rm -rf /var/lib/apt/lists/*)',
    ...(extraCa ? ['RUN update-ca-certificates >/dev/null', `ENV NODE_EXTRA_CA_CERTS=${CA} SSL_CERT_FILE=${BUNDLE} REQUESTS_CA_BUNDLE=${BUNDLE} PIP_CERT=${BUNDLE}`] : []),
    ...(base.startsWith('node:')
      ? []
      : [
          'COPY --from=node /usr/local/bin/node /usr/local/bin/node',
          'COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules',
          'RUN ln -sf ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm && ln -sf ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx',
        ]),
    'RUN npm install -g pnpm@10 --loglevel=error --no-audit --no-fund',
    'ENV IS_SANDBOX=1 DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1',
    `WORKDIR ${WORKDIR}`,
    'CMD ["sleep", "infinity"]',
  ].join('\n');
}

export async function ensureImage(c: SandboxConfig, template: TemplatePlugin, version: string) {
  const base = template.image?.(version) ?? 'node:22-bookworm';
  const ca = process.env.NODE_EXTRA_CA_CERTS && existsSync(process.env.NODE_EXTRA_CA_CERTS) ? process.env.NODE_EXTRA_CA_CERTS : null;
  const dockerfile = dockerfileFor(base, !!ca);
  // The tag carries a hash of the recipe, so changing it rebuilds the image.
  const tag = `harnessengine/${template.id}:${version}-${createHash('sha256').update(dockerfile).digest('hex').slice(0, 8)}`;
  if ((await docker(c, ['image', 'inspect', tag])).code === 0) return tag;
  const ctx = mkdtempSync(join(tmpdir(), 'he-image-'));
  try {
    if (ca) copyFileSync(ca, join(ctx, 'extra-ca.crt'));
    writeFileSync(join(ctx, 'Dockerfile'), dockerfile);
    const r = await docker(c, ['build', '-t', tag, ...(c.network === 'host' ? ['--network', 'host'] : []), ctx]);
    if (r.code !== 0) throw new Error(`Building the ${template.name} image failed: ${r.stderr.trim().slice(-600)}`);
    return tag;
  } finally {
    rmSync(ctx, { recursive: true, force: true });
  }
}

const containerName = (sandboxId: string) => sandboxId.replace(/[^\w.-]/g, '_').slice(0, 63);

function session(c: SandboxConfig, name: string, port: number, mode: 'host' | 'bridge'): SandboxSession {
  const execArgs = (o: { workingDirectory?: string; env?: Record<string, string>; stdin?: boolean }) => [
    'exec',
    ...(o.stdin ? ['-i'] : []),
    '-w',
    o.workingDirectory ? (o.workingDirectory.startsWith('/') ? o.workingDirectory : `${WORKDIR}/${o.workingDirectory}`) : WORKDIR,
    ...Object.entries(o.env ?? {}).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
    name,
  ];

  const readBinaryFile = async ({ path }: { path: string }) => {
    const r = await docker(c, [...execArgs({}), 'cat', '--', path]);
    return r.code === 0 ? new Uint8Array(r.stdout) : null;
  };
  const writeBinaryFile = async ({ path, content }: { path: string; content: Uint8Array }) => {
    const r = await docker(c, [...execArgs({ stdin: true }), 'sh', '-c', 'mkdir -p "$(dirname "$1")" && cat > "$1"', 'sh', path], content);
    if (r.code !== 0) throw new Error(`write ${path}: ${r.stderr}`);
  };

  const base: ReturnType<SandboxSession['restricted']> = {
    description: `Docker container ${name} (isolated Linux environment, working directory ${WORKDIR}).`,
    run: async ({ command, workingDirectory, env }) => {
      const r = await docker(c, [...execArgs({ workingDirectory, env }), 'bash', '-lc', command]);
      return { exitCode: r.code, stdout: r.stdout.toString(), stderr: r.stderr };
    },
    spawn: (async (o: { command: string; workingDirectory?: string; env?: Record<string, string>; abortSignal?: AbortSignal; stdin?: boolean }) => {
      const child = nodeSpawn('docker', [...execArgs(o), 'bash', '-lc', o.command], { env: dockerEnv(c), signal: o.abortSignal });
      const exited = new Promise<{ exitCode: number }>((res, rej) => {
        child.on('error', rej);
        child.on('close', (code) => res({ exitCode: code ?? 1 }));
      });
      exited.catch(() => {});
      if (!o.stdin) child.stdin.end();
      return {
        pid: child.pid,
        stdout: Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
        stderr: Readable.toWeb(child.stderr) as ReadableStream<Uint8Array>,
        ...(o.stdin ? { stdin: Writable.toWeb(child.stdin) as WritableStream<Uint8Array> } : {}),
        wait: () => exited,
        kill: async () => void child.kill(),
      };
    }) as ReturnType<SandboxSession['restricted']>['spawn'],
    readFile: async ({ path }) => {
      const bytes = await readBinaryFile({ path });
      return bytes ? (new Response(bytes).body as ReadableStream<Uint8Array>) : null;
    },
    readBinaryFile,
    readTextFile: async ({ path }) => {
      const bytes = await readBinaryFile({ path });
      return bytes ? new TextDecoder().decode(bytes) : null;
    },
    writeFile: async ({ path, content }) => writeBinaryFile({ path, content: new Uint8Array(await new Response(content).arrayBuffer()) }),
    writeBinaryFile,
    writeTextFile: ({ path, content }) => writeBinaryFile({ path, content: new TextEncoder().encode(content) }),
    stat: async ({ path }) => {
      const r = await docker(c, [...execArgs({}), 'stat', '-L', '-c', '%F|%s', '--', path]);
      if (r.code !== 0) return null;
      const [kind, size] = r.stdout.toString().trim().split('|');
      return { type: kind.includes('regular') ? 'file' : kind === 'directory' ? 'directory' : 'other', size: Number(size) };
    },
    listDirectory: async ({ path }) => {
      const r = await docker(c, [...execArgs({}), 'find', path, '-mindepth', '1', '-maxdepth', '1', '-printf', '%f\\t%y\\n']);
      if (r.code !== 0) return null;
      const types: Record<string, 'file' | 'directory' | 'symlink'> = { f: 'file', d: 'directory', l: 'symlink' };
      return r.stdout.toString().split('\n').filter(Boolean).map((l) => {
        const [n, t] = l.split('\t');
        return { name: n, type: types[t] ?? 'other' };
      });
    },
    deleteFile: async ({ path }) => (await docker(c, [...execArgs({}), 'rm', '--', path])).code === 0,
  };

  return {
    ...base,
    id: name,
    defaultWorkingDirectory: WORKDIR,
    ports: [port],
    restricted: () => base,
    getPortEndpoint: async ({ port: p, protocol }) => {
      if (mode === 'host') return { url: `${protocol ?? 'http'}://127.0.0.1:${p}` };
      const mapped = (await must(c, ['port', name, `${p}/tcp`])).split('\n')[0].replace('0.0.0.0', '127.0.0.1');
      return { url: `${protocol ?? 'http'}://${mapped}` };
    },
    getPortUrl: async ({ port: p, protocol }) => `${protocol ?? 'http'}://127.0.0.1:${p}`,
    stop: async () => void (await docker(c, ['stop', '-t', '5', name])),
    destroy: async () => void (await docker(c, ['rm', '-f', name])),
  };
}

async function inspect(c: SandboxConfig, name: string) {
  const r = await docker(c, ['inspect', '-f', '{{.State.Running}}|{{index .Config.Labels "harnessengine.port"}}|{{index .Config.Labels "harnessengine.network"}}', name]);
  if (r.code !== 0) return null;
  const [running, port, network] = r.stdout.toString().trim().split('|');
  return { running: running === 'true', port: Number(port), network: (network || 'bridge') as 'host' | 'bridge' };
}

async function attach(c: SandboxConfig, name: string) {
  const info = await inspect(c, name);
  if (!info) return null;
  if (!info.running) await must(c, ['start', name]);
  return session(c, name, info.port, info.network);
}

async function run(c: SandboxConfig, name: string, image: string, env: Record<string, string> = {}) {
  const network = c.network === 'host' ? 'host' : 'bridge';
  const port = network === 'host' ? await freePort() : BRIDGE_PORT;
  await must(c, [
    'run', '-d', '--name', name,
    '--label', 'harnessengine=1', '--label', `harnessengine.port=${port}`, '--label', `harnessengine.network=${network}`,
    ...(network === 'host' ? ['--network', 'host'] : ['-p', `127.0.0.1::${BRIDGE_PORT}`]),
    ...(c.memory ? ['--memory', c.memory] : []),
    ...(c.cpus ? ['--cpus', c.cpus] : []),
    ...proxyArgs(c),
    ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
    '-w', WORKDIR, image, 'sleep', 'infinity',
  ]);
  return session(c, name, port, network);
}

let probe: { at: number; ok: boolean; error?: string } | undefined;
function dockerAvailable(c: SandboxConfig) {
  if (!probe || Date.now() - probe.at > 30_000) {
    const r = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], { env: dockerEnv(c), timeout: 3000, encoding: 'utf8' });
    probe = { at: Date.now(), ok: r.status === 0, error: (r.stderr || r.error?.message || '').trim().split('\n')[0] };
  }
  return probe;
}

export const dockerSandbox: SandboxPlugin = {
  id: 'docker',
  name: 'Docker',
  tagline: 'An isolated container per project, built from the template’s ready-made image.',
  description:
    'Runs each project in its own container on this host (or any Docker host). Templates use pre-baked images such as the official .NET SDK, Python and Go images, so the toolchain is ready instantly.',
  kind: 'container',
  isolation: 'Container per project',
  fields: [
    { name: 'host', label: 'Docker host', optional: true, placeholder: 'unix:///var/run/docker.sock or ssh://user@server', env: 'DOCKER_HOST' },
    { name: 'network', label: 'Network mode', optional: true, placeholder: 'bridge', help: '“host” shares the host network (use behind a corporate proxy).', env: 'DOCKER_NETWORK' },
    { name: 'memory', label: 'Memory limit', optional: true, placeholder: '8g', help: 'Agent bootstraps need several GB; leave empty for no limit.' },
    { name: 'cpus', label: 'CPU limit', optional: true, placeholder: '2' },
  ],
  status(c) {
    const p = dockerAvailable(c);
    return p.ok ? { ready: true } : { ready: false, reason: `Docker is not reachable${p.error ? `: ${p.error}` : ''}` };
  },
  async create({ sandboxId, stack, bootstrap, abortSignal }, c) {
    const name = containerName(sandboxId);
    const existing = await attach(c, name);
    if (existing) return Object.assign(existing, { meta: { fresh: false } });
    const { builtinTemplates } = await import('@/core/plugins/templates');
    const tpl = stack ?? { template: builtinTemplates.find((t) => t.id === 'blank')!, version: 'latest' };
    const image = await ensureImage(c, tpl.template, tpl.version);
    const s = await run(c, name, image, stack?.template.env?.(stack.version));
    if (bootstrap) await bootstrap.prepare({ session: s, abortSignal });
    return Object.assign(s, { meta: { fresh: true } });
  },
  async resume({ sandboxId }, c) {
    const s = await attach(c, containerName(sandboxId));
    if (!s) throw new Error('container not found');
    return s;
  },
  lifecycle: {
    async stop(id, c) {
      await must(c, ['stop', '-t', '5', containerName(id)]);
    },
    async start(id, c) {
      await must(c, ['start', containerName(id)]);
    },
    async snapshot(id, c, _ctx, name) {
      const tag = `harnessengine-snapshots/${containerName(id).toLowerCase()}:${Date.now()}`;
      await must(c, ['commit', containerName(id), tag]);
      const size = Number(await must(c, ['image', 'inspect', '-f', '{{.Size}}', tag]).catch(() => '0'));
      return { id: tag, name, createdAt: new Date().toISOString(), size };
    },
    async restore(id, c, _ctx, snapshotId) {
      if (!snapshotId.startsWith('harnessengine-snapshots/') || (await docker(c, ['image', 'inspect', snapshotId])).code !== 0) {
        throw new Error('Snapshot image not found');
      }
      const name = containerName(id);
      const info = await inspect(c, name);
      await docker(c, ['rm', '-f', name]);
      await run({ ...c, network: info?.network === 'host' ? 'host' : c.network }, name, snapshotId);
    },
    async destroy(id, c) {
      await docker(c, ['rm', '-f', containerName(id)]);
    },
  },
};
