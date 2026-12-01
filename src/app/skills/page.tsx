import { registrySnapshot } from '@/core/projects';
import { listInstalledSkills } from '@/core/skills/library';
import { SkillFinder } from '@/components/skill-finder';

export const dynamic = 'force-dynamic';

export default async function SkillsPage() {
  const [registry, installed] = await Promise.all([registrySnapshot(), listInstalledSkills()]);
  return (
    <div className="mx-auto max-w-7xl px-6 py-8">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Skill Finder</h1>
        <p className="mt-1 text-sm text-dim">
          Search every registered skill source, install into the library, attach to any project. Skills are mounted into the
          harness via <code className="font-mono text-accent">HarnessAgent({'{'} skills {'}'})</code> – the same bundle works for
          Claude Code, Codex, Copilot and OpenCode.
        </p>
      </header>
      <SkillFinder
        sources={registry.skillSources}
        initialInstalled={installed.map(({ content, files, installedAt, ...s }) => ({ ...s, size: content.length }))}
      />
    </div>
  );
}
