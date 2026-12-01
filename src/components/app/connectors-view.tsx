'use client';
import { TimeAgo } from '@/components/app/time-ago';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2Icon, ExternalLinkIcon, Loader2Icon, PlugZapIcon, Trash2Icon, XCircleIcon } from 'lucide-react';
import type { ConnectorTemplate } from '@/core/plugins/connectors';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { ConfigForm } from '@/components/app/config-form';
import { Pill, timeAgo } from '@/components/app/common';

type Template = Omit<ConnectorTemplate, 'mcp' | 'env'>;
type Connector = {
  id: string;
  template: string;
  name: string;
  enabled: number;
  status: string;
  statusMessage: string | null;
  tools: string[];
  checkedAt: string | null;
};

function Logo({ t }: { t?: Template }) {
  return <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-50 text-xs font-bold text-brand-700">{t?.logo ?? '?'}</span>;
}

export function ConnectorsView({ templates, connectors }: { templates: Template[]; connectors: Connector[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<{ t: Template; c?: Connector } | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const byId = new Map(templates.map((t) => [t.id, t]));
  const categories = [...new Set(templates.map((t) => t.category))];

  async function test(id: string) {
    setTesting(id);
    await fetch(`/api/connectors/${id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'test' }) });
    setTesting(null);
    router.refresh();
  }

  return (
    <div className="grid gap-8">
      <section>
        <h2 className="mb-3 text-sm font-semibold tracking-wide text-muted-foreground uppercase">Connected ({connectors.length})</h2>
        {connectors.length ? (
          <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
            {connectors.map((c) => {
              const t = byId.get(c.template);
              return (
                <div key={c.id} className="flex flex-wrap items-center gap-4 border-b px-5 py-4 last:border-0">
                  <Logo t={t} />
                  <div className="min-w-48 flex-1">
                    <div className="font-medium">{c.name}</div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
                      {c.status === 'ok' ? (
                        <CheckCircle2Icon className="size-3.5 text-success" />
                      ) : c.status === 'error' ? (
                        <XCircleIcon className="size-3.5 text-destructive" />
                      ) : null}
                      <span className="truncate">{c.statusMessage ?? 'Not tested yet'}</span>
                      {c.checkedAt && <span className="text-xs">· <TimeAgo date={c.checkedAt} /></span>}
                    </div>
                  </div>
                  {c.tools.length > 0 && (
                    <div className="hidden max-w-sm flex-wrap gap-1 xl:flex">
                      {c.tools.slice(0, 4).map((x) => (
                        <Pill key={x}>{x}</Pill>
                      ))}
                      {c.tools.length > 4 && <Pill>+{c.tools.length - 4}</Pill>}
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={() => test(c.id)} disabled={testing === c.id}>
                      {testing === c.id ? <Loader2Icon className="animate-spin" /> : <PlugZapIcon />} Test
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => t && setEditing({ t, c })}>Edit</Button>
                    <Switch
                      checked={!!c.enabled}
                      onCheckedChange={async (v) => {
                        await fetch(`/api/connectors/${c.id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'toggle', enabled: v }) });
                        router.refresh();
                      }}
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 text-muted-foreground hover:text-destructive"
                      onClick={async () => {
                        if (!confirm(`Remove ${c.name}?`)) return;
                        await fetch(`/api/connectors/${c.id}`, { method: 'DELETE' });
                        router.refresh();
                      }}
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
            Nothing connected yet. Pick a service below – it takes about a minute.
          </div>
        )}
      </section>

      {categories.map((cat) => (
        <section key={cat}>
          <h2 className="mb-3 text-sm font-semibold tracking-wide text-muted-foreground uppercase">{cat}</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {templates
              .filter((t) => t.category === cat)
              .map((t) => (
                <button
                  key={t.id}
                  onClick={() => setEditing({ t })}
                  className="flex items-start gap-3 rounded-xl border bg-card p-4 text-left shadow-xs transition hover:border-brand-100 hover:bg-brand-50/40"
                >
                  <Logo t={t} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-medium">
                      {t.name}
                      {connectors.some((c) => c.template === t.id) && <Pill tone="green">Connected</Pill>}
                    </div>
                    <div className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{t.description}</div>
                  </div>
                </button>
              ))}
          </div>
        </section>
      ))}

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-lg">
          {editing && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  <Logo t={editing.t} />
                  <div>
                    <DialogTitle>{editing.c ? `Edit ${editing.c.name}` : `Connect ${editing.t.name}`}</DialogTitle>
                    <DialogDescription>{editing.t.description}</DialogDescription>
                  </div>
                </div>
              </DialogHeader>
              {editing.t.docs && (
                <a href={editing.t.docs} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
                  How to get a token <ExternalLinkIcon className="size-3" />
                </a>
              )}
              <ConfigForm
                columns={1}
                fields={editing.t.fields.map((f) => ({ ...f, isSet: !!editing.c && f.secret }))}
                submitLabel={editing.c ? 'Save' : 'Connect'}
                onSave={async (values) => {
                  const res = await fetch('/api/connectors', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ id: editing.c?.id, template: editing.t.id, values }),
                  });
                  const body = await res.json();
                  if (!res.ok) return body.error;
                  await fetch(`/api/connectors/${body.id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'test' }) });
                  setEditing(null);
                }}
              />
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
