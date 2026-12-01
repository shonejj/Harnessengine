/** E2B cloud sandboxes (Firecracker microVMs) via the official @e2b/ai-sdk-sandbox adapter. */
import type { SandboxPlugin, SandboxSession } from '@/core/types';

const opts = (c: Record<string, string>) => ({ apiKey: c.apiKey });

export const e2bSandbox: SandboxPlugin = {
  id: 'e2b',
  name: 'E2B',
  tagline: 'Secure cloud sandboxes built for AI agents. Pause and resume with full memory.',
  description: 'A Firecracker microVM per project session on E2B. Pausing keeps memory and files, so the agent resumes exactly where it stopped.',
  kind: 'microvm',
  isolation: 'Firecracker microVM',
  stopLabel: 'Pause',
  fields: [
    { name: 'apiKey', label: 'API key', secret: true, env: 'E2B_API_KEY', placeholder: 'e2b_…' },
    { name: 'template', label: 'Template', optional: true, placeholder: 'base', help: 'An E2B template with your tools preinstalled.' },
  ],
  status(c) {
    return c.apiKey ? { ready: true } : { ready: false, reason: 'Add your E2B API key' };
  },
  async create({ sandboxId, ports, bootstrap, abortSignal }, c) {
    const { createE2BSandbox } = await import('@e2b/ai-sdk-sandbox');
    const provider = createE2BSandbox({
      apiKey: c.apiKey,
      template: c.template || 'base',
      timeoutMs: 60 * 60 * 1000,
      ports,
    } as any);
    const session = (await provider.createSession({ sessionId: sandboxId, abortSignal })) as SandboxSession;
    if (bootstrap) await bootstrap.prepare({ session, abortSignal });
    // session.id is E2B's own sandbox id, which lifecycle calls use.
    return Object.assign(session, { meta: { fresh: true } });
  },
  async resume({ sandboxId, abortSignal }, c) {
    const { createE2BSandbox } = await import('@e2b/ai-sdk-sandbox');
    const provider = createE2BSandbox({ apiKey: c.apiKey } as any);
    return (await provider.resumeSession!({ sessionId: sandboxId, abortSignal })) as SandboxSession;
  },
  lifecycle: {
    async stop(id, c) {
      const { Sandbox } = await import('e2b');
      await Sandbox.pause(id, opts(c) as any);
    },
    async start(id, c) {
      const { Sandbox } = await import('e2b');
      await Sandbox.connect(id, opts(c) as any);
    },
    async snapshot(id, c, _ctx, name) {
      const { Sandbox } = await import('e2b');
      const snap = await Sandbox.createSnapshot(id, { ...opts(c), name } as any);
      return { id: snap.snapshotId, name, createdAt: new Date().toISOString() };
    },
    async destroy(id, c) {
      const { Sandbox } = await import('e2b');
      await Sandbox.kill(id, opts(c) as any);
    },
  },
};
