/**
 * GitHub skill source: searches public repositories that ship agent skills
 * and resolves the SKILL.md by probing the conventional locations.
 */
import { fetchSkillMarkdown } from '@/core/plugins/skills/fetch';
import type { SkillListing, SkillSource } from '@/core/types';

const API = 'https://api.github.com';

function headers(): Record<string, string> {
  const token = process.env.GITHUB_SKILLS_TOKEN;
  return {
    accept: 'application/vnd.github+json',
    'user-agent': 'harnessengine-skill-finder',
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
}

function candidates(repo: string, branch: string, name: string) {
  const short = repo.split('/')[1].replace(/-?(claude-)?skills?$/i, '') || name;
  const paths = [
    'SKILL.md',
    `skills/${short}/SKILL.md`,
    `skills/${repo.split('/')[1]}/SKILL.md`,
    `${short}/SKILL.md`,
    `.claude/skills/${short}/SKILL.md`,
  ];
  return [...new Set(paths)].map((p) => `https://raw.githubusercontent.com/${repo}/${branch}/${p}`);
}

export const githubSource: SkillSource = {
  id: 'github',
  name: 'GitHub',
  description: 'Live search of public GitHub repositories that publish SKILL.md agent skills.',
  async search(query, { limit = 12, signal } = {}) {
    if (!query.trim()) return [];
    const q = `${query} skill in:name,description,topics`;
    const res = await fetch(
      `${API}/search/repositories?q=${encodeURIComponent(q)}&sort=stars&per_page=${limit}`,
      { headers: headers(), signal: signal ?? AbortSignal.timeout(8000) },
    );
    if (!res.ok) throw new Error(`GitHub search ${res.status}`);
    const body = (await res.json()) as { items?: any[] };
    return (body.items ?? []).map<SkillListing>((r) => ({
      id: `github:${r.full_name}`,
      sourceId: 'github',
      ref: `${r.full_name}@${r.default_branch}`,
      name: r.name,
      description: r.description ?? '',
      author: r.owner?.login,
      repo: r.full_name,
      url: r.html_url,
      tags: (r.topics ?? []).slice(0, 5),
      stars: r.stargazers_count,
      score: Math.min(1, Math.log10((r.stargazers_count ?? 0) + 1) / 5),
    }));
  },
  async resolve(listing, { signal } = {}) {
    const [repo, branch = 'main'] = listing.ref.split('@');
    let lastError: unknown;
    for (const url of candidates(repo, branch, listing.name)) {
      try {
        return await fetchSkillMarkdown(url, listing, signal);
      } catch (e) {
        lastError = e;
      }
    }
    throw new Error(`No SKILL.md found in ${repo}: ${String(lastError)}`);
  },
};
