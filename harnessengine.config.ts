/**
 * Harnessengine configuration – the one place to add, remove or swap
 * harnesses, sandboxes and skill sources.
 *
 *   plugins: [
 *     (engine) => engine.harnesses.register(myGooseHarness),        // another agent
 *     (engine) => engine.sandboxes.register(myKubernetesSandbox),   // another environment
 *     (engine) => engine.templates.register(myRailsTemplate),       // another stack
 *   ]
 */
import { defineConfig } from './src/core/engine';
import { builtinHarnesses } from './src/core/plugins/harnesses';
import { builtinSandboxes } from './src/core/plugins/sandboxes';
import { curatedSource } from './src/core/plugins/skills/curated';
import { githubSource } from './src/core/plugins/skills/github';
import { builtinTemplates } from './src/core/plugins/templates';

export default defineConfig({
  harnesses: builtinHarnesses,
  sandboxes: builtinSandboxes,
  skillSources: [curatedSource, githubSource],
  templates: builtinTemplates,
  defaults: {
    harness: process.env.DEFAULT_HARNESS ?? 'claude-code',
    sandbox: process.env.DEFAULT_SANDBOX ?? 'cloudflare',
    skills: ['karpathy-guidelines', 'ponytail'],
  },
  plugins: [],
});
