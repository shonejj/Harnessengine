/** Read model for the Settings and Environments pages (no secret values). */
import { getEngine } from '@/core/engine';
import { describeSecrets } from '@/core/services/settings/secrets';
import { getSetting } from '@/core/services/settings/store';
import { getGeneral } from '@/core/services/settings/general';
import { PROVIDER_KINDS } from '@/core/services/settings/model-providers';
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
      runtimeLocation: h.runtimeLocation,
      fields: h.accountFields ?? [],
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
        stopLabel: s.stopLabel,
        fields: s.fields.map((f) => ({
          ...f,
          value: f.secret ? undefined : saved[f.name] ?? '',
          secret: f.secret,
          isSet: f.secret ? !!secrets[f.name] || !!(f.env && process.env[f.env]) : undefined,
          hint: f.secret ? secrets[f.name]?.hint ?? (f.env && process.env[f.env] ? 'from server env' : undefined) : undefined,
        })),
        status: s.status(effective),
        lifecycle: {
          stopLabel: s.stopLabel,
          stop: !!s.lifecycle?.stop,
          start: !!s.lifecycle?.start,
          snapshot: !!s.lifecycle?.snapshot,
          restore: !!s.lifecycle?.restore,
          destroy: !!s.lifecycle?.destroy,
        },
      };
    }),
  );
  const providerKinds = PROVIDER_KINDS.map((k) => ({
    ...k,
    agents: engine.harnesses.list().filter((h) => h.modelProviders?.includes(k.kind)).map((h) => h.name),
  }));
  return { general: await getGeneral(), providerKinds, providers, agents, sandboxes };
}
export type SettingsView = Awaited<ReturnType<typeof settingsView>>;
