import { NextResponse } from 'next/server';
import { agentPackageJson } from '@/core/services/nodes';

export async function GET() {
  return NextResponse.json(agentPackageJson());
}
