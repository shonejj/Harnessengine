/**
 * Core plugin contracts for Harnessengine.
 *
 * Everything the UI does goes through three plugin kinds, each held in its own
 * registry (see ./registry.ts) and wired up in `harnessengine.config.ts`:
 *
 *   HarnessPlugin  – an agent runtime (Claude Code, Codex, Copilot, ...)
 *   SandboxPlugin  – where a project's runtime lives (Cloudflare microVM, local, Vercel)
 *   SkillSource    – somewhere skills can be discovered and fetched from
 *
 * Adding a new harness / sandbox / skill source = implement the interface and
 * register it. Nothing else in the app needs to change.
 */
import type { HarnessV1NetworkSandboxSession, HarnessV1SandboxTemplate } from '@ai-sdk/harness';

/* ------------------------------------------------------------------------ */
/* Run events – the normalized stream every harness is projected into.     */
/* ------------------------------------------------------------------------ */

export type RunStatus =
  | 'queued'
  | 'provisioning'
  | 'sandbox-ready'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type RunEvent =
  | { type: 'status'; status: RunStatus; message?: string }
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'tool-call'; toolCallId: string; toolName: string; input: unknown }
  | { type: 'tool-result'; toolCallId: string; toolName: string; output: unknown; isError?: boolean }
  | { type: 'file-change'; path: string; change: 'created' | 'modified' | 'deleted' }
  | { type: 'skill'; name: string; action: 'mounted' | 'activated' }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; message: string }
  | { type: 'usage'; inputTokens?: number; outputTokens?: number; costUsd?: number }
  | { type: 'finish'; reason: string };

/* ------------------------------------------------------------------------ */
/* Skills                                                                    */
/* ------------------------------------------------------------------------ */

/** Same shape `HarnessAgent({ skills })` accepts (agentskills.io bundle). */
export interface AgentSkill {
  name: string;
  description: string;
  content: string;
  files?: Array<{ path: string; content: string }>;
}

/** A search hit from a SkillSource; resolved to an AgentSkill on install. */
export interface SkillListing {
  /** Globally unique: `<sourceId>:<ref>` */
  id: string;
  sourceId: string;
  /** Source-specific reference used by `resolve` (e.g. `owner/repo@path`). */
  ref: string;
  name: string;
  description: string;
  author?: string;
  repo?: string;
  url?: string;
  tags: string[];
  stars?: number;
  /** Optional hint for the finder (higher = more relevant). */
  score?: number;
}

export interface SkillSearchOptions {
  limit?: number;
  signal?: AbortSignal;
}

export interface SkillSource {
  id: string;
  name: string;
  description: string;
  search(query: string, options?: SkillSearchOptions): Promise<SkillListing[]>;
  resolve(listing: SkillListing, options?: { signal?: AbortSignal }): Promise<AgentSkill>;
}

/* ------------------------------------------------------------------------ */
/* Sandboxes                                                                 */
/* ------------------------------------------------------------------------ */

export type SandboxSession = HarnessV1NetworkSandboxSession;

export interface SandboxAcquireOptions {
  /** Stable id – one sandbox per project session. */
  sandboxId: string;
  /** Ports the harness bridge needs exposed. */
  ports?: number[];
  /** Harness bootstrap recipe from `HarnessAgent.getSandboxTemplate()`. */
  template?: HarnessV1SandboxTemplate;
  /** Extra env for every process in the sandbox. */
  env?: Record<string, string>;
  abortSignal?: AbortSignal;
}

export interface PluginStatus {
  ready: boolean;
  reason?: string;
}

export interface SandboxPlugin {
  id: string;
  name: string;
  description: string;
  kind: 'microvm' | 'container' | 'host';
  /** Short human label of the isolation boundary. */
  isolation: string;
  status(): PluginStatus;
  create(options: SandboxAcquireOptions): Promise<SandboxSession>;
  resume?(options: { sandboxId: string; abortSignal?: AbortSignal }): Promise<SandboxSession>;
}

/* ------------------------------------------------------------------------ */
/* Harnesses                                                                 */
/* ------------------------------------------------------------------------ */

export interface HarnessRunContext {
  projectId: string;
  runId: string;
  /** Stable harness session id (one per project). */
  sessionId: string;
  prompt: string;
  model?: string;
  instructions?: string;
  skills: AgentSkill[];
  /** Ask the selected SandboxPlugin for this project's sandbox. */
  acquireSandbox(options?: Omit<SandboxAcquireOptions, 'sandboxId'>): Promise<SandboxSession>;
  /** Opaque resume state from the previous turn (if any). */
  resumeState?: unknown;
  saveResumeState(state: unknown): Promise<void>;
  abortSignal: AbortSignal;
}

export interface HarnessCapabilities {
  customTools: boolean;
  customSkills: boolean;
  structuredOutput: boolean;
  toolApproval: boolean;
  imageInput: boolean;
}

export interface HarnessPlugin {
  id: string;
  name: string;
  vendor: string;
  description: string;
  /** npm package of the AI SDK harness adapter, if any. */
  adapterPackage?: string;
  /** CLI the harness drives inside the sandbox. */
  cli?: string;
  /** Where the runtime executes relative to the sandbox. */
  runtimeLocation: 'sandbox-bridge' | 'sandbox-acp' | 'host-process' | 'simulated';
  /** Env vars that can authenticate the harness (any one is enough). */
  credentials: string[];
  models: string[];
  defaultModel?: string;
  capabilities: HarnessCapabilities;
  status(): PluginStatus;
  run(ctx: HarnessRunContext): AsyncIterable<RunEvent>;
}
