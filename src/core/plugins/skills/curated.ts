import { CATALOG, rawUrl } from '@/core/plugins/skills/catalog';
import { fetchSkillMarkdown } from '@/core/plugins/skills/fetch';
import type { SkillListing, SkillSource } from '@/core/types';

function score(query: string, text: string[]): number {
  const q = query.toLowerCase().split(/\W+/).filter(Boolean);
  if (!q.length) return 1;
  const hay = text.join(' ').toLowerCase();
  return q.reduce((s, w) => s + (hay.includes(w) ? 1 : 0), 0) / q.length;
}

export const curatedSource: SkillSource = {
  id: 'curated',
  name: 'Curated',
  description: 'Hand-picked skills: Superpowers, Karpathy, Ponytail, Caveman, Taste, Find Skills, Frontend Design.',
  async search(query, { limit = 50 } = {}) {
    return CATALOG.map<SkillListing>((e) => ({
      id: `curated:${e.repo}@${e.path}`,
      sourceId: 'curated',
      ref: `${e.repo}@${e.path}`,
      name: e.name,
      description: e.description,
      author: e.author,
      repo: e.repo,
      url: `https://github.com/${e.repo}/blob/${e.branch}/${e.path}`,
      tags: [...new Set([...e.tags, ...(e.pack ? [e.pack] : [])])],
      score: score(query, [e.name, e.title, e.description, ...e.tags, ...e.triggers, e.pack ?? '']) + 0.25,
    }))
      .filter((l) => !query.trim() || (l.score ?? 0) > 0.25)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, limit);
  },
  async resolve(listing, { signal } = {}) {
    const entry = CATALOG.find((e) => `${e.repo}@${e.path}` === listing.ref);
    if (!entry) throw new Error(`Unknown curated skill ${listing.ref}`);
    return fetchSkillMarkdown(rawUrl(entry), entry, signal);
  },
};
