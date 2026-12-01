'use client';
import { useEffect, useState } from 'react';
import type { SkillListing } from '@/core/types';

type Installed = { id: string; name: string; description: string; repo: string | null; sourceId: string; size: number; tags: string[] };
type Source = { id: string; name: string; description: string };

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

  const installedNames = new Set(installed.map((i) => i.name));
  const installedRefs = new Set(installed.map((i) => i.repo));

  async function install(l: SkillListing) {
    setInstalling(l.id);
    const res = await fetch('/api/skills/install', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(l),
    });
    setInstalling(null);
    if (res.ok) {
      const list = await fetch('/api/skills?installed=1');
      setInstalled(await list.json());
    } else {
      alert((await res.json()).error);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <section className="grid content-start gap-4">
        <div className="card flex flex-wrap items-center gap-3 p-3">
          <input
            className="input min-w-60 flex-1"
            placeholder="Search skills: debugging, design, tokens, tdd, superpowers…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoFocus
          />
          <div className="flex gap-1.5">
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
                className={`chip ${active.has(s.id) ? '!border-accent !text-fg' : ''}`}
              >
                {s.name}
              </button>
            ))}
          </div>
        </div>

        {errors.map((e) => (
          <div key={e.sourceId} className="rounded-lg border border-warn/30 bg-warn/5 px-3 py-2 text-xs text-warn">
            {e.sourceId}: {e.message}
          </div>
        ))}

        <div className="grid gap-3 md:grid-cols-2">
          {results.map((l) => {
            const done = installedNames.has(l.name) || (l.sourceId === 'github' && installedRefs.has(l.repo ?? null as any));
            return (
              <div key={l.id} className="card flex flex-col p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{l.name}</div>
                    <div className="mt-0.5 truncate font-mono text-[11px] text-mute">
                      {l.repo ?? l.ref} {l.stars ? `· ★ ${Intl.NumberFormat('en', { notation: 'compact' }).format(l.stars)}` : ''}
                    </div>
                  </div>
                  <span className="chip shrink-0 !text-[10px]">{l.sourceId}</span>
                </div>
                <p className="mt-2 line-clamp-3 flex-1 text-[13px] leading-relaxed text-dim">{l.description}</p>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap gap-1">
                    {l.tags.slice(0, 3).map((t) => (
                      <span key={t} className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] text-mute">
                        {t}
                      </span>
                    ))}
                  </div>
                  <button className={`btn shrink-0 ${done ? '' : 'btn-primary'}`} disabled={installing === l.id} onClick={() => install(l)}>
                    {installing === l.id ? 'Installing…' : done ? 'Reinstall' : 'Install'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        {loading && <div className="text-center text-xs text-mute">searching…</div>}
      </section>

      <aside className="card h-fit p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="label">Installed library</span>
          <span className="text-xs text-mute">{installed.length}</span>
        </div>
        <div className="grid gap-2">
          {installed.map((s) => (
            <div key={s.id} className="rounded-lg border border-line p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[13px] font-medium">
                  <span className="text-accent-2">✦</span> {s.name}
                </span>
                <span className="text-[10px] text-mute">{(s.size / 1024).toFixed(1)} KB</span>
              </div>
              <div className="mt-0.5 truncate font-mono text-[10.5px] text-mute">{s.repo ?? s.sourceId}</div>
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}
