import { NextResponse } from 'next/server';
import { environmentEvents, listEnvironments, refreshMetrics } from '@/core/services/environments';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  if (new URL(req.url).searchParams.get('refresh')) await refreshMetrics();
  return NextResponse.json({ environments: await listEnvironments(), events: await environmentEvents(undefined, 30) });
}
