/**
 * Model providers: which LLM an agent talks to, and how that turns into the
 * environment variables each agent CLI understands. Custom endpoints
 * (OpenAI- or Anthropic-compatible) cover LiteLLM, vLLM, Ollama, Together,
 * Groq, Z.ai, Moonshot, self-hosted gateways, etc.
 */
export type ProviderKind =
  | 'anthropic'
  | 'openai'
  | 'google'
  | 'ai-gateway'
  | 'openrouter'
  | 'bedrock'
  | 'azure-openai'
  | 'custom-openai'
  | 'custom-anthropic';

export interface ProviderField {
  name: string;
  label: string;
  secret?: boolean;
  placeholder?: string;
  optional?: boolean;
}

export interface ProviderKindInfo {
  kind: ProviderKind;
  label: string;
  blurb: string;
  needsBaseUrl?: boolean;
  defaultBaseUrl?: string;
  fields: ProviderField[];
  suggestedModels: string[];
  /** Agents (harness ids) that can use this provider. */
  agents: string[];
}

export const PROVIDER_KINDS: ProviderKindInfo[] = [
  {
    kind: 'anthropic',
    label: 'Anthropic',
    blurb: 'Claude models with an Anthropic API key.',
    fields: [{ name: 'apiKey', label: 'API key', secret: true, placeholder: 'sk-ant-…' }],
    suggestedModels: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
    agents: ['claude-code', 'opencode', 'pi'],
  },
  {
    kind: 'openai',
    label: 'OpenAI',
    blurb: 'GPT and Codex models with an OpenAI API key.',
    fields: [{ name: 'apiKey', label: 'API key', secret: true, placeholder: 'sk-…' }],
    suggestedModels: ['gpt-5.5', 'gpt-5.5-codex'],
    agents: ['codex', 'opencode', 'pi'],
  },
  {
    kind: 'google',
    label: 'Google Gemini',
    blurb: 'Gemini models with a Google AI Studio key.',
    fields: [{ name: 'apiKey', label: 'API key', secret: true }],
    suggestedModels: ['gemini-3-pro', 'gemini-3-flash'],
    agents: ['opencode', 'pi'],
  },
  {
    kind: 'ai-gateway',
    label: 'Vercel AI Gateway',
    blurb: 'One key for hundreds of models, with spend controls.',
    fields: [{ name: 'apiKey', label: 'Gateway key', secret: true }],
    suggestedModels: ['anthropic/claude-sonnet-5-5', 'openai/gpt-5.5'],
    agents: ['claude-code', 'codex', 'opencode', 'pi'],
  },
  {
    kind: 'openrouter',
    label: 'OpenRouter',
    blurb: 'Route to any model through OpenRouter.',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    fields: [{ name: 'apiKey', label: 'API key', secret: true, placeholder: 'sk-or-…' }],
    suggestedModels: ['anthropic/claude-sonnet-5-5', 'openai/gpt-5.5'],
    agents: ['claude-code', 'codex', 'opencode'],
  },
  {
    kind: 'bedrock',
    label: 'Amazon Bedrock',
    blurb: 'Claude through your AWS account.',
    fields: [
      { name: 'region', label: 'AWS region', placeholder: 'us-east-1' },
      { name: 'accessKeyId', label: 'Access key ID', secret: true },
      { name: 'secretAccessKey', label: 'Secret access key', secret: true },
    ],
    suggestedModels: ['us.anthropic.claude-sonnet-5-5-v1:0'],
    agents: ['claude-code'],
  },
  {
    kind: 'azure-openai',
    label: 'Azure OpenAI',
    blurb: 'OpenAI models deployed in your Azure tenant.',
    needsBaseUrl: true,
    fields: [{ name: 'apiKey', label: 'API key', secret: true }],
    suggestedModels: ['gpt-5.5'],
    agents: ['codex', 'opencode'],
  },
  {
    kind: 'custom-openai',
    label: 'Custom (OpenAI-compatible)',
    blurb: 'Any OpenAI-compatible endpoint: LiteLLM, vLLM, Ollama, Groq, Together…',
    needsBaseUrl: true,
    fields: [{ name: 'apiKey', label: 'API key', secret: true, optional: true }],
    suggestedModels: [],
    agents: ['codex', 'opencode', 'pi'],
  },
  {
    kind: 'custom-anthropic',
    label: 'Custom (Anthropic-compatible)',
    blurb: 'Any Anthropic-compatible endpoint, e.g. a LiteLLM proxy or a compatible vendor.',
    needsBaseUrl: true,
    fields: [{ name: 'apiKey', label: 'Auth token', secret: true, optional: true }],
    suggestedModels: [],
    agents: ['claude-code'],
  },
];

export const providerKind = (k: string) => PROVIDER_KINDS.find((p) => p.kind === k);

/** Translate a configured provider into env vars for one agent. */
export function providerEnv(
  provider: { kind: string; baseUrl: string | null },
  secrets: Record<string, string>,
  harnessId: string,
): Record<string, string> {
  const key = secrets.apiKey ?? '';
  const base = provider.baseUrl ?? providerKind(provider.kind)?.defaultBaseUrl ?? '';
  const env: Record<string, string> = {};
  switch (provider.kind) {
    case 'anthropic':
      env.ANTHROPIC_API_KEY = key;
      break;
    case 'openai':
      env.OPENAI_API_KEY = key;
      break;
    case 'google':
      env.GEMINI_API_KEY = key;
      env.GOOGLE_GENERATIVE_AI_API_KEY = key;
      break;
    case 'ai-gateway':
      env.AI_GATEWAY_API_KEY = key;
      break;
    case 'openrouter':
      if (harnessId === 'claude-code') {
        env.ANTHROPIC_BASE_URL = 'https://openrouter.ai/api';
        env.ANTHROPIC_AUTH_TOKEN = key;
        env.ANTHROPIC_API_KEY = '';
      } else {
        env.OPENROUTER_API_KEY = key;
        env.OPENAI_BASE_URL = base;
        env.OPENAI_API_KEY = key;
      }
      break;
    case 'bedrock':
      env.CLAUDE_CODE_USE_BEDROCK = '1';
      env.AWS_REGION = secrets.region ?? 'us-east-1';
      env.AWS_ACCESS_KEY_ID = secrets.accessKeyId ?? '';
      env.AWS_SECRET_ACCESS_KEY = secrets.secretAccessKey ?? '';
      break;
    case 'azure-openai':
    case 'custom-openai':
      env.OPENAI_BASE_URL = base;
      env.OPENAI_API_KEY = key || 'not-needed';
      break;
    case 'custom-anthropic':
      env.ANTHROPIC_BASE_URL = base;
      env.ANTHROPIC_AUTH_TOKEN = key || 'not-needed';
      break;
  }
  return Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined));
}

/** Per-agent account credentials (subscriptions / CLI logins), stored as secrets. */
export const AGENT_ACCOUNT_FIELDS: Record<string, ProviderField[]> = {
  'claude-code': [
    { name: 'CLAUDE_CODE_OAUTH_TOKEN', label: 'Claude subscription token', secret: true, placeholder: 'from `claude setup-token`', optional: true },
  ],
  codex: [{ name: 'CODEX_API_KEY', label: 'Codex API key', secret: true, optional: true }],
  'github-copilot': [
    { name: 'COPILOT_GITHUB_TOKEN', label: 'GitHub token with Copilot access', secret: true, placeholder: 'github_pat_…' },
  ],
  opencode: [],
  pi: [],
};
