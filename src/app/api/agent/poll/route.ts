import { NextResponse } from 'next/server';
import { authNode, recordHeartbeat } from '@/core/services/nodes';
import { takeCommands } from '@/core/services/nodes/channel';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request) {
  const node = await authNode(req);
  if (!node) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { metrics, info } = await req.json().catch(() => ({}));
  await recordHeartbeat(node, metrics, info);
  return NextResponse.json({ commands: await takeCommands(node.id, 20_000) });
}
