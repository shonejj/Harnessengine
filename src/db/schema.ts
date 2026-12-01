import { relations } from 'drizzle-orm';
import {
  bigserial,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  harnessId: text('harness_id').notNull(),
  sandboxProvider: text('sandbox_provider').notNull(),
  model: text('model'),
  instructions: text('instructions'),
  status: text('status').notNull().default('idle'),
  /** Id of this project's live sandbox (one per project session). */
  sandboxRef: text('sandbox_ref'),
  /** Opaque harness resume state. Secret: never sent to the browser. */
  resumeState: jsonb('resume_state'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const skills = pgTable('skills', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  description: text('description').notNull(),
  content: text('content').notNull(),
  files: jsonb('files').$type<Array<{ path: string; content: string }>>().notNull().default([]),
  sourceId: text('source_id').notNull(),
  ref: text('ref').notNull(),
  repo: text('repo'),
  url: text('url'),
  tags: jsonb('tags').$type<string[]>().notNull().default([]),
  installedAt: timestamp('installed_at', { withTimezone: true }).notNull().defaultNow(),
});

export const projectSkills = pgTable(
  'project_skills',
  {
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.skillId] })],
);

export const runs = pgTable(
  'runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    prompt: text('prompt').notNull(),
    harnessId: text('harness_id').notNull(),
    sandboxProvider: text('sandbox_provider').notNull(),
    status: text('status').notNull().default('queued'),
    error: text('error'),
    usage: jsonb('usage'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [index('runs_project_idx').on(t.projectId)],
);

export const runEvents = pgTable(
  'run_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').notNull(),
    seq: integer('seq').notNull(),
    type: text('type').notNull(),
    payload: jsonb('payload').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('run_events_project_idx').on(t.projectId, t.id)],
);

export const projectsRelations = relations(projects, ({ many }) => ({
  runs: many(runs),
  projectSkills: many(projectSkills),
}));
export const projectSkillsRelations = relations(projectSkills, ({ one }) => ({
  project: one(projects, { fields: [projectSkills.projectId], references: [projects.id] }),
  skill: one(skills, { fields: [projectSkills.skillId], references: [skills.id] }),
}));
export const runsRelations = relations(runs, ({ one, many }) => ({
  project: one(projects, { fields: [runs.projectId], references: [projects.id] }),
  events: many(runEvents),
}));
