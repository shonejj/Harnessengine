import { desc, eq, sql } from 'drizzle-orm';
import { db, schema } from '@/db';
import { getEngine } from '@/core/engine';
import { assertIdle } from '@/core/services/run-locks';
import { setProjectSkills, skillIdsByName } from '@/core/services/skills/library';
import { setProjectConnectors } from '@/core/services/connectors';
import { agentStatuses, sandboxConfig } from '@/core/services/settings/credentials';
import { releaseProjectSandbox } from '@/core/services/sandbox-pool';

export type PublicProject = Omit<typeof schema.projects.$inferSelect, 'resumeState'> & {
  hasSession: boolean;
};

function toPublic(p: typeof schema.projects.$inferSelect): PublicProject {
  const { resumeState, ...rest } = p;
  return { ...rest, hasSession: resumeState != null };
}

export async function listProjects() {
  const rows = await db
    .select({
      project: schema.projects,
      skillCount: sql<number>`(select count(*)::int from project_skills ps where ps.project_id = projects.id)`,
      runCount: sql<number>`(select count(*)::int from runs r where r.project_id = projects.id)`,
      lastPrompt: sql<string | null>`(select prompt from runs r where r.project_id = projects.id order by started_at desc limit 1)`,
    })
    .from(schema.projects)
    .orderBy(desc(schema.projects.updatedAt));
  return rows.map((r) => ({ ...toPublic(r.project), skillCount: r.skillCount, runCount: r.runCount, lastPrompt: r.lastPrompt }));
}

export async function getProject(id: string) {
  const project = await db.query.projects.findFirst({ where: eq(schema.projects.id, id) });
  if (!project) return null;
  const connectorRows = await db
    .select({ c: schema.connectors })
    .from(schema.projectConnectors)
    .innerJoin(schema.connectors, eq(schema.projectConnectors.connectorId, schema.connectors.id))
    .where(eq(schema.projectConnectors.projectId, id));
  const skills = await db
    .select({ s: schema.skills })
    .from(schema.projectSkills)
    .innerJoin(schema.skills, eq(schema.projectSkills.skillId, schema.skills.id))
    .where(eq(schema.projectSkills.projectId, id));
  const runs = await db.query.runs.findMany({
    where: eq(schema.runs.projectId, id),
    orderBy: (r, { desc }) => [desc(r.startedAt)],
    limit: 20,
  });
  return {
    project: toPublic(project),
    skills: skills.map(({ s }) => ({ id: s.id, name: s.name, description: s.description, repo: s.repo, tags: s.tags })),
    runs,
    connectors: connectorRows.map(({ c }) => ({ id: c.id, name: c.name, template: c.template, status: c.status })),
  };
}

export interface CreateProjectInput {
  name: string;
  description?: string;
  harnessId?: string;
  sandboxProvider?: string;
  model?: string;
  instructions?: string;
  skills?: string[];
  connectors?: string[];
  nodeId?: string;
  modelProviderId?: string;
  repoUrl?: string;
  templateId?: string;
  templateVersion?: string;
}

export async function createProject(input: CreateProjectInput) {
  const engine = await getEngine();
  const harnessId = input.harnessId || engine.defaults.harness;
  const sandboxProvider = input.sandboxProvider || engine.defaults.sandbox;
  engine.harnesses.get(harnessId);
  const sandbox = engine.sandboxes.get(sandboxProvider);
  if (sandbox.kind === 'server' && !input.nodeId) throw new Error('Pick which server this project should run on');
  const health = sandbox.status(await sandboxConfig(sandboxProvider));
  if (!health.ready) throw new Error(`${sandbox.name} is not available: ${health.reason}`);
  const template = engine.templates.get(input.templateId || 'blank');
  // Only versions the template declares (they end up in scripts and image tags).
  if (input.templateVersion && !template.versions.some((v) => v.id === input.templateVersion)) {
    throw new Error(`${template.name} has no version "${input.templateVersion}"`);
  }
  if (input.repoUrl) assertRepoUrl(input.repoUrl);
  const [project] = await db
    .insert(schema.projects)
    .values({
      name: input.name,
      description: input.description ?? '',
      harnessId,
      sandboxProvider,
      model: input.model || null,
      instructions: input.instructions || null,
      nodeId: input.nodeId || null,
      modelProviderId: input.modelProviderId || null,
      repoUrl: input.repoUrl || null,
      templateId: template.id,
      templateVersion: input.templateVersion || null,
    })
    .returning();
  await setProjectSkills(project.id, await skillIdsByName(input.skills ?? engine.defaults.skills));
  if (input.connectors?.length) await setProjectConnectors(project.id, input.connectors);
  return toPublic(project);
}

/** Repositories are cloned with git over https or ssh only. */
export function assertRepoUrl(url: string) {
  if (!/^(https?:\/\/|ssh:\/\/|git:\/\/|git@[\w.-]+:)[^\s'"\\]+$/.test(url)) {
    throw new Error('Use an https://, ssh:// or git@host: repository URL');
  }
}

export async function updateProject(id: string, patch: Partial<CreateProjectInput>) {
  // Switching agents while one is running would hand its session to the wrong runtime.
  if (patch.harnessId) assertIdle(id);
  const engine = await getEngine();
  if (patch.harnessId) engine.harnesses.get(patch.harnessId);
  const values: Partial<typeof schema.projects.$inferInsert> = { updatedAt: new Date() };
  if (patch.name) values.name = patch.name;
  if (patch.description !== undefined) values.description = patch.description;
  if (patch.model !== undefined) values.model = patch.model || null;
  if (patch.instructions !== undefined) values.instructions = patch.instructions || null;
  if (patch.harnessId) {
    values.harnessId = patch.harnessId;
    values.resumeState = null; // resume state is harness-specific
  }
  await db.update(schema.projects).set(values).where(eq(schema.projects.id, id));
  if (patch.modelProviderId !== undefined) await db.update(schema.projects).set({ modelProviderId: patch.modelProviderId || null }).where(eq(schema.projects.id, id));
  if (patch.skills) await setProjectSkills(id, await skillIdsByName(patch.skills));
  if (patch.connectors) await setProjectConnectors(id, patch.connectors);
}

/** Delete a project and tear down its environment (best effort). */
export async function deleteProject(id: string) {
  assertIdle(id);
  const { projectEnvironment, runLifecycle } = await import('./environments');
  const env = await projectEnvironment(id);
  const engine = await getEngine();
  if (env && engine.sandboxes.find(env.provider)?.lifecycle?.destroy) {
    await runLifecycle(env.id, 'destroy').catch(() => {});
  }
  await releaseProjectSandbox(id, 'forget').catch(() => {});
  await db.delete(schema.projects).where(eq(schema.projects.id, id));
}

export async function projectEvents(projectId: string, afterId = 0, limit = 2000) {
  return db.query.runEvents.findMany({
    where: (e, { and, eq, gt }) => and(eq(e.projectId, projectId), gt(e.id, afterId)),
    orderBy: (e, { asc }) => [asc(e.id)],
    limit,
  });
}

/** Plugin metadata without its functions (safe to send to the browser). */
function dataOnly<T extends object>(o: T) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v !== 'function')) as {
    [K in keyof T as T[K] extends (...a: any[]) => any ? never : K]: T[K];
  };
}

export async function registrySnapshot() {
  const engine = await getEngine();
  const statuses = await agentStatuses();
  const sandboxes = await Promise.all(
    engine.sandboxes.list().map(async ({ status, lifecycle, ...s }) => ({
      ...dataOnly(s),
      status: status(await sandboxConfig(s.id)),
      lifecycle: {
        stopLabel: s.stopLabel,
        stop: !!lifecycle?.stop,
        start: !!lifecycle?.start,
        snapshot: !!lifecycle?.snapshot,
        restore: !!lifecycle?.restore,
        destroy: !!lifecycle?.destroy,
      },
    })),
  );
  return {
    defaults: engine.defaults,
    harnesses: engine.harnesses.list().map((h) => ({ ...dataOnly(h), status: statuses[h.id] })),
    sandboxes,
    skillSources: engine.skillSources.list().map(({ search, resolve, ...s }) => s),
    templates: engine.templates.list().map((t) => ({
      id: t.id,
      name: t.name,
      tagline: t.tagline,
      stack: t.stack,
      logo: t.logo,
      versions: t.versions,
    })),
  };
}
export type RegistrySnapshot = Awaited<ReturnType<typeof registrySnapshot>>;
