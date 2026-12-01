import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-sm text-muted-foreground">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-[15px] text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mx-auto w-full max-w-7xl px-8 py-8', className)}>{children}</div>;
}

const TONES = {
  neutral: 'bg-muted text-muted-foreground ring-border',
  blue: 'bg-brand-50 text-brand-700 ring-brand-100',
  green: 'bg-success-soft text-success ring-success/20',
  amber: 'bg-warning-soft text-warning ring-warning/20',
  red: 'bg-danger-soft text-destructive ring-destructive/20',
} as const;
export type Tone = keyof typeof TONES;

export function Pill({ tone = 'neutral', children, dot, className }: { tone?: Tone; children: ReactNode; dot?: boolean | 'pulse'; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', TONES[tone], className)}>
      {dot && <span className={cn('size-1.5 rounded-full bg-current', dot === 'pulse' && 'pulse')} />}
      {children}
    </span>
  );
}

const STATUS: Record<string, { label: string; tone: Tone; live?: boolean }> = {
  idle: { label: 'Idle', tone: 'neutral' },
  queued: { label: 'Starting', tone: 'blue', live: true },
  provisioning: { label: 'Preparing environment', tone: 'amber', live: true },
  'sandbox-ready': { label: 'Environment ready', tone: 'blue', live: true },
  running: { label: 'Working', tone: 'blue', live: true },
  completed: { label: 'Done', tone: 'green' },
  failed: { label: 'Needs attention', tone: 'red' },
  cancelled: { label: 'Stopped', tone: 'neutral' },
  creating: { label: 'Creating', tone: 'amber', live: true },
  stopped: { label: 'Stopped', tone: 'neutral' },
  destroyed: { label: 'Deleted', tone: 'neutral' },
  online: { label: 'Online', tone: 'green' },
  active: { label: 'Running', tone: 'green' },
  offline: { label: 'Offline', tone: 'red' },
};

export function StatusPill({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, tone: 'neutral' as Tone };
  return (
    <Pill tone={s.tone} dot={s.live ? 'pulse' : true}>
      {s.label}
    </Pill>
  );
}

export const isLive = (status: string) => !!STATUS[status]?.live;

export function StatCard({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-5 shadow-xs">
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        {label}
        {icon && <span className="text-primary">{icon}</span>}
      </div>
      <div className="mt-2 text-3xl font-semibold tracking-tight">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid place-items-center rounded-xl border border-dashed bg-card px-6 py-14 text-center">
      {icon && <div className="mb-3 grid size-11 place-items-center rounded-full bg-brand-50 text-primary">{icon}</div>}
      <div className="text-base font-semibold">{title}</div>
      {children && <div className="mt-1 max-w-md text-sm text-muted-foreground">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Meter({ value, max, label }: { value?: number; max?: number; label: string }) {
  const pct = value != null && max ? Math.min(100, Math.round((value / max) * 100)) : null;
  return (
    <div className="min-w-0">
      <div className="flex justify-between gap-2 text-xs text-muted-foreground">
        <span className="truncate">{label}</span>
        <span className="tabular-nums">{pct == null ? '—' : `${pct}%`}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={cn('h-full rounded-full', pct != null && pct > 85 ? 'bg-destructive' : pct != null && pct > 65 ? 'bg-warning' : 'bg-primary')}
          style={{ width: `${pct ?? 0}%` }}
        />
      </div>
    </div>
  );
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function timeAgo(d: string | Date | null | undefined) {
  if (!d) return 'never';
  const s = Math.max(1, Math.round((Date.now() - new Date(d).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function formatDuration(sec?: number) {
  if (!sec) return '—';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

export function ProviderMark({ id, className }: { id: string; className?: string }) {
  const map: Record<string, [string, string]> = {
    cloudflare: ['CF', 'bg-orange-50 text-orange-600'],
    e2b: ['E2B', 'bg-amber-50 text-amber-700'],
    vercel: ['▲', 'bg-slate-900 text-white'],
    aws: ['AWS', 'bg-yellow-50 text-yellow-800'],
    server: ['◼', 'bg-brand-50 text-primary'],
    local: ['⌂', 'bg-slate-100 text-slate-600'],
    'claude-code': ['CC', 'bg-orange-50 text-orange-700'],
    codex: ['CX', 'bg-emerald-50 text-emerald-700'],
    'github-copilot': ['GH', 'bg-slate-900 text-white'],
    opencode: ['OC', 'bg-slate-100 text-slate-700'],
    pi: ['π', 'bg-violet-50 text-violet-700'],
    demo: ['▶', 'bg-brand-50 text-primary'],
  };
  const [t, c] = map[id] ?? [id.slice(0, 2).toUpperCase(), 'bg-muted text-muted-foreground'];
  return <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg text-xs font-bold', c, className)}>{t}</span>;
}
