'use client';
import { TimeAgo } from '@/components/app/time-ago';
import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CloudIcon, FolderTreeIcon, MessagesSquareIcon, SlidersHorizontalIcon } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { ConversationView, type RunRow, type StreamMsg } from '@/components/app/conversation-view';
import { FileManager } from '@/components/app/file-manager';
import { EnvironmentCard, type EnvRow, type Lifecycle } from '@/components/app/environment-card';
import { EmptyState, timeAgo } from '@/components/app/common';
import { cn } from '@/lib/utils';

type Opt = { id: string; name: string };

function Chips({ all, value, onChange }: { all: Opt[]; value: Set<string>; onChange: (v: Set<string>) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {all.map((o) => {
        const on = value.has(o.id);
        return (
          <button
            key={o.id}
            type="button"
            onClick={() => {
              const n = new Set(value);
              on ? n.delete(o.id) : n.add(o.id);
              onChange(n);
            }}
            className={cn(
              'rounded-full border px-3 py-1 text-sm transition',
              on ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:border-brand-100 hover:bg-brand-50',
            )}
          >
            {o.name}
          </button>
        );
      })}
    </div>
  );
}

export function ProjectWorkspace(props: {
  initialTab: string;
  project: { id: string; name: string; status: string; harnessId: string; model: string | null; instructions: string | null; modelProviderId: string | null; repoUrl: string | null };
  runs: RunRow[];
  env: EnvRow | null;
  envEvents: Array<{ id: number; action: string; status: string; message: string | null; createdAt: string }>;
  lifecycle: Lifecycle;
  providerName: string;
  agents: Array<{ id: string; name: string; ready: boolean; models: string[] }>;
  skills: Array<{ id: string; name: string; description: string }>;
  selectedSkills: string[];
  connectors: Opt[];
  selectedConnectors: string[];
  providers: Opt[];
}) {
  const router = useRouter();
  const [tab, setTab] = useState(props.initialTab);
  const [filesKey, setFilesKey] = useState(0);
  const p = props.project;

  const [agentId, setAgentId] = useState(p.harnessId);
  const [model, setModel] = useState(p.model ?? '');
  const [providerId, setProviderId] = useState(p.modelProviderId ?? '');
  const [instructions, setInstructions] = useState(p.instructions ?? '');
  const [skills, setSkills] = useState(new Set(props.selectedSkills));
  const [connectors, setConnectors] = useState(new Set(props.selectedConnectors));
  const [saved, setSaved] = useState(false);

  const onActivity = useCallback(
    (m: StreamMsg) => {
      if (m.payload.type === 'file-change' || (m.payload.type === 'status' && ['completed', 'failed'].includes(m.payload.status))) {
        setFilesKey((k) => k + 1);
        if (m.payload.type === 'status') router.refresh();
      }
    },
    [router],
  );

  async function save() {
    await fetch(`/api/projects/${p.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        harnessId: agentId,
        model,
        modelProviderId: providerId,
        instructions,
        skills: [...skills],
        connectors: [...connectors],
      }),
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
    router.refresh();
  }

  return (
    <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col gap-4">
      <TabsList className="h-10 bg-muted/70">
        <TabsTrigger value="conversation" className="px-4"><MessagesSquareIcon /> Conversation</TabsTrigger>
        <TabsTrigger value="files" className="px-4"><FolderTreeIcon /> Files</TabsTrigger>
        <TabsTrigger value="environment" className="px-4"><CloudIcon /> Environment</TabsTrigger>
        <TabsTrigger value="settings" className="px-4"><SlidersHorizontalIcon /> Settings</TabsTrigger>
      </TabsList>

      <TabsContent value="conversation" forceMount className="min-h-0 flex-1 data-[state=inactive]:hidden">
        <ConversationView projectId={p.id} runs={props.runs} initialStatus={p.status} onActivity={onActivity} />
      </TabsContent>

      <TabsContent value="files" className="min-h-0 flex-1">
        <FileManager projectId={p.id} refreshKey={filesKey} />
      </TabsContent>

      <TabsContent value="environment" className="scroll-thin min-h-0 flex-1 overflow-auto">
        {props.env ? (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            <EnvironmentCard env={props.env} providerName={props.providerName} lifecycle={props.lifecycle} compact />
            <div className="rounded-xl border bg-card p-5 shadow-xs">
              <div className="mb-3 text-sm font-semibold">Activity</div>
              <ol className="grid gap-3">
                {props.envEvents.map((e) => (
                  <li key={e.id} className="flex gap-3 text-sm">
                    <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', e.status === 'ok' ? 'bg-success' : 'bg-destructive')} />
                    <div className="min-w-0">
                      <div className="font-medium capitalize">{e.action}</div>
                      {e.message && <div className="truncate text-muted-foreground">{e.message}</div>}
                      <div className="text-xs text-muted-foreground"><TimeAgo date={e.createdAt} /></div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        ) : (
          <EmptyState icon={<CloudIcon className="size-5" />} title="No environment yet">
            An environment on {props.providerName} is created the first time the agent runs.
          </EmptyState>
        )}
      </TabsContent>

      <TabsContent value="settings" className="scroll-thin min-h-0 flex-1 overflow-auto">
        <div className="grid max-w-3xl gap-6 rounded-xl border bg-card p-6 shadow-xs">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label>Agent</Label>
              <select className="h-9 rounded-md border bg-background px-3 text-sm" value={agentId} onChange={(e) => setAgentId(e.target.value)}>
                {props.agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} {a.ready ? '' : '(needs API key)'}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label>Model provider</Label>
              <select className="h-9 rounded-md border bg-background px-3 text-sm" value={providerId} onChange={(e) => setProviderId(e.target.value)}>
                <option value="">Automatic</option>
                {props.providers.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label>Model <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input value={model} onChange={(e) => setModel(e.target.value)} placeholder={props.agents.find((a) => a.id === agentId)?.models.join(', ')} />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label>Standing instructions</Label>
            <Textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} className="min-h-24" placeholder="e.g. Use pnpm. Never push to main. Write tests for new code." />
          </div>
          <div className="grid gap-2">
            <Label>Skills</Label>
            <Chips all={props.skills.map((s) => ({ id: s.name, name: s.name }))} value={skills} onChange={setSkills} />
          </div>
          <div className="grid gap-2">
            <Label>Connectors</Label>
            {props.connectors.length ? <Chips all={props.connectors} value={connectors} onChange={setConnectors} /> : <span className="text-sm text-muted-foreground">No connectors configured yet.</span>}
          </div>
          {p.repoUrl && <div className="text-sm text-muted-foreground">Repository: <span className="font-mono">{p.repoUrl}</span></div>}
          <div className="flex items-center gap-3">
            <Button onClick={save}>Save changes</Button>
            {saved && <span className="text-sm text-success">Saved</span>}
          </div>
        </div>
        <div className="mt-6 flex max-w-3xl flex-wrap items-center justify-between gap-4 rounded-xl border border-destructive/30 bg-card p-6 shadow-xs">
          <div>
            <div className="font-semibold">Delete this project</div>
            <p className="text-sm text-muted-foreground">Removes the project, its history and its environment. Push anything you want to keep first.</p>
          </div>
          <Button
            variant="outline"
            className="border-destructive/40 text-destructive hover:bg-danger-soft hover:text-destructive"
            onClick={async () => {
              if (!confirm(`Delete “${p.name}” and its environment? This cannot be undone.`)) return;
              await fetch(`/api/projects/${p.id}`, { method: 'DELETE' });
              router.push('/');
              router.refresh();
            }}
          >
            Delete project
          </Button>
        </div>
      </TabsContent>
    </Tabs>
  );
}
