import { NextResponse } from 'next/server';
import { agentPackageJson } from '@/core/nodes/service';

export async function GET() {
  return NextResponse.json(agentPackageJson());
}
