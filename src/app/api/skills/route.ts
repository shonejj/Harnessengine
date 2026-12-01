import { NextResponse } from 'next/server';
import { findSkills } from '@/core/services/skills/finder';
import { listInstalledSkills } from '@/core/services/skills/library';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const url = new URL(req.url);
  if (url.searchParams.get('installed')) {
    const rows = await listInstalledSkills();
    return NextResponse.json(rows.map(({ content, files, ...r }) => ({ ...r, size: content.length })));
  }
  const q = url.searchParams.get('q') ?? '';
  const sources = url.searchParams.get('sources')?.split(',').filter(Boolean);
  return NextResponse.json(await findSkills(q, { sources }));
}
