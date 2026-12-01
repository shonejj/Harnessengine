import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createProject, listProjects } from '@/core/services/projects';
import { startRun } from '@/core/services/runs';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(await listProjects());
}

const Body = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).optional(),
  harnessId: z.string().optional(),
  sandboxProvider: z.string().optional(),
  model: z.string().optional(),
  instructions: z.string().max(20000).optional(),
  skills: z.array(z.string()).optional(),
  connectors: z.array(z.string()).optional(),
  nodeId: z.string().uuid().optional(),
  modelProviderId: z.string().uuid().optional(),
  repoUrl: z.string().max(500).optional(),
  templateId: z.string().optional(),
  templateVersion: z.string().optional(),
  prompt: z.string().max(20000).optional(),
});

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: parsed.error.message }, { status: 400 });
  try {
    const { prompt, ...input } = parsed.data;
    const project = await createProject(input);
    const run = prompt?.trim() ? await startRun(project.id, prompt) : null;
    return NextResponse.json({ project, run }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
