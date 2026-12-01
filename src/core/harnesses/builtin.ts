/**
 * Built-in harness plugins. Each adapter-backed harness is only metadata plus a
 * lazy import; the shared HarnessAgent bridge lives in ./ai-sdk.ts.
 */
import { defineAiSdkHarness } from './ai-sdk';
import { demoHarness } from './demo';
import type { HarnessPlugin } from '../types';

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
  cli: 'claude',
  runtimeLocation: 'sandbox-bridge',
  credentials: ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'AI_GATEWAY_API_KEY'],
  models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  defaultModel: 'claude-sonnet-5-5',
  capabilities: full,
  load: async () => (await import('@ai-sdk/harness-claude-code')).claudeCode,
});

export const codexHarness = defineAiSdkHarness({
  id: 'codex',
  name: 'Codex CLI',
  vendor: 'OpenAI',
  description: 'Codex app-server inside the sandbox, driven over JSON-RPC.',
  adapterPackage: '@ai-sdk/harness-codex',
  cli: 'codex',
  runtimeLocation: 'sandbox-bridge',
  credentials: ['OPENAI_API_KEY', 'CODEX_API_KEY', 'AI_GATEWAY_API_KEY'],
  models: ['gpt-5.5-codex', 'gpt-5.5'],
  capabilities: { ...full, toolApproval: false },
  load: async () => (await import('@ai-sdk/harness-codex')).codex,
});

export const copilotHarness = defineAiSdkHarness({
  id: 'github-copilot',
  name: 'GitHub Copilot CLI',
  vendor: 'GitHub',
  description: 'Copilot CLI through its Agent Client Protocol (ACP) server.',
  adapterPackage: '@ai-sdk/harness-github-copilot',
  cli: 'copilot',
  runtimeLocation: 'sandbox-acp',
  credentials: ['GITHUB_TOKEN', 'COPILOT_GITHUB_TOKEN', 'GH_TOKEN'],
  models: ['default'],
  capabilities: { ...full, structuredOutput: false, toolApproval: false },
  load: async () => (await import('@ai-sdk/harness-github-copilot')).githubCopilot,
});

export const openCodeHarness = defineAiSdkHarness({
  id: 'opencode',
  name: 'OpenCode',
  vendor: 'SST',
  description: 'OpenCode server inside the sandbox; bring any provider/model.',
  adapterPackage: '@ai-sdk/harness-opencode',
  cli: 'opencode',
  runtimeLocation: 'sandbox-bridge',
  credentials: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'AI_GATEWAY_API_KEY'],
  models: ['anthropic/claude-sonnet-5-5', 'openai/gpt-5.5'],
  capabilities: full,
  load: async () => (await import('@ai-sdk/harness-opencode')).openCode,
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
  load: async () => (await import('@ai-sdk/harness-pi')).pi,
});

export const builtinHarnesses: HarnessPlugin[] = [
  claudeCodeHarness,
  codexHarness,
  copilotHarness,
  openCodeHarness,
  piHarness,
  demoHarness,
];
