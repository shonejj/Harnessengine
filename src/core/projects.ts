import { desc, eq, sql } from 'drizzle-orm';
import { db, schema } from '@/db';
import { getEngine } from './engine';
import { setProjectSkills, skillIdsByName } from './skills/library';
import { releaseProjectSandbox } from './runner/sandbox-pool';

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
}

export async function createProject(input: CreateProjectInput) {
  const engine = await getEngine();
  const harnessId = input.harnessId || engine.defaults.harness;
  const sandboxProvider = input.sandboxProvider || engine.defaults.sandbox;
  engine.harnesses.get(harnessId);
  engine.sandboxes.get(sandboxProvider);
  const [project] = await db
    .insert(schema.projects)
    .values({
      name: input.name,
      description: input.description ?? '',
      harnessId,
      sandboxProvider,
      model: input.model || null,
      instructions: input.instructions || null,
    })
    .returning();
  await setProjectSkills(project.id, await skillIdsByName(input.skills ?? engine.defaults.skills));
  return toPublic(project);
}

export async function updateProject(id: string, patch: Partial<CreateProjectInput>) {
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
  if (patch.skills) await setProjectSkills(id, await skillIdsByName(patch.skills));
}

export async function deleteProject(id: string) {
  await releaseProjectSandbox(id, 'destroy').catch(() => {});
  await db.delete(schema.projects).where(eq(schema.projects.id, id));
}

export async function projectEvents(projectId: string, afterId = 0, limit = 2000) {
  return db.query.runEvents.findMany({
    where: (e, { and, eq, gt }) => and(eq(e.projectId, projectId), gt(e.id, afterId)),
    orderBy: (e, { asc }) => [asc(e.id)],
    limit,
  });
}

export async function registrySnapshot() {
  const engine = await getEngine();
  return {
    defaults: engine.defaults,
    harnesses: engine.harnesses.list().map(({ run, status, ...h }) => ({ ...h, status: status() })),
    sandboxes: engine.sandboxes.list().map(({ create, resume, status, ...s }) => ({ ...s, status: status() })),
    skillSources: engine.skillSources.list().map(({ search, resolve, ...s }) => s),
  };
}
export type RegistrySnapshot = Awaited<ReturnType<typeof registrySnapshot>>;
