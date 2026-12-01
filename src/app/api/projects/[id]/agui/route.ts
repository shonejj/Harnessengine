/**
 * AG-UI (Agent-User Interaction Protocol) endpoint, so any AG-UI client
 * (CopilotKit, assistant-ui's AG-UI runtime, custom frontends) can drive a
 * project. POST a RunAgentInput; the response is an SSE stream of AG-UI events.
 */
import { EventType } from '@ag-ui/core';
import { startRun } from '@/core/services/runs';
import { subscribe, type BusMessage } from '@/core/services/bus';
import type { RunEvent } from '@/core/types';

export const dynamic = 'force-dynamic';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const input = (await req.json()) as { threadId?: string; runId?: string; messages?: Array<{ role: string; content: unknown }> };
  const lastUser = [...(input.messages ?? [])].reverse().find((m) => m.role === 'user');
  const prompt = typeof lastUser?.content === 'string' ? lastUser.content : JSON.stringify(lastUser?.content ?? '');
  if (!prompt) return new Response('No user message', { status: 400 });

  const threadId = input.threadId ?? id;
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: Record<string, unknown>) => controller.enqueue(enc.encode(`data: ${JSON.stringify({ timestamp: Date.now(), ...e })}\n\n`));
      let run;
      try {
        run = await startRun(id, prompt);
      } catch (e) {
        send({ type: EventType.RUN_ERROR, message: (e as Error).message });
        return controller.close();
      }
      const runId = input.runId ?? run.id;
      send({ type: EventType.RUN_STARTED, threadId, runId });
      let messageId: string | null = null;
      const closeText = () => {
        if (messageId) send({ type: EventType.TEXT_MESSAGE_END, messageId });
        messageId = null;
      };
      const unsubscribe = subscribe(id, (m: BusMessage) => {
        if (m.runId !== run.id) return;
        const e = m.payload as RunEvent;
        switch (e.type) {
          case 'text':
            if (!messageId) {
              messageId = `${run.id}-${m.id}`;
              send({ type: EventType.TEXT_MESSAGE_START, messageId, role: 'assistant' });
            }
            send({ type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta: e.text });
            break;
          case 'reasoning':
            send({ type: EventType.CUSTOM, name: 'reasoning', value: e.text });
            break;
          case 'tool-call':
            closeText();
            send({ type: EventType.TOOL_CALL_START, toolCallId: e.toolCallId, toolCallName: e.toolName });
            send({ type: EventType.TOOL_CALL_ARGS, toolCallId: e.toolCallId, delta: JSON.stringify(e.input ?? {}) });
            send({ type: EventType.TOOL_CALL_END, toolCallId: e.toolCallId });
            break;
          case 'tool-result':
            send({
              type: EventType.TOOL_CALL_RESULT,
              messageId: `${e.toolCallId}-result`,
              toolCallId: e.toolCallId,
              content: typeof e.output === 'string' ? e.output : JSON.stringify(e.output),
            });
            break;
          case 'status':
            send({ type: EventType.STEP_STARTED, stepName: e.status });
            if (['completed', 'failed', 'cancelled'].includes(e.status)) {
              closeText();
              send(e.status === 'completed' ? { type: EventType.RUN_FINISHED, threadId, runId } : { type: EventType.RUN_ERROR, message: e.message ?? e.status });
              unsubscribe();
              controller.close();
            }
            break;
          default:
            send({ type: EventType.CUSTOM, name: e.type, value: e });
        }
      });
      req.signal.addEventListener('abort', () => unsubscribe());
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } });
}
