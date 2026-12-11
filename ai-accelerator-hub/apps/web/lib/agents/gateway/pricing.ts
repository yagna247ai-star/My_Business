/**
 * Per-`provider:model` pricing table (USD per 1M tokens) for internal cost reporting (spec §3.2).
 * Cost is reported in integer micro-dollars (1 USD = 1,000,000 micros; 1M tokens at $X/M = X * 1_000_000 micros,
 * so `tokens * pricePerMillion` equals micro-dollars directly).
 * Unknown models return `costMicros: 0` with `unknownPrice: true` so callers can flag them.
 */

export type ModelPrice = {
  /** USD per 1,000,000 input tokens */
  in: number;
  /** USD per 1,000,000 output tokens */
  out: number;
};

export const PRICE_TABLE: Record<string, ModelPrice> = {
  // Google Gemini
  'gemini:gemini-2.5-flash': { in: 0.15, out: 0.6 },
  'gemini:gemini-2.5-flash-lite': { in: 0.075, out: 0.3 },
  'gemini:gemini-2.5-pro': { in: 1.25, out: 10.0 },
  'gemini:gemini-2.0-flash': { in: 0.1, out: 0.4 },
  'gemini:gemini-3-flash': { in: 0.15, out: 0.6 },
  'gemini:gemini-3.0-flash': { in: 0.15, out: 0.6 },

  // Anthropic Claude
  'anthropic:claude-haiku-5-5': { in: 0.1, out: 0.5 },
  'anthropic:claude-sonnet-5-5': { in: 2.0, out: 10.0 },
  'anthropic:claude-opus-5-5': { in: 4.0, out: 20.0 },
  'anthropic:claude-3-5-haiku-latest': { in: 0.8, out: 4.0 },
  'anthropic:claude-3-5-sonnet-latest': { in: 3.0, out: 15.0 },

  // OpenAI
  'openai:gpt-4o-mini': { in: 0.15, out: 0.6 },
  'openai:gpt-4o': { in: 2.5, out: 10.0 },

  // OpenRouter / xAI / GLM / Cerebras
  'openrouter:meta-llama/llama-3.3-70b-instruct:free': { in: 0, out: 0 },
  'openrouter:meta-llama/llama-3.3-70b-instruct': { in: 0.12, out: 0.3 },
  'xai:grok-3-mini': { in: 0.3, out: 0.5 },
  'glm:glm-4-flash': { in: 0.01, out: 0.01 },
  'cerebras:llama-3.3-70b': { in: 0.6, out: 0.6 },
};

/**
 * Look up a `provider:model` price entry. Also matches bare model names when a single provider
 * owns that model key (e.g. `claude-haiku-5-5` or `gemini-2.5-flash`).
 */
export function lookupPrice(provider: string, model: string): ModelPrice | null {
  const normalizedProvider = provider.trim().toLowerCase();
  const normalizedModel = model.trim();
  const direct = PRICE_TABLE[`${normalizedProvider}:${normalizedModel}`];
  if (direct) return direct;
  // Also allow already-prefixed model strings like "gemini:gemini-2.5-flash"
  if (normalizedModel.includes(':') && PRICE_TABLE[normalizedModel]) {
    return PRICE_TABLE[normalizedModel];
  }
  const suffixMatch = Object.entries(PRICE_TABLE).find(([k]) => k.endsWith(`:${normalizedModel}`));
  return suffixMatch ? suffixMatch[1] : null;
}

export function estimateCostMicros(
  provider: string,
  model: string,
  tokensIn: number,
  tokensOut: number,
): { costMicros: number; unknownPrice: boolean } {
  const price = lookupPrice(provider, model);
  if (!price) return { costMicros: 0, unknownPrice: true };
  const safeIn = Math.max(0, tokensIn || 0);
  const safeOut = Math.max(0, tokensOut || 0);
  return {
    costMicros: Math.round(safeIn * price.in + safeOut * price.out),
    unknownPrice: false,
  };
}
