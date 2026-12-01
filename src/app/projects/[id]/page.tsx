import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getProject, registrySnapshot } from '@/core/services/projects';
import { environmentEvents, lifecycleSupport, projectEnvironment, refreshMetrics } from '@/core/services/environments';
import { listInstalledSkills } from '@/core/services/skills/library';
import { listConnectors } from '@/core/services/connectors';
import { listModelProviders } from '@/core/services/settings/credentials';
import { listNodes } from '@/core/services/nodes';
import { ProjectWorkspace } from '@/components/app/project-workspace';
import { ProviderMark, StatusPill } from '@/components/app/common';

export const dynamic = 'force-dynamic';

export default async function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id } = await params;
  const { tab } = await searchParams;
  await refreshMetrics().catch(() => {});
  const [data, registry, env, skills, connectors, providers, nodes] = await Promise.all([
    getProject(id),
    registrySnapshot(),
    projectEnvironment(id),
    listInstalledSkills(),
    listConnectors(),
    listModelProviders(),
    listNodes(),
  ]);
  if (!data) notFound();
  const { project } = data;
  const agent = registry.harnesses.find((h) => h.id === project.harnessId);
  const place = registry.sandboxes.find((s) => s.id === project.sandboxProvider);
  const node = nodes.find((n) => n.id === project.nodeId);

  return (
    <div className="flex h-screen flex-col px-8 pt-6 pb-6">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-sm text-muted-foreground">
            <Link href="/" className="hover:text-foreground">Projects</Link> / {project.name}
          </div>
          <div className="mt-1 flex items-center gap-3">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{project.name}</h1>
            <StatusPill status={project.status} />
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2.5 rounded-lg border bg-card px-3 py-2 shadow-xs">
            <ProviderMark id={project.harnessId} className="size-8" />
            <div className="text-sm leading-tight">
              <div className="text-xs text-muted-foreground">Agent</div>
              <div className="font-medium">{agent?.name}</div>
            </div>
          </div>
          <div className="flex items-center gap-2.5 rounded-lg border bg-card px-3 py-2 shadow-xs">
            <ProviderMark id={project.sandboxProvider} className="size-8" />
            <div className="text-sm leading-tight">
              <div className="text-xs text-muted-foreground">Runs on</div>
              <div className="font-medium">{node ? node.name : place?.name}</div>
            </div>
          </div>
        </div>
      </header>

      <ProjectWorkspace
        initialTab={tab ?? 'conversation'}
        project={{
          id: project.id,
          name: project.name,
          status: project.status,
          harnessId: project.harnessId,
          model: project.model,
          instructions: project.instructions,
          modelProviderId: project.modelProviderId,
          repoUrl: project.repoUrl,
        }}
        runs={data.runs.map((r) => ({ id: r.id, prompt: r.prompt, status: r.status, startedAt: r.startedAt.toISOString() }))}
        env={env ? { ...env, projectName: project.name } : null}
        envEvents={env ? (await environmentEvents(env.id, 20)).map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })) : []}
        lifecycle={await lifecycleSupport(project.sandboxProvider)}
        providerName={node ? `${node.name} (your server)` : place?.name ?? project.sandboxProvider}
        agents={registry.harnesses.map((h) => ({ id: h.id, name: h.name, ready: h.status.ready, models: h.models }))}
        skills={skills.map((s) => ({ id: s.id, name: s.name, description: s.description }))}
        selectedSkills={data.skills.map((s) => s.name)}
        connectors={connectors.map((c) => ({ id: c.id, name: c.name }))}
        selectedConnectors={data.connectors.map((c) => c.id)}
        providers={providers.map((p) => ({ id: p.id, name: p.name }))}
      />
    </div>
  );
}
