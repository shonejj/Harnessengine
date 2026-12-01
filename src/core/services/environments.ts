/**
 * Environments = the sandboxes projects run in, across every provider.
 * Tracks lifecycle state, snapshots, health metrics and an audit log.
 */
import { and, desc, eq, ne } from 'drizzle-orm';
import { db, schema } from '@/db';
import { getEngine } from '@/core/engine';
import { sandboxConfig } from '@/core/services/settings/credentials';
import { platform } from '@/core/services/platform';
import { assertIdle } from '@/core/services/run-locks';
import { isOnline } from '@/core/services/nodes/channel';
import type { EnvironmentMetrics, SandboxSession } from '@/core/types';

export type Environment = typeof schema.environments.$inferSelect;
export type LifecycleAction = 'stop' | 'start' | 'snapshot' | 'restore' | 'destroy';

export async function logEnvEvent(environmentId: string, action: string, status: string, message?: string) {
  await db.insert(schema.environmentEvents).values({ environmentId, action, status, message });
}

export async function projectEnvironment(projectId: string) {
  return db.query.environments.findFirst({
    where: and(eq(schema.environments.projectId, projectId), ne(schema.environments.status, 'destroyed')),
    orderBy: desc(schema.environments.createdAt),
  });
}

export async function recordEnvironment(input: {
  projectId: string;
  provider: string;
  externalId: string;
  nodeId?: string | null;
  note?: string;
}) {
  const existing = await projectEnvironment(input.projectId);
  if (existing && existing.provider === input.provider && existing.externalId === input.externalId) {
    await db
      .update(schema.environments)
      .set({ status: 'running', lastActiveAt: new Date() })
      .where(eq(schema.environments.id, existing.id));
    return existing;
  }
  // A project has one live environment; an older one (e.g. that failed to resume) is retired.
  if (existing) {
    await db.update(schema.environments).set({ status: 'destroyed', stoppedAt: new Date() }).where(eq(schema.environments.id, existing.id));
    await logEnvEvent(existing.id, 'replace', 'ok', input.note ?? 'Replaced by a new environment');
  }
  const { note, ...values } = input;
  const [row] = await db
    .insert(schema.environments)
    .values({ ...values, status: 'running', startedAt: new Date() })
    .returning();
  await logEnvEvent(row.id, 'create', 'ok', `Created on ${input.provider}`);
  return row;
}

export async function touchEnvironment(projectId: string) {
  const env = await projectEnvironment(projectId);
  if (env) await db.update(schema.environments).set({ lastActiveAt: new Date(), status: 'running' }).where(eq(schema.environments.id, env.id));
}

export async function listEnvironments() {
  const rows = await db
    .select({ env: schema.environments, projectName: schema.projects.name })
    .from(schema.environments)
    .leftJoin(schema.projects, eq(schema.environments.projectId, schema.projects.id))
    .orderBy(desc(schema.environments.lastActiveAt));
  return rows.map((r) => ({ ...r.env, projectName: r.projectName }));
}

export async function environmentEvents(environmentId?: string, limit = 50) {
  return db.query.environmentEvents.findMany({
    where: environmentId ? eq(schema.environmentEvents.environmentId, environmentId) : undefined,
    orderBy: desc(schema.environmentEvents.id),
    limit,
  });
}

export async function lifecycleSupport(provider: string) {
  const engine = await getEngine();
  const plugin = engine.sandboxes.get(provider);
  const l = plugin.lifecycle ?? {};
  return {
    stopLabel: plugin.stopLabel,
    stop: !!l.stop,
    start: !!l.start,
    snapshot: !!l.snapshot,
    restore: !!l.restore,
    destroy: !!l.destroy,
  };
}

export async function runLifecycle(environmentId: string, action: LifecycleAction, arg?: string) {
  const env = await db.query.environments.findFirst({ where: eq(schema.environments.id, environmentId) });
  if (!env) throw new Error('Environment not found');
  // Never pull an environment out from under a running agent.
  if (env.projectId) assertIdle(env.projectId);
  if (action === 'restore' && !env.snapshots.some((s) => s.id === arg)) throw new Error('Choose one of this environment’s snapshots');
  const engine = await getEngine();
  const plugin = engine.sandboxes.get(env.provider);
  const fn = plugin.lifecycle?.[action];
  if (!fn) throw new Error(`${plugin.name} does not support "${action}"`);
  const config = await sandboxConfig(env.provider);
  const { releaseProjectSandbox } = await import('@/core/services/sandbox-pool');

  try {
    switch (action) {
      case 'stop':
        await plugin.lifecycle!.stop!(env.externalId, config, platform);
        if (env.projectId) await releaseProjectSandbox(env.projectId, 'forget');
        await db.update(schema.environments).set({ status: 'stopped', stoppedAt: new Date() }).where(eq(schema.environments.id, env.id));
        break;
      case 'start':
        await plugin.lifecycle!.start!(env.externalId, config, platform);
        await db.update(schema.environments).set({ status: 'running', startedAt: new Date() }).where(eq(schema.environments.id, env.id));
        break;
      case 'snapshot': {
        const snap = await plugin.lifecycle!.snapshot!(env.externalId, config, platform, arg || `snapshot-${env.snapshots.length + 1}`);
        await db
          .update(schema.environments)
          .set({ snapshots: [...env.snapshots, snap] })
          .where(eq(schema.environments.id, env.id));
        await logEnvEvent(env.id, action, 'ok', `Saved snapshot "${snap.name}"`);
        return snap;
      }
      case 'restore':
        if (!arg) throw new Error('Choose a snapshot to restore');
        if (env.projectId) await releaseProjectSandbox(env.projectId, 'forget');
        await plugin.lifecycle!.restore!(env.externalId, config, platform, arg);
        await db.update(schema.environments).set({ status: 'running' }).where(eq(schema.environments.id, env.id));
        break;
      case 'destroy':
        if (env.projectId) await releaseProjectSandbox(env.projectId, 'forget');
        await plugin.lifecycle!.destroy!(env.externalId, config, platform);
        await db.update(schema.environments).set({ status: 'destroyed', stoppedAt: new Date() }).where(eq(schema.environments.id, env.id));
        if (env.projectId) {
          await db
            .update(schema.projects)
            .set({ sandboxRef: null, resumeState: null, provisionedAt: null })
            .where(eq(schema.projects.id, env.projectId));
        }
        break;
    }
    await logEnvEvent(env.id, action, 'ok');
  } catch (e) {
    await logEnvEvent(env.id, action, 'error', (e as Error).message);
    throw e;
  }
}

const METRICS_SCRIPT =
  "cat /proc/loadavg | cut -d' ' -f1; nproc; free -m | awk '/Mem:/{print $3\" \"$2}'; df -Pm . | awk 'NR==2{print $3\" \"$2}'; cut -d' ' -f1 /proc/uptime";

export async function collectMetrics(session: SandboxSession): Promise<EnvironmentMetrics> {
  const r = await session.run({ command: METRICS_SCRIPT });
  const [load, cpus, mem, disk, up] = r.stdout.trim().split('\n');
  const [memUsed, memTotal] = (mem ?? '').split(' ').map(Number);
  const [diskUsed, diskTotal] = (disk ?? '').split(' ').map(Number);
  return {
    cpuLoad: Number(load),
    cpus: Number(cpus),
    memUsedMb: memUsed,
    memTotalMb: memTotal,
    diskUsedMb: diskUsed,
    diskTotalMb: diskTotal,
    uptimeSec: Math.round(Number(up)),
  };
}

/** Refresh metrics for running environments that have a live session. */
export async function refreshMetrics() {
  const { peekLiveSandbox } = await import('@/core/services/sandbox-pool');
  const envs = await db.query.environments.findMany({ where: eq(schema.environments.status, 'running') });
  await Promise.all(
    envs.map(async (env) => {
      try {
        if (env.nodeId) {
          const node = await db.query.nodes.findFirst({ where: eq(schema.nodes.id, env.nodeId) });
          if (node?.metrics && isOnline(node.lastSeenAt)) {
            await db.update(schema.environments).set({ metrics: node.metrics }).where(eq(schema.environments.id, env.id));
          }
          return;
        }
        const session = env.projectId ? peekLiveSandbox(env.projectId) : undefined;
        if (!session) return;
        const metrics = await collectMetrics(session);
        await db.update(schema.environments).set({ metrics: metrics as any }).where(eq(schema.environments.id, env.id));
      } catch {}
    }),
  );
}
