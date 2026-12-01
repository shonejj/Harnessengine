import { parseSkillMarkdown } from '@/core/plugins/skills/frontmatter';
import type { AgentSkill } from '@/core/types';

export async function fetchText(url: string, signal?: AbortSignal, headers?: Record<string, string>) {
  const res = await fetch(url, { signal: signal ?? AbortSignal.timeout(10_000), headers });
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
  return res.text();
}

/** Fetch a SKILL.md and turn it into an AgentSkill. */
export async function fetchSkillMarkdown(
  url: string,
  fallback: { name: string; description: string },
  signal?: AbortSignal,
): Promise<AgentSkill & { sourceUrl: string }> {
  const md = await fetchText(url, signal);
  const { meta, body } = parseSkillMarkdown(md);
  return {
    name: (meta.name || fallback.name).replace(/[^\w.-]/g, '-'),
    description: meta.description || fallback.description,
    content: body,
    sourceUrl: url,
  };
}
