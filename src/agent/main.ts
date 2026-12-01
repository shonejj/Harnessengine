/**
 * Harnessengine server agent.
 *
 * Installed on a customer's own VPS / staging server by `install.sh`. It
 * connects *out* to the control plane (no inbound ports), long-polls for
 * commands, runs agent turns locally with the same harness plugins the
 * control plane uses, and reports health metrics.
 *
 * Env: MASTER_URL, ENROLL_TOKEN (first start only), NODE_NAME, WORK_DIR
 */
import { exec as execCb, execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import config from '../../harnessengine.config';
import { createEngine } from '@/core/engine';
import { baseEnv, createLocalSession, freePort } from '@/core/plugins/sandboxes/local-session';
import type { HarnessRunContext, RunEvent, SandboxSession } from '@/core/types';

const AGENT_VERSION = '0.3.0';
/** Same plugins as the control plane (harnessengine.config.ts). */
const engine = createEngine(config);
const sh = promisify(execCb);
const shFile = promisify(execFile);

const MASTER = (process.env.MASTER_URL ?? '').replace(/\/$/, '');
const WORK_DIR = resolve(process.env.WORK_DIR ?? join(os.homedir(), '.harnessengine'));
const STATE_FILE = join(WORK_DIR, 'agent.json');
const WORKSPACES = join(WORK_DIR, 'workspaces');
const SNAPSHOTS = join(WORK_DIR, 'snapshots');
mkdirSync(WORKSPACES, { recursive: true });
mkdirSync(SNAPSHOTS, { recursive: true });

const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

type State = { nodeId: string; secret: string };
let state: State | undefined = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')) : undefined;

async function api<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${MASTER}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(state ? { authorization: `Bearer ${state.secret}` } : {}) },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} → ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

/* ----------------------------- host info ----------------------------- */

async function which(bin: string) {
  try {
    await shFile('sh', ['-c', `command -v ${bin}`]);
    return true;
  } catch {
    return false;
  }
}

async function hostInfo() {
  let distro = `${os.type()} ${os.release()}`;
  try {
    distro = /PRETTY_NAME="([^"]+)"/.exec(readFileSync('/etc/os-release', 'utf8'))?.[1] ?? distro;
  } catch {}
  const tools: Record<string, boolean> = {};
  for (const t of ['git', 'docker', 'claude', 'codex', 'copilot', 'opencode']) tools[t] = await which(t);
  return { hostname: os.hostname(), os: distro, arch: os.arch(), node: process.version, agentVersion: AGENT_VERSION, tools, workDir: WORK_DIR };
}

const running = new Map<string, AbortController>();

async function metrics() {
  let diskUsedMb = 0;
  let diskTotalMb = 0;
  try {
    const { stdout } = await sh(`df -Pm ${JSON.stringify(WORK_DIR)} | awk 'NR==2{print $3" "$2}'`);
    [diskUsedMb, diskTotalMb] = stdout.trim().split(' ').map(Number);
  } catch {}
  return {
    cpuLoad: Number(os.loadavg()[0].toFixed(2)),
    cpus: os.cpus().length,
    memUsedMb: Math.round((os.totalmem() - os.freemem()) / 1048576),
    memTotalMb: Math.round(os.totalmem() / 1048576),
    diskUsedMb,
    diskTotalMb,
    uptimeSec: Math.round(os.uptime()),
    activeJobs: running.size,
    workspaces: existsSync(WORKSPACES) ? (await readdir(WORKSPACES)).length : 0,
  };
}

/* ----------------------------- workspaces ---------------------------- */

const safe = (s: string) => String(s).replace(/[^\w.-]/g, '_');
const wsDir = (ws: string) => join(WORKSPACES, safe(ws));
function inside(ws: string, p = '.') {
  const root = wsDir(ws);
  const full = isAbsolute(p) ? resolve(p) : resolve(root, p);
  if (full !== root && !full.startsWith(root + '/')) throw new Error('path escapes the workspace');
  return full;
}

const HOMES = join(WORK_DIR, 'homes');

async function localSession(ws: string): Promise<SandboxSession> {
  return createLocalSession({
    id: ws,
    cwd: wsDir(ws),
    home: join(HOMES, String(ws).replace(/[^\w.-]/g, '_')),
    ports: [await freePort()],
    label: `Workspace ${ws} on ${os.hostname()}.`,
  });
}

const handlers: Record<string, (p: any, id: string) => Promise<unknown>> = {
  async 'workspace.ensure'({ workspace }) {
    mkdirSync(wsDir(workspace), { recursive: true });
    return { path: wsDir(workspace) };
  },
  async 'workspace.destroy'({ workspace }) {
    rmSync(wsDir(workspace), { recursive: true, force: true });
    rmSync(join(HOMES, safe(workspace)), { recursive: true, force: true });
    rmSync(join(SNAPSHOTS, safe(workspace)), { recursive: true, force: true });
    return { ok: true };
  },
  async 'workspace.snapshot'({ workspace, name }) {
    const dir = join(SNAPSHOTS, safe(workspace));
    mkdirSync(dir, { recursive: true });
    const id = `${Date.now()}`;
    const file = join(dir, `${id}.tgz`);
    await shFile('tar', ['-czf', file, '-C', wsDir(workspace), '.']);
    return { id, name, createdAt: new Date().toISOString(), size: statSync(file).size };
  },
  async 'workspace.restore'({ workspace, snapshotId }) {
    const file = join(SNAPSHOTS, safe(workspace), `${safe(snapshotId)}.tgz`);
    if (!existsSync(file)) throw new Error('Snapshot not found on this server');
    // Extract next to the workspace first; swap only when that worked.
    const staging = `${wsDir(workspace)}.restoring`;
    rmSync(staging, { recursive: true, force: true });
    mkdirSync(staging, { recursive: true });
    await shFile('tar', ['-xzf', file, '-C', staging]);
    rmSync(wsDir(workspace), { recursive: true, force: true });
    renameSync(staging, wsDir(workspace));
    return { ok: true };
  },
  async exec({ workspace, command, cwd, env }) {
    mkdirSync(wsDir(workspace), { recursive: true });
    try {
      const home = join(HOMES, String(workspace).replace(/[^\w.-]/g, '_'));
      mkdirSync(home, { recursive: true });
      const { stdout, stderr } = await shFile('/bin/bash', ['-lc', command], {
        cwd: inside(workspace, cwd ?? '.'),
        env: baseEnv(home, { GIT_CEILING_DIRECTORIES: WORKSPACES, ...(env ?? {}) }) as unknown as NodeJS.ProcessEnv,
        maxBuffer: 32 * 1024 * 1024,
      });
      return { exitCode: 0, stdout, stderr };
    } catch (e: any) {
      return { exitCode: typeof e.code === 'number' ? e.code : 1, stdout: e.stdout ?? '', stderr: e.stderr ?? String(e.message) };
    }
  },
  async 'fs.read'({ workspace, path }) {
    try {
      return { data: (await readFile(inside(workspace, path))).toString('base64') };
    } catch (e: any) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  },
  async 'fs.write'({ workspace, path, data }) {
    const full = inside(workspace, path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, Buffer.from(data, 'base64'));
    return { ok: true };
  },
  async 'fs.stat'({ workspace, path }) {
    try {
      const s = await stat(inside(workspace, path));
      return { type: s.isFile() ? 'file' : s.isDirectory() ? 'directory' : 'other', size: s.size };
    } catch {
      return null;
    }
  },
  async 'fs.list'({ workspace, path }) {
    try {
      const entries = await readdir(inside(workspace, path), { withFileTypes: true });
      return entries.map((e) => ({ name: e.name, type: e.isFile() ? 'file' : e.isDirectory() ? 'directory' : e.isSymbolicLink() ? 'symlink' : 'other' }));
    } catch {
      return null;
    }
  },
  async 'fs.delete'({ workspace, path }) {
    try {
      await rm(inside(workspace, path));
      return true;
    } catch {
      return false;
    }
  },
  async cancel({ commandId }) {
    running.get(commandId)?.abort(new Error('Cancelled'));
    return { ok: true };
  },
  async run(p, commandId) {
    const harness = engine.harnesses.find(p.harnessId);
    if (!harness) throw new Error(`This server's agent version does not include "${p.harnessId}" – reinstall it from the dashboard`);
    const controller = new AbortController();
    running.set(commandId, controller);
    const queue: unknown[] = [];
    // Flushes are chained so batches arrive in order, and the final result is
    // only posted after the last batch (see handle()).
    let chain = Promise.resolve();
    const flush = () =>
      (chain = chain.then(async () => {
        if (!queue.length) return;
        const events = queue.splice(0, queue.length);
        await api('/api/agent/events', { commandId, events }).catch((e) => log('event push failed', e.message));
      }));
    const timer = setInterval(flush, 250);
    try {
      const ctx: HarnessRunContext = {
        projectId: p.projectId,
        runId: p.runId,
        sessionId: p.projectId,
        prompt: p.prompt,
        model: p.model,
        instructions: p.instructions,
        skills: p.skills ?? [],
        env: p.env ?? {},
        mcpServers: p.mcpServers ?? {},
        resumeState: p.resumeState,
        abortSignal: controller.signal,
        saveResumeState: async (s) => void queue.push({ type: 'resume-state', state: s }),
        acquireSandbox: async () => {
          // The control plane already provisioned the workspace (repo, SDK, starter).
          return localSession(p.workspace);
        },
      };
      queue.push({ type: 'log', level: 'info', message: `Running on ${os.hostname()}` } satisfies RunEvent);
      for await (const event of harness.run(ctx)) {
        if (controller.signal.aborted) break;
        queue.push(event);
      }
      return { ok: true };
    } finally {
      clearInterval(timer);
      await flush();
      running.delete(commandId);
    }
  },
};

/* ------------------------------ main loop ----------------------------- */

async function enroll() {
  const token = process.env.ENROLL_TOKEN;
  if (!token) throw new Error('No ENROLL_TOKEN and no saved credentials – re-run the install command from the dashboard');
  const res = await api<State>('/api/agent/enroll', { token, name: process.env.NODE_NAME || os.hostname(), info: await hostInfo() });
  state = res;
  writeFileSync(STATE_FILE, JSON.stringify(res), { mode: 0o600 });
  log(`enrolled as ${res.nodeId}`);
}

async function handle(cmd: { id: string; type: string; payload: unknown }) {
  const fn = handlers[cmd.type];
  try {
    if (!fn) throw new Error(`unknown command ${cmd.type}`);
    const result = await fn(cmd.payload, cmd.id);
    await api('/api/agent/result', { commandId: cmd.id, ok: true, result });
  } catch (e) {
    await api('/api/agent/result', { commandId: cmd.id, ok: false, error: (e as Error).message }).catch(() => {});
  }
}

async function main() {
  if (!MASTER) throw new Error('MASTER_URL is not set');
  log(`Harnessengine agent ${AGENT_VERSION} → ${MASTER} (work dir ${WORK_DIR})`);
  if (!state) await enroll();
  let info = await hostInfo();
  let backoff = 1000;
  let lastInfo = Date.now();
  for (;;) {
    try {
      if (Date.now() - lastInfo > 5 * 60_000) {
        info = await hostInfo();
        lastInfo = Date.now();
      }
      const { commands } = await api<{ commands: Array<{ id: string; type: string; payload: unknown }> }>('/api/agent/poll', {
        metrics: await metrics(),
        info,
      });
      for (const c of commands) void handle(c);
      backoff = 1000;
    } catch (e) {
      const msg = (e as Error).message;
      log('poll failed:', msg);
      if (msg.includes('401') && process.env.ENROLL_TOKEN) {
        state = undefined;
        await enroll().catch((err) => log('re-enroll failed:', err.message));
      }
      await new Promise((r) => setTimeout(r, backoff));
      backoff = Math.min(backoff * 2, 30_000);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
