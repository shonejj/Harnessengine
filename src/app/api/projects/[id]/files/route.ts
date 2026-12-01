/** Browse the project's sandbox workspace. */
import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { peekProjectSandbox } from '@/core/runner/sandbox-pool';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  const project = await db.query.projects.findFirst({ where: eq(schema.projects.id, id) });
  if (!project) return NextResponse.json({ error: 'not found' }, { status: 404 });
  const sandbox = await peekProjectSandbox(project);
  if (!sandbox) return NextResponse.json({ files: [], live: false });

  const path = new URL(req.url).searchParams.get('path');
  if (path) {
    if (path.includes('..')) return NextResponse.json({ error: 'bad path' }, { status: 400 });
    const content = await sandbox.readTextFile({ path });
    return content == null
      ? NextResponse.json({ error: 'not found' }, { status: 404 })
      : NextResponse.json({ path, content: content.slice(0, 200_000) });
  }
  const res = await sandbox.run({
    command: "find . -type f -not -path './node_modules/*' -not -path './.git/*' | sed 's|^./||' | sort | head -500",
  });
  return NextResponse.json({
    live: true,
    root: sandbox.defaultWorkingDirectory,
    files: res.stdout.split('\n').filter(Boolean),
  });
}
