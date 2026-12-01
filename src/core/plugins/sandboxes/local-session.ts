/**
 * A HarnessV1NetworkSandboxSession backed by a folder on the current machine.
 *
 * Used by the "This machine" provider and by the server agent. Every process
 * runs with:
 *  - cwd = the project workspace,
 *  - HOME = a private per-project folder (agent CLIs keep logins, caches and
 *    skills there, so they never read or write the host user's ~/.claude etc.),
 *  - an allow-listed environment (the host's secrets are never inherited).
 * It is not a security boundary against a hostile agent – use a VM/container
 * provider for that – but it prevents accidental leaks.
 */
import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import * as fs from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { Readable, Writable } from 'node:stream';
import type { SandboxSession } from '@/core/types';

const PASS_THROUGH = [
  'PATH', 'LANG', 'LC_ALL', 'TZ', 'TERM', 'USER', 'LOGNAME',
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy',
  'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'REQUESTS_CA_BUNDLE', 'CURL_CA_BUNDLE',
];

export function baseEnv(home: string, extra: Record<string, string> = {}) {
  const env: Record<string, string> = {};
  for (const k of PASS_THROUGH) if (process.env[k]) env[k] = process.env[k]!;
  return {
    ...env,
    HOME: home,
    SHELL: '/bin/bash',
    // Tells agent CLIs they run inside a workspace sandbox (Claude Code
    // otherwise refuses non-interactive permissions when running as root).
    IS_SANDBOX: '1',
    TERM: env.TERM ?? 'xterm-256color',
    // Share download caches between projects; they hold no credentials.
    npm_config_cache: resolve(home, '..', '..', 'cache', 'npm'),
    PIP_CACHE_DIR: resolve(home, '..', '..', 'cache', 'pip'),
    ...extra,
  };
}

export function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = createServer();
    s.unref();
    s.on('error', rej);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => res(port));
    });
  });
}

function exitCode(code: number | null, signal: NodeJS.Signals | null) {
  return code ?? (signal ? 128 + 15 : 0);
}

/**
 * @param id        stable session id
 * @param cwd       workspace folder (the agent's working directory)
 * @param home      private HOME for processes in this workspace
 * @param env       extra env for every process (e.g. template PATH additions)
 */
export function createLocalSession(opts: { id: string; cwd: string; home: string; ports: number[]; env?: Record<string, string>; label?: string }): SandboxSession {
  const { id, cwd, home } = opts;
  mkdirSync(cwd, { recursive: true });
  mkdirSync(home, { recursive: true });
  const children = new Set<ChildProcess>();
  const abs = (p: string) => (isAbsolute(p) ? p : resolve(cwd, p));

  const start = (o: { command: string; workingDirectory?: string; env?: Record<string, string>; abortSignal?: AbortSignal; stdin?: boolean }) => {
    const child: ChildProcess = nodeSpawn('/bin/bash', ['-lc', o.command], {
      cwd: o.workingDirectory ? abs(o.workingDirectory) : cwd,
      // GIT_CEILING_DIRECTORIES: git must never walk up into a repo that
      // happens to contain the workspace folder (e.g. the dashboard's own).
      env: baseEnv(home, { GIT_CEILING_DIRECTORIES: dirname(cwd), ...opts.env, ...o.env }) as unknown as NodeJS.ProcessEnv,
      signal: o.abortSignal,
      stdio: [o.stdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
    children.add(child);
    child.on('close', () => children.delete(child));
    return child;
  };

  const readBinaryFile = async ({ path }: { path: string }) => {
    try {
      return new Uint8Array(await fs.readFile(abs(path)));
    } catch (e: any) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  };
  const writeBinaryFile = async ({ path, content }: { path: string; content: Uint8Array }) => {
    await fs.mkdir(dirname(abs(path)), { recursive: true });
    await fs.writeFile(abs(path), content);
  };

  const base: ReturnType<SandboxSession['restricted']> = {
    description: opts.label ?? `Workspace folder ${cwd} on this machine.`,
    run: ({ command, workingDirectory, env, abortSignal }) =>
      new Promise((res, rej) => {
        const child = start({ command, workingDirectory, env, abortSignal });
        const out: Buffer[] = [];
        const err: Buffer[] = [];
        child.stdout!.on('data', (d: Buffer) => out.push(d));
        child.stderr!.on('data', (d: Buffer) => err.push(d));
        child.on('error', rej);
        child.on('close', (code, signal) =>
          res({ exitCode: exitCode(code, signal), stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() }),
        );
      }),
    spawn: (async (o: { command: string; workingDirectory?: string; env?: Record<string, string>; abortSignal?: AbortSignal; stdin?: boolean }) => {
      const child = start(o);
      const exited = new Promise<{ exitCode: number }>((res, rej) => {
        child.on('error', rej);
        child.on('close', (code, signal) => res({ exitCode: exitCode(code, signal) }));
      });
      exited.catch(() => {});
      return {
        pid: child.pid,
        stdout: Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>,
        stderr: Readable.toWeb(child.stderr!) as ReadableStream<Uint8Array>,
        ...(o.stdin ? { stdin: Writable.toWeb(child.stdin!) as WritableStream<Uint8Array> } : {}),
        wait: () => exited,
        kill: async () => void child.kill(),
      };
    }) as ReturnType<SandboxSession['restricted']>['spawn'],
    readFile: async ({ path }) => {
      const bytes = await readBinaryFile({ path });
      return bytes ? (new Response(bytes).body as ReadableStream<Uint8Array>) : null;
    },
    readBinaryFile,
    readTextFile: async ({ path, startLine, endLine }) => {
      const bytes = await readBinaryFile({ path });
      if (!bytes) return null;
      const text = new TextDecoder().decode(bytes);
      if (!startLine && !endLine) return text;
      const lines = text.split('\n');
      return lines.slice((startLine ?? 1) - 1, endLine ?? lines.length).join('\n');
    },
    writeFile: async ({ path, content }) => writeBinaryFile({ path, content: new Uint8Array(await new Response(content).arrayBuffer()) }),
    writeBinaryFile,
    writeTextFile: ({ path, content }) => writeBinaryFile({ path, content: new TextEncoder().encode(content) }),
    stat: async ({ path }) => {
      try {
        const s = await fs.stat(abs(path));
        return { type: s.isFile() ? 'file' : s.isDirectory() ? 'directory' : 'other', size: s.size };
      } catch {
        return null;
      }
    },
    listDirectory: async ({ path }) => {
      try {
        const entries = await fs.readdir(abs(path), { withFileTypes: true });
        return entries.map((e) => ({ name: e.name, type: e.isFile() ? 'file' : e.isDirectory() ? 'directory' : e.isSymbolicLink() ? 'symlink' : 'other' }));
      } catch {
        return null;
      }
    },
    deleteFile: async ({ path }) => {
      try {
        await fs.rm(abs(path));
        return true;
      } catch {
        return false;
      }
    },
  };

  const stop = async () => {
    for (const c of children) c.kill('SIGTERM');
    children.clear();
  };

  return {
    ...base,
    id,
    defaultWorkingDirectory: cwd,
    ports: opts.ports,
    restricted: () => base,
    getPortEndpoint: async ({ port, protocol }) => ({ url: `${protocol ?? 'http'}://127.0.0.1:${port}` }),
    getPortUrl: async ({ port, protocol }) => `${protocol ?? 'http'}://127.0.0.1:${port}`,
    stop,
    destroy: stop,
  };
}
