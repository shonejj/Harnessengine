import { NextResponse } from 'next/server';
import { deleteNode } from '@/core/services/nodes';

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  await deleteNode((await params).id);
  return NextResponse.json({ ok: true });
}
