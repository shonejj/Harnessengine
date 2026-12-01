/** Vercel Sandbox (Firecracker microVM) via the official AI SDK sandbox adapter. */
import type { SandboxConfig, SandboxPlugin, SandboxSession } from '@/core/types';

function applyEnv(c: SandboxConfig) {
  // @vercel/sandbox reads its credentials from the environment.
  if (c.token) process.env.VERCEL_TOKEN = c.token;
  if (c.teamId) process.env.VERCEL_TEAM_ID = c.teamId;
  if (c.projectId) process.env.VERCEL_PROJECT_ID = c.projectId;
}

export const vercelSandbox: SandboxPlugin = {
  id: 'vercel',
  name: 'Vercel Sandbox',
  tagline: 'Firecracker microVMs on Vercel, with snapshot-based resume.',
  description: 'A Firecracker microVM per project session via @ai-sdk/sandbox-vercel. Stopped sandboxes resume from a snapshot.',
  kind: 'microvm',
  isolation: 'Firecracker microVM',
  fields: [
    { name: 'token', label: 'Access token', secret: true, env: 'VERCEL_TOKEN' },
    { name: 'teamId', label: 'Team ID', env: 'VERCEL_TEAM_ID' },
    { name: 'projectId', label: 'Project ID', env: 'VERCEL_PROJECT_ID' },
  ],
  status(c) {
    return c.token || process.env.VERCEL_OIDC_TOKEN
      ? { ready: true }
      : { ready: false, reason: 'Add a Vercel access token, team and project' };
  },
  async create({ sandboxId, ports, template, abortSignal }, c) {
    applyEnv(c);
    const { createVercelNetworkSandboxSession } = await import('@ai-sdk/sandbox-vercel');
    return (await createVercelNetworkSandboxSession({ sandboxId, runtime: 'node24', ports, template, abortSignal } as any)) as SandboxSession;
  },
  async resume({ sandboxId, abortSignal }, c) {
    applyEnv(c);
    const { resumeVercelNetworkSandboxSession } = await import('@ai-sdk/sandbox-vercel');
    return (await resumeVercelNetworkSandboxSession({ sandboxId, abortSignal } as any)) as SandboxSession;
  },
  lifecycle: {
    async stop(id, c) {
      await (await vercelSandbox.resume!({ sandboxId: id }, c)).stop();
    },
    async start(id, c) {
      await vercelSandbox.resume!({ sandboxId: id }, c);
    },
    async destroy(id, c) {
      await (await vercelSandbox.resume!({ sandboxId: id }, c)).destroy();
    },
  },
};
