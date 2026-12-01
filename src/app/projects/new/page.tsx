import { registrySnapshot } from '@/core/services/projects';
import { listInstalledSkills } from '@/core/services/skills/library';
import { listConnectors } from '@/core/services/connectors';
import { listNodes } from '@/core/services/nodes';
import { listModelProviders } from '@/core/services/settings/credentials';
import { Page, PageHeader } from '@/components/app/common';
import { NewProjectForm } from '@/components/app/new-project-form';

export const dynamic = 'force-dynamic';

export default async function NewProject() {
  const [registry, skills, connectors, nodes, providers] = await Promise.all([
    registrySnapshot(),
    listInstalledSkills(),
    listConnectors(),
    listNodes(),
    listModelProviders(),
  ]);
  return (
    <Page className="max-w-6xl">
      <PageHeader
        eyebrow="Projects / New"
        title="Start a new project"
        description="Tell the agent what you need. We’ll spin up an isolated environment, load the right skills and tools, and get to work."
      />
      <NewProjectForm
        registry={registry}
        skills={skills.map((s) => ({ id: s.id, name: s.name, description: s.description }))}
        connectors={connectors.filter((c) => c.enabled).map((c) => ({ id: c.id, name: c.name, template: c.template, status: c.status }))}
        nodes={nodes.map((n) => ({ id: n.id, name: n.name, online: n.online, os: n.os }))}
        providers={providers.map((p) => ({ id: p.id, name: p.name, kind: p.kind, models: p.models }))}
      />
    </Page>
  );
}
