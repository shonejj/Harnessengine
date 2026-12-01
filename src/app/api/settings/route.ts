import { NextResponse } from 'next/server';
import { settingsView } from '@/core/services/settings/view';
import { deleteSecret, setSecret } from '@/core/services/settings/secrets';
import { saveGeneral } from '@/core/services/settings/general';
import { saveSandboxConfig } from '@/core/services/settings/credentials';
import { deleteModelProvider, saveModelProvider, testModelProvider } from '@/core/services/settings/model-providers';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(await settingsView());
}

export async function POST(req: Request) {
  const body = await req.json();
  try {
    switch (body.action) {
      case 'general':
        await saveGeneral({ publicUrl: body.publicUrl, workspaceName: body.workspaceName });
        break;
      case 'provider.save':
        return NextResponse.json({ id: await saveModelProvider(body) });
      case 'provider.delete':
        await deleteModelProvider(body.id);
        break;
      case 'provider.test':
        return NextResponse.json(await testModelProvider(body.id));
      case 'agent.save':
        for (const [k, v] of Object.entries((body.values ?? {}) as Record<string, string | null>)) {
          if (v === null) await deleteSecret(`agent:${body.harnessId}:${k}`);
          else if (v) await setSecret(`agent:${body.harnessId}:${k}`, v);
        }
        break;
      case 'sandbox.save':
        await saveSandboxConfig(body.providerId, body.values ?? {});
        break;
      default:
        return NextResponse.json({ error: 'unknown action' }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
