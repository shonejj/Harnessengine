import { NextResponse } from 'next/server';
import { CONNECTOR_TEMPLATES } from '@/core/plugins/connectors';
import { listConnectors, saveConnector } from '@/core/services/connectors';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    templates: CONNECTOR_TEMPLATES.map(({ mcp, env, ...t }) => t),
    connectors: await listConnectors(),
  });
}

export async function POST(req: Request) {
  try {
    const id = await saveConnector(await req.json());
    return NextResponse.json({ id });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
