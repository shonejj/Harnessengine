/**
 * Skill finder: fan out a query to every registered SkillSource, merge and
 * rank; and recommend skills for a task prompt from catalog triggers.
 */
import { getEngine } from '@/core/engine';
import { CATALOG } from '@/core/plugins/skills/catalog';
import type { SkillListing } from '@/core/types';

export interface FinderResult {
  listings: SkillListing[];
  errors: Array<{ sourceId: string; message: string }>;
}

export async function findSkills(query: string, opts: { sources?: string[]; limit?: number } = {}): Promise<FinderResult> {
  const engine = await getEngine();
  const sources = engine.skillSources.list().filter((s) => !opts.sources || opts.sources.includes(s.id));
  const settled = await Promise.allSettled(
    sources.map((s) => s.search(query, { limit: opts.limit ?? 12, signal: AbortSignal.timeout(8000) })),
  );
  const listings: SkillListing[] = [];
  const errors: FinderResult['errors'] = [];
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') listings.push(...r.value);
    else errors.push({ sourceId: sources[i].id, message: String(r.reason?.message ?? r.reason) });
  });
  const seen = new Set<string>();
  const unique = listings.filter((l) => {
    const key = `${l.repo ?? ''}:${l.name}`.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  unique.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return { listings: unique, errors };
}

export interface Recommendation {
  name: string;
  title: string;
  reason: string;
  ref: string;
  confidence: number;
}

/** Map a task prompt onto catalog skills using their trigger words. */
export function recommendSkills(prompt: string, max = 5): Recommendation[] {
  const words = new Set(prompt.toLowerCase().match(/[a-z0-9-]+/g) ?? []);
  const recs = CATALOG.map((e) => {
    const hits = e.triggers.filter((t) => words.has(t) || prompt.toLowerCase().includes(t + ' '));
    const confidence = Math.min(1, hits.length / 2 + (e.baseline ? 0.35 : 0));
    const reason = hits.length
      ? `matches “${hits.slice(0, 3).join('”, “')}”`
      : e.baseline
        ? 'baseline for every coding task'
        : '';
    return { name: e.name, title: e.title, reason, ref: `${e.repo}@${e.path}`, confidence };
  })
    .filter((r) => r.confidence > 0)
    .sort((a, b) => b.confidence - a.confidence);
  return recs.slice(0, max);
}
