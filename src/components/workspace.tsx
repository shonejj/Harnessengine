'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { RunEvent } from '@/core/types';
import { StatusPill } from './ui';

type Msg = { id: number; runId: string; type: string; payload: RunEvent; createdAt: string };
type Run = { id: string; prompt: string; status: string; harnessId: string; startedAt: string };

const LIVE = new Set(['queued', 'provisioning', 'sandbox-ready', 'running']);

function inlineCode(text: string) {
  return text.split(/(`[^`]+`)/g).map((part, i) =>
    part.startsWith('`') && part.endsWith('`') ? (
      <code key={i} className="rounded bg-panel-2 px-1 py-0.5 font-mono text-[12px] text-accent">
        {part.slice(1, -1)}
      </code>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

function ToolCard({ call, result }: { call: Extract<RunEvent, { type: 'tool-call' }>; result?: Extract<RunEvent, { type: 'tool-result' }> }) {
  const [open, setOpen] = useState(true);
  const input = call.input as Record<string, unknown> | undefined;
  const summary = typeof input?.command === 'string' ? input.command : typeof input?.path === 'string' ? input.path : JSON.stringify(call.input);
  const output = result ? (typeof result.output === 'string' ? result.output : JSON.stringify(result.output, null, 2)) : null;
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-bg">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-left">
        <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${result?.isError ? 'bg-bad/15 text-bad' : 'bg-accent/15 text-accent'}`}>
          {call.toolName}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-dim">{summary}</span>
        <span className="text-[10px] text-mute">{result ? (result.isError ? 'error' : 'done') : <span className="pulse">running</span>}</span>
      </button>
      {open && output && (
        <pre className="scroll-thin max-h-56 overflow-auto border-t border-line px-3 py-2 font-mono text-[11.5px] leading-relaxed text-dim">
          {output}
        </pre>
      )}
    </div>
  );
}

function RunBlock({ run, events }: { run: Run; events: Msg[] }) {
  const results = new Map<string, Extract<RunEvent, { type: 'tool-result' }>>();
  for (const e of events) if (e.payload.type === 'tool-result') results.set(e.payload.toolCallId, e.payload);

  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-accent/15 px-4 py-2.5 text-sm text-fg">{run.prompt}</div>
      </div>
      <div className="grid grid-cols-1 gap-2.5">
        {events.map((e) => {
          const p = e.payload;
          switch (p.type) {
            case 'status':
              return (
                <div key={e.id} className="flex items-center gap-2 text-[11px] text-mute">
                  <StatusPill status={p.status} />
                  {p.message && <span className="truncate font-mono">{p.message.split('\n')[0]}</span>}
                </div>
              );
            case 'text':
              return (
                <p key={e.id} className="whitespace-pre-wrap text-sm leading-relaxed text-fg/90">
                  {inlineCode(p.text)}
                </p>
              );
            case 'reasoning':
              return (
                <p key={e.id} className="border-l-2 border-line-2 pl-3 text-xs italic text-mute">
                  {p.text}
                </p>
              );
            case 'tool-call':
              return <ToolCard key={e.id} call={p} result={results.get(p.toolCallId)} />;
            case 'file-change':
              return (
                <div key={e.id} className="flex items-center gap-2 text-xs">
                  <span className="text-ok">+</span>
                  <span className="font-mono text-dim">{p.path}</span>
                  <span className="text-mute">{p.change}</span>
                </div>
              );
            case 'skill':
              return (
                <span key={e.id} className="chip w-fit !text-[11px]">
                  <span className="text-accent-2">✦</span> {p.name} {p.action}
                </span>
              );
            case 'log':
              return (
                <div
                  key={e.id}
                  className={`rounded-lg border px-3 py-2 font-mono text-xs ${
                    p.level === 'error' ? 'border-bad/40 bg-bad/10 text-bad' : 'border-line text-dim'
                  }`}
                >
                  {p.message}
                </div>
              );
            default:
              return null;
          }
        })}
      </div>
    </div>
  );
}

export function Workspace({
  projectId,
  initialRuns,
  initialStatus,
}: {
  projectId: string;
  initialRuns: Run[];
  initialStatus: string;
}) {
  const router = useRouter();
  const [events, setEvents] = useState<Msg[]>([]);
  const [runs, setRuns] = useState<Run[]>(initialRuns);
  const [status, setStatus] = useState(initialStatus);
  const [prompt, setPrompt] = useState('');
  const [files, setFiles] = useState<{ live: boolean; root?: string; files: string[] }>({ live: false, files: [] });
  const [openFile, setOpenFile] = useState<{ path: string; content: string } | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const refreshFiles = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}/files`);
    if (res.ok) setFiles(await res.json());
  }, [projectId]);

  useEffect(() => {
    const es = new EventSource(`/api/projects/${projectId}/events`);
    es.onmessage = (m) => {
      const msg = JSON.parse(m.data) as Msg;
      setEvents((prev) => (prev.some((e) => e.id === msg.id) ? prev : [...prev, msg]));
      if (msg.payload.type === 'status') {
        setStatus(msg.payload.status);
        setRuns((rs) => rs.map((r) => (r.id === msg.runId ? { ...r, status: (msg.payload as any).status } : r)));
        if (!LIVE.has(msg.payload.status)) {
          refreshFiles();
          router.refresh();
        }
      }
      if (msg.payload.type === 'file-change' || msg.payload.type === 'tool-result') refreshFiles();
    };
    refreshFiles();
    return () => es.close();
  }, [projectId, refreshFiles, router]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [events.length]);

  const byRun = useMemo(() => {
    const m = new Map<string, Msg[]>();
    for (const e of events) m.set(e.runId, [...(m.get(e.runId) ?? []), e]);
    return m;
  }, [events]);

  const ordered = [...runs].sort((a, b) => +new Date(a.startedAt) - +new Date(b.startedAt));
  const running = LIVE.has(status);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt.trim()) return;
    const res = await fetch(`/api/projects/${projectId}/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt }),
    });
    if (res.ok) {
      const run = await res.json();
      setRuns((rs) => [...rs, run]);
      setStatus('queued');
      setPrompt('');
    }
  }

  async function view(path: string) {
    const res = await fetch(`/api/projects/${projectId}/files?path=${encodeURIComponent(path)}`);
    if (res.ok) setOpenFile(await res.json());
  }

  return (
    <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="card flex min-h-0 flex-col">
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-5">
          <div className="grid grid-cols-1 gap-8">
            {ordered.map((r) => (
              <RunBlock key={r.id} run={r} events={byRun.get(r.id) ?? []} />
            ))}
            {!ordered.length && <div className="py-20 text-center text-sm text-mute">Send a prompt to start the session.</div>}
          </div>
          <div ref={bottom} />
        </div>
        <form onSubmit={send} className="border-t border-line p-3">
          <div className="flex items-end gap-2">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(e);
              }}
              placeholder={running ? 'Agent is working…' : 'Follow up… (⌘↵ to send)'}
              className="input min-h-11 flex-1 resize-none font-mono text-[13px]"
              rows={2}
            />
            {running ? (
              <button type="button" className="btn" onClick={() => fetch(`/api/projects/${projectId}/runs`, { method: 'DELETE' })}>
                Stop
              </button>
            ) : (
              <button className="btn btn-primary">Send</button>
            )}
          </div>
        </form>
      </section>

      <aside className="card flex min-h-0 flex-col">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <span className="label">Sandbox workspace</span>
          <span className={`text-[11px] ${files.live ? 'text-ok' : 'text-mute'}`}>{files.live ? '● live' : '○ not booted'}</span>
        </div>
        {files.root && <div className="truncate border-b border-line px-4 py-1.5 font-mono text-[10.5px] text-mute">{files.root}</div>}
        <div className="scroll-thin max-h-72 overflow-y-auto p-2">
          {files.files.map((f) => (
            <button
              key={f}
              onClick={() => view(f)}
              className={`block w-full truncate rounded px-2 py-1 text-left font-mono text-xs transition hover:bg-panel-2 ${
                openFile?.path === f ? 'bg-panel-2 text-accent' : 'text-dim'
              }`}
            >
              {f.includes('/') ? <span className="text-mute">{f.slice(0, f.lastIndexOf('/') + 1)}</span> : null}
              {f.slice(f.lastIndexOf('/') + 1)}
            </button>
          ))}
          {!files.files.length && <div className="p-3 text-xs text-mute">Files appear here once the agent writes them.</div>}
        </div>
        {openFile && (
          <div className="flex min-h-0 flex-1 flex-col border-t border-line">
            <div className="px-4 py-2 font-mono text-[11px] text-dim">{openFile.path}</div>
            <pre className="scroll-thin min-h-0 flex-1 overflow-auto px-4 pb-4 font-mono text-[11.5px] leading-relaxed text-fg/80">
              {openFile.content}
            </pre>
          </div>
        )}
      </aside>
    </div>
  );
}
