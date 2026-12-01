/** Read model for the Settings and Environments pages (no secret values). */
import { getEngine } from '@/core/engine';
import { describeSecrets } from '@/core/services/settings/secrets';
import { getSetting } from '@/core/services/settings/store';
import { getGeneral } from '@/core/services/settings/general';
import { AGENT_ACCOUNT_FIELDS, PROVIDER_KINDS } from '@/core/services/settings/providers';
import { agentStatuses, listModelProviders, sandboxConfig } from '@/core/services/settings/credentials';

export async function settingsView() {
  const engine = await getEngine();
  const statuses = await agentStatuses();
  const providers = await Promise.all(
    (await listModelProviders()).map(async (p) => ({ ...p, secrets: await describeSecrets(`provider:${p.id}:`) })),
  );
  const agents = await Promise.all(
    engine.harnesses.list().map(async (h) => ({
      id: h.id,
      name: h.name,
      vendor: h.vendor,
      tagline: h.tagline,
      fields: AGENT_ACCOUNT_FIELDS[h.id] ?? [],
      secrets: await describeSecrets(`agent:${h.id}:`),
      status: statuses[h.id],
    })),
  );
  const sandboxes = await Promise.all(
    engine.sandboxes.list().map(async (s) => {
      const saved = await getSetting<Record<string, string>>(`sandbox:${s.id}`, {});
      const secrets = await describeSecrets(`sandbox:${s.id}:`);
      const effective = await sandboxConfig(s.id);
      return {
        id: s.id,
        name: s.name,
        tagline: s.tagline,
        description: s.description,
        kind: s.kind,
        isolation: s.isolation,
        fields: s.fields.map((f) => ({
          ...f,
          value: f.secret ? undefined : saved[f.name] ?? '',
          secret: f.secret,
          isSet: f.secret ? !!secrets[f.name] || !!(f.env && process.env[f.env]) : undefined,
          hint: f.secret ? secrets[f.name]?.hint ?? (f.env && process.env[f.env] ? 'from server env' : undefined) : undefined,
        })),
        status: s.status(effective),
        lifecycle: {
          stop: !!s.lifecycle?.stop,
          start: !!s.lifecycle?.start,
          snapshot: !!s.lifecycle?.snapshot,
          restore: !!s.lifecycle?.restore,
          destroy: !!s.lifecycle?.destroy,
        },
      };
    }),
  );
  return { general: await getGeneral(), providerKinds: PROVIDER_KINDS, providers, agents, sandboxes };
}
export type SettingsView = Awaited<ReturnType<typeof settingsView>>;
