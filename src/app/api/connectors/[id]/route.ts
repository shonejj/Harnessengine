import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { deleteConnector, testConnector } from '@/core/services/connectors';

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const { action, enabled } = await req.json();
  if (action === 'test') return NextResponse.json(await testConnector(id));
  if (action === 'toggle') {
    await db.update(schema.connectors).set({ enabled: enabled ? 1 : 0 }).where(eq(schema.connectors.id, id));
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: 'unknown action' }, { status: 400 });
}

export async function DELETE(_: Request, { params }: Ctx) {
  await deleteConnector((await params).id);
  return NextResponse.json({ ok: true });
}
