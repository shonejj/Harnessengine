/**
 * Built-in harness plugins. Each adapter-backed harness is only metadata plus a
 * lazy import; the shared HarnessAgent bridge lives in ./ai-sdk.ts.
 */
import { defineAiSdkHarness } from '@/core/plugins/harnesses/ai-sdk';
import type { McpServerConfig } from '@/core/types';

type Servers = Record<string, McpServerConfig>;
const mapServers = (s: Servers, f: (c: McpServerConfig) => unknown) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, f(v)]));
import { demoHarness } from '@/core/plugins/harnesses/demo';
import type { HarnessPlugin } from '@/core/types';

const full = {
  customTools: true,
  customSkills: true,
  structuredOutput: true,
  toolApproval: true,
  imageInput: true,
};

export const claudeCodeHarness = defineAiSdkHarness({
  id: 'claude-code',
  name: 'Claude Code',
  vendor: 'Anthropic',
  description: 'Claude Code CLI via @anthropic-ai/claude-agent-sdk, bridged over WebSocket from the sandbox.',
  adapterPackage: '@ai-sdk/harness-claude-code',
  runtimeLocation: 'sandbox-bridge',
  credentials: ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'AI_GATEWAY_API_KEY'],
  models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  defaultModel: 'claude-sonnet-5-5',
  capabilities: full,
  tagline: "Anthropic's coding agent. Strong at large, multi-step changes.",
  alsoReadyWith: ['ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK'],
  modelProviders: ['anthropic', 'ai-gateway', 'openrouter', 'bedrock', 'custom-anthropic'],
  accountFields: [{ name: 'CLAUDE_CODE_OAUTH_TOKEN', label: 'Claude subscription token', secret: true, placeholder: 'from `claude setup-token`', optional: true }],
  // Claude Code speaks the Anthropic protocol; OpenRouter exposes an Anthropic-compatible endpoint.
  providerEnv: (kind, v) =>
    kind === 'openrouter' ? { ANTHROPIC_BASE_URL: 'https://openrouter.ai/api', ANTHROPIC_AUTH_TOKEN: v.apiKey ?? '', ANTHROPIC_API_KEY: '' } : undefined,
  create: async (s) => (await import('@ai-sdk/harness-claude-code')).createClaudeCode(s as any),
});

export const codexHarness = defineAiSdkHarness({
  id: 'codex',
  name: 'Codex CLI',
  vendor: 'OpenAI',
  description: 'Codex app-server inside the sandbox, driven over JSON-RPC.',
  adapterPackage: '@ai-sdk/harness-codex',
  runtimeLocation: 'sandbox-bridge',
  credentials: ['OPENAI_API_KEY', 'CODEX_API_KEY', 'AI_GATEWAY_API_KEY'],
  models: ['gpt-5.5-codex', 'gpt-5.5'],
  capabilities: { ...full, toolApproval: false },
  tagline: "OpenAI's coding agent, tuned for GPT Codex models.",
  alsoReadyWith: ['OPENAI_BASE_URL'],
  modelProviders: ['openai', 'ai-gateway', 'openrouter', 'azure-openai', 'custom-openai'],
  accountFields: [{ name: 'CODEX_API_KEY', label: 'Codex API key', secret: true, optional: true }],
  formatMcp: (s: Servers) =>
    mapServers(s, (c) => (c.type === 'http' ? { url: c.url, http_headers: c.headers ?? {} } : { command: c.command, args: c.args ?? [], env: c.env ?? {} })),
  create: async (s) => (await import('@ai-sdk/harness-codex')).createCodex(s as any),
});

export const copilotHarness = defineAiSdkHarness({
  id: 'github-copilot',
  name: 'GitHub Copilot CLI',
  vendor: 'GitHub',
  description: 'Copilot CLI through its Agent Client Protocol (ACP) server.',
  adapterPackage: '@ai-sdk/harness-github-copilot',
  runtimeLocation: 'sandbox-acp',
  credentials: ['GITHUB_TOKEN', 'COPILOT_GITHUB_TOKEN', 'GH_TOKEN'],
  models: ['default'],
  capabilities: { ...full, structuredOutput: false, toolApproval: false },
  tagline: 'GitHub Copilot in the terminal, billed to your Copilot plan.',
  modelProviders: [],
  accountFields: [{ name: 'COPILOT_GITHUB_TOKEN', label: 'GitHub token with Copilot access', secret: true, placeholder: 'github_pat_…' }],
  formatMcp: (s: Servers) =>
    mapServers(s, (c) =>
      c.type === 'http'
        ? { type: 'http', url: c.url, headers: c.headers ?? {}, tools: ['*'] }
        : { type: 'local', command: c.command, args: c.args ?? [], env: c.env ?? {}, tools: ['*'] },
    ),
  create: async (s) => (await import('@ai-sdk/harness-github-copilot')).createGitHubCopilot(s as any),
});

export const openCodeHarness = defineAiSdkHarness({
  id: 'opencode',
  name: 'OpenCode',
  vendor: 'SST',
  description: 'OpenCode server inside the sandbox; bring any provider/model.',
  adapterPackage: '@ai-sdk/harness-opencode',
  runtimeLocation: 'sandbox-bridge',
  credentials: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'AI_GATEWAY_API_KEY'],
  models: ['anthropic/claude-sonnet-5-5', 'openai/gpt-5.5'],
  capabilities: full,
  tagline: 'Open-source agent that works with almost any model provider.',
  alsoReadyWith: ['GEMINI_API_KEY', 'OPENROUTER_API_KEY', 'OPENAI_BASE_URL'],
  modelProviders: ['anthropic', 'openai', 'google', 'ai-gateway', 'openrouter', 'azure-openai', 'custom-openai'],
  formatMcp: (s: Servers) =>
    mapServers(s, (c) =>
      c.type === 'http'
        ? { type: 'remote', url: c.url, headers: c.headers ?? {}, enabled: true }
        : { type: 'local', command: [c.command, ...(c.args ?? [])], environment: c.env ?? {}, enabled: true },
    ),
  create: async (s) => (await import('@ai-sdk/harness-opencode')).createOpenCode(s as any),
});

export const piHarness = defineAiSdkHarness({
  id: 'pi',
  name: 'Pi',
  vendor: 'Earendil',
  description: 'Pi coding agent runs on the host and uses the sandbox as remote fs + shell.',
  adapterPackage: '@ai-sdk/harness-pi',
  runtimeLocation: 'host-process',
  credentials: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'AI_GATEWAY_API_KEY'],
  models: ['anthropic/claude-sonnet-5-5'],
  capabilities: { ...full, structuredOutput: false },
  tagline: 'Lightweight agent that runs on the control plane and edits the workspace remotely.',
  alsoReadyWith: ['GEMINI_API_KEY', 'OPENAI_BASE_URL'],
  modelProviders: ['anthropic', 'openai', 'google', 'ai-gateway', 'custom-openai'],
  create: async (s) => (await import('@ai-sdk/harness-pi')).createPi(s as any),
});

export const builtinHarnesses: HarnessPlugin[] = [
  claudeCodeHarness,
  codexHarness,
  copilotHarness,
  openCodeHarness,
  piHarness,
  demoHarness,
];
