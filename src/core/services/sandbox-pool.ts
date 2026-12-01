/**
 * One live sandbox per project session. Sessions are cached in-process and
 * re-attached through the provider's `resume` after a restart. Every sandbox
 * is recorded in the `environments` table for lifecycle + monitoring.
 */
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { getEngine } from '@/core/engine';
import { recordEnvironment, touchEnvironment } from '@/core/services/environments';
import { sandboxConfig } from '@/core/services/settings/credentials';
import type { SandboxAcquireOptions, SandboxSession } from '@/core/types';

type Project = typeof schema.projects.$inferSelect;

const g = globalThis as unknown as { __hePool?: Map<string, SandboxSession> };
const pool = g.__hePool ?? (g.__hePool = new Map());

export const sandboxIdFor = (project: Pick<Project, 'id'>) => `he-${project.id}`;
export const peekLiveSandbox = (projectId: string) => pool.get(projectId);

export async function acquireProjectSandbox(
  project: Project,
  options: Omit<SandboxAcquireOptions, 'sandboxId'> = {},
): Promise<SandboxSession> {
  const cached = pool.get(project.id);
  if (cached) {
    await touchEnvironment(project.id);
    return cached;
  }

  const engine = await getEngine();
  const plugin = engine.sandboxes.get(project.sandboxProvider);
  const config = await sandboxConfig(project.sandboxProvider);
  const health = plugin.status(config);
  if (!health.ready) throw new Error(`${plugin.name} is not set up: ${health.reason}`);

  let session: SandboxSession | undefined;
  if (project.sandboxRef && plugin.resume) {
    session = await plugin.resume({ sandboxId: project.sandboxRef, abortSignal: options.abortSignal }, config).catch(() => undefined);
  }
  if (!session) {
    const sandboxId = sandboxIdFor(project);
    session = await plugin.create({ sandboxId, nodeId: project.nodeId ?? undefined, ...options }, config);
    const meta = session as SandboxSession & { lifecycleId?: string; nodeId?: string };
    const ref = plugin.kind === 'server' || meta.nodeId ? session.id : sandboxId;
    await db.update(schema.projects).set({ sandboxRef: ref }).where(eq(schema.projects.id, project.id));
    await recordEnvironment({
      projectId: project.id,
      provider: project.sandboxProvider,
      externalId: meta.lifecycleId ?? (plugin.kind === 'server' ? session.id : sandboxId),
      nodeId: meta.nodeId ?? project.nodeId,
    });
  } else {
    await touchEnvironment(project.id);
  }

  pool.set(project.id, session);
  return session;
}

/** Existing sandbox only (file manager, metrics) – never boots a new VM. */
export async function peekProjectSandbox(project: Project): Promise<SandboxSession | undefined> {
  const cached = pool.get(project.id);
  if (cached || !project.sandboxRef) return cached;
  const engine = await getEngine();
  const plugin = engine.sandboxes.get(project.sandboxProvider);
  const session = await plugin
    .resume?.({ sandboxId: project.sandboxRef }, await sandboxConfig(project.sandboxProvider))
    .catch(() => undefined);
  if (session) pool.set(project.id, session);
  return session;
}

/** Drop the cached session. `destroy` also tears down the sandbox. */
export async function releaseProjectSandbox(projectId: string, mode: 'forget' | 'stop' | 'destroy' = 'forget') {
  const session = pool.get(projectId);
  pool.delete(projectId);
  if (session && mode === 'stop') await session.stop();
  if (session && mode === 'destroy') await session.destroy();
}
