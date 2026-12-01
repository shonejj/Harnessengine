import { NextResponse } from 'next/server';
import { authNode } from '@/core/nodes/service';
import { completeCommand } from '@/core/nodes/channel';

export async function POST(req: Request) {
  if (!(await authNode(req))) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { commandId, ok, result, error } = await req.json();
  completeCommand(commandId, !!ok, ok ? result : error);
  return NextResponse.json({ ok: true });
}
