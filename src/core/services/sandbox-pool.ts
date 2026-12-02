/**
 * One live sandbox per project. Sessions are cached in-process and re-attached
 * through the provider's `resume` after a restart. This is the only place that
 * records environments, for both execution paths.
 */
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { getEngine } from '@/core/engine';
import { recordEnvironment, touchEnvironment } from '@/core/services/environments';
import { platform } from '@/core/services/platform';
import { sandboxConfig } from '@/core/services/settings/credentials';
import type { ProvidedSandbox, SandboxAcquireOptions } from '@/core/types';

type Project = typeof schema.projects.$inferSelect;

const g = globalThis as unknown as { __hePool?: Map<string, ProvidedSandbox> };
const pool = g.__hePool ?? (g.__hePool = new Map());

export const sandboxIdFor = (project: Pick<Project, 'id'>) => `he-${project.id}`;
export const peekLiveSandbox = (projectId: string) => pool.get(projectId);

export async function acquireProjectSandbox(
  project: Project,
  options: Omit<SandboxAcquireOptions, 'sandboxId'> = {},
): Promise<ProvidedSandbox> {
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

  let session: ProvidedSandbox | undefined;
  let resumeError: string | undefined;
  if (project.sandboxRef && plugin.resume) {
    session = await plugin
      .resume({ sandboxId: project.sandboxRef, abortSignal: options.abortSignal }, config, platform)
      .catch((e: Error) => ((resumeError = e.message), undefined));
  }
  const created = !session;
  if (!session) {
    session = await plugin.create(
      { sandboxId: sandboxIdFor(project), nodeId: project.nodeId ?? undefined, ...options },
      config,
      platform,
    );
  }

  // A new sandbox (or one that booted from a clean image) has an empty
  // workspace and no agent session: provision again, start a fresh session.
  if (created || session.meta?.fresh) {
    await db
      .update(schema.projects)
      .set({ provisionedAt: null, resumeState: null })
      .where(eq(schema.projects.id, project.id));
    project.provisionedAt = null;
    project.resumeState = null;
  }

  // Node-executed providers are resumed by `nodeId/workspace`; others by our
  // id, unless the provider names its own (a Lambda MicroVM id).
  const ref = plugin.execution === 'node' ? session.id : (session.meta?.resumeId ?? sandboxIdFor(project));
  if (project.sandboxRef !== ref) {
    await db.update(schema.projects).set({ sandboxRef: ref }).where(eq(schema.projects.id, project.id));
    project.sandboxRef = ref;
  }
  if (created) {
    await recordEnvironment({
      projectId: project.id,
      provider: project.sandboxProvider,
      externalId: session.meta?.externalId ?? session.id,
      nodeId: session.meta?.nodeId ?? project.nodeId,
      note: resumeError ? `Previous environment could not be resumed: ${resumeError}` : undefined,
    });
  } else {
    await touchEnvironment(project.id);
  }

  pool.set(project.id, session);
  return session;
}

/** Existing sandbox only (file manager, metrics) – never boots a new one. */
export async function peekProjectSandbox(project: Project): Promise<ProvidedSandbox | undefined> {
  const cached = pool.get(project.id);
  if (cached || !project.sandboxRef) return cached;
  const engine = await getEngine();
  const plugin = engine.sandboxes.get(project.sandboxProvider);
  const session = await plugin
    .resume?.({ sandboxId: project.sandboxRef }, await sandboxConfig(project.sandboxProvider), platform)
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
