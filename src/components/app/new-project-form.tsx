'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckIcon, GitBranchIcon, Loader2Icon, PlugIcon, SparklesIcon, WandSparklesIcon } from 'lucide-react';
import type { RegistrySnapshot } from '@/core/services/projects';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Pill, ProviderMark } from '@/components/app/common';
import { cn } from '@/lib/utils';

type Rec = { name: string; title: string; reason: string; confidence: number };

function Section({ n, title, description, children }: { n: number; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-6 shadow-xs">
      <div className="mb-5 flex items-start gap-3">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{n}</span>
        <div>
          <h2 className="font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function Choice({ selected, onClick, children, disabled }: { selected: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'relative flex items-start gap-3 rounded-lg border p-3.5 text-left transition-all',
        selected ? 'border-primary bg-brand-50/60 ring-2 ring-primary/15' : 'hover:border-brand-100 hover:bg-muted/40',
        disabled && 'cursor-not-allowed opacity-60',
      )}
    >
      {children}
      {selected && <CheckIcon className="absolute top-3 right-3 size-4 text-primary" />}
    </button>
  );
}

export function NewProjectForm({
  registry,
  skills,
  connectors,
  nodes,
  providers,
}: {
  registry: RegistrySnapshot;
  skills: Array<{ id: string; name: string; description: string }>;
  connectors: Array<{ id: string; name: string; template: string; status: string }>;
  nodes: Array<{ id: string; name: string; online: boolean; os: string | null }>;
  providers: Array<{ id: string; name: string; kind: string; models: string[] }>;
}) {
  const router = useRouter();
  const agents = registry.harnesses;
  const places = registry.sandboxes;
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const templates = registry.templates;
  const [templateId, setTemplateId] = useState('blank');
  const [version, setVersion] = useState('latest');
  const [importing, setImporting] = useState(false);
  const template = templates.find((t) => t.id === templateId);
  const isSimulated = (a: (typeof agents)[number]) => a.runtimeLocation === 'simulated';
  const [agentId, setAgentId] = useState(
    agents.find((a) => a.status.ready && !isSimulated(a))?.id ?? agents.find(isSimulated)?.id ?? agents[0].id,
  );
  const [placeId, setPlaceId] = useState(
    places.find((p) => p.status.ready && p.kind !== 'host' && p.kind !== 'server')?.id ??
      (nodes.some((n) => n.online) ? places.find((p) => p.kind === 'server')?.id : undefined) ??
      places.find((p) => p.status.ready)?.id ??
      places[0].id,
  );
  const [nodeId, setNodeId] = useState(nodes.find((n) => n.online)?.id ?? '');
  const [providerId, setProviderId] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set(registry.defaults.skills));
  const [pickedConnectors, setPickedConnectors] = useState<Set<string>>(new Set());
  const [recs, setRecs] = useState<Rec[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(async () => {
      if (!prompt.trim()) return setRecs([]);
      const res = await fetch(`/api/skills/recommend?prompt=${encodeURIComponent(prompt)}`);
      const next: Rec[] = await res.json();
      setRecs(next);
      setPicked((s) => new Set([...s, ...next.filter((r) => r.confidence >= 0.5).map((r) => r.name)]));
    }, 400);
    return () => clearTimeout(t);
  }, [prompt]);

  const recMap = useMemo(() => new Map(recs.map((r) => [r.name, r])), [recs]);
  const sortedSkills = useMemo(
    () => [...skills].sort((a, b) => (recMap.get(b.name)?.confidence ?? (picked.has(b.name) ? 0.3 : 0)) - (recMap.get(a.name)?.confidence ?? (picked.has(a.name) ? 0.3 : 0))),
    [skills, recMap, picked],
  );
  const agent = agents.find((a) => a.id === agentId)!;
  const place = places.find((p) => p.id === placeId)!;
  const needsServer = place.kind === 'server';
  const compatibleProviders = providers;

  const toggle = (set: Set<string>, v: string) => {
    const n = new Set(set);
    n.has(v) ? n.delete(v) : n.add(v);
    return n;
  };

  async function submit() {
    setBusy(true);
    setError(null);
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: name || prompt.split('\n')[0].slice(0, 60) || 'Untitled project',
        description: prompt.slice(0, 300),
        harnessId: agentId,
        sandboxProvider: placeId,
        nodeId: needsServer ? nodeId : undefined,
        modelProviderId: providerId || undefined,
        repoUrl: importing && repoUrl ? repoUrl : undefined,
        templateId,
        templateVersion: version,
        skills: [...picked],
        connectors: [...pickedConnectors],
        prompt,
      }),
    });
    const body = await res.json();
    setBusy(false);
    if (!res.ok) return setError(body.error);
    router.push(`/projects/${body.project.id}`);
  }

  const blockers = [
    !prompt.trim() && 'Describe the task',
    !agent.status.ready && `${agent.name} needs an API key`,
    !place.status.ready && `${place.name} is not set up`,
    needsServer && !nodeId && 'Pick a server',
    importing && !/^(https?|git|ssh|file):\/\/|^git@/.test(repoUrl) && 'Enter a repository URL',
  ].filter(Boolean) as string[];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="grid gap-5">
        <Section n={1} title="What should the agent do?" description="Plain language is fine. You can keep chatting with the agent afterwards.">
          <div className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="task">Task</Label>
              <Textarea
                id="task"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                className="min-h-28 text-[15px]"
                placeholder="e.g. Build a landing page for our new invoicing product with a waitlist form"
              />
            </div>
            <div className="grid max-w-md gap-1.5">
              <Label htmlFor="name">Project name</Label>
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Invoicing landing page" />
            </div>
          </div>
        </Section>

        <Section n={2} title="Choose a starting point" description="A ready-made template installs the SDK and a starter app for you. Or import your own repository.">
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((t) => (
              <Choice key={t.id} selected={!importing && templateId === t.id} onClick={() => { setImporting(false); setTemplateId(t.id); setVersion(t.versions.find((v) => v.default)?.id ?? t.versions[0].id); }}>
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-xs font-bold text-brand-700">{t.logo}</span>
                <div className="min-w-0 pr-5">
                  <div className="text-sm font-semibold">{t.name}</div>
                  <div className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{t.tagline}</div>
                </div>
              </Choice>
            ))}
            <Choice selected={importing} onClick={() => { setImporting(true); setTemplateId('blank'); }}>
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                <GitBranchIcon className="size-4" />
              </span>
              <div className="min-w-0 pr-5">
                <div className="text-sm font-semibold">Import from Git</div>
                <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Clone an existing repository into the environment.</div>
              </div>
            </Choice>
          </div>
          {importing ? (
            <div className="mt-4 grid max-w-xl gap-1.5">
              <Label htmlFor="repo">Repository URL</Label>
              <Input id="repo" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="https://github.com/acme/website" />
              <p className="text-xs text-muted-foreground">Private GitHub repositories use the token from your GitHub connector.</p>
            </div>
          ) : (
            template && template.versions.length > 1 && (
              <div className="mt-4 grid max-w-xs gap-1.5">
                <Label>Version</Label>
                <select className="h-9 rounded-md border bg-background px-3 text-sm" value={version} onChange={(e) => setVersion(e.target.value)}>
                  {template.versions.map((v) => (
                    <option key={v.id} value={v.id}>{v.label}</option>
                  ))}
                </select>
              </div>
            )
          )}
        </Section>

        <Section n={3} title="Choose an agent" description="Each agent is a different AI coding assistant. They all get the same skills and connectors.">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {agents.map((a) => (
              <Choice key={a.id} selected={agentId === a.id} onClick={() => setAgentId(a.id)}>
                <ProviderMark id={a.id} />
                <div className="min-w-0 pr-5">
                  <div className="flex items-center gap-2 text-sm font-semibold">{a.name}</div>
                  <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{a.tagline}</div>
                  <div className="mt-2">{a.status.ready ? <Pill tone="green" dot>Ready</Pill> : <Pill tone="amber">Needs API key</Pill>}</div>
                </div>
              </Choice>
            ))}
          </div>
          {!agent.status.ready && (
            <p className="mt-3 text-sm text-warning">
              {agent.name} isn’t connected yet. <Link href="/settings" className="font-medium text-primary hover:underline">Add a model provider or API key →</Link>
            </p>
          )}
          {!isSimulated(agent) && compatibleProviders.length > 0 && (
            <div className="mt-4 grid max-w-sm gap-1.5">
              <Label>Model provider</Label>
              <select className="h-9 rounded-md border bg-background px-3 text-sm" value={providerId} onChange={(e) => setProviderId(e.target.value)}>
                <option value="">Automatic (default provider)</option>
                {compatibleProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </Section>

        <Section n={4} title="Where should it run?" description="Every project gets its own private environment. Pick a cloud provider or one of your own servers.">
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {places.map((p) => (
              <Choice key={p.id} selected={placeId === p.id} onClick={() => setPlaceId(p.id)}>
                <ProviderMark id={p.id} />
                <div className="min-w-0 pr-5">
                  <div className="text-sm font-semibold">{p.name}</div>
                  <div className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{p.tagline}</div>
                  <div className="mt-2">
                    {p.kind === 'server' ? (
                      <Pill tone={nodes.some((n) => n.online) ? 'green' : 'neutral'} dot>
                        {nodes.filter((n) => n.online).length} online
                      </Pill>
                    ) : p.status.ready ? (
                      <Pill tone="green" dot>Ready</Pill>
                    ) : (
                      <Pill tone="amber">Set up</Pill>
                    )}
                  </div>
                </div>
              </Choice>
            ))}
          </div>
          {needsServer && (
            <div className="mt-4 grid max-w-md gap-1.5">
              <Label>Server</Label>
              {nodes.length ? (
                <select className="h-9 rounded-md border bg-background px-3 text-sm" value={nodeId} onChange={(e) => setNodeId(e.target.value)}>
                  {nodes.map((n) => (
                    <option key={n.id} value={n.id} disabled={!n.online}>
                      {n.name} {n.online ? '' : '(offline)'}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No servers yet. <Link href="/servers" className="font-medium text-primary hover:underline">Add one in a minute →</Link>
                </p>
              )}
            </div>
          )}
          {!place.status.ready && !needsServer && (
            <p className="mt-3 text-sm text-warning">
              {place.name}: {place.status.reason}.{' '}
              <Link href="/environments?tab=providers" className="font-medium text-primary hover:underline">Set it up →</Link>
            </p>
          )}
        </Section>

        <Section n={5} title="Skills and connectors" description="Skills teach the agent how to work. Connectors give it access to your tools.">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium">
            <SparklesIcon className="size-4 text-primary" /> Skills
            {recs.some((r) => r.confidence >= 0.5) && (
              <span className="flex items-center gap-1 text-xs font-normal text-muted-foreground">
                <WandSparklesIcon className="size-3.5" /> suggestions picked for your task
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {sortedSkills.map((s) => {
              const on = picked.has(s.name);
              const rec = recMap.get(s.name);
              return (
                <button
                  key={s.id}
                  type="button"
                  title={rec?.reason ? `Suggested: ${rec.reason}` : s.description}
                  onClick={() => setPicked((x) => toggle(x, s.name))}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition',
                    on ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:border-brand-100 hover:bg-brand-50',
                  )}
                >
                  {on && <CheckIcon className="size-3.5" />}
                  {s.name}
                  {rec && rec.confidence >= 0.5 && !on && <WandSparklesIcon className="size-3 text-primary" />}
                </button>
              );
            })}
          </div>

          <div className="mt-6 mb-2 flex items-center gap-2 text-sm font-medium">
            <PlugIcon className="size-4 text-primary" /> Connectors
          </div>
          {connectors.length ? (
            <div className="flex flex-wrap gap-2">
              {connectors.map((c) => {
                const on = pickedConnectors.has(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setPickedConnectors((x) => toggle(x, c.id))}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition',
                      on ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:border-brand-100 hover:bg-brand-50',
                    )}
                  >
                    {on && <CheckIcon className="size-3.5" />}
                    {c.name}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No connectors yet. <Link href="/connectors" className="font-medium text-primary hover:underline">Connect GitHub, Linear, Notion or any MCP server →</Link>
            </p>
          )}
        </Section>
      </div>

      <aside className="lg:sticky lg:top-8 lg:self-start">
        <div className="rounded-xl border bg-card p-5 shadow-xs">
          <div className="text-sm font-semibold">Summary</div>
          <dl className="mt-4 grid gap-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Agent</dt>
              <dd className="truncate font-medium">{agent.name}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Runs on</dt>
              <dd className="truncate font-medium">
                {needsServer ? nodes.find((n) => n.id === nodeId)?.name ?? 'Your server' : place.name}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Starting point</dt>
              <dd className="truncate font-medium">{importing ? 'Git repository' : `${template?.name}${template && template.versions.length > 1 ? ` · ${template.versions.find((v) => v.id === version)?.label}` : ''}`}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Skills</dt>
              <dd className="font-medium">{picked.size}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Connectors</dt>
              <dd className="font-medium">{pickedConnectors.size}</dd>
            </div>
            {importing && repoUrl && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Repository</dt>
                <dd className="truncate font-medium">{repoUrl.replace(/^https?:\/\/(www\.)?github\.com\//, '')}</dd>
              </div>
            )}
          </dl>
          {error && <div className="mt-4 rounded-md bg-danger-soft p-3 text-sm text-destructive">{error}</div>}
          {blockers.length > 0 && (
            <ul className="mt-4 grid gap-1 text-xs text-muted-foreground">
              {blockers.map((b) => (
                <li key={b}>• {b}</li>
              ))}
            </ul>
          )}
          <Button className="mt-5 w-full" size="lg" disabled={busy || blockers.length > 0} onClick={submit}>
            {busy ? <Loader2Icon className="animate-spin" /> : null}
            {busy ? 'Starting…' : 'Create project & start'}
          </Button>
        </div>
      </aside>
    </div>
  );
}
