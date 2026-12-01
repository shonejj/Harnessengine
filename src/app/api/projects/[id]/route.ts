import { NextResponse } from 'next/server';
import { z } from 'zod';
import { deleteProject, getProject, updateProject } from '@/core/services/projects';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_: Request, { params }: Ctx) {
  const data = await getProject((await params).id);
  return data ? NextResponse.json(data) : NextResponse.json({ error: 'not found' }, { status: 404 });
}

const Patch = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  harnessId: z.string().optional(),
  model: z.string().optional(),
  instructions: z.string().optional(),
  skills: z.array(z.string()).optional(),
  connectors: z.array(z.string()).optional(),
  modelProviderId: z.string().optional(),
});

export async function PATCH(req: Request, { params }: Ctx) {
  const parsed = Patch.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: parsed.error.message }, { status: 400 });
  try {
    await updateProject((await params).id, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function DELETE(_: Request, { params }: Ctx) {
  try {
    await deleteProject((await params).id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 409 });
  }
}
