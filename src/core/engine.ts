/**
 * The engine: three registries plus defaults. Built once from
 * `harnessengine.config.ts`. Plugins are functions that receive the engine
 * and register whatever they bring.
 */
import type { HarnessPlugin, SandboxPlugin, SkillSource, TemplatePlugin } from '@/core/types';

/** A tiny typed registry; one per plugin kind. */
export class Registry<T extends { id: string }> {
  private readonly items = new Map<string, T>();

  constructor(readonly kind: string) {}

  register(item: T): this {
    this.items.set(item.id, item);
    return this;
  }

  unregister(id: string): boolean {
    return this.items.delete(id);
  }

  get(id: string): T {
    const item = this.items.get(id);
    if (!item) {
      throw new Error(
        `Unknown ${this.kind} "${id}". Registered: ${[...this.items.keys()].join(', ') || '(none)'}`,
      );
    }
    return item;
  }

  find(id: string): T | undefined {
    return this.items.get(id);
  }

  list(): T[] {
    return [...this.items.values()];
  }
}



export interface Engine {
  harnesses: Registry<HarnessPlugin>;
  sandboxes: Registry<SandboxPlugin>;
  skillSources: Registry<SkillSource>;
  templates: Registry<TemplatePlugin>;
  defaults: { harness: string; sandbox: string; skills: string[] };
}

export type EnginePlugin = (engine: Engine) => void;

export interface EngineConfig {
  harnesses?: HarnessPlugin[];
  sandboxes?: SandboxPlugin[];
  skillSources?: SkillSource[];
  templates?: TemplatePlugin[];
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
    templates: new Registry<TemplatePlugin>('template'),
    defaults: { harness: 'demo', sandbox: 'local', skills: [], ...config.defaults },
  };
  config.harnesses?.forEach((h) => engine.harnesses.register(h));
  config.sandboxes?.forEach((s) => engine.sandboxes.register(s));
  config.skillSources?.forEach((s) => engine.skillSources.register(s));
  config.templates?.forEach((t) => engine.templates.register(t));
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
