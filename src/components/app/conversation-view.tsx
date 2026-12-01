'use client';
/**
 * Agent conversation, rendered with Vercel AI Elements (Conversation, Message,
 * Reasoning, Tool, Task, Shimmer). Run events stream in over SSE from the
 * project's event log, so a run keeps going if the browser closes and replays
 * on reload.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpIcon, FileIcon, SparklesIcon, SquareIcon } from 'lucide-react';
import type { RunEvent } from '@/core/types';
import { Conversation, ConversationContent, ConversationEmptyState, ConversationScrollButton } from '@/components/ai-elements/conversation';
import { Message, MessageContent, MessageResponse } from '@/components/ai-elements/message';
import { Reasoning, ReasoningContent, ReasoningTrigger } from '@/components/ai-elements/reasoning';
import { Tool, ToolContent, ToolHeader, ToolInput, ToolOutput } from '@/components/ai-elements/tool';
import { Task, TaskContent, TaskItem, TaskItemFile, TaskTrigger } from '@/components/ai-elements/task';
import { Shimmer } from '@/components/ai-elements/shimmer';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { isLive, StatusPill } from '@/components/app/common';

export type StreamMsg = { id: number; runId: string; type: string; payload: RunEvent; createdAt: string };
export type RunRow = { id: string; prompt: string; status: string; startedAt: string };

const FRIENDLY: Record<string, string> = {
  Bash: 'Ran a command',
  bash: 'Ran a command',
  Write: 'Created a file',
  write: 'Created a file',
  Edit: 'Edited a file',
  edit: 'Edited a file',
  Read: 'Read a file',
  read: 'Read a file',
  Grep: 'Searched the code',
  Glob: 'Listed files',
  WebFetch: 'Opened a web page',
  WebSearch: 'Searched the web',
};

function summary(input: unknown) {
  const i = input as Record<string, unknown> | undefined;
  const v = i?.command ?? i?.path ?? i?.file_path ?? i?.pattern ?? i?.url;
  return typeof v === 'string' ? v : undefined;
}

/** Consecutive text chunks (stored in ~400 ms batches) render as one message. */
function mergeText(events: StreamMsg[]): StreamMsg[] {
  const out: StreamMsg[] = [];
  for (const e of events) {
    const prev = out[out.length - 1];
    if (e.payload.type === 'text' && prev?.payload.type === 'text') {
      out[out.length - 1] = { ...prev, payload: { type: 'text', text: prev.payload.text + e.payload.text } };
    } else out.push(e);
  }
  return out;
}

function AssistantTurn({ events, live }: { events: StreamMsg[]; live: boolean }) {
  const results = new Map<string, Extract<RunEvent, { type: 'tool-result' }>>();
  for (const e of events) if (e.payload.type === 'tool-result') results.set(e.payload.toolCallId, e.payload);
  const skills = events.filter((e) => e.payload.type === 'skill').map((e) => (e.payload as { name: string }).name);
  const files = [...new Set(events.filter((e) => e.payload.type === 'file-change').map((e) => (e.payload as { path: string }).path))];
  const lastStatus = [...events].reverse().find((e) => e.payload.type === 'status')?.payload as { status: string; message?: string } | undefined;

  return (
    <Message from="assistant">
      <MessageContent className="w-full max-w-full min-w-0 [overflow-wrap:anywhere]">
        {skills.length > 0 && (
          <Task defaultOpen={false} className="mb-1">
            <TaskTrigger title={`Loaded ${skills.length} skill${skills.length > 1 ? 's' : ''}`} />
            <TaskContent>
              {skills.map((s) => (
                <TaskItem key={s}>
                  <SparklesIcon className="mr-1.5 inline size-3.5 text-primary" />
                  {s}
                </TaskItem>
              ))}
            </TaskContent>
          </Task>
        )}
        {mergeText(events).map((e) => {
          const p = e.payload;
          switch (p.type) {
            case 'text':
              return <MessageResponse key={e.id}>{p.text}</MessageResponse>;
            case 'reasoning':
              return (
                <Reasoning key={e.id} isStreaming={false} defaultOpen={false}>
                  <ReasoningTrigger />
                  <ReasoningContent>{p.text}</ReasoningContent>
                </Reasoning>
              );
            case 'tool-call': {
              const r = results.get(p.toolCallId);
              const out = r ? (typeof r.output === 'string' ? r.output : JSON.stringify(r.output, null, 2)) : undefined;
              const s = summary(p.input);
              const setupTitle = p.toolName === 'Setup' ? String((p.input as { title?: string })?.title ?? 'Setting up') : null;
              return (
                <Tool key={e.id} defaultOpen={false} className="mb-0 w-full min-w-0 max-w-full">
                  <ToolHeader
                    className="min-w-0 [&>div]:min-w-0 [&>div>span:nth-child(2)]:truncate"
                    type="dynamic-tool"
                    toolName={p.toolName}
                    title={setupTitle ?? `${FRIENDLY[p.toolName] ?? p.toolName}${s ? ` · ${s.length > 70 ? s.slice(0, 70) + '…' : s}` : ''}`}
                    state={r ? (r.isError ? 'output-error' : 'output-available') : 'input-available'}
                  />
                  <ToolContent className="min-w-0 [&_pre]:whitespace-pre-wrap [&_pre]:[overflow-wrap:anywhere]">
                    <ToolInput input={p.input} />
                    {r && <ToolOutput output={r.isError ? undefined : <pre className="whitespace-pre-wrap p-3 font-mono text-xs">{out}</pre>} errorText={r.isError ? out : undefined} />}
                  </ToolContent>
                </Tool>
              );
            }
            case 'log':
              return p.level === 'error' ? (
                <div key={e.id} className="rounded-lg border border-destructive/20 bg-danger-soft px-4 py-3 text-sm text-destructive">
                  {p.message}
                </div>
              ) : (
                <div key={e.id} className="text-xs text-muted-foreground">
                  {p.message}
                </div>
              );
            default:
              return null;
          }
        })}
        {files.length > 0 && (
          <Task defaultOpen className="mt-1">
            <TaskTrigger title={`Changed ${files.length} file${files.length > 1 ? 's' : ''}`} />
            <TaskContent>
              {files.map((f) => (
                <TaskItem key={f}>
                  <TaskItemFile>
                    <FileIcon className="size-3.5" /> {f}
                  </TaskItemFile>
                </TaskItem>
              ))}
            </TaskContent>
          </Task>
        )}
        {live && (
          <Shimmer className="text-sm">{lastStatus?.status === 'provisioning' ? 'Preparing the environment…' : 'Working…'}</Shimmer>
        )}
        {!live && lastStatus && (
          <div className="mt-1">
            <StatusPill status={lastStatus.status} />
          </div>
        )}
      </MessageContent>
    </Message>
  );
}

export function ConversationView({
  projectId,
  runs: initialRuns,
  initialStatus,
  onActivity,
}: {
  projectId: string;
  runs: RunRow[];
  initialStatus: string;
  onActivity?: (e: StreamMsg) => void;
}) {
  const [events, setEvents] = useState<StreamMsg[]>([]);
  const [runs, setRuns] = useState(initialRuns);
  const [status, setStatus] = useState(initialStatus);
  const [prompt, setPrompt] = useState('');
  const activity = useRef(onActivity);
  activity.current = onActivity;

  useEffect(() => {
    const es = new EventSource(`/api/projects/${projectId}/events`);
    es.onmessage = (m) => {
      const msg = JSON.parse(m.data) as StreamMsg;
      setEvents((prev) => (prev.some((e) => e.id === msg.id) ? prev : [...prev, msg]));
      if (msg.payload.type === 'status') {
        const st = msg.payload.status;
        setStatus(st);
        setRuns((rs) => rs.map((r) => (r.id === msg.runId ? { ...r, status: st } : r)));
      }
      activity.current?.(msg);
    };
    return () => es.close();
  }, [projectId]);

  const byRun = useMemo(() => {
    const m = new Map<string, StreamMsg[]>();
    for (const e of events) m.set(e.runId, [...(m.get(e.runId) ?? []), e]);
    return m;
  }, [events]);
  const ordered = [...runs].sort((a, b) => +new Date(a.startedAt) - +new Date(b.startedAt));
  const running = isLive(status);

  async function send() {
    if (!prompt.trim() || running) return;
    const res = await fetch(`/api/projects/${projectId}/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt }),
    });
    if (res.ok) {
      const run = await res.json();
      setRuns((rs) => [...rs, { id: run.id, prompt: run.prompt, status: 'queued', startedAt: run.startedAt }]);
      setStatus('queued');
      setPrompt('');
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col rounded-xl border bg-card shadow-xs">
      <Conversation className="min-h-0">
        <ConversationContent className="mx-auto w-full max-w-3xl gap-6 px-6 py-6">
          {ordered.length === 0 ? (
            <ConversationEmptyState title="No tasks yet" description="Describe what you want and the agent will get started." />
          ) : (
            ordered.map((r) => (
              <div key={r.id} className="grid min-w-0 grid-cols-1 gap-4">
                <Message from="user">
                  <MessageContent>{r.prompt}</MessageContent>
                </Message>
                <AssistantTurn events={byRun.get(r.id) ?? []} live={isLive(r.status)} />
              </div>
            ))
          )}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>
      <div className="border-t bg-muted/30 p-4">
        <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-xl border bg-background p-2 shadow-xs focus-within:ring-2 focus-within:ring-ring/30">
          <Textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            rows={1}
            placeholder={running ? 'The agent is working… you can queue your next instruction once it finishes.' : 'Ask for a change, a fix or a follow-up…'}
            className="max-h-40 min-h-10 resize-none border-0 shadow-none focus-visible:ring-0"
          />
          {running ? (
            <Button size="icon" variant="secondary" title="Stop" onClick={() => fetch(`/api/projects/${projectId}/runs`, { method: 'DELETE' })}>
              <SquareIcon className="fill-current" />
            </Button>
          ) : (
            <Button size="icon" onClick={send} disabled={!prompt.trim()} title="Send">
              <ArrowUpIcon />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
