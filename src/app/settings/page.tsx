import { settingsView } from '@/core/services/settings/view';
import { Page, PageHeader, Pill, ProviderMark } from '@/components/app/common';
import { LinkTabs } from '@/components/app/link-tabs';
import { ModelProviders } from '@/components/app/model-providers';
import { AgentAccountForm, GeneralForm } from '@/components/app/settings-forms';

export const dynamic = 'force-dynamic';

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const tab = (await searchParams).tab ?? 'models';
  const s = await settingsView();
  return (
    <Page className="max-w-6xl">
      <PageHeader title="Settings" description="Connect AI model providers, agent accounts and workspace preferences. All keys are encrypted at rest and never shown again." />
      <LinkTabs
        current={tab}
        tabs={[
          { id: 'models', label: 'Model providers' },
          { id: 'agents', label: 'Agent accounts' },
          { id: 'general', label: 'General' },
        ]}
      />
      {tab === 'models' && <ModelProviders kinds={s.providerKinds} providers={s.providers} />}
      {tab === 'agents' && (
        <div className="grid gap-4">
          {s.agents
            .filter((a) => a.runtimeLocation !== 'simulated')
            .map((a) => (
              <div key={a.id} className="rounded-xl border bg-card p-6 shadow-xs">
                <div className="flex items-start gap-3">
                  <ProviderMark id={a.id} className="size-10" />
                  <div className="flex-1">
                    <div className="flex items-center gap-2 font-semibold">
                      {a.name}
                      {a.status.ready ? <Pill tone="green" dot>Ready</Pill> : <Pill tone="amber">Needs a key or provider</Pill>}
                    </div>
                    <p className="mt-0.5 text-sm text-muted-foreground">{a.tagline}</p>
                  </div>
                </div>
                <div className="mt-5 border-t pt-5">
                  {a.fields.length ? (
                    <AgentAccountForm harnessId={a.id} fields={a.fields.map((f) => ({ ...f, isSet: !!a.secrets[f.name], hint: a.secrets[f.name]?.hint }))} />
                  ) : (
                    <p className="text-sm text-muted-foreground">Uses your model providers – nothing else to configure.</p>
                  )}
                </div>
              </div>
            ))}
        </div>
      )}
      {tab === 'general' && (
        <div className="max-w-2xl rounded-xl border bg-card p-6 shadow-xs">
          <GeneralForm publicUrl={s.general.publicUrl ?? ''} workspaceName={s.general.workspaceName ?? ''} />
        </div>
      )}
    </Page>
  );
}
