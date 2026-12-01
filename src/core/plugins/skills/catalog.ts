/**
 * Curated skill catalog. Each entry points at a real SKILL.md on GitHub; the
 * content is fetched on install. `triggers` drive the skill finder's prompt →
 * skill recommendations. Add entries here (or register another SkillSource)
 * to grow the catalog.
 */
export interface CatalogEntry {
  name: string;
  title: string;
  description: string;
  author: string;
  repo: string;
  branch: string;
  path: string;
  tags: string[];
  /** Words/phrases in a prompt that make this skill relevant. */
  triggers: string[];
  /** Recommended for every coding task regardless of prompt. */
  baseline?: boolean;
  /** Bundle/pack name (e.g. superpowers). */
  pack?: string;
}

export const CATALOG: CatalogEntry[] = [
  {
    name: 'brainstorming',
    title: 'Superpowers · Brainstorming',
    description:
      'Use before any creative work – creating features, building components, adding functionality – to explore intent and design before code.',
    author: 'obra',
    repo: 'obra/superpowers',
    branch: 'main',
    path: 'skills/brainstorming/SKILL.md',
    tags: ['workflow', 'planning', 'superpowers'],
    triggers: ['build', 'create', 'new', 'feature', 'app', 'idea', 'design', 'add'],
    pack: 'superpowers',
  },
  {
    name: 'writing-plans',
    title: 'Superpowers · Writing Plans',
    description: 'Use when you have a spec or requirements for a multi-step task, before touching code.',
    author: 'obra',
    repo: 'obra/superpowers',
    branch: 'main',
    path: 'skills/writing-plans/SKILL.md',
    tags: ['workflow', 'planning', 'superpowers'],
    triggers: ['plan', 'spec', 'requirements', 'multi-step', 'migrate', 'refactor', 'architecture'],
    pack: 'superpowers',
  },
  {
    name: 'test-driven-development',
    title: 'Superpowers · TDD',
    description: 'Use when implementing any feature or bugfix, before writing implementation code.',
    author: 'obra',
    repo: 'obra/superpowers',
    branch: 'main',
    path: 'skills/test-driven-development/SKILL.md',
    tags: ['testing', 'tdd', 'superpowers'],
    triggers: ['test', 'tdd', 'implement', 'bugfix', 'api', 'function', 'library'],
    pack: 'superpowers',
  },
  {
    name: 'systematic-debugging',
    title: 'Superpowers · Systematic Debugging',
    description: 'Use when encountering any bug, test failure, or unexpected behavior, before proposing fixes.',
    author: 'obra',
    repo: 'obra/superpowers',
    branch: 'main',
    path: 'skills/systematic-debugging/SKILL.md',
    tags: ['debugging', 'superpowers'],
    triggers: ['bug', 'debug', 'fix', 'error', 'crash', 'failing', 'broken', 'flaky'],
    pack: 'superpowers',
  },
  {
    name: 'verification-before-completion',
    title: 'Superpowers · Verification Before Completion',
    description: 'Evidence before assertions: run verification commands and confirm output before claiming work is done.',
    author: 'obra',
    repo: 'obra/superpowers',
    branch: 'main',
    path: 'skills/verification-before-completion/SKILL.md',
    tags: ['quality', 'superpowers'],
    triggers: ['ship', 'release', 'deploy', 'pr', 'done', 'verify'],
    pack: 'superpowers',
  },
  {
    name: 'karpathy-guidelines',
    title: 'Karpathy Guidelines',
    description:
      'Behavioral guidelines to reduce common LLM coding mistakes: avoid overcomplication, make surgical changes, surface assumptions, define verifiable success criteria.',
    author: 'forrestchang',
    repo: 'forrestchang/andrej-karpathy-skills',
    branch: 'main',
    path: 'skills/karpathy-guidelines/SKILL.md',
    tags: ['coding', 'quality', 'behavior'],
    triggers: ['code', 'refactor', 'review', 'write'],
    baseline: true,
  },
  {
    name: 'ponytail',
    title: 'Ponytail',
    description:
      'Lazy senior dev mode: the smallest change that fully solves the task, and a reply a busy human understands in one read. Fights over-engineering.',
    author: 'DietrichGebert',
    repo: 'DietrichGebert/ponytail',
    branch: 'main',
    path: 'skills/ponytail/SKILL.md',
    tags: ['simplicity', 'yagni', 'tokens'],
    triggers: ['simple', 'minimal', 'lazy', 'yagni', 'small', 'quick', 'mvp', 'bloat'],
    baseline: true,
  },
  {
    name: 'caveman',
    title: 'Caveman',
    description:
      'Terse caveman voice: answer first, fluff gone, every technical fact kept. Cuts output tokens dramatically.',
    author: 'JuliusBrussee',
    repo: 'JuliusBrussee/caveman',
    branch: 'main',
    path: 'skills/caveman/SKILL.md',
    tags: ['tokens', 'style', 'brevity'],
    triggers: ['brief', 'terse', 'short', 'tokens', 'cheap', 'concise', 'caveman'],
  },
  {
    name: 'design-taste-frontend',
    title: 'Taste',
    description:
      'The anti-slop frontend skill: art direction, one system, real imagery, quiet micro-interactions, and a browser-checked finish gate.',
    author: 'Leonxlnx',
    repo: 'Leonxlnx/taste-skill',
    branch: 'main',
    path: 'skills/taste-skill/SKILL.md',
    tags: ['frontend', 'design', 'ui'],
    triggers: ['ui', 'landing', 'website', 'page', 'frontend', 'design', 'css', 'beautiful', 'site', 'dashboard'],
  },
  {
    name: 'frontend-design',
    title: 'Frontend Design',
    description:
      "Distinctive, intentional visual design for new UI: aesthetic direction, typography, and choices that don't read as templated defaults.",
    author: 'anthropics',
    repo: 'anthropics/skills',
    branch: 'main',
    path: 'skills/frontend-design/SKILL.md',
    tags: ['frontend', 'design', 'ui'],
    triggers: ['ui', 'component', 'frontend', 'design', 'react', 'tailwind', 'layout'],
  },
  {
    name: 'find-skills',
    title: 'Find Skills',
    description:
      'Lets the agent itself discover and install more skills from the open ecosystem (npx skills find / add) when it needs a capability.',
    author: 'vercel-labs',
    repo: 'vercel-labs/skills',
    branch: 'main',
    path: 'skills/find-skills/SKILL.md',
    tags: ['meta', 'discovery'],
    triggers: ['skill', 'find', 'extend', 'capability', 'plugin'],
  },
];

export function rawUrl(e: Pick<CatalogEntry, 'repo' | 'branch' | 'path'>) {
  return `https://raw.githubusercontent.com/${e.repo}/${e.branch}/${e.path}`;
}
