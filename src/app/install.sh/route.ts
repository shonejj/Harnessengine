import { installScript } from '@/core/nodes/service';
import { publicUrl } from '@/core/settings/general';

export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const url = new URL(req.url);
  return new Response(installScript(await publicUrl(req), url.searchParams.get('token') ?? undefined), {
    headers: { 'content-type': 'text/x-shellscript; charset=utf-8' },
  });
}
