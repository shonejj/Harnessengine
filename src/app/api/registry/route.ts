import { NextResponse } from 'next/server';
import { registrySnapshot } from '@/core/services/projects';

export const dynamic = 'force-dynamic';
export async function GET() {
  return NextResponse.json(await registrySnapshot());
}
