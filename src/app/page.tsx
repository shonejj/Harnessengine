import Link from 'next/link';
import { TimeAgo } from '@/components/app/time-ago';
import { ArrowRightIcon, BotIcon, CloudIcon, FolderKanbanIcon, PlusIcon, ServerIcon } from 'lucide-react';
import { listProjects, registrySnapshot } from '@/core/services/projects';
import { listEnvironments } from '@/core/services/environments';
import { listNodes } from '@/core/services/nodes';
import { Button } from '@/components/ui/button';
import { EmptyState, Page, PageHeader, Pill, ProviderMark, StatCard, StatusPill, plural, timeAgo } from '@/components/app/common';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [projects, registry, envs, nodes] = await Promise.all([listProjects(), registrySnapshot(), listEnvironments(), listNodes()]);
  const agent = new Map(registry.harnesses.map((h) => [h.id, h]));
  const where = new Map(registry.sandboxes.map((s) => [s.id, s]));
  const nodeName = new Map(nodes.map((n) => [n.id, n.name]));
  const running = envs.filter((e) => e.status === 'running').length;
  const real = registry.harnesses.filter((h) => h.runtimeLocation !== 'simulated');
  const ready = real.filter((h) => h.status.ready).length;

  return (
    <Page>
      <PageHeader
        title="Projects"
        description="Each project is a workspace where an AI agent works on your task in its own isolated environment."
        actions={
          <Button asChild size="lg">
            <Link href="/projects/new">
              <PlusIcon /> New project
            </Link>
          </Button>
        }
      />

      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Projects" value={projects.length} hint={`${projects.filter((p) => p.status === 'running').length} working right now`} icon={<FolderKanbanIcon className="size-4" />} />
        <StatCard label="Active environments" value={running} hint={`${envs.length} total, across ${new Set(envs.map((e) => e.provider)).size || 0} providers`} icon={<CloudIcon className="size-4" />} />
        <StatCard label="Your servers" value={`${nodes.filter((n) => n.online).length}/${nodes.length}`} hint="online" icon={<ServerIcon className="size-4" />} />
        <StatCard
          label="Agents ready"
          value={`${ready}/${real.length}`}
          hint={ready ? 'connected to a model provider' : <Link href="/settings" className="text-primary hover:underline">Add an API key →</Link>}
          icon={<BotIcon className="size-4" />}
        />
      </div>

      {projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanbanIcon className="size-5" />}
          title="Create your first project"
          action={
            <Button asChild>
              <Link href="/projects/new">
                <PlusIcon /> New project
              </Link>
            </Button>
          }
        >
          Describe what you want built or fixed, pick an agent and where it should run. You can try it without any API keys using the
          demo agent.
        </EmptyState>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
          <div className="grid grid-cols-[minmax(0,2.2fr)_1.2fr_1.2fr_0.9fr_0.7fr_24px] gap-4 border-b bg-muted/50 px-5 py-2.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            <span>Project</span>
            <span>Agent</span>
            <span>Runs on</span>
            <span>Status</span>
            <span>Updated</span>
            <span />
          </div>
          {projects.map((p) => {
            const a = agent.get(p.harnessId);
            const w = where.get(p.sandboxProvider);
            return (
              <Link
                key={p.id}
                href={`/projects/${p.id}`}
                className="group grid grid-cols-[minmax(0,2.2fr)_1.2fr_1.2fr_0.9fr_0.7fr_24px] items-center gap-4 border-b px-5 py-4 last:border-0 hover:bg-brand-50/40"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium group-hover:text-primary">{p.name}</div>
                  <div className="mt-0.5 truncate text-sm text-muted-foreground">{p.lastPrompt ?? p.description ?? 'No tasks yet'}</div>
                  <div className="mt-1.5 flex gap-1.5">
                    <Pill>{plural(p.skillCount, 'skill')}</Pill>
                    <Pill>{plural(p.runCount, 'task')}</Pill>
                  </div>
                </div>
                <div className="flex min-w-0 items-center gap-2.5">
                  <ProviderMark id={p.harnessId} className="size-8" />
                  <span className="truncate text-sm">{a?.name ?? p.harnessId}</span>
                </div>
                <div className="flex min-w-0 items-center gap-2.5">
                  <ProviderMark id={p.sandboxProvider} className="size-8" />
                  <span className="truncate text-sm">
                    {p.nodeId ? nodeName.get(p.nodeId) ?? 'Your server' : w?.name}
                  </span>
                </div>
                <div>
                  <StatusPill status={p.status} />
                </div>
                <span className="text-sm text-muted-foreground"><TimeAgo date={p.updatedAt} /></span>
                <ArrowRightIcon className="size-4 text-muted-foreground opacity-0 transition group-hover:opacity-100" />
              </Link>
            );
          })}
        </div>
      )}
    </Page>
  );
}
