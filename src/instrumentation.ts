/**
 * Runs once when the control plane starts. Runs that were live when the
 * process stopped have no process behind them any more: mark them failed so
 * projects don't show "Working" forever.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { recoverOrphanedRuns } = await import('@/core/services/recovery');
  await recoverOrphanedRuns().catch((e) => console.error('run recovery failed:', e));
}
