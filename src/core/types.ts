/**
 * Plugin contracts for Harnessengine. Five plugin kinds, each held in a
 * registry in ./engine.ts and listed in `harnessengine.config.ts`:
 *
 *   HarnessPlugin      – an agent runtime (Claude Code, Codex, Copilot, …)
 *   SandboxPlugin      – where a project's environment lives (Docker, Cloudflare, your server, …)
 *   TemplatePlugin     – a stack: SDK, starter app and notes for the agent
 *   SkillSource        – where skills are discovered (curated catalog, GitHub)
 *   ConnectorTemplate  – an integration exposed to agents as an MCP server
 *
 * Dependency rule: plugins import only this file (and their own SDKs).
 * Services own the database and pass platform capabilities to plugins
 * through `PlatformContext`.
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

/** Extra facts a provider reports about a sandbox it created or resumed. */
export interface SandboxMeta {
  /** Id lifecycle operations use (defaults to `session.id`), e.g. an EC2 instance id. */
  externalId?: string;
  /** Self-hosted server the workspace lives on (execution: 'node'). */
  nodeId?: string;
  /** True when the environment booted from a clean image (workspace must be provisioned again). */
  fresh?: boolean;
  /** Id to pass to `resume` later, for providers that cannot look a sandbox up by our sandboxId. */
  resumeId?: string;
}

export type ProvidedSandbox = SandboxSession & { meta?: SandboxMeta };

/** Platform capabilities services hand to plugins (keeps plugins free of DB/service imports). */
export interface PlatformContext {
  /** Send a command to a self-hosted server over its outbound control channel. */
  sendToNode<T = unknown>(nodeId: string, type: string, payload: Record<string, unknown>, timeoutMs?: number): Promise<T>;
  /** Create a one-time install token; `waitForNode` resolves with the enrolled server id. */
  enrollNode(name: string): Promise<{ token: string; waitForNode(signal?: AbortSignal): Promise<string> }>;
  /** URL servers and VMs use to reach this control plane. */
  publicUrl(): Promise<string>;
}

export interface SandboxAcquireOptions {
  /** Stable id – one sandbox per project. */
  sandboxId: string;
  /** Ports the harness bridge needs exposed. */
  ports?: number[];
  /** Harness bootstrap recipe from `HarnessAgent.getSandboxTemplate()` (installs the agent's bridge). */
  bootstrap?: HarnessV1SandboxTemplate;
  /** Extra env for every process in the sandbox. */
  env?: Record<string, string>;
  /** Self-hosted server to place the workspace on (server providers only). */
  nodeId?: string;
  /**
   * The project's template. Providers MAY start from `template.image` (Docker
   * does); otherwise provisioning installs the SDK with `template.install`.
   */
  stack?: { template: TemplatePlugin; version: string };
  abortSignal?: AbortSignal;
}

export interface PluginStatus {
  ready: boolean;
  reason?: string;
}

/** A configuration field rendered in the UI (secret fields are encrypted). */
export interface ConfigField {
  name: string;
  label: string;
  secret?: boolean;
  optional?: boolean;
  placeholder?: string;
  help?: string;
  /** Environment variable used as a fallback when the field is not saved. */
  env?: string;
}

export type SandboxConfig = Record<string, string>;

export interface SnapshotInfo {
  id: string;
  name: string;
  createdAt: string;
  size?: number;
}

export interface EnvironmentMetrics {
  cpuLoad?: number;
  cpus?: number;
  memUsedMb?: number;
  memTotalMb?: number;
  diskUsedMb?: number;
  diskTotalMb?: number;
  uptimeSec?: number;
}

/** Lifecycle operations on a sandbox, addressed by its external id. All optional. */
export interface SandboxLifecycle {
  stop?(externalId: string, config: SandboxConfig, ctx: PlatformContext): Promise<void>;
  start?(externalId: string, config: SandboxConfig, ctx: PlatformContext): Promise<void>;
  snapshot?(externalId: string, config: SandboxConfig, ctx: PlatformContext, name: string): Promise<SnapshotInfo>;
  restore?(externalId: string, config: SandboxConfig, ctx: PlatformContext, snapshotId: string): Promise<void>;
  destroy?(externalId: string, config: SandboxConfig, ctx: PlatformContext): Promise<void>;
}

export interface SandboxPlugin {
  id: string;
  name: string;
  /** Plain-language one-liner for the UI. */
  tagline: string;
  description: string;
  /** `server` providers need a server picked per project (SandboxAcquireOptions.nodeId). */
  kind: 'microvm' | 'container' | 'host' | 'server';
  /**
   * Where agent turns execute. `control-plane` (default): here, against the
   * sandbox session. `node`: on the self-hosted server in `meta.nodeId`.
   */
  execution?: 'control-plane' | 'node';
  /** Short human label of the isolation boundary. */
  isolation: string;
  /** Label for the stop action (e.g. "Pause" when memory is kept). */
  stopLabel?: string;
  fields: ConfigField[];
  status(config: SandboxConfig): PluginStatus;
  create(options: SandboxAcquireOptions, config: SandboxConfig, ctx: PlatformContext): Promise<ProvidedSandbox>;
  /** Re-attach by the id returned as `session.id` (or the sandboxId for providers that look up by name). */
  resume?(options: { sandboxId: string; abortSignal?: AbortSignal }, config: SandboxConfig, ctx: PlatformContext): Promise<ProvidedSandbox>;
  lifecycle?: SandboxLifecycle;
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
  /** Credentials and model-provider settings resolved for this agent. */
  env: Record<string, string>;
  /** MCP servers from the project's connectors (Claude Code config format). */
  mcpServers: Record<string, McpServerConfig>;
  instructions?: string;
  skills: AgentSkill[];
  /** Ask the selected SandboxPlugin for this project's sandbox. */
  acquireSandbox(options?: Omit<SandboxAcquireOptions, 'sandboxId'>): Promise<SandboxSession>;
  /** Opaque resume state from the previous turn (if any). */
  resumeState?: unknown;
  saveResumeState(state: unknown): Promise<void>;
  abortSignal: AbortSignal;
}

export type McpServerConfig =
  | { type: 'http'; url: string; headers?: Record<string, string> }
  | { type: 'stdio'; command: string; args?: string[]; env?: Record<string, string> };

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
  /** Where the runtime executes relative to the sandbox. */
  runtimeLocation: 'sandbox-bridge' | 'sandbox-acp' | 'host-process' | 'simulated';
  /** Env vars that can authenticate the harness (any one is enough). */
  credentials: string[];
  models: string[];
  defaultModel?: string;
  capabilities: HarnessCapabilities;
  /** Plain-language one-liner for the UI. */
  tagline: string;
  /** Model provider kinds this agent can use (see services/settings/model-providers.ts). */
  modelProviders?: string[];
  /** Agent-specific account credentials shown in Settings → Agent accounts. */
  accountFields?: ConfigField[];
  /** Override how a model provider maps to env vars for this agent (return undefined for the default). */
  providerEnv?(kind: string, values: { apiKey?: string; baseUrl?: string }): Record<string, string> | undefined;
  /** Translate MCP servers into this agent's native config format (default: Claude Code JSON). */
  formatMcp?(servers: Record<string, McpServerConfig>): Record<string, unknown>;
  /** Readiness given the credentials resolved for this agent. */
  status(env: Record<string, string>): PluginStatus;
  run(ctx: HarnessRunContext): AsyncIterable<RunEvent>;
}

/* ------------------------------------------------------------------------ */
/* Templates                                                                  */
/* ------------------------------------------------------------------------ */

export interface TemplateVersion {
  id: string;
  label: string;
  default?: boolean;
}

/** A ready-made project stack: SDK + starter app + notes for the agent. */
export interface TemplatePlugin {
  id: string;
  name: string;
  tagline: string;
  stack: string;
  logo: string;
  versions: TemplateVersion[];
  /** Pre-baked base image for providers that build from images (Docker). */
  image?(version: string): string;
  /** Idempotent install script for VMs / servers that lack the SDK. */
  install?(version: string): string;
  /** Prints the toolchain version; non-zero exit means the SDK is missing. */
  check(version: string): string;
  /** Creates a starter app in an empty workspace. */
  scaffold?(version: string): string;
  /** How to build/run/test – written to AGENTS.md and given to the agent. */
  notes(version: string): string;
  /** Extra env for every process in the environment. */
  env?(version: string): Record<string, string>;
}

/* ------------------------------------------------------------------------ */
/* Connectors                                                                 */
/* ------------------------------------------------------------------------ */

export interface ConnectorTemplate {
  id: string;
  name: string;
  category: 'Code' | 'Project management' | 'Docs & knowledge' | 'Data' | 'Monitoring' | 'Browser' | 'Custom';
  description: string;
  logo: string;
  fields: ConfigField[];
  /** Build the MCP server definition from saved values. */
  mcp?(values: Record<string, string>): McpServerConfig | null;
  /** Extra environment variables exposed to the agent (e.g. GITHUB_TOKEN). */
  env?(values: Record<string, string>): Record<string, string>;
  docs?: string;
}
