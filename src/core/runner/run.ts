/**
 * Runs one prompt turn for a project:
 *   project → SandboxPlugin (one VM per project session)
 *           → HarnessPlugin (Claude Code / Codex / Copilot / …) with the project's skills
 *           → normalized RunEvents → Postgres (run_events) + live bus (SSE)
 */
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { getEngine } from '../engine';
import { projectAgentSkills } from '../skills/library';
import type { RunEvent, RunStatus } from '../types';
import { publish } from './bus';
import { acquireProjectSandbox } from './sandbox-pool';

const g = globalThis as unknown as { __heActive?: Map<string, AbortController> };
const active = g.__heActive ?? (g.__heActive = new Map());

export function isRunning(projectId: string) {
  return active.has(projectId);
}

export function cancelRun(projectId: string) {
  active.get(projectId)?.abort(new Error('Cancelled by user'));
}

export async function startRun(projectId: string, prompt: string) {
  if (active.has(projectId)) throw new Error('A run is already in progress for this project');
  const project = await db.query.projects.findFirst({ where: eq(schema.projects.id, projectId) });
  if (!project) throw new Error('Project not found');

  const [run] = await db
    .insert(schema.runs)
    .values({
      projectId,
      prompt,
      harnessId: project.harnessId,
      sandboxProvider: project.sandboxProvider,
      status: 'queued',
    })
    .returning();

  const controller = new AbortController();
  active.set(projectId, controller);
  void execute(project, run, controller).finally(() => active.delete(projectId));
  return run;
}

async function execute(
  project: typeof schema.projects.$inferSelect,
  run: typeof schema.runs.$inferSelect,
  controller: AbortController,
) {
  let seq = 0;
  let textBuffer: { type: 'text' | 'reasoning'; text: string } | null = null;
  let usage: Record<string, number> = {};

  const persist = async (event: RunEvent) => {
    const [row] = await db
      .insert(schema.runEvents)
      .values({ runId: run.id, projectId: project.id, seq: seq++, type: event.type, payload: event })
      .returning();
    publish(project.id, {
      id: row.id,
      runId: run.id,
      seq: row.seq,
      type: row.type,
      payload: row.payload,
      createdAt: row.createdAt.toISOString(),
    });
  };

  // Coalesce token deltas so the event log stays readable.
  const flush = async () => {
    if (textBuffer?.text) await persist(textBuffer);
    textBuffer = null;
  };

  const setStatus = async (status: RunStatus, message?: string) => {
    await db.update(schema.runs).set({ status }).where(eq(schema.runs.id, run.id));
    await db
      .update(schema.projects)
      .set({ status, updatedAt: new Date() })
      .where(eq(schema.projects.id, project.id));
    await persist({ type: 'status', status, message });
  };

  try {
    const engine = await getEngine();
    const harness = engine.harnesses.get(project.harnessId);
    const health = harness.status();
    if (!health.ready) throw new Error(`${harness.name} is not configured: ${health.reason}`);
    const skills = await projectAgentSkills(project.id);

    await setStatus('queued', `${harness.name} · ${project.sandboxProvider} sandbox · ${skills.length} skills`);

    const stream = harness.run({
      projectId: project.id,
      runId: run.id,
      sessionId: project.id,
      prompt: run.prompt,
      model: project.model ?? harness.defaultModel,
      instructions: project.instructions ?? undefined,
      skills,
      resumeState: project.resumeState ?? undefined,
      acquireSandbox: (opts) => acquireProjectSandbox(project, { ...opts, abortSignal: controller.signal }),
      saveResumeState: async (state) => {
        await db.update(schema.projects).set({ resumeState: state as object }).where(eq(schema.projects.id, project.id));
      },
      abortSignal: controller.signal,
    });

    let lastFlush = Date.now();
    for await (const event of stream) {
      if (controller.signal.aborted) break;
      if (event.type === 'text' || event.type === 'reasoning') {
        if (textBuffer && textBuffer.type !== event.type) await flush();
        textBuffer ??= { type: event.type, text: '' };
        textBuffer.text += event.text;
        if (Date.now() - lastFlush > 400 || /\n\n$/.test(textBuffer.text)) {
          await flush();
          lastFlush = Date.now();
        }
        continue;
      }
      await flush();
      if (event.type === 'status') {
        await setStatus(event.status, event.message);
        continue;
      }
      if (event.type === 'usage') {
        usage = {
          inputTokens: (usage.inputTokens ?? 0) + (event.inputTokens ?? 0),
          outputTokens: (usage.outputTokens ?? 0) + (event.outputTokens ?? 0),
        };
      }
      await persist(event);
    }
    await flush();

    const final: RunStatus = controller.signal.aborted ? 'cancelled' : 'completed';
    await db.update(schema.runs).set({ usage, finishedAt: new Date() }).where(eq(schema.runs.id, run.id));
    await setStatus(final);
  } catch (error) {
    await flush().catch(() => {});
    const message = error instanceof Error ? error.message : String(error);
    await db
      .update(schema.runs)
      .set({ error: message, finishedAt: new Date() })
      .where(eq(schema.runs.id, run.id));
    await persist({ type: 'log', level: 'error', message }).catch(() => {});
    await setStatus(controller.signal.aborted ? 'cancelled' : 'failed', message).catch(() => {});
  }
}
