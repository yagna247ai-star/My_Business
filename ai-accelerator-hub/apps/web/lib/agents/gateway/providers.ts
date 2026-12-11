/**
 * Provider registry & LangChain model builders — the ONLY place in `apps/web` that imports vendor SDKs
 * (docs/AGENT_ORCHESTRATION_SPEC.md §3.2, P0 T3/T4).
 *
 * Route order:
 *   1. `hub-gateway` (when AI_GATEWAY_URL + AI_GATEWAY_TOKEN are set)
 *   2. Direct providers configured via env keys (Gemini, Anthropic, OpenAI, xAI, GLM, OpenRouter, Cerebras, Custom)
 */
import { ChatAnthropic } from '@langchain/anthropic';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { ChatOpenAI } from '@langchain/openai';
import type { Tier } from '@aihub/ai-governance';
import type { ChatModel, GatewayModelSpec } from './types';

export type ProviderDef = {
  id: string;
  label: string;
  envKeys: string[];
  defaultModel: string;
  visionCapable?: boolean;
  build: (apiKey: string, model: string) => ChatModel;
};

const openAICompatible = (baseURL: string) => (apiKey: string, model: string) =>
  new ChatOpenAI({
    apiKey,
    model,
    configuration: { baseURL },
    temperature: 0.4,
    maxRetries: 1,
    timeout: 60_000,
  }) as unknown as ChatModel;

export const HUB_GATEWAY_PROVIDER_ID = 'hub-gateway';

export const PROVIDER_DEFS: ProviderDef[] = [
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    envKeys: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'],
    defaultModel: 'claude-haiku-5-5',
    visionCapable: true,
    build: (apiKey, model) =>
      new ChatAnthropic({
        apiKey,
        model,
        temperature: 0.4,
        maxRetries: 1,
        clientOptions: { timeout: 60_000 },
      }) as unknown as ChatModel,
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    envKeys: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    defaultModel: 'gemini-2.5-flash',
    visionCapable: true,
    build: (apiKey, model) =>
      new ChatGoogleGenerativeAI({
        apiKey,
        model,
        temperature: 0.4,
        maxRetries: 1,
      }) as unknown as ChatModel,
  },
  {
    id: 'openai',
    label: 'OpenAI',
    envKeys: ['OPENAI_API_KEY'],
    defaultModel: 'gpt-4o-mini',
    visionCapable: true,
    build: (apiKey, model) => openAICompatible('https://api.openai.com/v1')(apiKey, model),
  },
  {
    id: 'xai',
    label: 'xAI Grok',
    envKeys: ['XAI_API_KEY'],
    defaultModel: 'grok-3-mini',
    build: (apiKey, model) => openAICompatible('https://api.x.ai/v1')(apiKey, model),
  },
  {
    id: 'glm',
    label: 'GLM (Zhipu BigModel)',
    envKeys: ['ZHIPU_API_KEY', 'GLM_API_KEY'],
    defaultModel: 'glm-4-flash',
    build: (apiKey, model) => openAICompatible('https://open.bigmodel.cn/api/paas/v4')(apiKey, model),
  },
  {
    id: 'openrouter',
    label: 'OpenRouter (incl. free models)',
    envKeys: ['OPENROUTER_API_KEY'],
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
    build: (apiKey, model) => openAICompatible('https://openrouter.ai/api/v1')(apiKey, model),
  },
  {
    id: 'cerebras',
    label: 'Cerebras',
    envKeys: ['CEREBRAS_API_KEY'],
    defaultModel: 'llama-3.3-70b',
    build: (apiKey, model) => openAICompatible('https://api.cerebras.ai/v1')(apiKey, model),
  },
  {
    id: 'custom',
    label: 'Custom OpenAI-compatible endpoint',
    envKeys: ['AI_API_KEY'],
    defaultModel: process.env.AI_MODEL_CUSTOM || 'default',
    build: (apiKey, model) => openAICompatible(process.env.AI_BASE_URL || 'http://localhost:11434/v1')(apiKey, model),
  },
];

export const VISION_IDS = new Set(['anthropic', 'gemini', 'openai']);

export function keyForProvider(
  providerId: string,
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (providerId === HUB_GATEWAY_PROVIDER_ID) {
    const url = env.AI_GATEWAY_URL?.trim();
    const token = env.AI_GATEWAY_TOKEN?.trim();
    return url && token ? token : null;
  }
  const def = PROVIDER_DEFS.find((d) => d.id === providerId);
  if (!def) return null;
  for (const k of def.envKeys) {
    const v = env[k]?.trim();
    if (v) return v;
  }
  return null;
}

export function buildProviderModel(
  spec: GatewayModelSpec,
  env: Record<string, string | undefined> = process.env,
): ChatModel | null {
  if (spec.provider === HUB_GATEWAY_PROVIDER_ID) {
    const baseURL = env.AI_GATEWAY_URL?.trim();
    const token = env.AI_GATEWAY_TOKEN?.trim();
    if (!baseURL || !token) return null;
    const normalized = baseURL.replace(/\/+$/, '');
    const v1Url = normalized.endsWith('/v1') ? normalized : `${normalized}/v1`;
    return openAICompatible(v1Url)(token, spec.model);
  }
  const def = PROVIDER_DEFS.find((d) => d.id === spec.provider);
  if (!def) return null;
  const apiKey = keyForProvider(def.id, env);
  if (!apiKey) return null;
  return def.build(apiKey, spec.model);
}

/** Parse comma-separated `provider:model` specs from e.g. `AI_TIER_FAST`. */
export function parseTierSpecs(raw: string | undefined): GatewayModelSpec[] {
  if (!raw?.trim()) return [];
  const out: GatewayModelSpec[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(':');
    if (colon <= 0 || colon === trimmed.length - 1) continue;
    const provider = trimmed.slice(0, colon).trim().toLowerCase();
    const model = trimmed.slice(colon + 1).trim();
    if (provider && model) out.push({ provider, model });
  }
  return out;
}

/** Configured direct providers in chain order (`AI_PROVIDER_CHAIN` or registry order). */
export function configuredDirectDefs(
  env: Record<string, string | undefined> = process.env,
): { def: ProviderDef; apiKey: string }[] {
  const order = (env.AI_PROVIDER_CHAIN || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const byId = new Map(PROVIDER_DEFS.map((d) => [d.id, d]));
  const ids = order.length ? order : PROVIDER_DEFS.map((d) => d.id);
  const out: { def: ProviderDef; apiKey: string }[] = [];
  for (const id of ids) {
    const def = byId.get(id);
    if (!def) continue;
    const apiKey = keyForProvider(def.id, env);
    if (apiKey) out.push({ def, apiKey });
  }
  return out;
}

export function defaultModelForTier(
  def: ProviderDef,
  tier: Tier,
  env: Record<string, string | undefined> = process.env,
): string {
  if (tier === 'vision') {
    const v = env[`AI_VISION_MODEL_${def.id.toUpperCase()}`]?.trim();
    if (v) return v;
  }
  const override = env[`AI_MODEL_${def.id.toUpperCase()}`]?.trim();
  if (override) return override;
  if (tier === 'reason') {
    if (def.id === 'anthropic') return 'claude-sonnet-5-5';
    if (def.id === 'gemini') return 'gemini-2.5-pro';
    if (def.id === 'openai') return 'gpt-4o';
  }
  return def.defaultModel;
}

/**
 * Gemini model names are retired over time, so callers that want dynamic discovery can pick the newest
 * stable Flash model supporting generateContent.
 */
let geminiCache: { at: number; model: string } | null = null;
export function pickGeminiModel(models: { name: string; supportedGenerationMethods?: string[] }[]): string | null {
  const ok = models
    .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .filter((n) => /^gemini-\d+(\.\d+)?-flash$/.test(n));
  const ver = (n: string) => Number(/^gemini-(\d+(?:\.\d+)?)/.exec(n)![1]);
  return ok.sort((a, b) => ver(b) - ver(a))[0] ?? null;
}

export async function discoverGeminiModel(apiKey: string, fallback: string): Promise<string> {
  if (geminiCache && Date.now() - geminiCache.at < 3600_000) return geminiCache.model;
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
      headers: { 'x-goog-api-key': apiKey },
      signal: AbortSignal.timeout(10_000),
    });
    const j = (await r.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
    const m = pickGeminiModel(j.models ?? []) ?? fallback;
    geminiCache = { at: Date.now(), model: m };
    return m;
  } catch {
    return fallback;
  }
}

export function _resetGeminiDiscoveryCache(): void {
  geminiCache = null;
}
