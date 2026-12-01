import { NextResponse } from 'next/server';
import { authNode } from '@/core/services/nodes';
import { completeCommand } from '@/core/services/nodes/channel';

export async function POST(req: Request) {
  const node = await authNode(req);
  if (!node) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { commandId, ok, result, error } = await req.json();
  completeCommand(node.id, commandId, !!ok, ok ? result : error);
  return NextResponse.json({ ok: true });
}
