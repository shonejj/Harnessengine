/** Server-sent events: replay the project's event log, then stream live. */
import { projectEvents } from '@/core/services/projects';
import { subscribe, type BusMessage } from '@/core/services/bus';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  const after = Number(new URL(req.url).searchParams.get('after') ?? 0);
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let lastId = after;
      const send = (msg: BusMessage) => {
        if (msg.id <= lastId) return;
        lastId = msg.id;
        controller.enqueue(encoder.encode(`id: ${msg.id}\ndata: ${JSON.stringify(msg)}\n\n`));
      };
      const pending: BusMessage[] = [];
      let replaying = true;
      const unsubscribe = subscribe(id, (m) => (replaying ? pending.push(m) : send(m)));

      for (const e of await projectEvents(id, after)) {
        send({ id: e.id, runId: e.runId, seq: e.seq, type: e.type, payload: e.payload, createdAt: e.createdAt.toISOString() });
      }
      replaying = false;
      pending.forEach(send);

      const ping = setInterval(() => controller.enqueue(encoder.encode(': ping\n\n')), 15000);
      req.signal.addEventListener('abort', () => {
        clearInterval(ping);
        unsubscribe();
        try {
          controller.close();
        } catch {}
      });
    },
  });

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    },
  });
}
