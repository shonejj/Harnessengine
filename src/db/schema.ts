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
  /** For self-hosted servers: which node runs this project. */
  nodeId: uuid('node_id'),
  /** Model provider (model_providers.id) the agent should use. */
  modelProviderId: uuid('model_provider_id'),
  /** Optional git repository cloned into the workspace on first run. */
  repoUrl: text('repo_url'),
  /** Template (stack) + version the environment is provisioned from. */
  templateId: text('template_id').notNull().default('blank'),
  templateVersion: text('template_version'),
  /** Set once the environment has its SDK, starter code and git baseline. */
  provisionedAt: timestamp('provisioned_at', { withTimezone: true }),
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

/* ------------------------------------------------------------------ */
/* Settings, credentials, environments, servers, connectors            */
/* ------------------------------------------------------------------ */

/** Encrypted secrets (AES-256-GCM, see core/secrets.ts). Never sent to the browser. */
export const secrets = pgTable('secrets', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Non-secret JSON settings keyed by namespace, e.g. `sandbox:cloudflare`. */
export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** LLM providers the agents can use (built-in vendors or custom endpoints). */
export const modelProviders = pgTable('model_providers', {
  id: uuid('id').primaryKey().defaultRandom(),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  baseUrl: text('base_url'),
  models: jsonb('models').$type<string[]>().notNull().default([]),
  isDefault: integer('is_default').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** One row per sandbox a project has used, with lifecycle state. */
export const environments = pgTable(
  'environments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    provider: text('provider').notNull(),
    externalId: text('external_id').notNull(),
    nodeId: uuid('node_id'),
    status: text('status').notNull().default('creating'),
    snapshots: jsonb('snapshots').$type<Array<{ id: string; name: string; createdAt: string; size?: number }>>().notNull().default([]),
    metrics: jsonb('metrics').$type<Record<string, number | string>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    stoppedAt: timestamp('stopped_at', { withTimezone: true }),
    lastActiveAt: timestamp('last_active_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('environments_project_idx').on(t.projectId)],
);

export const environmentEvents = pgTable('environment_events', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  environmentId: uuid('environment_id')
    .notNull()
    .references(() => environments.id, { onDelete: 'cascade' }),
  action: text('action').notNull(),
  status: text('status').notNull(),
  message: text('message'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Bring-your-own servers running the Harnessengine agent. */
export const nodes = pgTable('nodes', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  secretHash: text('secret_hash').notNull(),
  hostname: text('hostname'),
  os: text('os'),
  arch: text('arch'),
  agentVersion: text('agent_version'),
  info: jsonb('info').$type<Record<string, unknown>>().notNull().default({}),
  metrics: jsonb('metrics').$type<Record<string, number>>(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const enrollmentTokens = pgTable('enrollment_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedByNode: uuid('used_by_node'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** MCP servers, GitHub and other integrations the agents can use. */
export const connectors = pgTable('connectors', {
  id: uuid('id').primaryKey().defaultRandom(),
  template: text('template').notNull(),
  name: text('name').notNull(),
  config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
  enabled: integer('enabled').notNull().default(1),
  status: text('status').notNull().default('untested'),
  statusMessage: text('status_message'),
  tools: jsonb('tools').$type<string[]>().notNull().default([]),
  checkedAt: timestamp('checked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const projectConnectors = pgTable(
  'project_connectors',
  {
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    connectorId: uuid('connector_id')
      .notNull()
      .references(() => connectors.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.connectorId] })],
);
