export function hasEnv(name: string): boolean {
  const value = process.env[name];
  return typeof value === 'string' && value.trim().length > 0;
}

export function anyEnv(names: string[]): string | undefined {
  return names.find(hasEnv);
}
