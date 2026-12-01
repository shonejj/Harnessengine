import { NextResponse } from 'next/server';
import { z } from 'zod';
import { installSkill } from '@/core/services/skills/library';

const Listing = z.object({
  id: z.string(),
  sourceId: z.string(),
  ref: z.string(),
  name: z.string(),
  description: z.string(),
  author: z.string().optional(),
  repo: z.string().optional(),
  url: z.string().optional(),
  tags: z.array(z.string()).default([]),
  stars: z.number().optional(),
  score: z.number().optional(),
});

export async function POST(req: Request) {
  const parsed = Listing.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: parsed.error.message }, { status: 400 });
  try {
    const row = await installSkill(parsed.data);
    return NextResponse.json({ id: row.id, name: row.name }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
