import { getSetting, setSetting } from '@/core/services/settings/store';

export interface GeneralSettings {
  publicUrl?: string;
  workspaceName?: string;
}

export const getGeneral = () => getSetting<GeneralSettings>('general', {});

/** The URL servers use to reach this dashboard. */
export async function publicUrl(req?: Request) {
  const g = await getGeneral();
  if (g.publicUrl) return g.publicUrl.replace(/\/$/, '');
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '');
  if (req) {
    const h = req.headers;
    const host = h.get('x-forwarded-host') ?? h.get('host');
    const proto = h.get('x-forwarded-proto') ?? 'http';
    if (host) return `${proto}://${host}`;
  }
  return 'http://localhost:3000';
}

export async function saveGeneral(g: GeneralSettings) {
  await setSetting('general', { publicUrl: g.publicUrl || undefined, workspaceName: g.workspaceName || undefined });
}
