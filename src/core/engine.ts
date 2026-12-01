/**
 * The engine: one registry per plugin kind, built once from
 * `harnessengine.config.ts`. To add a plugin, add it to the matching array in
 * the config file.
 */
import type { ConnectorTemplate, HarnessPlugin, SandboxPlugin, SkillSource, TemplatePlugin } from '@/core/types';

/** A tiny typed registry; one per plugin kind. */
export class Registry<T extends { id: string }> {
  private readonly items = new Map<string, T>();

  constructor(readonly kind: string, items: T[] = []) {
    for (const item of items) this.items.set(item.id, item);
  }

  get(id: string): T {
    const item = this.items.get(id);
    if (!item) throw new Error(`Unknown ${this.kind} "${id}". Registered: ${[...this.items.keys()].join(', ') || '(none)'}`);
    return item;
  }

  find(id: string): T | undefined {
    return this.items.get(id);
  }

  list(): T[] {
    return [...this.items.values()];
  }
}

export interface EngineConfig {
  harnesses: HarnessPlugin[];
  sandboxes: SandboxPlugin[];
  templates: TemplatePlugin[];
  skillSources: SkillSource[];
  connectors: ConnectorTemplate[];
  defaults?: Partial<Engine['defaults']>;
}

export interface Engine {
  harnesses: Registry<HarnessPlugin>;
  sandboxes: Registry<SandboxPlugin>;
  templates: Registry<TemplatePlugin>;
  skillSources: Registry<SkillSource>;
  connectors: Registry<ConnectorTemplate>;
  defaults: { harness: string; sandbox: string; skills: string[] };
}

export const defineConfig = (config: EngineConfig) => config;

export function createEngine(config: EngineConfig): Engine {
  return {
    harnesses: new Registry('harness', config.harnesses),
    sandboxes: new Registry('sandbox', config.sandboxes),
    templates: new Registry('template', config.templates),
    skillSources: new Registry('skill source', config.skillSources),
    connectors: new Registry('connector', config.connectors),
    defaults: { harness: 'demo', sandbox: 'local', skills: [], ...config.defaults },
  };
}

let instance: Engine | undefined;
export async function getEngine(): Promise<Engine> {
  if (!instance) {
    const { default: config } = await import('../../harnessengine.config');
    instance = createEngine(config);
  }
  return instance;
}
