'use client';
import { useEffect, useState } from 'react';
import { CheckIcon, ExternalLinkIcon, Loader2Icon, PlusIcon, SearchIcon, SparklesIcon, StarIcon } from 'lucide-react';
import type { SkillListing } from '@/core/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Pill } from '@/components/app/common';
import { cn } from '@/lib/utils';

type Installed = { id: string; name: string; description: string; repo: string | null; sourceId: string; size: number; tags: string[] };
type Source = { id: string; name: string; description: string };

const QUICK = ['planning', 'debugging', 'testing', 'design', 'tokens', 'security', 'documentation'];

export function SkillFinder({ sources, initialInstalled }: { sources: Source[]; initialInstalled: Installed[] }) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState<Set<string>>(new Set(sources.map((s) => s.id)));
  const [results, setResults] = useState<SkillListing[]>([]);
  const [errors, setErrors] = useState<Array<{ sourceId: string; message: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [installed, setInstalled] = useState(initialInstalled);
  const [installing, setInstalling] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(async () => {
      setLoading(true);
      const res = await fetch(`/api/skills?q=${encodeURIComponent(q)}&sources=${[...active].join(',')}`);
      const body = await res.json();
      setResults(body.listings ?? []);
      setErrors(body.errors ?? []);
      setLoading(false);
    }, 300);
    return () => clearTimeout(t);
  }, [q, active]);

  const have = new Set(installed.map((i) => i.name));

  async function install(l: SkillListing) {
    setInstalling(l.id);
    const res = await fetch('/api/skills/install', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(l) });
    setInstalling(null);
    if (res.ok) setInstalled(await (await fetch('/api/skills?installed=1')).json());
    else alert((await res.json()).error);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <section className="grid content-start gap-4">
        <div className="rounded-xl border bg-card p-4 shadow-xs">
          <div className="relative">
            <SearchIcon className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="h-11 pl-9 text-[15px]" placeholder="What should your agents get better at?" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {QUICK.map((w) => (
              <button key={w} onClick={() => setQ(w)} className={cn('rounded-full border px-3 py-1 text-xs transition', q === w ? 'border-primary bg-brand-50 text-primary' : 'hover:bg-muted')}>
                {w}
              </button>
            ))}
            <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
              Sources:
              {sources.map((s) => (
                <button
                  key={s.id}
                  title={s.description}
                  onClick={() =>
                    setActive((a) => {
                      const n = new Set(a);
                      n.has(s.id) ? n.delete(s.id) : n.add(s.id);
                      return n;
                    })
                  }
                  className={cn('rounded-md border px-2 py-0.5', active.has(s.id) ? 'border-primary bg-brand-50 text-primary' : 'text-muted-foreground')}
                >
                  {s.name}
                </button>
              ))}
            </span>
          </div>
        </div>

        {errors.map((e) => (
          <div key={e.sourceId} className="rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">
            {e.sourceId}: {e.message}
          </div>
        ))}

        <div className="grid gap-3 md:grid-cols-2">
          {results.map((l) => {
            const done = have.has(l.name);
            return (
              <div key={l.id} className="flex flex-col rounded-xl border bg-card p-5 shadow-xs transition hover:border-brand-100">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{l.name}</div>
                    <div className="mt-0.5 flex items-center gap-2 truncate text-xs text-muted-foreground">
                      {l.repo ?? l.ref}
                      {l.stars ? (
                        <span className="inline-flex items-center gap-0.5">
                          <StarIcon className="size-3" />
                          {Intl.NumberFormat('en', { notation: 'compact' }).format(l.stars)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <Pill tone={l.sourceId === 'curated' ? 'blue' : 'neutral'}>{l.sourceId === 'curated' ? 'Recommended' : 'GitHub'}</Pill>
                </div>
                <p className="mt-3 line-clamp-3 flex-1 text-sm leading-relaxed text-muted-foreground">{l.description}</p>
                <div className="mt-4 flex items-center gap-2">
                  {done ? (
                    <Button size="sm" variant="secondary" onClick={() => install(l)} disabled={installing === l.id}>
                      <CheckIcon /> In library
                    </Button>
                  ) : (
                    <Button size="sm" onClick={() => install(l)} disabled={installing === l.id}>
                      {installing === l.id ? <Loader2Icon className="animate-spin" /> : <PlusIcon />} Add to library
                    </Button>
                  )}
                  {l.url && (
                    <Button size="sm" variant="ghost" asChild>
                      <a href={l.url} target="_blank" rel="noreferrer">
                        <ExternalLinkIcon /> Source
                      </a>
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {loading && <div className="text-center text-sm text-muted-foreground">Searching…</div>}
      </section>

      <aside className="h-fit rounded-xl border bg-card p-5 shadow-xs">
        <div className="mb-4 flex items-center justify-between">
          <span className="font-semibold">Your library</span>
          <Pill tone="blue">{installed.length}</Pill>
        </div>
        <div className="grid gap-1">
          {installed.map((s) => (
            <div key={s.id} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted/60">
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-brand-50 text-primary">
                <SparklesIcon className="size-4" />
              </span>
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{s.name}</div>
                <div className="truncate text-xs text-muted-foreground">{s.repo ?? s.sourceId}</div>
              </div>
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}
