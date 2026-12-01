'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2Icon, Loader2Icon, PlusIcon, StarIcon, Trash2Icon, XCircleIcon, ZapIcon } from 'lucide-react';
import type { SettingsView } from '@/core/services/settings/view';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Pill } from '@/components/app/common';

type Kind = SettingsView['providerKinds'][number];
type Provider = SettingsView['providers'][number];

function ProviderDialog({ kind, existing, onClose }: { kind: Kind; existing?: Provider; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(existing?.name ?? kind.label);
  const [baseUrl, setBaseUrl] = useState(existing?.baseUrl ?? kind.defaultBaseUrl ?? '');
  const [models, setModels] = useState((existing?.models ?? kind.suggestedModels).join(', '));
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [plain, setPlain] = useState<Record<string, string>>({});
  const [isDefault, setDefault] = useState(!!existing?.isDefault);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'provider.save',
        id: existing?.id,
        kind: kind.kind,
        name,
        baseUrl: kind.needsBaseUrl || kind.defaultBaseUrl ? baseUrl : undefined,
        models: models.split(',').map((m) => m.trim()),
        isDefault,
        secrets: { ...secrets, ...plain },
      }),
    });
    setBusy(false);
    if (!res.ok) return setError((await res.json()).error);
    router.refresh();
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{existing ? `Edit ${existing.name}` : `Add ${kind.label}`}</DialogTitle>
          <DialogDescription>{kind.blurb}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="p-name">Display name</Label>
            <Input id="p-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          {(kind.needsBaseUrl || kind.defaultBaseUrl) && (
            <div className="grid gap-1.5">
              <Label htmlFor="p-base">Base URL</Label>
              <Input id="p-base" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={kind.kind === 'custom-anthropic' ? 'https://llm.example.com' : 'https://llm.example.com/v1'} />
            </div>
          )}
          {kind.fields.map((f) => (
            <div key={f.name} className="grid gap-1.5">
              <Label htmlFor={`p-${f.name}`}>
                {f.label} {f.optional && <span className="font-normal text-muted-foreground">(optional)</span>}
              </Label>
              <Input
                id={`p-${f.name}`}
                type={f.secret ? 'password' : 'text'}
                autoComplete="off"
                placeholder={existing?.secrets[f.name] ? `Saved ${existing.secrets[f.name].hint} – type to replace` : f.placeholder}
                onChange={(e) => (f.secret ? setSecrets((s) => ({ ...s, [f.name]: e.target.value })) : setPlain((s) => ({ ...s, [f.name]: e.target.value })))}
              />
            </div>
          ))}
          <div className="grid gap-1.5">
            <Label htmlFor="p-models">Models</Label>
            <Input id="p-models" value={models} onChange={(e) => setModels(e.target.value)} placeholder="model-a, model-b" />
            <p className="text-xs text-muted-foreground">Works with: {kind.agents.join(', ')}</p>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={isDefault} onChange={(e) => setDefault(e.target.checked)} className="size-4 accent-[var(--primary)]" />
            Use as the default provider
          </label>
          {error && <div className="rounded-md bg-danger-soft px-3 py-2 text-sm text-destructive">{error}</div>}
          <Button onClick={save} disabled={busy}>
            {busy && <Loader2Icon className="animate-spin" />} Save provider
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ModelProviders({ kinds, providers }: { kinds: Kind[]; providers: Provider[] }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<{ kind: Kind; existing?: Provider } | null>(null);
  const [tests, setTests] = useState<Record<string, { ok: boolean; message: string } | 'busy'>>({});
  const kindOf = (k: string) => kinds.find((x) => x.kind === k)!;

  async function test(id: string) {
    setTests((t) => ({ ...t, [id]: 'busy' }));
    const res = await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'provider.test', id }) });
    const body = await res.json().catch(() => ({ ok: false, message: 'failed' }));
    setTests((t) => ({ ...t, [id]: res.ok ? body : { ok: false, message: body.error ?? 'failed' } }));
  }

  return (
    <div className="grid gap-8">
      <section className="grid gap-3">
        {providers.length === 0 && (
          <div className="rounded-xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
            No model providers yet. Add one below – agents use it automatically.
          </div>
        )}
        {providers.map((p) => {
          const t = tests[p.id];
          const k = kindOf(p.kind);
          return (
            <div key={p.id} className="flex flex-wrap items-center gap-4 rounded-xl border bg-card px-5 py-4 shadow-xs">
              <span className="grid size-10 place-items-center rounded-lg bg-brand-50 text-xs font-bold text-brand-700">{k?.label.slice(0, 2).toUpperCase()}</span>
              <div className="min-w-56 flex-1">
                <div className="flex items-center gap-2 font-medium">
                  {p.name}
                  {!!p.isDefault && (
                    <Pill tone="blue">
                      <StarIcon className="size-3" /> Default
                    </Pill>
                  )}
                </div>
                <div className="mt-0.5 truncate text-sm text-muted-foreground">
                  {k?.label}
                  {p.baseUrl ? ` · ${p.baseUrl}` : ''}
                  {Object.values(p.secrets)[0] ? ` · key ${Object.values(p.secrets)[0].hint}` : ''}
                </div>
                {p.models.length > 0 && <div className="mt-1 truncate text-xs text-muted-foreground">Models: {p.models.join(', ')}</div>}
              </div>
              {t && t !== 'busy' && (
                <span className={`flex items-center gap-1 text-sm ${t.ok ? 'text-success' : 'text-destructive'}`}>
                  {t.ok ? <CheckCircle2Icon className="size-4" /> : <XCircleIcon className="size-4" />} {t.message}
                </span>
              )}
              <div className="flex gap-1.5">
                <Button size="sm" variant="outline" onClick={() => test(p.id)} disabled={t === 'busy'}>
                  {t === 'busy' ? <Loader2Icon className="animate-spin" /> : <ZapIcon />} Test
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: k, existing: p })}>Edit</Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8 text-muted-foreground hover:text-destructive"
                  onClick={async () => {
                    if (!confirm(`Remove ${p.name}?`)) return;
                    await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'provider.delete', id: p.id }) });
                    router.refresh();
                  }}
                >
                  <Trash2Icon />
                </Button>
              </div>
            </div>
          );
        })}
      </section>

      <section>
        <h3 className="mb-3 text-sm font-semibold">Add a provider</h3>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {kinds.map((k) => (
            <button
              key={k.kind}
              onClick={() => setDialog({ kind: k })}
              className="flex items-start gap-3 rounded-xl border bg-card p-4 text-left shadow-xs transition hover:border-brand-100 hover:bg-brand-50/40"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                <PlusIcon className="size-4" />
              </span>
              <div>
                <div className="font-medium">{k.label}</div>
                <div className="mt-0.5 text-sm text-muted-foreground">{k.blurb}</div>
              </div>
            </button>
          ))}
        </div>
      </section>
      {dialog && <ProviderDialog kind={dialog.kind} existing={dialog.existing} onClose={() => setDialog(null)} />}
    </div>
  );
}
