/**
 * Control channel between this control plane and self-hosted servers.
 *
 * Servers never accept inbound connections: the agent long-polls
 * `/api/agent/poll` for commands and posts results/events back. That works
 * behind NAT and firewalls with only outbound HTTPS. State lives in-process
 * (single control-plane instance); swap for Redis to scale out.
 */
import { randomUUID } from 'node:crypto';
import type { RunEvent } from '@/core/types';

export interface NodeCommand {
  id: string;
  type: string;
  payload: unknown;
}

interface Pending {
  nodeId: string;
  resolve: (v: any) => void;
  reject: (e: Error) => void;
  onEvents?: (events: unknown[]) => void;
  timer?: NodeJS.Timeout;
}

const g = globalThis as unknown as {
  __heNodes?: { queues: Map<string, NodeCommand[]>; waiters: Map<string, () => void>; pending: Map<string, Pending> };
};
const state = (g.__heNodes ??= { queues: new Map(), waiters: new Map(), pending: new Map() });

export function sendCommand<T = any>(
  nodeId: string,
  type: string,
  payload: unknown,
  opts: { timeoutMs?: number; onEvents?: (events: unknown[]) => void; signal?: AbortSignal } = {},
): { id: string; result: Promise<T> } {
  const id = randomUUID();
  const result = new Promise<T>((resolve, reject) => {
    const p: Pending = { nodeId, resolve, reject, onEvents: opts.onEvents };
    if (opts.timeoutMs) {
      p.timer = setTimeout(() => {
        state.pending.delete(id);
        reject(new Error(`Server did not answer "${type}" within ${Math.round(opts.timeoutMs! / 1000)}s – is it online?`));
      }, opts.timeoutMs);
    }
    state.pending.set(id, p);
  });
  const queue = state.queues.get(nodeId) ?? [];
  queue.push({ id, type, payload });
  state.queues.set(nodeId, queue);
  state.waiters.get(nodeId)?.();
  opts.signal?.addEventListener('abort', () => {
    const q = state.queues.get(nodeId) ?? [];
    q.push({ id: randomUUID(), type: 'cancel', payload: { commandId: id } });
    state.queues.set(nodeId, q);
    state.waiters.get(nodeId)?.();
  });
  return { id, result };
}

/** Called by the agent's long poll: returns queued commands, waiting up to `waitMs`. */
export async function takeCommands(nodeId: string, waitMs: number): Promise<NodeCommand[]> {
  const ready = () => (state.queues.get(nodeId)?.length ?? 0) > 0;
  if (!ready()) {
    await new Promise<void>((resolve) => {
      const t = setTimeout(done, waitMs);
      function done() {
        clearTimeout(t);
        if (state.waiters.get(nodeId) === done) state.waiters.delete(nodeId);
        resolve();
      }
      state.waiters.get(nodeId)?.(); // release a stale poll
      state.waiters.set(nodeId, done);
    });
  }
  const cmds = state.queues.get(nodeId) ?? [];
  state.queues.set(nodeId, []);
  return cmds;
}

/** Only the server a command was sent to may answer it. */
export function completeCommand(nodeId: string, id: string, ok: boolean, value: unknown) {
  const p = state.pending.get(id);
  if (!p || p.nodeId !== nodeId) return;
  state.pending.delete(id);
  if (p.timer) clearTimeout(p.timer);
  ok ? p.resolve(value) : p.reject(new Error(String(value)));
}

export function pushEvents(nodeId: string, id: string, events: unknown[]) {
  const p = state.pending.get(id);
  if (p?.nodeId === nodeId) p.onEvents?.(events);
}

/** Fail a pending command (e.g. its server went offline). */
export function failCommand(id: string, message: string) {
  const p = state.pending.get(id);
  if (!p) return;
  state.pending.delete(id);
  if (p.timer) clearTimeout(p.timer);
  p.reject(new Error(message));
}

/** Run an agent turn on a server and stream its events back. */
export async function* runOnNode(
  nodeId: string,
  payload: unknown,
  signal: AbortSignal,
  onResumeState: (s: unknown) => Promise<void>,
  isNodeOnline: () => Promise<boolean> = async () => true,
): AsyncGenerator<RunEvent> {
  const buffer: RunEvent[] = [];
  let wake: (() => void) | undefined;
  let finished = false;
  let failure: Error | undefined;

  const { id: commandId, result } = sendCommand(nodeId, 'run', payload, {
    signal,
    onEvents: (events) => {
      for (const e of events as Array<RunEvent | { type: 'resume-state'; state: unknown }>) {
        if (e.type === 'resume-state') void onResumeState((e as { state: unknown }).state);
        else buffer.push(e as RunEvent);
      }
      wake?.();
    },
  });
  result.then(
    () => ((finished = true), wake?.()),
    (e) => ((failure = e), (finished = true), wake?.()),
  );

  const pickup = setTimeout(() => {
    if (!buffer.length && !finished) buffer.push({ type: 'log', level: 'warn', message: 'Waiting for the server to pick up the job…' });
    wake?.();
  }, 8000);
  // A run whose server stops reporting in fails instead of hanging forever.
  const watchdog = setInterval(async () => {
    if (!(await isNodeOnline().catch(() => true))) failCommand(commandId, 'The server went offline during the task');
  }, ONLINE_WINDOW_MS / 3);

  try {
    for (;;) {
      while (buffer.length) yield buffer.shift()!;
      if (finished) break;
      await new Promise<void>((r) => (wake = r));
    }
    if (failure) throw failure;
  } finally {
    clearTimeout(pickup);
    clearInterval(watchdog);
  }
}

export const ONLINE_WINDOW_MS = 45_000;
export const isOnline = (lastSeenAt: Date | null) => !!lastSeenAt && Date.now() - lastSeenAt.getTime() < ONLINE_WINDOW_MS;
