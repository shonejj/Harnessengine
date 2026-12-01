/**
 * Harnessengine configuration – the one place to add, remove or swap plugins.
 * Each array holds plugins of one kind (contracts in src/core/types.ts):
 *
 *   harnesses: [...builtinHarnesses, myAgent],
 *   sandboxes: [...builtinSandboxes, myKubernetesPods],
 *   templates: [...builtinTemplates, myRailsTemplate],
 *
 * This file is also bundled into the server agent, so plugins listed here must
 * not import services or the database (see the dependency rule in types.ts).
 */
import { defineConfig } from './src/core/engine';
import { builtinHarnesses } from './src/core/plugins/harnesses';
import { builtinSandboxes } from './src/core/plugins/sandboxes';
import { builtinTemplates } from './src/core/plugins/templates';
import { curatedSource } from './src/core/plugins/skills/curated';
import { githubSource } from './src/core/plugins/skills/github';
import { builtinConnectors } from './src/core/plugins/connectors';

export default defineConfig({
  harnesses: builtinHarnesses,
  sandboxes: builtinSandboxes,
  templates: builtinTemplates,
  skillSources: [curatedSource, githubSource],
  connectors: builtinConnectors,
  defaults: {
    harness: process.env.DEFAULT_HARNESS ?? 'claude-code',
    sandbox: process.env.DEFAULT_SANDBOX ?? 'docker',
    skills: ['karpathy-guidelines', 'ponytail'],
  },
});
