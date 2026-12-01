/**
 * The engine: three registries plus defaults. Built once from
 * `harnessengine.config.ts`. Plugins are functions that receive the engine
 * and register whatever they bring.
 */
import { Registry } from './registry';
import type { HarnessPlugin, SandboxPlugin, SkillSource } from './types';

export interface Engine {
  harnesses: Registry<HarnessPlugin>;
  sandboxes: Registry<SandboxPlugin>;
  skillSources: Registry<SkillSource>;
  defaults: { harness: string; sandbox: string; skills: string[] };
}

export type EnginePlugin = (engine: Engine) => void;

export interface EngineConfig {
  harnesses?: HarnessPlugin[];
  sandboxes?: SandboxPlugin[];
  skillSources?: SkillSource[];
  plugins?: EnginePlugin[];
  defaults?: Partial<Engine['defaults']>;
}

export function defineConfig(config: EngineConfig): EngineConfig {
  return config;
}

export function createEngine(config: EngineConfig): Engine {
  const engine: Engine = {
    harnesses: new Registry<HarnessPlugin>('harness'),
    sandboxes: new Registry<SandboxPlugin>('sandbox'),
    skillSources: new Registry<SkillSource>('skill source'),
    defaults: { harness: 'demo', sandbox: 'local', skills: [], ...config.defaults },
  };
  config.harnesses?.forEach((h) => engine.harnesses.register(h));
  config.sandboxes?.forEach((s) => engine.sandboxes.register(s));
  config.skillSources?.forEach((s) => engine.skillSources.register(s));
  config.plugins?.forEach((p) => p(engine));
  return engine;
}

let instance: Engine | undefined;
export async function getEngine(): Promise<Engine> {
  if (!instance) {
    const { default: config } = await import('../../harnessengine.config');
    instance = createEngine(config);
  }
  return instance;
}
