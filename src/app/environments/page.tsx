import Link from 'next/link';
import { TimeAgo } from '@/components/app/time-ago';
import { ActivityIcon, CameraIcon, CloudIcon, PauseCircleIcon } from 'lucide-react';
import { environmentEvents, listEnvironments, refreshMetrics } from '@/core/services/environments';
import { settingsView } from '@/core/services/settings/view';
import { EmptyState, Page, PageHeader, StatCard, timeAgo } from '@/components/app/common';
import { EnvironmentCard } from '@/components/app/environment-card';
import { SandboxProviderCard } from '@/components/app/sandbox-provider-card';
import { LinkTabs } from '@/components/app/link-tabs';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function EnvironmentsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const tab = (await searchParams).tab ?? 'monitor';
  await refreshMetrics().catch(() => {});
  const [envs, events, settings] = await Promise.all([listEnvironments(), environmentEvents(undefined, 40), settingsView()]);
  const providers = new Map(settings.sandboxes.map((s) => [s.id, s]));
  const live = envs.filter((e) => e.status !== 'destroyed');
  const envName = new Map(envs.map((e) => [e.id, e.projectName ?? e.externalId]));

  return (
    <Page>
      <PageHeader
        title="Environments"
        description="Every project runs in its own isolated environment – a tiny VM in the cloud or a workspace on your server. Monitor them, pause them, snapshot them."
      />
      <LinkTabs
        current={tab}
        tabs={[
          { id: 'monitor', label: `Monitoring (${live.length})` },
          { id: 'providers', label: 'Providers' },
          { id: 'activity', label: 'Activity' },
        ]}
      />

      {tab === 'monitor' && (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Running" value={live.filter((e) => e.status === 'running').length} icon={<ActivityIcon className="size-4" />} />
            <StatCard label="Stopped / paused" value={live.filter((e) => e.status === 'stopped').length} icon={<PauseCircleIcon className="size-4" />} />
            <StatCard label="Snapshots" value={live.reduce((n, e) => n + e.snapshots.length, 0)} icon={<CameraIcon className="size-4" />} />
            <StatCard
              label="Providers connected"
              value={`${settings.sandboxes.filter((s) => s.status.ready).length}/${settings.sandboxes.length}`}
              icon={<CloudIcon className="size-4" />}
            />
          </div>
          {live.length ? (
            <div className="grid gap-4 xl:grid-cols-2">
              {live.map((e) => (
                <EnvironmentCard
                  key={e.id}
                  env={e}
                  providerName={providers.get(e.provider)?.name ?? e.provider}
                  lifecycle={providers.get(e.provider)?.lifecycle ?? { stop: false, start: false, snapshot: false, restore: false, destroy: false }}
                />
              ))}
            </div>
          ) : (
            <EmptyState icon={<CloudIcon className="size-5" />} title="No environments yet">
              They are created automatically when a project starts. <Link href="/projects/new" className="text-primary hover:underline">Start a project →</Link>
            </EmptyState>
          )}
        </>
      )}

      {tab === 'providers' && (
        <div className="grid gap-4 lg:grid-cols-2">
          {settings.sandboxes.map((p) => (
            <SandboxProviderCard key={p.id} p={p} />
          ))}
        </div>
      )}

      {tab === 'activity' && (
        <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
          {events.length ? (
            events.map((e) => (
              <div key={e.id} className="flex items-center gap-4 border-b px-5 py-3 text-sm last:border-0">
                <span className={cn('size-2 rounded-full', e.status === 'ok' ? 'bg-success' : 'bg-destructive')} />
                <span className="w-24 font-medium capitalize">{e.action}</span>
                <span className="w-56 truncate">{envName.get(e.environmentId)}</span>
                <span className="flex-1 truncate text-muted-foreground">{e.message}</span>
                <span className="text-muted-foreground"><TimeAgo date={e.createdAt} /></span>
              </div>
            ))
          ) : (
            <div className="p-10 text-center text-sm text-muted-foreground">No activity yet.</div>
          )}
        </div>
      )}
    </Page>
  );
}
