import { registrySnapshot } from '@/core/projects';
import { ReadyDot } from '@/components/ui';

export const dynamic = 'force-dynamic';

const CAPS = [
  ['customSkills', 'Skills'],
  ['customTools', 'Tools'],
  ['structuredOutput', 'Structured'],
  ['toolApproval', 'Approval'],
  ['imageInput', 'Images'],
] as const;

const SNIPPET = `// harnessengine.config.ts
import { defineConfig } from './src/core/engine';
import { defineAiSdkHarness } from './src/core/harnesses/ai-sdk';

const cursor = defineAiSdkHarness({
  id: 'cursor', name: 'Cursor Agent', vendor: 'Anysphere',
  runtimeLocation: 'sandbox-acp', credentials: ['CURSOR_API_KEY'],
  load: async () => (await import('@ai-sdk/harness-cursor')).cursor,
  /* … */
});

export default defineConfig({
  plugins: [(engine) => engine.harnesses.register(cursor)],
});`;

export default async function RegistryPage() {
  const r = await registrySnapshot();
  return (
    <div className="mx-auto max-w-7xl px-6 py-8">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Harnesses &amp; Sandboxes</h1>
        <p className="mt-1 text-sm text-dim">
          Everything is a plugin. The UI only talks to these registries; swap or add entries in{' '}
          <code className="font-mono text-accent">harnessengine.config.ts</code>.
        </p>
      </header>

      <h2 className="label mb-3">Harnesses</h2>
      <div className="card mb-8 overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-line text-[11px] uppercase tracking-wider text-mute">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Harness</th>
              <th className="px-4 py-2.5 font-semibold">Adapter</th>
              <th className="px-4 py-2.5 font-semibold">Runtime</th>
              {CAPS.map(([, l]) => (
                <th key={l} className="px-2 py-2.5 text-center font-semibold">{l}</th>
              ))}
              <th className="px-4 py-2.5 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody>
            {r.harnesses.map((h) => (
              <tr key={h.id} className="border-b border-line last:border-0">
                <td className="px-4 py-3">
                  <div className="font-medium">{h.name}</div>
                  <div className="text-[11px] text-mute">{h.vendor}{h.cli ? ` · ${h.cli}` : ''}</div>
                </td>
                <td className="px-4 py-3 font-mono text-[11.5px] text-dim">{h.adapterPackage ?? '—'}</td>
                <td className="px-4 py-3"><span className="chip !text-[11px]">{h.runtimeLocation}</span></td>
                {CAPS.map(([k]) => (
                  <td key={k} className="px-2 py-3 text-center">{h.capabilities[k] ? <span className="text-ok">✓</span> : <span className="text-mute">–</span>}</td>
                ))}
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2 text-xs">
                    <ReadyDot ready={h.status.ready} />
                    <span className={h.status.ready ? 'text-ok' : 'text-mute'}>{h.status.ready ? 'ready' : 'needs credentials'}</span>
                  </div>
                  {!h.status.ready && <div className="mt-0.5 font-mono text-[10.5px] text-mute">{h.credentials.join(' | ')}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <div>
          <h2 className="label mb-3">Sandbox providers</h2>
          <div className="grid gap-3">
            {r.sandboxes.map((s) => (
              <div key={s.id} className="card p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-medium">
                    <ReadyDot ready={s.status.ready} /> {s.name}
                    {r.defaults.sandbox === s.id && <span className="chip !text-[10px]">default</span>}
                  </div>
                  <span className="chip !text-[11px]">{s.kind} · {s.isolation}</span>
                </div>
                <p className="mt-2 text-[13px] text-dim">{s.description}</p>
                {!s.status.ready && <p className="mt-2 font-mono text-[11px] text-warn">{s.status.reason}</p>}
              </div>
            ))}
          </div>
          <h2 className="label mb-3 mt-8">Skill sources</h2>
          <div className="grid gap-3">
            {r.skillSources.map((s) => (
              <div key={s.id} className="card p-4">
                <div className="font-medium">{s.name}</div>
                <p className="mt-1 text-[13px] text-dim">{s.description}</p>
              </div>
            ))}
          </div>
        </div>
        <div>
          <h2 className="label mb-3">Add a plugin</h2>
          <pre className="card scroll-thin overflow-x-auto p-4 font-mono text-[12px] leading-relaxed text-dim">{SNIPPET}</pre>
        </div>
      </div>
    </div>
  );
}
