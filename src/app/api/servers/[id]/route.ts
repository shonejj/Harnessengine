import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  await db.delete(schema.nodes).where(eq(schema.nodes.id, (await params).id));
  return NextResponse.json({ ok: true });
}
