/**
 * Bridge from any AI SDK harness adapter (`@ai-sdk/harness-*`) to a
 * Harnessengine HarnessPlugin. This is the single place that talks to
 * `HarnessAgent`; every adapter-backed harness is just a call to
 * `defineAiSdkHarness({ ...metadata, load })`.
 */
import type { HarnessV1 } from '@ai-sdk/harness';
import type { HarnessPlugin, HarnessRunContext, RunEvent } from '@/core/types';
import { mcpFormats } from '@/core/plugins/harnesses/mcp-format';

/** Port the in-sandbox bridge listens on (exposed by the sandbox plugin). */
export const BRIDGE_PORT = 4000;

export interface AdapterSettings {
  /** Explicit credentials (HarnessV1AuthenticationEnvironment) or 'auto'. */
  auth: Record<string, string> | 'auto';
  mcpServers?: Record<string, unknown>;
}

type Metadata = Omit<HarnessPlugin, 'run' | 'status'> & {
  /** Lazily import and configure the adapter so unused harnesses cost nothing. */
  create: (settings: AdapterSettings) => Promise<HarnessV1<any>>;
  /** Env vars that, when present, also mean the agent can authenticate. */
  alsoReadyWith?: string[];
  /** Harness-specific options passed as `harnessOptions[id]`. */
  harnessOptions?: Record<string, unknown>;
};

export function defineAiSdkHarness(meta: Metadata): HarnessPlugin {
  const { create, harnessOptions, alsoReadyWith = [], ...info } = meta;
  return {
    ...info,
    status(env) {
      const found = [...info.credentials, ...alsoReadyWith].some((k) => env[k]);
      return found ? { ready: true } : { ready: false, reason: 'Add an API key or model provider in Settings' };
    },
    async *run(ctx) {
      const harness = await create({
        auth: Object.keys(ctx.env).length ? ctx.env : 'auto',
        mcpServers: Object.keys(ctx.mcpServers).length
          ? (mcpFormats[info.id] ?? ((x) => x))(ctx.mcpServers)
          : undefined,
      });
      yield* runWithHarnessAgent(ctx, harness, info.id, harnessOptions);
    },
  };
}

async function* runWithHarnessAgent(
  ctx: HarnessRunContext,
  harness: HarnessV1<any>,
  harnessId: string,
  harnessOptions?: Record<string, unknown>,
): AsyncGenerator<RunEvent> {
  const { HarnessAgent } = await import('@ai-sdk/harness/agent');

  const agent = new HarnessAgent({
    harness,
    id: `harnessengine-${harnessId}`,
    model: ctx.model,
    instructions: ctx.instructions,
    skills: ctx.skills,
    ...(harnessOptions ? { harnessOptions: { [harnessId]: harnessOptions } } : {}),
  } as any);

  yield { type: 'status', status: 'provisioning', message: 'Preparing sandbox template' };
  const template = await agent.getSandboxTemplate();
  const sandboxSession = await ctx.acquireSandbox({ ports: [BRIDGE_PORT], template });
  yield { type: 'status', status: 'sandbox-ready', message: sandboxSession.description };

  for (const skill of ctx.skills) yield { type: 'skill', name: skill.name, action: 'mounted' };

  const session = await agent.createSession(
    ctx.resumeState
      ? { sessionId: ctx.sessionId, resumeFrom: ctx.resumeState as any, sandboxSession }
      : { sessionId: ctx.sessionId, sandboxSession },
  );

  let detached = false;
  try {
    yield { type: 'status', status: 'running' };
    const result = await agent.stream({
      session,
      prompt: ctx.prompt,
      abortSignal: ctx.abortSignal,
    } as any);

    for await (const part of (result as any).fullStream ?? (result as any).stream) {
      const event = toRunEvent(part);
      if (event) yield event;
    }

    await ctx.saveResumeState(await session.detach());
    detached = true;
  } finally {
    if (!detached) await session.destroy().catch(() => {});
  }
}

/** Project AI SDK stream parts onto the Harnessengine event model. */
export function toRunEvent(part: any): RunEvent | null {
  switch (part?.type) {
    case 'text-delta':
      return { type: 'text', text: part.text ?? part.delta ?? '' };
    case 'reasoning-delta':
      return { type: 'reasoning', text: part.text ?? part.delta ?? '' };
    case 'tool-call': {
      // Harness-specific events (file changes, compaction) arrive as dynamic
      // provider-executed tool parts.
      if (part.dynamic && /file[-_]?change/i.test(part.toolName ?? '')) {
        return {
          type: 'file-change',
          path: String(part.input?.path ?? part.input?.file ?? ''),
          change: part.input?.kind ?? 'modified',
        };
      }
      return {
        type: 'tool-call',
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        input: part.input,
      };
    }
    case 'tool-result':
      return {
        type: 'tool-result',
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        output: part.output,
      };
    case 'tool-error':
      return {
        type: 'tool-result',
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        output: errorMessage(part.error),
        isError: true,
      };
    case 'finish':
      return { type: 'finish', reason: part.finishReason ?? 'stop' };
    case 'finish-step':
      return part.usage
        ? {
            type: 'usage',
            inputTokens: part.usage.inputTokens,
            outputTokens: part.usage.outputTokens,
          }
        : null;
    case 'error':
      return { type: 'log', level: 'error', message: errorMessage(part.error) };
    default:
      return null;
  }
}

/** Readable message from whatever an adapter reports as an error. */
export function errorMessage(e: unknown): string {
  if (typeof e === 'string') return e;
  const o = e as { message?: unknown; data?: { message?: unknown }; error?: { message?: unknown }; name?: string } | null;
  const msg = o?.message ?? o?.data?.message ?? o?.error?.message;
  if (typeof msg === 'string' && msg) return msg;
  try {
    return JSON.stringify(e).slice(0, 500);
  } catch {
    return String(e);
  }
}
