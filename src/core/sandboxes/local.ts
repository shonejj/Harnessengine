/**
 * Local sandbox: one directory per project session under .data/workspaces.
 * No isolation – for development only. Uses the community
 * `ai-sdk-sandbox-local` provider so it speaks the same AI SDK contract as the
 * Cloudflare and Vercel sandboxes.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { SandboxPlugin, SandboxSession } from '../types';

export const WORKSPACES_DIR = resolve(process.cwd(), '.data/workspaces');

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
  name: 'Local workspace',
  description: 'A directory per project on the Harnessengine host. Fast, zero setup, no isolation – development only.',
  kind: 'host',
  isolation: 'none (host directory)',
  status: () => ({ ready: true }),
  async create({ sandboxId, ports, template, abortSignal }) {
    const { session, fresh } = await open(sandboxId, ports);
    if (fresh && template) await template.prepare({ session, abortSignal });
    return session;
  },
  async resume({ sandboxId }) {
    return (await open(sandboxId)).session;
  },
};
