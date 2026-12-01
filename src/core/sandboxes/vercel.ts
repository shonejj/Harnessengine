/** Vercel Sandbox (Firecracker microVM) via the official AI SDK sandbox adapter. */
import type { SandboxPlugin, SandboxSession } from '../types';
import { anyEnv } from '../env';

export const vercelSandbox: SandboxPlugin = {
  id: 'vercel',
  name: 'Vercel Sandbox',
  description: 'Firecracker microVM per project session via @ai-sdk/sandbox-vercel, with snapshot-based resume.',
  kind: 'microvm',
  isolation: 'Firecracker microVM',
  status() {
    return anyEnv(['VERCEL_OIDC_TOKEN', 'VERCEL_TOKEN'])
      ? { ready: true }
      : { ready: false, reason: 'Set VERCEL_OIDC_TOKEN (vercel env pull) or VERCEL_TOKEN' };
  },
  async create({ sandboxId, ports, template, abortSignal }) {
    const { createVercelNetworkSandboxSession } = await import('@ai-sdk/sandbox-vercel');
    return (await createVercelNetworkSandboxSession({
      sandboxId,
      runtime: 'node24',
      ports,
      template,
      abortSignal,
    } as any)) as SandboxSession;
  },
  async resume({ sandboxId, abortSignal }) {
    const { resumeVercelNetworkSandboxSession } = await import('@ai-sdk/sandbox-vercel');
    return (await resumeVercelNetworkSandboxSession({ sandboxId, abortSignal } as any)) as SandboxSession;
  },
};
