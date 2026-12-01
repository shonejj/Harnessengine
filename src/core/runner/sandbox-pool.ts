/**
 * One live sandbox per project session. Sessions are cached in-process and
 * re-attached through the sandbox plugin's `resume` after a restart.
 */
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { getEngine } from '../engine';
import type { SandboxAcquireOptions, SandboxSession } from '../types';

type Project = typeof schema.projects.$inferSelect;

const g = globalThis as unknown as { __hePool?: Map<string, SandboxSession> };
const pool = g.__hePool ?? (g.__hePool = new Map());

export function sandboxIdFor(project: Pick<Project, 'id'>) {
  return `he-${project.id}`;
}

export async function acquireProjectSandbox(
  project: Project,
  options: Omit<SandboxAcquireOptions, 'sandboxId'> = {},
): Promise<SandboxSession> {
  const cached = pool.get(project.id);
  if (cached) return cached;

  const engine = await getEngine();
  const plugin = engine.sandboxes.get(project.sandboxProvider);
  const sandboxId = project.sandboxRef ?? sandboxIdFor(project);

  let session: SandboxSession | undefined;
  if (project.sandboxRef && plugin.resume) {
    session = await plugin.resume({ sandboxId, abortSignal: options.abortSignal }).catch(() => undefined);
  }
  session ??= await plugin.create({ sandboxId, ...options });

  pool.set(project.id, session);
  if (project.sandboxRef !== sandboxId) {
    await db.update(schema.projects).set({ sandboxRef: sandboxId }).where(eq(schema.projects.id, project.id));
  }
  return session;
}

/** Existing sandbox only (for the file browser) – never boots a new VM. */
export async function peekProjectSandbox(project: Project): Promise<SandboxSession | undefined> {
  const cached = pool.get(project.id);
  if (cached || !project.sandboxRef) return cached;
  const engine = await getEngine();
  const plugin = engine.sandboxes.get(project.sandboxProvider);
  const session = await plugin.resume?.({ sandboxId: project.sandboxRef }).catch(() => undefined);
  if (session) pool.set(project.id, session);
  return session;
}

export async function releaseProjectSandbox(projectId: string, mode: 'stop' | 'destroy' = 'stop') {
  const session = pool.get(projectId);
  pool.delete(projectId);
  if (session) await (mode === 'destroy' ? session.destroy() : session.stop());
}
