/**
 * Runs one prompt turn for a project:
 *   project → environment (one per project) → provisioning (once per environment)
 *           → HarnessPlugin with skills, connectors and credentials
 *           → normalized RunEvents → Postgres (run_events) + live bus (SSE)
 *
 * Where the agent executes is the sandbox plugin's declared `execution`:
 * `control-plane` runs it here; `node` sends the turn to the self-hosted
 * server that holds the workspace.
 */
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { getEngine } from '@/core/engine';
import { projectAgentSkills } from '@/core/services/skills/library';
import { resolveAgentEnv } from '@/core/services/settings/credentials';
import { projectConnectorRuntime } from '@/core/services/connectors';
import { runOnNode } from '@/core/services/nodes/channel';
import { nodeOnline } from '@/core/services/nodes';
import type { RunEvent, RunStatus } from '@/core/types';
import { agentNotes, projectTemplate, provisionWorkspace } from '@/core/services/provision';
import { publish } from '@/core/services/bus';
import { acquireProjectSandbox, sandboxIdFor } from '@/core/services/sandbox-pool';
import { acquireRunLock, releaseRunLock } from '@/core/services/run-locks';

export { cancelRun, isRunning } from '@/core/services/run-locks';

/** How long a cancelled run may take to let go of its environment. */
const CANCEL_GRACE_MS = 60_000;

export async function startRun(projectId: string, prompt: string) {
  const controller = acquireRunLock(projectId); // synchronous: no two runs per project
  const project = await db.query.projects.findFirst({ where: eq(schema.projects.id, projectId) });
  if (!project) {
    releaseRunLock(projectId, controller);
    throw new Error('Project not found');
  }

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

  void execute(project, run, controller).finally(() => releaseRunLock(projectId, controller));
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
  let lastError: string | null = null;
  let finished = false;
  let settled: Promise<void> = Promise.resolve();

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
    const connectors = await projectConnectorRuntime(project.id);
    const env = { ...(await resolveAgentEnv(project.harnessId, project.modelProviderId)), ...connectors.env };
    const health = harness.status(env);
    if (!health.ready) throw new Error(`${harness.name} is not set up yet: ${health.reason}`);
    const skills = await projectAgentSkills(project.id);
    const plugin = engine.sandboxes.get(project.sandboxProvider);
    // A cancelled run must not overwrite the session state of the next one.
    const saveResumeState = async (state: unknown) => {
      if (controller.signal.aborted) return;
      await db.update(schema.projects).set({ resumeState: state as object }).where(eq(schema.projects.id, project.id));
    };
    // Provisioning status events also update the run's status.
    const emit = (e: RunEvent) => (e.type === 'status' ? setStatus(e.status, e.message) : persist(e));

    const where = plugin.kind === 'server' ? 'your server' : plugin.name;
    await setStatus(
      'queued',
      `${harness.name} on ${where} · ${skills.length} skills · ${Object.keys(connectors.mcpServers).length} connectors`,
    );

    const stack = await projectTemplate(project);
    const acquire = async (opts: Parameters<typeof acquireProjectSandbox>[1] = {}) => {
      const session = await acquireProjectSandbox(project, {
        ...opts,
        abortSignal: controller.signal,
        stack: { template: stack.template, version: stack.version },
      });
      await provisionWorkspace(session, project, emit, { githubToken: env.GITHUB_TOKEN, signal: controller.signal });
      return session;
    };
    const payload = {
      projectId: project.id,
      runId: run.id,
      workspace: sandboxIdFor(project),
      harnessId: project.harnessId,
      prompt: run.prompt,
      model: project.model ?? harness.defaultModel,
      instructions: [project.instructions, agentNotes(stack.template, stack.version)].filter(Boolean).join('\n\n'),
      skills,
      env,
      mcpServers: connectors.mcpServers,
      resumeState: project.resumeState ?? undefined,
    };

    let stream: AsyncIterable<RunEvent>;
    if (plugin.execution === 'node') {
      if (!project.sandboxRef) await setStatus('provisioning', `Preparing ${plugin.name}`);
      const session = await acquire();
      const nodeId = session.meta?.nodeId;
      if (!nodeId) throw new Error(`${plugin.name} did not report which server holds the workspace`);
      stream = runOnNode(nodeId, { ...payload, workspace: session.id.slice(nodeId.length + 1) }, controller.signal, saveResumeState, () => nodeOnline(nodeId));
    } else {
      stream = harness.run({ ...payload, sessionId: project.id, acquireSandbox: acquire, saveResumeState, abortSignal: controller.signal });
    }

    let lastFlush = Date.now();
    const events = untilAborted(stream, controller.signal);
    settled = events.settled;
    for await (const event of events) {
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
      if (event.type === 'log' && event.level === 'error') lastError = event.message;
      if (event.type === 'finish') finished = event.reason !== 'error';
      if (event.type === 'usage') {
        usage = {
          inputTokens: (usage.inputTokens ?? 0) + (event.inputTokens ?? 0),
          outputTokens: (usage.outputTokens ?? 0) + (event.outputTokens ?? 0),
        };
      }
      await persist(event);
    }
    await flush();

    // An agent that reported an error and never finished cleanly failed.
    const final: RunStatus = controller.signal.aborted ? 'cancelled' : lastError && !finished ? 'failed' : 'completed';
    if (final === 'failed') await db.update(schema.runs).set({ error: lastError }).where(eq(schema.runs.id, run.id));
    await db.update(schema.runs).set({ usage, finishedAt: new Date() }).where(eq(schema.runs.id, run.id));
    await setStatus(final, final === 'failed' ? lastError ?? undefined : undefined);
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
  // Keep the project locked until a cancelled agent has really let go (bounded).
  await Promise.race([settled, new Promise((r) => setTimeout(r, CANCEL_GRACE_MS))]);
}

/**
 * Iterate a run's events, but stop waiting as soon as the run is cancelled –
 * an agent that hangs (e.g. retrying an unreachable API) must not block Stop.
 * `settled` resolves once the underlying stream has actually closed.
 */
function untilAborted<T>(source: AsyncIterable<T>, signal: AbortSignal): AsyncIterable<T> & { settled: Promise<void> } {
  const it = source[Symbol.asyncIterator]();
  let markSettled!: () => void;
  const settled = new Promise<void>((r) => (markSettled = r));
  const aborted = new Promise<'aborted'>((r) => {
    if (signal.aborted) r('aborted');
    signal.addEventListener('abort', () => r('aborted'), { once: true });
  });
  async function* gen() {
    let done = false;
    try {
      for (;;) {
        const next = await Promise.race([it.next(), aborted]);
        if (next === 'aborted') return;
        if (next.done) {
          done = true;
          return;
        }
        yield next.value;
      }
    } finally {
      if (done) markSettled();
      else Promise.resolve(it.return?.(undefined)).then(markSettled, markSettled);
    }
  }
  return Object.assign(gen(), { settled });
}
