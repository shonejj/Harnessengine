/**
 * Harnessengine configuration – the one place to add, remove or swap
 * harnesses, sandboxes and skill sources.
 *
 *   plugins: [
 *     (engine) => engine.harnesses.register(myGooseHarness),
 *     (engine) => engine.sandboxes.register(myFlyMachinesSandbox),
 *   ]
 */
import { defineConfig } from './src/core/engine';
import { builtinHarnesses } from './src/core/harnesses/builtin';
import { builtinSandboxes } from './src/core/sandboxes/builtin';
import { curatedSource } from './src/core/skills/sources/curated';
import { githubSource } from './src/core/skills/sources/github';

export default defineConfig({
  harnesses: builtinHarnesses,
  sandboxes: builtinSandboxes,
  skillSources: [curatedSource, githubSource],
  defaults: {
    harness: process.env.DEFAULT_HARNESS ?? 'claude-code',
    sandbox: process.env.DEFAULT_SANDBOX ?? 'cloudflare',
    skills: ['karpathy-guidelines', 'ponytail'],
  },
  plugins: [],
});
