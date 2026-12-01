import { NextResponse } from 'next/server';
import { recommendSkills } from '@/core/services/skills/finder';

export async function GET(req: Request) {
  const prompt = new URL(req.url).searchParams.get('prompt') ?? '';
  return NextResponse.json(recommendSkills(prompt));
}
