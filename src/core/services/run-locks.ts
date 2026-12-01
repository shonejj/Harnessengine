/**
 * One run per project at a time. The lock is taken synchronously (before any
 * await) and released only after the agent's stream has actually closed.
 */
const g = globalThis as unknown as { __heLocks?: Map<string, AbortController> };
const locks = (g.__heLocks ??= new Map());

export const isRunning = (projectId: string) => locks.has(projectId);

export function acquireRunLock(projectId: string): AbortController {
  if (locks.has(projectId)) throw new Error('A task is already running for this project');
  const controller = new AbortController();
  locks.set(projectId, controller);
  return controller;
}

export function releaseRunLock(projectId: string, controller: AbortController) {
  if (locks.get(projectId) === controller) locks.delete(projectId);
}

export const cancelRun = (projectId: string) => locks.get(projectId)?.abort(new Error('Cancelled by user'));

export function assertIdle(projectId: string) {
  if (locks.has(projectId)) throw new Error('Stop the running task first');
}
