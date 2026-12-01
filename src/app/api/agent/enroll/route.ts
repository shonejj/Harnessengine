import { NextResponse } from 'next/server';
import { enrollNode } from '@/core/services/nodes';

export async function POST(req: Request) {
  const { token, name, info } = await req.json();
  try {
    return NextResponse.json(await enrollNode(String(token), String(name ?? ''), info ?? {}));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 401 });
  }
}
