import { connectorCatalog, listConnectors } from '@/core/services/connectors';
import { Page, PageHeader } from '@/components/app/common';
import { ConnectorsView } from '@/components/app/connectors-view';

export const dynamic = 'force-dynamic';

export default async function ConnectorsPage() {
  const connectors = await listConnectors();
  return (
    <Page>
      <PageHeader
        title="Connectors"
        description="Give agents secure access to the tools your team already uses. Connectors are MCP servers – every agent understands them – and tokens are stored encrypted."
      />
      <ConnectorsView
        templates={await connectorCatalog()}
        connectors={connectors.map((c) => ({ ...c, checkedAt: c.checkedAt?.toISOString() ?? null }))}
      />
    </Page>
  );
}
