import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { authNode } from '@/core/services/nodes';
import { takeCommands } from '@/core/services/nodes/channel';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request) {
  const node = await authNode(req);
  if (!node) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { metrics, info } = await req.json().catch(() => ({}));
  await db
    .update(schema.nodes)
    .set({
      lastSeenAt: new Date(),
      metrics: metrics ?? node.metrics,
      ...(info ? { info, hostname: info.hostname, os: info.os, arch: info.arch, agentVersion: info.agentVersion } : {}),
    })
    .where(eq(schema.nodes.id, node.id));
  const commands = await takeCommands(node.id, 20_000);
  return NextResponse.json({ commands });
}
