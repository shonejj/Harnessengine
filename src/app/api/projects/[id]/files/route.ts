/** Working-tree file manager for a project's environment. */
import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { peekProjectSandbox } from '@/core/services/sandbox-pool';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

const LIST = `if [ "$(git rev-parse --show-toplevel 2>/dev/null)" = "$(pwd -P)" ]; then
  echo "__GIT__ $(git rev-parse --abbrev-ref HEAD 2>/dev/null)"
  git ls-files -co --exclude-standard
  echo "__STATUS__"
  git status --porcelain=v1 -uall
else
  find . -type f -not -path './.git/*' -not -path '*/node_modules/*' | sed 's|^./||' | sort | head -3000
fi`;

const HIDDEN = (p: string) => p.startsWith('.agents/') || p.startsWith('node_modules/') || p.includes('/node_modules/');
const safe = (p: string | null) => !!p && !p.includes('..') && !p.startsWith('/');

async function sandboxFor(id: string) {
  const project = await db.query.projects.findFirst({ where: eq(schema.projects.id, id) });
  if (!project) return { error: NextResponse.json({ error: 'not found' }, { status: 404 }) };
  return { sandbox: await peekProjectSandbox(project) };
}

export async function GET(req: Request, { params }: Ctx) {
  const { sandbox, error } = await sandboxFor((await params).id);
  if (error) return error;
  if (!sandbox) return NextResponse.json({ live: false, files: [] });
  const url = new URL(req.url);
  const path = url.searchParams.get('path');

  if (path) {
    if (!safe(path)) return NextResponse.json({ error: 'bad path' }, { status: 400 });
    const bytes = await sandbox.readBinaryFile({ path });
    if (!bytes) return NextResponse.json({ error: 'not found' }, { status: 404 });
    if (url.searchParams.get('download')) {
      return new Response(Buffer.from(bytes), {
        headers: {
          'content-type': 'application/octet-stream',
          'content-disposition': `attachment; filename="${path.split('/').pop()}"`,
        },
      });
    }
    const binary = bytes.subarray(0, 8000).includes(0);
    return NextResponse.json({
      path,
      size: bytes.length,
      binary,
      content: binary ? null : new TextDecoder().decode(bytes.subarray(0, 300_000)),
    });
  }

  const res = await sandbox.run({ command: LIST });
  const lines = res.stdout.split('\n').filter(Boolean);
  let branch: string | null = null;
  const status = new Map<string, string>();
  let files: string[] = [];
  if (lines[0]?.startsWith('__GIT__')) {
    branch = lines[0].slice(8).trim() || null;
    const split = lines.indexOf('__STATUS__');
    files = lines.slice(1, split);
    for (const l of lines.slice(split + 1)) {
      const code = l.slice(0, 2).trim();
      const file = l.slice(3).split(' -> ').pop()!;
      status.set(file, code === '??' ? 'added' : code.includes('D') ? 'deleted' : code.includes('A') ? 'added' : 'modified');
    }
  } else files = lines;

  return NextResponse.json({
    live: true,
    root: sandbox.defaultWorkingDirectory,
    git: branch !== null,
    branch,
    files: [...new Set(files)].filter((f) => !HIDDEN(f)).map((f) => ({ path: f, status: status.get(f) ?? null })),
  });
}

export async function POST(req: Request, { params }: Ctx) {
  const { sandbox, error } = await sandboxFor((await params).id);
  if (error) return error;
  if (!sandbox) return NextResponse.json({ error: 'Start the project once before uploading files' }, { status: 409 });
  const form = await req.formData();
  const dir = String(form.get('dir') ?? '').replace(/^\/+|\/+$/g, '');
  const uploaded: string[] = [];
  for (const f of form.getAll('file')) {
    if (typeof f === 'string') continue;
    const path = dir ? `${dir}/${f.name}` : f.name;
    if (!safe(path)) continue;
    await sandbox.writeBinaryFile({ path, content: new Uint8Array(await f.arrayBuffer()) });
    uploaded.push(path);
  }
  return NextResponse.json({ uploaded });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const { sandbox, error } = await sandboxFor((await params).id);
  if (error) return error;
  const path = new URL(req.url).searchParams.get('path');
  if (!sandbox || !safe(path)) return NextResponse.json({ error: 'bad request' }, { status: 400 });
  return NextResponse.json({ deleted: await sandbox.deleteFile({ path: path! }) });
}
