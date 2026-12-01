/** The installed-skill library (Postgres) and project ↔ skill wiring. */
import { and, eq, inArray } from 'drizzle-orm';
import { db, schema } from '@/db';
import { getEngine } from '@/core/engine';
import type { AgentSkill, SkillListing } from '@/core/types';

export async function installSkill(listing: SkillListing) {
  const engine = await getEngine();
  const source = engine.skillSources.get(listing.sourceId);
  const skill = await source.resolve(listing);
  const values = {
    name: skill.name,
    description: skill.description,
    content: skill.content,
    files: skill.files ?? [],
    sourceId: listing.sourceId,
    ref: listing.ref,
    repo: listing.repo ?? null,
    url: (skill as { sourceUrl?: string }).sourceUrl ?? listing.url ?? null,
    tags: listing.tags,
  };
  const [row] = await db
    .insert(schema.skills)
    .values(values)
    .onConflictDoUpdate({ target: schema.skills.name, set: { ...values, installedAt: new Date() } })
    .returning();
  return row;
}

export async function listInstalledSkills() {
  return db.query.skills.findMany({ orderBy: (s, { asc }) => [asc(s.name)] });
}

export async function setProjectSkills(projectId: string, skillIds: string[]) {
  await db.delete(schema.projectSkills).where(eq(schema.projectSkills.projectId, projectId));
  if (skillIds.length) {
    await db
      .insert(schema.projectSkills)
      .values(skillIds.map((skillId) => ({ projectId, skillId })))
      .onConflictDoNothing();
  }
}

export async function skillIdsByName(names: string[]) {
  if (!names.length) return [];
  const rows = await db.select({ id: schema.skills.id }).from(schema.skills).where(inArray(schema.skills.name, names));
  return rows.map((r) => r.id);
}

export async function projectAgentSkills(projectId: string): Promise<AgentSkill[]> {
  const rows = await db
    .select({ s: schema.skills })
    .from(schema.projectSkills)
    .innerJoin(schema.skills, eq(schema.projectSkills.skillId, schema.skills.id))
    .where(and(eq(schema.projectSkills.projectId, projectId)));
  return rows.map(({ s }) => ({
    name: s.name,
    description: s.description,
    content: s.content,
    files: s.files?.length ? s.files : undefined,
  }));
}
