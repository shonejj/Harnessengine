import Link from 'next/link';
import { CheckIcon, MinusIcon } from 'lucide-react';
import { registrySnapshot } from '@/core/services/projects';
import { PROVIDER_KINDS } from '@/core/services/settings/model-providers';
import { Page, PageHeader, Pill, ProviderMark } from '@/components/app/common';

export const dynamic = 'force-dynamic';

const CAPS = [
  ['customSkills', 'Skills'],
  ['customTools', 'Custom tools'],
  ['toolApproval', 'Approvals'],
  ['structuredOutput', 'Structured output'],
  ['imageInput', 'Images'],
] as const;

const WHERE: Record<string, string> = {
  'sandbox-bridge': 'Runs inside the environment',
  'sandbox-acp': 'Runs inside the environment',
  'host-process': 'Runs on the control plane',
  simulated: 'No model – scripted demo',
};

export default async function AgentsPage() {
  const r = await registrySnapshot();
  return (
    <Page>
      <PageHeader
        title="Agents"
        description="The AI coding agents you can put to work. All of them run through the Vercel AI SDK harness layer, so skills, connectors and environments work the same for each."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        {r.harnesses.map((h) => {
          const providers = PROVIDER_KINDS.filter((k) => h.modelProviders?.includes(k.kind)).map((k) => k.label);
          return (
            <div key={h.id} className="flex flex-col rounded-xl border bg-card p-6 shadow-xs">
              <div className="flex items-start gap-3">
                <ProviderMark id={h.id} className="size-11" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold">{h.name}</span>
                    {h.status.ready ? <Pill tone="green" dot>Ready</Pill> : <Pill tone="amber">Not connected</Pill>}
                  </div>
                  <div className="text-sm text-muted-foreground">by {h.vendor}</div>
                </div>
              </div>
              <p className="mt-3 text-sm leading-relaxed">{h.tagline}</p>
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
                {CAPS.map(([k, label]) => (
                  <span key={k} className={h.capabilities[k] ? 'flex items-center gap-1' : 'flex items-center gap-1 text-muted-foreground'}>
                    {h.capabilities[k] ? <CheckIcon className="size-3.5 text-success" /> : <MinusIcon className="size-3.5" />} {label}
                  </span>
                ))}
              </div>
              <div className="mt-4 grid gap-1 border-t pt-4 text-xs text-muted-foreground">
                <div>{WHERE[h.runtimeLocation]}{h.adapterPackage ? <> · <span className="font-mono">{h.adapterPackage}</span></> : null}</div>
                {providers.length > 0 && <div>Model providers: {providers.join(', ')}</div>}
              </div>
              {!h.status.ready && (
                <Link href="/settings" className="mt-3 text-sm font-medium text-primary hover:underline">Connect a model provider →</Link>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-8 rounded-xl border bg-brand-50 p-6">
        <div className="font-semibold text-brand-900">Add another agent</div>
        <p className="mt-1 text-sm text-muted-foreground">
          Any agent with an AI SDK harness adapter (Cursor, Grok Build, Deep Agents, or anything speaking ACP) plugs in by adding it to the{' '}
          <code className="rounded bg-white px-1 font-mono text-xs">harnesses</code> list in <code className="rounded bg-white px-1 font-mono text-xs">harnessengine.config.ts</code>. It then works in every environment, including your own servers.
        </p>
        <pre className="mt-4 overflow-x-auto rounded-lg bg-brand-900 p-4 font-mono text-xs leading-relaxed text-blue-50">{`// harnessengine.config.ts
harnesses: [
  ...builtinHarnesses,
  defineAiSdkHarness({
    id: 'cursor', name: 'Cursor Agent', vendor: 'Anysphere', tagline: 'Cursor’s agent in the terminal.',
    runtimeLocation: 'sandbox-acp', credentials: ['CURSOR_API_KEY'], models: [],
    capabilities: { customTools: true, customSkills: true, structuredOutput: false, toolApproval: false, imageInput: true },
    create: async (s) => (await import('@ai-sdk/harness-cursor')).createCursor(s),
  }),
],`}</pre>
      </div>
    </Page>
  );
}
