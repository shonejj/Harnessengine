import { NextResponse } from 'next/server';
import { createEnrollmentToken } from '@/core/services/nodes';
import { publicUrl } from '@/core/services/settings/general';

export async function POST(req: Request) {
  const { name } = await req.json().catch(() => ({}));
  const token = await createEnrollmentToken(String(name || 'server'));
  const base = await publicUrl(req);
  return NextResponse.json({
    token,
    command: `curl -fsSL ${base}/install.sh | sudo bash -s -- --token ${token}${name ? ` --name ${JSON.stringify(String(name))}` : ''}`,
    expiresInHours: 24,
  });
}
