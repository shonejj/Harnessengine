import { registrySnapshot } from '@/core/projects';
import { listInstalledSkills } from '@/core/skills/library';
import { Page, PageHeader } from '@/components/app/common';
import { SkillFinder } from '@/components/app/skill-finder';

export const dynamic = 'force-dynamic';

export default async function SkillsPage() {
  const [registry, installed] = await Promise.all([registrySnapshot(), listInstalledSkills()]);
  return (
    <Page>
      <PageHeader
        title="Skills"
        description="Skills are playbooks that teach agents how to work – planning, testing, debugging, design taste, brevity. Find them here, add them to your library, and switch them on per project."
      />
      <SkillFinder
        sources={registry.skillSources}
        initialInstalled={installed.map(({ content, files, installedAt, ...s }) => ({ ...s, size: content.length }))}
      />
    </Page>
  );
}
