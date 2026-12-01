'use client';
import { TimeAgo } from '@/components/app/time-ago';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CameraIcon, HistoryIcon, Loader2Icon, PauseIcon, PlayIcon, Trash2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatDuration, Meter, ProviderMark, StatusPill } from '@/components/app/common';

export type EnvRow = {
  id: string;
  provider: string;
  externalId: string;
  status: string;
  projectId: string | null;
  projectName?: string | null;
  snapshots: Array<{ id: string; name: string; createdAt: string; size?: number }>;
  metrics: Record<string, number | string> | null;
  createdAt: string | Date;
  lastActiveAt: string | Date;
};
export type Lifecycle = { stop: boolean; start: boolean; snapshot: boolean; restore: boolean; destroy: boolean; stopLabel?: string };

export function EnvironmentCard({
  env,
  providerName,
  lifecycle,
  compact,
}: {
  env: EnvRow;
  providerName: string;
  lifecycle: Lifecycle;
  compact?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const m = (env.metrics ?? {}) as Record<string, number>;

  async function act(action: string, arg?: string) {
    if (action === 'destroy' && !confirm('Delete this environment? Files that are not in a snapshot or pushed to git are lost.')) return;
    setBusy(action);
    setError(null);
    const res = await fetch(`/api/environments/${env.id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, arg }),
    });
    setBusy(null);
    if (!res.ok) setError((await res.json()).error);
    router.refresh();
  }

  const btn = (action: string, label: string, icon: React.ReactNode, show: boolean, variant: 'outline' | 'ghost' = 'outline') =>
    show && (
      <Button size="sm" variant={variant} disabled={!!busy || env.status === 'destroyed'} onClick={() => act(action, action === 'snapshot' ? `snapshot-${env.snapshots.length + 1}` : undefined)}>
        {busy === action ? <Loader2Icon className="animate-spin" /> : icon}
        {label}
      </Button>
    );

  return (
    <div className="rounded-xl border bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-start gap-3">
        <ProviderMark id={env.provider} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{compact ? providerName : env.projectName ?? 'Unassigned'}</span>
            <StatusPill status={env.status === 'running' ? 'active' : env.status} />
          </div>
          <div className="mt-0.5 truncate text-sm text-muted-foreground">
            {compact ? 'Private environment for this project' : providerName} · <span className="font-mono text-xs">{env.externalId.slice(0, 28)}</span>
          </div>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          <div><TimeAgo date={env.lastActiveAt} prefix="Active " /></div>
          <div><TimeAgo date={env.createdAt} prefix="Created " /></div>
        </div>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-4">
        <Meter label={`CPU · ${m.cpus ?? '–'} cores`} value={m.cpuLoad} max={m.cpus} />
        <Meter label={`Memory · ${m.memTotalMb ? Math.round(m.memTotalMb / 1024) + ' GB' : '–'}`} value={m.memUsedMb} max={m.memTotalMb} />
        <Meter label={`Disk · ${m.diskTotalMb ? Math.round(m.diskTotalMb / 1024) + ' GB' : '–'}`} value={m.diskUsedMb} max={m.diskTotalMb} />
        <div className="text-xs text-muted-foreground">
          Uptime
          <div className="mt-0.5 text-sm font-medium text-foreground tabular-nums">{formatDuration(m.uptimeSec)}</div>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2 border-t pt-4">
        {env.status === 'running' && btn('stop', lifecycle.stopLabel ?? 'Stop', <PauseIcon />, lifecycle.stop)}
        {env.status === 'stopped' && btn('start', 'Start', <PlayIcon />, lifecycle.start)}
        {btn('snapshot', 'Save snapshot', <CameraIcon />, lifecycle.snapshot)}
        {lifecycle.restore && env.snapshots.length > 0 && (
          <select
            className="h-8 rounded-md border bg-background px-2 text-sm"
            disabled={!!busy}
            value=""
            onChange={(e) => e.target.value && act('restore', e.target.value)}
          >
            <option value="">Restore snapshot…</option>
            {env.snapshots.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {new Date(s.createdAt).toISOString().slice(0, 16).replace('T', ' ')} UTC
              </option>
            ))}
          </select>
        )}
        <div className="ml-auto">{btn('destroy', 'Delete', <Trash2Icon />, lifecycle.destroy, 'ghost')}</div>
        {!lifecycle.stop && !lifecycle.snapshot && !lifecycle.destroy && (
          <span className="text-xs text-muted-foreground">This provider manages the lifecycle automatically.</span>
        )}
      </div>
      {env.snapshots.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <HistoryIcon className="size-3.5" /> {env.snapshots.length} snapshot{env.snapshots.length > 1 ? 's' : ''}, latest <TimeAgo date={env.snapshots.at(-1)!.createdAt} />
        </div>
      )}
      {error && <div className="mt-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-destructive">{error}</div>}
    </div>
  );
}
