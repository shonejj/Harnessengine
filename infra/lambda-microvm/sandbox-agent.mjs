#!/usr/bin/env node
/**
 * Harnessengine sandbox agent: runs inside every Lambda MicroVM and serves the
 * HTTP API that src/core/plugins/sandboxes/http-session.ts speaks. No
 * dependencies, so it runs on any Node.js >= 20.
 *
 * Lambda's endpoint authenticates every request (X-aws-proxy-auth) before it
 * reaches this process, and strips X-aws-proxy-* headers, so there is no auth
 * here. The VM is the isolation boundary.
 *
 *   GET    /health                       { ok, cwd }
 *   POST   /env       { env }            env applied to every later command (kept on disk)
 *   POST   /exec      { command, cwd?, env? }   → { exitCode, stdout, stderr }
 *   POST   /spawn     { command, cwd?, env? }   → NDJSON {pid} {s,d:<b64>} … {exit}
 *   GET|PUT|DELETE /files?path=
 *   GET    /stat?path=    GET /list?path=
 */
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, lstat, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';

const PORT = Number(process.env.HE_AGENT_PORT || 8080);
const CWD = process.env.HE_WORKDIR || '/workspace';
const ENV_FILE = '/var/lib/harnessengine/env.json';

let savedEnv = {};
try {
  savedEnv = JSON.parse(await readFile(ENV_FILE, 'utf8'));
} catch {}

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
const body = async (req) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
};
const missing = (e) => e?.code === 'ENOENT' || e?.code === 'ENOTDIR';

function start({ command, cwd, env }) {
  // Own process group, so kill() also stops children (dev servers, builds).
  return spawn('bash', ['-lc', command], {
    cwd: cwd || CWD,
    env: { ...process.env, ...savedEnv, ...(env ?? {}) },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
}
const killGroup = (child) => {
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {}
};

const routes = {
  'GET /health': async (_req, res) => json(res, 200, { ok: true, cwd: CWD }),

  'POST /env': async (req, res) => {
    const { env } = await body(req);
    savedEnv = { ...savedEnv, ...(env ?? {}) };
    await mkdir(dirname(ENV_FILE), { recursive: true });
    await writeFile(ENV_FILE, JSON.stringify(savedEnv));
    await chmod(ENV_FILE, 0o600);
    json(res, 200, { ok: true });
  },

  'POST /exec': async (req, res) => {
    const child = start(await body(req));
    const out = [];
    const err = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    const exitCode = await new Promise((resolve) => {
      child.on('error', (e) => (err.push(Buffer.from(String(e.message))), resolve(127)));
      child.on('close', (code, signal) => resolve(code ?? (signal ? 128 : 1)));
    });
    json(res, 200, { exitCode, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
  },

  'POST /spawn': async (req, res) => {
    const child = start(await body(req));
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-cache' });
    const frame = (o) => res.write(JSON.stringify(o) + '\n');
    frame({ pid: child.pid });
    child.stdout.on('data', (d) => frame({ s: 'out', d: d.toString('base64') }));
    child.stderr.on('data', (d) => frame({ s: 'err', d: d.toString('base64') }));
    child.on('error', (e) => (frame({ s: 'err', d: Buffer.from(String(e.message)).toString('base64') }), frame({ exit: 127 }), res.end()));
    child.on('close', (code, signal) => (frame({ exit: code ?? (signal ? 128 : 1) }), res.end()));
    // The caller aborted (kill()): stop the whole process group.
    res.on('close', () => child.exitCode === null && killGroup(child));
  },

  'GET /files': async (_req, res, path) => {
    try {
      if (!(await stat(path)).isFile()) return json(res, 400, { error: 'not a file' });
    } catch (e) {
      if (missing(e)) return json(res, 404, { error: 'ENOENT' });
      throw e;
    }
    res.writeHead(200, { 'content-type': 'application/octet-stream' });
    await pipeline(createReadStream(path), res);
  },

  'PUT /files': async (req, res, path) => {
    await mkdir(dirname(path), { recursive: true });
    await pipeline(req, createWriteStream(path));
    json(res, 200, { ok: true });
  },

  'DELETE /files': async (_req, res, path) => {
    try {
      await lstat(path);
    } catch (e) {
      if (missing(e)) return json(res, 200, { deleted: false });
      throw e;
    }
    await rm(path, { recursive: true, force: true });
    json(res, 200, { deleted: true });
  },

  'GET /stat': async (_req, res, path) => {
    try {
      const st = await stat(path);
      json(res, 200, { type: st.isFile() ? 'file' : st.isDirectory() ? 'directory' : 'other', size: st.size });
    } catch (e) {
      if (missing(e)) return json(res, 404, { error: 'ENOENT' });
      throw e;
    }
  },

  'GET /list': async (_req, res, path) => {
    try {
      const entries = await readdir(path, { withFileTypes: true });
      const type = (d) => (d.isSymbolicLink() ? 'symlink' : d.isFile() ? 'file' : d.isDirectory() ? 'directory' : 'other');
      json(res, 200, entries.map((d) => ({ name: d.name, type: type(d) })));
    } catch (e) {
      if (missing(e)) return json(res, 404, { error: 'ENOENT' });
      throw e;
    }
  },
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://sandbox');
  const route = routes[`${req.method} ${url.pathname}`];
  if (!route) return json(res, 404, { error: 'not found' });
  const path = url.searchParams.get('path') || CWD;
  try {
    await route(req, res, path);
  } catch (e) {
    if (!res.headersSent) json(res, 500, { error: String(e?.message ?? e) });
    else res.destroy(e);
  }
});
server.requestTimeout = 0; // long-running /spawn streams
server.listen(PORT, '0.0.0.0', () => console.log(`sandbox-agent listening on :${PORT}, workdir ${CWD}`));
