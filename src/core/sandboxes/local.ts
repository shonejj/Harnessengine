/**
 * Local workspace: one directory per project on the control-plane host.
 * No isolation – for development and demos. Uses the community
 * `ai-sdk-sandbox-local` provider so it speaks the same AI SDK contract as the
 * cloud providers. Snapshots are tarballs under .data/snapshots.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import type { SandboxPlugin, SandboxSession } from '../types';

const sh = promisify(execFile);
export const WORKSPACES_DIR = resolve(process.cwd(), '.data/workspaces');
const SNAPSHOTS_DIR = resolve(process.cwd(), '.data/snapshots');

export function localWorkspacePath(sandboxId: string) {
  return resolve(WORKSPACES_DIR, sandboxId.replace(/[^\w.-]/g, '_'));
}

async function open(sandboxId: string, ports?: number[]) {
  const { createLocalSandbox } = await import('ai-sdk-sandbox-local');
  const cwd = localWorkspacePath(sandboxId);
  const fresh = !existsSync(cwd);
  mkdirSync(cwd, { recursive: true });
  const provider = createLocalSandbox({ cwd, ports: ports?.length ? ports : undefined });
  const session = (await provider.createSession({ sessionId: sandboxId })) as SandboxSession;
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
  status: () => ({ ready: true }),
  async create({ sandboxId, ports, template, abortSignal }) {
    const { session, fresh } = await open(sandboxId, ports);
    if (fresh && template) await template.prepare({ session, abortSignal });
    return session;
  },
  async resume({ sandboxId }) {
    if (!existsSync(localWorkspacePath(sandboxId))) throw new Error('workspace not found');
    return (await open(sandboxId)).session;
  },
  lifecycle: {
    async snapshot(id, _c, name) {
      const dir = resolve(SNAPSHOTS_DIR, id);
      mkdirSync(dir, { recursive: true });
      const snapId = `${Date.now()}`;
      const file = resolve(dir, `${snapId}.tgz`);
      await sh('tar', ['-czf', file, '-C', localWorkspacePath(id), '.']);
      return { id: snapId, name, createdAt: new Date().toISOString(), size: statSync(file).size };
    },
    async restore(id, _c, snapshotId) {
      const file = resolve(SNAPSHOTS_DIR, id, `${snapshotId}.tgz`);
      const ws = localWorkspacePath(id);
      rmSync(ws, { recursive: true, force: true });
      mkdirSync(ws, { recursive: true });
      await sh('tar', ['-xzf', file, '-C', ws]);
    },
    async destroy(id) {
      rmSync(localWorkspacePath(id), { recursive: true, force: true });
    },
  },
};
