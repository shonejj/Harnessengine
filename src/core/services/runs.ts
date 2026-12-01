/**
 * Runs one prompt turn for a project:
 *   project → SandboxPlugin (one VM per project session)
 *           → HarnessPlugin (Claude Code / Codex / Copilot / …) with the project's skills
 *           → normalized RunEvents → Postgres (run_events) + live bus (SSE)
 */
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { getEngine } from '@/core/engine';
import { projectAgentSkills } from '@/core/services/skills/library';
import { resolveAgentEnv } from '@/core/services/settings/credentials';
import { projectConnectorRuntime } from '@/core/services/connectors';
import { projectEnvironment, recordEnvironment, touchEnvironment } from '@/core/services/environments';
import { runOnNode } from '@/core/services/nodes/channel';
import type { RunEvent, RunStatus } from '@/core/types';
import { agentNotes, projectTemplate, provisionWorkspace } from '@/core/services/provision';
import { createNodeSession } from '@/core/plugins/sandboxes/server-session';
import { sendCommand } from '@/core/services/nodes/channel';
import { publish } from '@/core/services/bus';
import { acquireProjectSandbox, sandboxIdFor } from '@/core/services/sandbox-pool';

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
  let lastError: string | null = null;
  let finished = false;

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
    const saveResumeState = async (state: unknown) => {
      await db.update(schema.projects).set({ resumeState: state as object }).where(eq(schema.projects.id, project.id));
    };

    const where = plugin.kind === 'server' ? 'your server' : plugin.name;
    await setStatus(
      'queued',
      `${harness.name} on ${where} · ${skills.length} skills · ${Object.keys(connectors.mcpServers).length} connectors`,
    );

    // Projects on a self-hosted server (or an EC2 VM running our agent) run the
    // agent *on* that machine; everything else runs here against the sandbox.
    const stack = await projectTemplate(project);
    let existingEnv = await projectEnvironment(project.id);
    if (plugin.id === 'aws' && !existingEnv) {
      await persist({ type: 'log', level: 'info', message: 'Launching an EC2 VM and installing the agent (1–3 minutes)…' });
      await acquireProjectSandbox(project, { abortSignal: controller.signal, stack: { template: stack.template, version: stack.version } });
      existingEnv = await projectEnvironment(project.id);
    }
    const nodeId = plugin.kind === 'server' ? project.nodeId : existingEnv?.nodeId;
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
      repoUrl: project.repoUrl,
      resumeState: project.resumeState ?? undefined,
    };

    let stream: AsyncIterable<RunEvent>;
    if (nodeId) {
      if (!project.sandboxRef) {
        const ref = `${nodeId}/${payload.workspace}`;
        await db.update(schema.projects).set({ sandboxRef: ref }).where(eq(schema.projects.id, project.id));
        await recordEnvironment({ projectId: project.id, provider: project.sandboxProvider, externalId: ref, nodeId });
      } else await touchEnvironment(project.id);
      // Provision over the control channel, then run the agent on the server.
      await sendCommand(nodeId, 'workspace.ensure', { workspace: payload.workspace }, { timeoutMs: 60_000 }).result;
      await provisionWorkspace(createNodeSession(nodeId, payload.workspace), project, persist, { githubToken: env.GITHUB_TOKEN });
      stream = runOnNode(nodeId, payload, controller.signal, saveResumeState);
    } else {
      stream = harness.run({
        ...payload,
        sessionId: project.id,
        acquireSandbox: async (opts) => {
          const session = await acquireProjectSandbox(project, {
            ...opts,
            abortSignal: controller.signal,
            stack: { template: stack.template, version: stack.version },
          });
          await provisionWorkspace(session, project, persist, { githubToken: env.GITHUB_TOKEN });
          return session;
        },
        saveResumeState,
        abortSignal: controller.signal,
      });
    }

    let lastFlush = Date.now();
    for await (const event of untilAborted(stream, controller.signal)) {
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
}

/**
 * Iterate a run's events, but stop waiting as soon as the run is cancelled –
 * an agent that hangs (e.g. retrying an unreachable API) must not block Stop.
 */
async function* untilAborted<T>(source: AsyncIterable<T>, signal: AbortSignal): AsyncGenerator<T> {
  const it = source[Symbol.asyncIterator]();
  const aborted = new Promise<'aborted'>((r) => {
    if (signal.aborted) r('aborted');
    signal.addEventListener('abort', () => r('aborted'), { once: true });
  });
  try {
    for (;;) {
      const next = await Promise.race([it.next(), aborted]);
      if (next === 'aborted' || next.done) return;
      yield next.value;
    }
  } finally {
    void it.return?.(undefined)?.catch?.(() => {});
  }
}
