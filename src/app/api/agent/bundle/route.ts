import { agentBundle } from '@/core/services/nodes';

export const dynamic = 'force-dynamic';
export async function GET() {
  return new Response(await agentBundle(), { headers: { 'content-type': 'text/javascript; charset=utf-8' } });
}
