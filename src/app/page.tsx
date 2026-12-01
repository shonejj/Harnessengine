import Link from 'next/link';
import { listProjects, registrySnapshot } from '@/core/projects';
import { listInstalledSkills } from '@/core/skills/library';
import { NewProjectForm } from '@/components/new-project-form';
import { StatusPill, timeAgo } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [projects, registry, installed] = await Promise.all([
    listProjects(),
    registrySnapshot(),
    listInstalledSkills(),
  ]);
  const harnessName = new Map(registry.harnesses.map((h) => [h.id, h.name]));
  const sandboxName = new Map(registry.sandboxes.map((s) => [s.id, s.name]));
  const readyHarnesses = registry.harnesses.filter((h) => h.status.ready).length;

  return (
    <div className="mx-auto max-w-7xl px-6 py-8">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
          <p className="mt-1 text-sm text-dim">
            Every project is a session: its own sandbox, its own harness, its own skills.
          </p>
        </div>
        <div className="flex gap-2 text-xs">
          <span className="chip">{registry.harnesses.length} harnesses · {readyHarnesses} ready</span>
          <span className="chip">{registry.sandboxes.length} sandbox providers</span>
          <span className="chip">{installed.length} skills installed</span>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_440px]">
        <section className="grid content-start gap-3">
          {projects.length === 0 && (
            <div className="card grid place-items-center p-12 text-center text-sm text-dim">
              No projects yet. Describe a task on the right to spin one up.
            </div>
          )}
          {projects.map((p) => (
            <Link key={p.id} href={`/projects/${p.id}`} className="card group block p-4 transition hover:border-line-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate font-medium group-hover:text-accent">{p.name}</h3>
                    <StatusPill status={p.status} />
                  </div>
                  {p.lastPrompt && <p className="mt-1 line-clamp-1 font-mono text-xs text-dim">› {p.lastPrompt}</p>}
                </div>
                <span className="shrink-0 text-xs text-mute">{timeAgo(p.updatedAt)}</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                <span className="chip">⌘ {harnessName.get(p.harnessId) ?? p.harnessId}</span>
                <span className="chip">▣ {sandboxName.get(p.sandboxProvider) ?? p.sandboxProvider}</span>
                <span className="chip">✦ {p.skillCount} skills</span>
                <span className="chip">{p.runCount} runs</span>
              </div>
            </Link>
          ))}
        </section>

        <aside>
          <NewProjectForm
            registry={registry}
            installed={installed.map((s) => ({ id: s.id, name: s.name, description: s.description, tags: s.tags }))}
          />
        </aside>
      </div>
    </div>
  );
}
