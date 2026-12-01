import { NextResponse } from 'next/server';
import { z } from 'zod';
import { cancelRun, startRun } from '@/core/services/runs';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const parsed = z.object({ prompt: z.string().min(1).max(20000) }).safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: parsed.error.message }, { status: 400 });
  try {
    const run = await startRun((await params).id, parsed.data.prompt);
    return NextResponse.json(run, { status: 202 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 409 });
  }
}

export async function DELETE(_: Request, { params }: Ctx) {
  cancelRun((await params).id);
  return NextResponse.json({ ok: true });
}
