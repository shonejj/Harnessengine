/**
 * A tiny typed registry. Each plugin kind gets one instance. Plugins can be
 * registered from `harnessengine.config.ts`, from an npm package that exports
 * a `register(engine)` function, or at runtime.
 */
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
