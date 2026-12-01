export function StatusPill({ status }: { status: string }) {
  const map: Record<string, string> = {
    idle: 'text-mute border-line-2',
    queued: 'text-dim border-line-2',
    provisioning: 'text-warn border-warn/40',
    'sandbox-ready': 'text-accent border-accent/40',
    running: 'text-accent border-accent/40',
    completed: 'text-ok border-ok/40',
    failed: 'text-bad border-bad/40',
    cancelled: 'text-mute border-line-2',
  };
  const live = ['provisioning', 'running', 'queued', 'sandbox-ready'].includes(status);
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${map[status] ?? map.idle}`}>
      <span className={`h-1.5 w-1.5 rounded-full bg-current ${live ? 'pulse' : ''}`} />
      {status}
    </span>
  );
}

export function ReadyDot({ ready }: { ready: boolean }) {
  return <span className={`mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full ${ready ? 'bg-ok' : 'bg-mute/60'}`} />;
}

export function timeAgo(d: string | Date) {
  const s = Math.max(1, Math.round((Date.now() - new Date(d).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}
