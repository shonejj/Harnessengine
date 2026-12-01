'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { RegistrySnapshot } from '@/core/projects';
import { ReadyDot } from './ui';

type Installed = { id: string; name: string; description: string; tags: string[] };
type Rec = { name: string; title: string; reason: string; confidence: number };

export function NewProjectForm({
  registry,
  installed,
}: {
  registry: RegistrySnapshot;
  installed: Installed[];
}) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [harnessId, setHarnessId] = useState(
    registry.harnesses.find((h) => h.id === registry.defaults.harness && h.status.ready)?.id ??
      registry.harnesses.find((h) => h.status.ready)?.id ??
      registry.defaults.harness,
  );
  const [sandbox, setSandbox] = useState(
    registry.sandboxes.find((s) => s.id === registry.defaults.sandbox && s.status.ready)?.id ??
      registry.sandboxes.find((s) => s.status.ready)?.id ??
      registry.defaults.sandbox,
  );
  const [selected, setSelected] = useState<Set<string>>(
    new Set(registry.defaults.skills.filter((s) => installed.some((i) => i.name === s))),
  );
  const [recs, setRecs] = useState<Rec[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Skill finder: recommend skills as the prompt is typed.
  useEffect(() => {
    const t = setTimeout(async () => {
      if (!prompt.trim()) return setRecs([]);
      const res = await fetch(`/api/skills/recommend?prompt=${encodeURIComponent(prompt)}`);
      setRecs(await res.json());
    }, 250);
    return () => clearTimeout(t);
  }, [prompt]);

  const recNames = useMemo(() => new Map(recs.map((r) => [r.name, r])), [recs]);
  const sortedSkills = useMemo(
    () =>
      [...installed].sort(
        (a, b) => (recNames.get(b.name)?.confidence ?? 0) - (recNames.get(a.name)?.confidence ?? 0),
      ),
    [installed, recNames],
  );

  const toggle = (n: string) =>
    setSelected((s) => {
      const next = new Set(s);
      next.has(n) ? next.delete(n) : next.add(n);
      return next;
    });

  const applyRecs = () => setSelected((s) => new Set([...s, ...recs.filter((r) => r.confidence >= 0.5).map((r) => r.name)]));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: name || prompt.slice(0, 48) || 'Untitled project',
        harnessId,
        sandboxProvider: sandbox,
        skills: [...selected],
        prompt,
      }),
    });
    const body = await res.json();
    setBusy(false);
    if (!res.ok) return setError(body.error);
    router.push(`/projects/${body.project.id}`);
  }

  return (
    <form onSubmit={submit} className="card p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-base font-semibold">New project session</h2>
        <span className="text-xs text-mute">spins up a dedicated sandbox</span>
      </div>

      <div className="grid gap-4">
        <div className="grid gap-1.5">
          <label className="label">Project name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="acme-landing" />
        </div>
        <div className="grid gap-1.5">
          <label className="label">What should the agent do?</label>
          <textarea
            className="input min-h-24 resize-y font-mono text-[13px]"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Build a landing page for a minimal todo app with a waitlist form"
          />
        </div>

        <div className="grid gap-1.5">
          <label className="label">Harness</label>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
            {registry.harnesses.map((h) => (
              <button
                type="button"
                key={h.id}
                onClick={() => setHarnessId(h.id)}
                className={`rounded-lg border p-2.5 text-left transition ${
                  harnessId === h.id ? 'border-accent bg-accent/10' : 'border-line-2 hover:border-mute'
                }`}
              >
                <div className="flex items-start justify-between gap-2 text-[13px] font-medium">
                  {h.name}
                  <ReadyDot ready={h.status.ready} />
                </div>
                <div className="mt-0.5 text-[11px] text-mute">{h.vendor}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-1.5">
          <label className="label">Sandbox</label>
          <div className="grid grid-cols-3 gap-2">
            {registry.sandboxes.map((s) => (
              <button
                type="button"
                key={s.id}
                onClick={() => setSandbox(s.id)}
                className={`rounded-lg border p-2.5 text-left transition ${
                  sandbox === s.id ? 'border-accent bg-accent/10' : 'border-line-2 hover:border-mute'
                }`}
              >
                <div className="flex items-start justify-between gap-2 text-[13px] font-medium">
                  {s.name}
                  <ReadyDot ready={s.status.ready} />
                </div>
                <div className="mt-0.5 text-[11px] text-mute">{s.isolation}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-1.5">
          <div className="flex items-center justify-between">
            <label className="label">Skills</label>
            {recs.some((r) => r.confidence >= 0.5) && (
              <button type="button" onClick={applyRecs} className="text-xs text-accent hover:underline">
                ✦ apply skill-finder picks
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {sortedSkills.map((s) => {
              const rec = recNames.get(s.name);
              const on = selected.has(s.name);
              return (
                <button
                  type="button"
                  key={s.id}
                  title={rec?.reason ? `Skill finder: ${rec.reason}` : s.description}
                  onClick={() => toggle(s.name)}
                  className={`chip transition ${
                    on ? '!border-accent !bg-accent/15 !text-fg' : rec && rec.confidence >= 0.5 ? '!border-accent-2/60' : ''
                  }`}
                >
                  {rec && rec.confidence >= 0.5 && <span className="text-accent-2">✦</span>}
                  {s.name}
                </button>
              );
            })}
            {!installed.length && <span className="text-xs text-mute">No skills installed – visit Skill Finder.</span>}
          </div>
        </div>

        {error && <div className="rounded-lg border border-bad/40 bg-bad/10 p-2.5 text-xs text-bad">{error}</div>}

        <button className="btn btn-primary justify-center py-2.5" disabled={busy}>
          {busy ? 'Spinning up…' : 'Create & run'}
        </button>
      </div>
    </form>
  );
}
