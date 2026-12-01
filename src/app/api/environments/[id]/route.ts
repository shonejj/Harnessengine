import { NextResponse } from 'next/server';
import { z } from 'zod';
import { runLifecycle } from '@/core/services/environments';

const Body = z.object({ action: z.enum(['stop', 'start', 'snapshot', 'restore', 'destroy']), arg: z.string().optional() });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: parsed.error.message }, { status: 400 });
  try {
    const result = await runLifecycle((await params).id, parsed.data.action, parsed.data.arg);
    return NextResponse.json({ ok: true, result });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
