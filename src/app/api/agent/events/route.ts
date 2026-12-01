import { NextResponse } from 'next/server';
import { authNode } from '@/core/nodes/service';
import { pushEvents } from '@/core/nodes/channel';

export async function POST(req: Request) {
  if (!(await authNode(req))) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { commandId, events } = await req.json();
  pushEvents(commandId, events ?? []);
  return NextResponse.json({ ok: true });
}
