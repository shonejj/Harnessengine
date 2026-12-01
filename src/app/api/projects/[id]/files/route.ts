/** Working-tree file manager for a project's environment. */
import { NextResponse } from 'next/server';
import { deleteWorkspaceFile, isSafePath, listWorkingTree, readWorkspaceFile, uploadWorkspaceFiles } from '@/core/services/files';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  const url = new URL(req.url);
  const path = url.searchParams.get('path');
  if (!path) {
    const tree = await listWorkingTree(id);
    return tree ? NextResponse.json(tree) : NextResponse.json({ error: 'not found' }, { status: 404 });
  }
  if (!isSafePath(path)) return NextResponse.json({ error: 'bad path' }, { status: 400 });
  const bytes = await readWorkspaceFile(id, path);
  if (!bytes) return NextResponse.json({ error: 'not found' }, { status: 404 });
  if (url.searchParams.get('download')) {
    return new Response(Buffer.from(bytes), {
      headers: { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${path.split('/').pop()}"` },
    });
  }
  const binary = bytes.subarray(0, 8000).includes(0);
  return NextResponse.json({ path, size: bytes.length, binary, content: binary ? null : new TextDecoder().decode(bytes.subarray(0, 300_000)) });
}

export async function POST(req: Request, { params }: Ctx) {
  const form = await req.formData();
  const files = form.getAll('file').filter((f): f is File => typeof f !== 'string');
  try {
    return NextResponse.json({ uploaded: await uploadWorkspaceFiles((await params).id, String(form.get('dir') ?? ''), files) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 409 });
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  const path = new URL(req.url).searchParams.get('path');
  if (!isSafePath(path)) return NextResponse.json({ error: 'bad path' }, { status: 400 });
  return NextResponse.json({ deleted: await deleteWorkspaceFile((await params).id, path) });
}
