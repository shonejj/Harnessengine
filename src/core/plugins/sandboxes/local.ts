/**
 * "This machine": one folder per project on the control-plane host, with a
 * private HOME and filtered environment (see local-session.ts). Fast and free
 * for development; use a VM/container provider for isolation. Snapshots are
 * tarballs under .data/snapshots.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import type { SandboxPlugin } from '@/core/types';
import { createLocalSession, freePort } from '@/core/plugins/sandboxes/local-session';

const sh = promisify(execFile);
export const WORKSPACES_DIR = resolve(process.cwd(), '.data/workspaces');
const SNAPSHOTS_DIR = resolve(process.cwd(), '.data/snapshots');

const safe = (s: string) => s.replace(/[^\w.-]/g, '_');

export function localWorkspacePath(sandboxId: string) {
  return resolve(WORKSPACES_DIR, sandboxId.replace(/[^\w.-]/g, '_'));
}

const HOMES_DIR = resolve(process.cwd(), '.data/homes');

async function open(sandboxId: string) {
  const cwd = localWorkspacePath(sandboxId);
  const fresh = !existsSync(cwd);
  const session = createLocalSession({
    id: sandboxId,
    cwd,
    home: resolve(HOMES_DIR, sandboxId.replace(/[^\w.-]/g, '_')),
    ports: [await freePort()],
  });
  return { session, fresh };
}

export const localSandbox: SandboxPlugin = {
  id: 'local',
  name: 'This machine',
  tagline: 'Runs right here, next to the dashboard. Great for trying things out.',
  description: 'A folder per project on the Harnessengine host. Fast and free, but not isolated – use it for development only.',
  kind: 'host',
  isolation: 'Folder on the host',
  fields: [],
  // Agent processes run as the dashboard's OS user, so this is for development only.
  status: () =>
    process.env.NODE_ENV === 'production' && process.env.ALLOW_LOCAL_SANDBOX !== '1'
      ? { ready: false, reason: 'Disabled in production (set ALLOW_LOCAL_SANDBOX=1 to allow)' }
      : { ready: true },
  async create({ sandboxId, bootstrap, abortSignal }) {
    const { session, fresh } = await open(sandboxId);
    if (fresh && bootstrap) await bootstrap.prepare({ session, abortSignal });
    return Object.assign(session, { meta: { fresh } });
  },
  async resume({ sandboxId }) {
    if (!existsSync(localWorkspacePath(sandboxId))) throw new Error('workspace not found');
    return (await open(sandboxId)).session;
  },
  lifecycle: {
    async snapshot(id, _c, _ctx, name) {
      const dir = resolve(SNAPSHOTS_DIR, safe(id));
      mkdirSync(dir, { recursive: true });
      const snapId = `${Date.now()}`;
      const file = resolve(dir, `${snapId}.tgz`);
      await sh('tar', ['-czf', file, '-C', localWorkspacePath(id), '.']);
      return { id: snapId, name, createdAt: new Date().toISOString(), size: statSync(file).size };
    },
    async restore(id, _c, _ctx, snapshotId) {
      const file = resolve(SNAPSHOTS_DIR, safe(id), `${safe(snapshotId)}.tgz`);
      if (!existsSync(file)) throw new Error('Snapshot file not found');
      // Extract next to the workspace first; swap only when that worked.
      const ws = localWorkspacePath(id);
      const staging = `${ws}.restoring`;
      rmSync(staging, { recursive: true, force: true });
      mkdirSync(staging, { recursive: true });
      await sh('tar', ['-xzf', file, '-C', staging]);
      rmSync(ws, { recursive: true, force: true });
      renameSync(staging, ws);
    },
    async destroy(id) {
      rmSync(localWorkspacePath(id), { recursive: true, force: true });
      rmSync(resolve(HOMES_DIR, id.replace(/[^\w.-]/g, '_')), { recursive: true, force: true });
    },
  },
};
