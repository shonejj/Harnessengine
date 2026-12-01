import { NextResponse } from 'next/server';
import { connectorCatalog, listConnectors, saveConnector } from '@/core/services/connectors';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    templates: await connectorCatalog(),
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
