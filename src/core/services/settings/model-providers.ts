/**
 * Model providers: which LLM an agent talks to, and how that turns into the
 * environment variables each agent CLI understands. Custom endpoints
 * (OpenAI- or Anthropic-compatible) cover LiteLLM, vLLM, Ollama, Together,
 * Groq, Z.ai, Moonshot, self-hosted gateways, etc.
 */
import { eq, ne } from 'drizzle-orm';
import { db, schema } from '@/db';
import { deleteSecret, getSecrets, setSecret } from '@/core/services/settings/secrets';
import type { HarnessPlugin } from '@/core/types';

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
}

export const PROVIDER_KINDS: ProviderKindInfo[] = [
  {
    kind: 'anthropic',
    label: 'Anthropic',
    blurb: 'Claude models with an Anthropic API key.',
    fields: [{ name: 'apiKey', label: 'API key', secret: true, placeholder: 'sk-ant-…' }],
    suggestedModels: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  },
  {
    kind: 'openai',
    label: 'OpenAI',
    blurb: 'GPT and Codex models with an OpenAI API key.',
    fields: [{ name: 'apiKey', label: 'API key', secret: true, placeholder: 'sk-…' }],
    suggestedModels: ['gpt-5.5', 'gpt-5.5-codex'],
  },
  {
    kind: 'google',
    label: 'Google Gemini',
    blurb: 'Gemini models with a Google AI Studio key.',
    fields: [{ name: 'apiKey', label: 'API key', secret: true }],
    suggestedModels: ['gemini-3-pro', 'gemini-3-flash'],
  },
  {
    kind: 'ai-gateway',
    label: 'Vercel AI Gateway',
    blurb: 'One key for hundreds of models, with spend controls.',
    fields: [{ name: 'apiKey', label: 'Gateway key', secret: true }],
    suggestedModels: ['anthropic/claude-sonnet-5-5', 'openai/gpt-5.5'],
  },
  {
    kind: 'openrouter',
    label: 'OpenRouter',
    blurb: 'Route to any model through OpenRouter.',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    fields: [{ name: 'apiKey', label: 'API key', secret: true, placeholder: 'sk-or-…' }],
    suggestedModels: ['anthropic/claude-sonnet-5-5', 'openai/gpt-5.5'],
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
  },
  {
    kind: 'azure-openai',
    label: 'Azure OpenAI',
    blurb: 'OpenAI models deployed in your Azure tenant.',
    needsBaseUrl: true,
    fields: [{ name: 'apiKey', label: 'API key', secret: true }],
    suggestedModels: ['gpt-5.5'],
  },
  {
    kind: 'custom-openai',
    label: 'Custom (OpenAI-compatible)',
    blurb: 'Any OpenAI-compatible endpoint: LiteLLM, vLLM, Ollama, Groq, Together…',
    needsBaseUrl: true,
    fields: [{ name: 'apiKey', label: 'API key', secret: true, optional: true }],
    suggestedModels: [],
  },
  {
    kind: 'custom-anthropic',
    label: 'Custom (Anthropic-compatible)',
    blurb: 'Any Anthropic-compatible endpoint, e.g. a LiteLLM proxy or a compatible vendor.',
    needsBaseUrl: true,
    fields: [{ name: 'apiKey', label: 'Auth token', secret: true, optional: true }],
    suggestedModels: [],
  },
];

export const providerKind = (k: string) => PROVIDER_KINDS.find((p) => p.kind === k);

/** Translate a configured provider into env vars for one agent (the harness may override). */
export function providerEnv(
  provider: { kind: string; baseUrl: string | null },
  secrets: Record<string, string>,
  harness: Pick<HarnessPlugin, 'providerEnv'>,
): Record<string, string> {
  const key = secrets.apiKey ?? '';
  const base = provider.baseUrl ?? providerKind(provider.kind)?.defaultBaseUrl ?? '';
  const override = harness.providerEnv?.(provider.kind, { apiKey: key, baseUrl: base });
  if (override) return override;
  switch (provider.kind) {
    case 'anthropic':
      return { ANTHROPIC_API_KEY: key };
    case 'openai':
      return { OPENAI_API_KEY: key };
    case 'google':
      return { GEMINI_API_KEY: key, GOOGLE_GENERATIVE_AI_API_KEY: key };
    case 'ai-gateway':
      return { AI_GATEWAY_API_KEY: key };
    case 'openrouter':
      return { OPENROUTER_API_KEY: key, OPENAI_BASE_URL: base, OPENAI_API_KEY: key };
    case 'bedrock':
      return {
        CLAUDE_CODE_USE_BEDROCK: '1',
        AWS_REGION: secrets.region ?? 'us-east-1',
        AWS_ACCESS_KEY_ID: secrets.accessKeyId ?? '',
        AWS_SECRET_ACCESS_KEY: secrets.secretAccessKey ?? '',
      };
    case 'azure-openai':
    case 'custom-openai':
      return { OPENAI_BASE_URL: base, OPENAI_API_KEY: key || 'not-needed' };
    case 'custom-anthropic':
      return { ANTHROPIC_BASE_URL: base, ANTHROPIC_AUTH_TOKEN: key || 'not-needed' };
    default:
      return {};
  }
}

/* ---------------------------------------------------------------- storage */

export async function listModelProviders() {
  return db.query.modelProviders.findMany({ orderBy: (p, { desc, asc }) => [desc(p.isDefault), asc(p.createdAt)] });
}

export async function saveModelProvider(input: {
  id?: string;
  kind: string;
  name?: string;
  baseUrl?: string;
  models?: string[];
  isDefault?: boolean;
  secrets?: Record<string, string>;
}) {
  if (!providerKind(input.kind)) throw new Error(`Unknown provider kind "${input.kind}"`);
  const values = {
    kind: input.kind,
    name: input.name || providerKind(input.kind)?.label || input.kind,
    baseUrl: input.baseUrl || null,
    models: (input.models ?? []).filter(Boolean),
    isDefault: input.isDefault ? 1 : 0,
  };
  let id = input.id;
  if (id) await db.update(schema.modelProviders).set(values).where(eq(schema.modelProviders.id, id));
  else id = (await db.insert(schema.modelProviders).values(values).returning())[0].id;
  // At most one default provider.
  if (values.isDefault) await db.update(schema.modelProviders).set({ isDefault: 0 }).where(ne(schema.modelProviders.id, id));
  for (const [k, v] of Object.entries(input.secrets ?? {})) if (v) await setSecret(`provider:${id}:${k}`, v);
  return id;
}

export async function deleteModelProvider(id: string) {
  for (const k of Object.keys(await getSecrets(`provider:${id}:`))) await deleteSecret(`provider:${id}:${k}`);
  await db.delete(schema.modelProviders).where(eq(schema.modelProviders.id, id));
}

/** Test a model provider by listing its models. */
async function listProviderModels(id: string) {
  const p = await db.query.modelProviders.findFirst({ where: eq(schema.modelProviders.id, id) });
  if (!p) throw new Error('Provider not found');
  const s = await getSecrets(`provider:${p.id}:`);
  const info = providerKind(p.kind);
  let url: string;
  let headers: Record<string, string> = {};
  switch (p.kind) {
    case 'anthropic':
      url = 'https://api.anthropic.com/v1/models';
      headers = { 'x-api-key': s.apiKey ?? '', 'anthropic-version': '2023-06-01' };
      break;
    case 'openai':
      url = 'https://api.openai.com/v1/models';
      headers = { authorization: `Bearer ${s.apiKey}` };
      break;
    case 'google':
      url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(s.apiKey ?? '')}`;
      break;
    case 'ai-gateway':
      url = 'https://ai-gateway.vercel.sh/v1/models';
      headers = { authorization: `Bearer ${s.apiKey}` };
      break;
    case 'custom-anthropic':
      url = `${(p.baseUrl ?? '').replace(/\/$/, '')}/v1/models`;
      headers = { authorization: `Bearer ${s.apiKey ?? ''}`, 'x-api-key': s.apiKey ?? '', 'anthropic-version': '2023-06-01' };
      break;
    case 'bedrock':
      return { ok: true, message: 'Credentials are checked when an agent starts.' };
    default:
      url = `${(p.baseUrl ?? info?.defaultBaseUrl ?? '').replace(/\/$/, '')}/models`;
      headers = s.apiKey ? { authorization: `Bearer ${s.apiKey}`, 'api-key': s.apiKey } : {};
  }
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return { ok: false, message: `${res.status} ${res.statusText}` };
  const body = (await res.json().catch(() => ({}))) as { data?: unknown[]; models?: unknown[] };
  const n = (body.data ?? body.models ?? []).length;
  return { ok: true, message: n ? `Connected · ${n} models` : 'Connected' };
}


/** Connection test; a failure is a result (ok: false), not an exception. */
export async function testModelProvider(id: string): Promise<{ ok: boolean; message: string }> {
  return listProviderModels(id).catch((e: Error) => {
    const code = networkErrorCode(e);
    const unreachable = code || e.message === 'fetch failed' || e.name === 'TimeoutError';
    return { ok: false, message: unreachable ? `Could not reach the endpoint${code ? ` (${code})` : ''}` : e.message };
  });
}

/** Dig the network error code (ECONNREFUSED, ENOTFOUND, …) out of a fetch failure. */
function networkErrorCode(e: unknown): string | undefined {
  const c = (e as { cause?: { code?: string; errors?: Array<{ code?: string }> } })?.cause;
  return c?.code ?? c?.errors?.find((x) => x.code)?.code;
}
