import { ServerIcon } from 'lucide-react';
import { TimeAgo } from '@/components/app/time-ago';
import { listNodes } from '@/core/services/nodes';
import { listProjects } from '@/core/services/projects';
import { EmptyState, formatDuration, Meter, Page, PageHeader, Pill, StatusPill, plural, timeAgo } from '@/components/app/common';
import { AddServer } from '@/components/app/add-server';
import { AutoRefresh } from '@/components/app/auto-refresh';
import { RemoveServer } from '@/components/app/remove-server';

export const dynamic = 'force-dynamic';

const TOOL_LABEL: Record<string, string> = { git: 'Git', docker: 'Docker', claude: 'Claude Code', codex: 'Codex', copilot: 'Copilot', opencode: 'OpenCode' };

export default async function ServersPage() {
  const [nodes, projects] = await Promise.all([listNodes(), listProjects()]);
  return (
    <Page>
      <AutoRefresh ms={8000} />
      <PageHeader
        title="Your servers"
        description="Bring your own VPS or staging server. Install our lightweight agent once, then run projects on it and watch its health from here."
      />
      <div className="grid gap-6">
        <AddServer />
        {nodes.length === 0 ? (
          <EmptyState icon={<ServerIcon className="size-5" />} title="No servers connected yet">
            Generate an install command above and run it on your server. It shows up here within seconds.
          </EmptyState>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {nodes.map((n) => {
              const m = (n.metrics ?? {}) as Record<string, number>;
              const tools = ((n.info as { tools?: Record<string, boolean> }).tools ?? {}) as Record<string, boolean>;
              const assigned = projects.filter((p) => p.nodeId === n.id);
              return (
                <div key={n.id} className="rounded-xl border bg-card p-5 shadow-xs">
                  <div className="flex items-start gap-3">
                    <span className="grid size-10 place-items-center rounded-lg bg-brand-50 text-primary">
                      <ServerIcon className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{n.name}</span>
                        <StatusPill status={n.online ? 'online' : 'offline'} />
                      </div>
                      <div className="mt-0.5 truncate text-sm text-muted-foreground">
                        {n.hostname} · {n.os} · {n.arch} · agent v{n.agentVersion}
                      </div>
                    </div>
                    <div className="text-right text-xs text-muted-foreground">
                      Last seen <TimeAgo date={n.lastSeenAt} />
                      <div>Up {formatDuration(m.uptimeSec)}</div>
                    </div>
                  </div>
                  <div className="mt-5 grid gap-4 sm:grid-cols-3">
                    <Meter label={`CPU · ${m.cpus ?? '–'} cores`} value={m.cpuLoad} max={m.cpus} />
                    <Meter label={`Memory · ${m.memTotalMb ? (m.memTotalMb / 1024).toFixed(1) + ' GB' : '–'}`} value={m.memUsedMb} max={m.memTotalMb} />
                    <Meter label={`Disk · ${m.diskTotalMb ? Math.round(m.diskTotalMb / 1024) + ' GB' : '–'}`} value={m.diskUsedMb} max={m.diskTotalMb} />
                  </div>
                  <div className="mt-5 flex flex-wrap items-center gap-1.5 border-t pt-4">
                    <Pill tone="blue">{plural(m.activeJobs ?? 0, 'running task')}</Pill>
                    <Pill>{plural(assigned.length, 'project')}</Pill>
                    {Object.entries(TOOL_LABEL).map(([k, label]) => (
                      <Pill key={k} tone={tools[k] ? 'green' : 'neutral'}>
                        {tools[k] ? '✓' : '–'} {label}
                      </Pill>
                    ))}
                    <div className="ml-auto">
                      <RemoveServer id={n.id} name={n.name} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Page>
  );
}
