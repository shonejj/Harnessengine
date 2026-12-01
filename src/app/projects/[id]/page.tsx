import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getProject, registrySnapshot } from '@/core/projects';
import { Workspace } from '@/components/workspace';
import { StatusPill } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [data, registry] = await Promise.all([getProject(id), registrySnapshot()]);
  if (!data) notFound();
  const { project, skills, runs } = data;
  const harness = registry.harnesses.find((h) => h.id === project.harnessId);
  const sandbox = registry.sandboxes.find((s) => s.id === project.sandboxProvider);

  return (
    <div className="flex h-screen flex-col px-6 py-5">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-mute">
            <Link href="/" className="hover:text-fg">Projects</Link>
            <span>/</span>
            <span className="font-mono">{project.id.slice(0, 8)}</span>
          </div>
          <div className="mt-1 flex items-center gap-3">
            <h1 className="truncate text-xl font-semibold tracking-tight">{project.name}</h1>
            <StatusPill status={project.status} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="chip" title={harness?.description}>
            ⌘ {harness?.name ?? project.harnessId}
            <span className="text-mute">· {project.model ?? harness?.defaultModel ?? 'default'}</span>
          </span>
          <span className="chip" title={sandbox?.description}>
            ▣ {sandbox?.name ?? project.sandboxProvider}
            <span className="text-mute">· {sandbox?.isolation}</span>
          </span>
          {project.sandboxRef && <span className="chip font-mono">{project.sandboxRef.slice(0, 15)}</span>}
        </div>
      </header>

      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        <span className="label mr-1">Skills</span>
        {skills.map((s) => (
          <span key={s.id} className="chip" title={s.description}>
            <span className="text-accent-2">✦</span>
            {s.name}
            {s.repo && <span className="text-mute">· {s.repo.split('/')[0]}</span>}
          </span>
        ))}
        {!skills.length && <span className="text-xs text-mute">none</span>}
      </div>

      <Workspace
        projectId={project.id}
        initialStatus={project.status}
        initialRuns={runs.map((r) => ({
          id: r.id,
          prompt: r.prompt,
          status: r.status,
          harnessId: r.harnessId,
          startedAt: r.startedAt.toISOString(),
        }))}
      />
    </div>
  );
}
