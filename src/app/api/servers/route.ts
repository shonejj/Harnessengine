import { NextResponse } from 'next/server';
import { listNodes } from '@/core/services/nodes';

export const dynamic = 'force-dynamic';
export async function GET() {
  return NextResponse.json(await listNodes());
}
