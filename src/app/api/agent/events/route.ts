import { NextResponse } from 'next/server';
import { authNode } from '@/core/services/nodes';
import { pushEvents } from '@/core/services/nodes/channel';

export async function POST(req: Request) {
  const node = await authNode(req);
  if (!node) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { commandId, events } = await req.json();
  pushEvents(node.id, commandId, events ?? []);
  return NextResponse.json({ ok: true });
}
