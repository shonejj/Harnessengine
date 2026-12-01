/**
 * Resolves the credentials an agent runs with: agent-account secrets, the
 * project's (or default) model provider, then process env as a fallback.
 */
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { getEngine } from '@/core/engine';
import { getSecrets, setSecret } from '@/core/services/settings/secrets';
import { getSetting, setSetting } from '@/core/services/settings/store';
import { listModelProviders, providerEnv } from '@/core/services/settings/model-providers';
import type { SandboxConfig } from '@/core/types';

export { listModelProviders } from '@/core/services/settings/model-providers';

export async function resolveAgentEnv(harnessId: string, modelProviderId?: string | null): Promise<Record<string, string>> {
  const engine = await getEngine();
  const harness = engine.harnesses.find(harnessId);
  const env: Record<string, string> = {};
  for (const name of harness?.credentials ?? []) {
    const v = process.env[name];
    if (v) env[name] = v;
  }
  Object.assign(env, await getSecrets(`agent:${harnessId}:`));

  const providers = await listModelProviders();
  const supports = (kind: string) => harness?.modelProviders?.includes(kind) ?? false;
  const provider =
    (modelProviderId && providers.find((p) => p.id === modelProviderId)) || providers.find((p) => supports(p.kind));
  if (provider && harness) Object.assign(env, providerEnv(provider, await getSecrets(`provider:${provider.id}:`), harness));
  return Object.fromEntries(Object.entries(env).filter(([, v]) => v));
}

export async function agentStatuses() {
  const engine = await getEngine();
  const out: Record<string, { ready: boolean; reason?: string }> = {};
  for (const h of engine.harnesses.list()) out[h.id] = h.status(await resolveAgentEnv(h.id));
  return out;
}

/** Saved settings + secrets + env fallbacks for one sandbox provider. */
export async function sandboxConfig(providerId: string): Promise<SandboxConfig> {
  const engine = await getEngine();
  const plugin = engine.sandboxes.get(providerId);
  const saved = await getSetting<Record<string, string>>(`sandbox:${providerId}`, {});
  const secret = await getSecrets(`sandbox:${providerId}:`);
  const config: SandboxConfig = {};
  for (const f of plugin.fields) {
    const v = secret[f.name] ?? saved[f.name] ?? (f.env ? process.env[f.env] : undefined);
    if (v) config[f.name] = v;
  }
  return config;
}

export async function projectModelProvider(projectId: string) {
  const p = await db.query.projects.findFirst({ where: eq(schema.projects.id, projectId) });
  return p?.modelProviderId ?? null;
}

/** Save a sandbox provider's settings; secret fields are encrypted, empty secrets are kept. */
export async function saveSandboxConfig(providerId: string, values: Record<string, string>) {
  const engine = await getEngine();
  const plugin = engine.sandboxes.get(providerId);
  const saved = await getSetting<Record<string, string>>(`sandbox:${plugin.id}`, {});
  for (const f of plugin.fields) {
    const v = values[f.name];
    if (v === undefined) continue;
    if (f.secret) {
      if (v) await setSecret(`sandbox:${plugin.id}:${f.name}`, v);
    } else saved[f.name] = v;
  }
  await setSetting(`sandbox:${plugin.id}`, saved);
}
