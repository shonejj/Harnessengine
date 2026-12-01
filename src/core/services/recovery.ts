import { inArray } from 'drizzle-orm';
import { db, schema } from '@/db';

const LIVE = ['queued', 'provisioning', 'sandbox-ready', 'running'];

/** Called at boot: no run can be live before this process started any. */
export async function recoverOrphanedRuns() {
  const orphaned = await db
    .update(schema.runs)
    .set({ status: 'failed', error: 'The control plane restarted during this task', finishedAt: new Date() })
    .where(inArray(schema.runs.status, LIVE))
    .returning({ projectId: schema.runs.projectId });
  const projectIds = [...new Set(orphaned.map((r) => r.projectId))];
  if (projectIds.length) {
    await db.update(schema.projects).set({ status: 'failed' }).where(inArray(schema.projects.id, projectIds));
    console.log(`Marked ${orphaned.length} interrupted run(s) as failed.`);
  }
}
