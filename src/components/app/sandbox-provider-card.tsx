'use client';
import Link from 'next/link';
import type { SettingsView } from '@/core/services/settings/view';
import { ConfigForm, postSettings } from '@/components/app/config-form';
import { Pill, ProviderMark } from '@/components/app/common';

type P = SettingsView['sandboxes'][number];

export function SandboxProviderCard({ p }: { p: P }) {
  const caps = Object.entries(p.lifecycle)
    .filter(([k, v]) => v === true && k !== 'stopLabel')
    .map(([k]) => ({ stop: 'Stop', start: 'Start', snapshot: 'Snapshots', restore: 'Restore', destroy: 'Delete' })[k]);
  return (
    <div className="rounded-xl border bg-card p-6 shadow-xs">
      <div className="flex items-start gap-3">
        <ProviderMark id={p.id} className="size-10" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base font-semibold">{p.name}</span>
            {p.status.ready ? <Pill tone="green" dot>Connected</Pill> : <Pill tone="amber">Not set up</Pill>}
            <Pill>{p.isolation}</Pill>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{p.description}</p>
          {caps.length > 0 && <div className="mt-2 text-xs text-muted-foreground">Supports: {caps.join(' · ')}</div>}
        </div>
      </div>
      {p.kind === 'server' ? (
        <div className="mt-4">
          <Link href="/servers" className="text-sm font-medium text-primary hover:underline">Manage your servers →</Link>
        </div>
      ) : p.fields.length ? (
        <div className="mt-5 border-t pt-5">
          <ConfigForm fields={p.fields} submitLabel="Save connection" onSave={(values) => postSettings({ action: 'sandbox.save', providerId: p.id, values })} />
        </div>
      ) : null}
    </div>
  );
}
