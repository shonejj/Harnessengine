import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { settingsView } from '@/core/services/settings/view';
import { deleteSecret, getSecrets, setSecret } from '@/core/services/settings/secrets';
import { getSetting, setSetting } from '@/core/services/settings/store';
import { providerKind } from '@/core/services/settings/providers';
import { getEngine } from '@/core/engine';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(await settingsView());
}

/** Test a model provider by listing its models. */
async function testProvider(id: string) {
  const p = await db.query.modelProviders.findFirst({ where: eq(schema.modelProviders.id, id) });
  if (!p) throw new Error('Provider not found');
  const s = await getSecrets(`provider:${p.id}:`);
  const info = providerKind(p.kind);
  let url: string;
  let headers: Record<string, string> = {};
  switch (p.kind) {
    case 'anthropic':
      url = 'https://api.anthropic.com/v1/models';
      headers = { 'x-api-key': s.apiKey ?? '', 'anthropic-version': '2023-06-01' };
      break;
    case 'openai':
      url = 'https://api.openai.com/v1/models';
      headers = { authorization: `Bearer ${s.apiKey}` };
      break;
    case 'google':
      url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(s.apiKey ?? '')}`;
      break;
    case 'ai-gateway':
      url = 'https://ai-gateway.vercel.sh/v1/models';
      headers = { authorization: `Bearer ${s.apiKey}` };
      break;
    case 'custom-anthropic':
      url = `${(p.baseUrl ?? '').replace(/\/$/, '')}/v1/models`;
      headers = { authorization: `Bearer ${s.apiKey ?? ''}`, 'x-api-key': s.apiKey ?? '', 'anthropic-version': '2023-06-01' };
      break;
    case 'bedrock':
      return { ok: true, message: 'Credentials are checked when an agent starts.' };
    default:
      url = `${(p.baseUrl ?? info?.defaultBaseUrl ?? '').replace(/\/$/, '')}/models`;
      headers = s.apiKey ? { authorization: `Bearer ${s.apiKey}`, 'api-key': s.apiKey } : {};
  }
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return { ok: false, message: `${res.status} ${res.statusText}` };
  const body = (await res.json().catch(() => ({}))) as { data?: unknown[]; models?: unknown[] };
  const n = (body.data ?? body.models ?? []).length;
  return { ok: true, message: n ? `Connected · ${n} models` : 'Connected' };
}

export async function POST(req: Request) {
  const body = await req.json();
  try {
    switch (body.action) {
      case 'general':
        await setSetting('general', { publicUrl: body.publicUrl || undefined, workspaceName: body.workspaceName || undefined });
        break;
      case 'provider.save': {
        const values = {
          kind: body.kind,
          name: body.name || providerKind(body.kind)?.label || body.kind,
          baseUrl: body.baseUrl || null,
          models: (body.models ?? []).filter(Boolean),
          isDefault: body.isDefault ? 1 : 0,
        };
        let id = body.id as string | undefined;
        if (id) await db.update(schema.modelProviders).set(values).where(eq(schema.modelProviders.id, id));
        else id = (await db.insert(schema.modelProviders).values(values).returning())[0].id;
        if (values.isDefault) {
          const others = await db.query.modelProviders.findMany();
          for (const o of others) if (o.id !== id && o.isDefault) await db.update(schema.modelProviders).set({ isDefault: 0 }).where(eq(schema.modelProviders.id, o.id));
        }
        for (const [k, v] of Object.entries((body.secrets ?? {}) as Record<string, string>)) if (v) await setSecret(`provider:${id}:${k}`, v);
        return NextResponse.json({ id });
      }
      case 'provider.delete':
        for (const k of Object.keys(await getSecrets(`provider:${body.id}:`))) await deleteSecret(`provider:${body.id}:${k}`);
        await db.delete(schema.modelProviders).where(eq(schema.modelProviders.id, body.id));
        break;
      case 'provider.test':
        // A failed test is a result, not an error.
        return NextResponse.json(
          await testProvider(body.id).catch((e: Error) => {
            const code = networkErrorCode(e);
            const unreachable = code || e.message === 'fetch failed' || e.name === 'TimeoutError';
            return { ok: false, message: unreachable ? `Could not reach the endpoint${code ? ` (${code})` : ''}` : e.message };
          }),
        );
      case 'agent.save':
        for (const [k, v] of Object.entries((body.values ?? {}) as Record<string, string>)) {
          if (v === null) await deleteSecret(`agent:${body.harnessId}:${k}`);
          else if (v) await setSecret(`agent:${body.harnessId}:${k}`, v);
        }
        break;
      case 'sandbox.save': {
        const engine = await getEngine();
        const plugin = engine.sandboxes.get(body.providerId);
        const saved = await getSetting<Record<string, string>>(`sandbox:${plugin.id}`, {});
        for (const f of plugin.fields) {
          const v = body.values?.[f.name];
          if (v === undefined) continue;
          if (f.secret) {
            if (v) await setSecret(`sandbox:${plugin.id}:${f.name}`, v);
          } else saved[f.name] = v;
        }
        await setSetting(`sandbox:${plugin.id}`, saved);
        break;
      }
      default:
        return NextResponse.json({ error: 'unknown action' }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

/** Dig the network error code (ECONNREFUSED, ENOTFOUND, …) out of a fetch failure. */
function networkErrorCode(e: unknown): string | undefined {
  const c = (e as { cause?: { code?: string; errors?: Array<{ code?: string }> } })?.cause;
  return c?.code ?? c?.errors?.find((x) => x.code)?.code;
}
