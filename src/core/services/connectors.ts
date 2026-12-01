import { eq, inArray } from 'drizzle-orm';
import { db, schema } from '@/db';
import { deleteSecret, getSecrets, setSecret } from '@/core/services/settings/secrets';
import { getEngine } from '@/core/engine';

const connectorTemplate = async (id: string) => (await getEngine()).connectors.find(id);
import type { McpServerConfig } from '@/core/types';

export async function listConnectors() {
  return db.query.connectors.findMany({ orderBy: (c, { asc }) => [asc(c.createdAt)] });
}

async function values(c: typeof schema.connectors.$inferSelect) {
  return { ...(c.config as Record<string, string>), ...(await getSecrets(`connector:${c.id}:`)) };
}

export async function saveConnector(input: { id?: string; template: string; name?: string; values: Record<string, string> }) {
  const t = await connectorTemplate(input.template);
  if (!t) throw new Error('Unknown connector');
  const plain: Record<string, string> = {};
  for (const f of t.fields) if (!f.secret && input.values[f.name] !== undefined) plain[f.name] = input.values[f.name];

  let id = input.id;
  if (id) {
    await db.update(schema.connectors).set({ config: plain, name: input.name ?? t.name, status: 'untested' }).where(eq(schema.connectors.id, id));
  } else {
    const [row] = await db.insert(schema.connectors).values({ template: t.id, name: input.name || t.name, config: plain }).returning();
    id = row.id;
  }
  for (const f of t.fields.filter((f) => f.secret)) {
    const v = input.values[f.name];
    if (v) await setSecret(`connector:${id}:${f.name}`, v);
  }
  return id;
}

export async function deleteConnector(id: string) {
  const t = await db.query.connectors.findFirst({ where: eq(schema.connectors.id, id) });
  if (t) for (const f of (await connectorTemplate(t.template))?.fields ?? []) await deleteSecret(`connector:${id}:${f.name}`);
  await db.delete(schema.connectors).where(eq(schema.connectors.id, id));
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mcp';

/** MCP servers + env for the connectors attached to a project. */
export async function projectConnectorRuntime(projectId: string) {
  const links = await db.select().from(schema.projectConnectors).where(eq(schema.projectConnectors.projectId, projectId));
  if (!links.length) return { mcpServers: {}, env: {} };
  const rows = await db.select().from(schema.connectors).where(inArray(schema.connectors.id, links.map((l) => l.connectorId)));
  const mcpServers: Record<string, McpServerConfig> = {};
  const env: Record<string, string> = {};
  for (const c of rows.filter((r) => r.enabled)) {
    const t = await connectorTemplate(c.template);
    if (!t) continue;
    const v = await values(c);
    const server = t.mcp?.(v);
    if (server) mcpServers[slug(c.name)] = server;
    Object.assign(env, t.env?.(v) ?? {});
  }
  return { mcpServers, env };
}

export async function setProjectConnectors(projectId: string, ids: string[]) {
  await db.delete(schema.projectConnectors).where(eq(schema.projectConnectors.projectId, projectId));
  if (ids.length) await db.insert(schema.projectConnectors).values(ids.map((connectorId) => ({ projectId, connectorId }))).onConflictDoNothing();
}

/** Connect to the MCP server and list its tools. */
export async function testConnector(id: string) {
  const c = await db.query.connectors.findFirst({ where: eq(schema.connectors.id, id) });
  if (!c) throw new Error('Connector not found');
  const t = (await connectorTemplate(c.template))!;
  const server = t.mcp?.(await values(c));
  let status = 'ok';
  let message = '';
  let tools: string[] = [];
  try {
    if (!server) throw new Error('Nothing to test');
    if (server.type === 'stdio') {
      status = 'ok';
      message = 'Starts inside the agent’s environment when a run begins.';
    } else {
      const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
      const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
      const client = new Client({ name: 'harnessengine', version: '1.0.0' });
      const transport = new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { headers: server.headers } });
      await Promise.race([
        client.connect(transport),
        new Promise((_, rej) => setTimeout(() => rej(new Error('Timed out after 10s')), 10_000)),
      ]);
      const list = await client.listTools();
      tools = list.tools.map((x) => x.name);
      message = `${tools.length} tools available`;
      await client.close();
    }
  } catch (e) {
    status = 'error';
    const err = e as Error & { cause?: { code?: string } };
    const host = server && server.type === 'http' ? new URL(server.url).host : '';
    message = err.cause?.code
      ? `Could not reach ${host} (${err.cause.code})`
      : /401|403|unauthori[sz]ed/i.test(err.message)
        ? 'The server rejected the token – check it has the right access'
        : err.message.slice(0, 300);
  }
  await db
    .update(schema.connectors)
    .set({ status, statusMessage: message, tools, checkedAt: new Date() })
    .where(eq(schema.connectors.id, id));
  return { status, message, tools };
}

export async function setConnectorEnabled(id: string, enabled: boolean) {
  await db.update(schema.connectors).set({ enabled: enabled ? 1 : 0 }).where(eq(schema.connectors.id, id));
}

/** Catalog for the UI (functions stripped). */
export async function connectorCatalog() {
  return (await getEngine()).connectors.list().map(({ mcp, env, ...t }) => t);
}
