/**
 * Google Gemini adapter for the in-app model gateway (lives inside `lib/agents/gateway/`).
 * Enables AI coaches (`apps/web/lib/ai/coach.ts`) and other gateway callers to work with
 * `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) through the governed gateway without any vendor
 * SDK imports outside `lib/agents/gateway/`.
 */
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import type { Tier } from '@aihub/ai-governance';
import type { ChatModel } from './types';

export const DEFAULT_GEMINI_FAST_MODEL = 'gemini-2.5-flash';
export const DEFAULT_GEMINI_REASON_MODEL = 'gemini-2.5-pro';
export const DEFAULT_GEMINI_VISION_MODEL = 'gemini-2.5-flash';

export function getGeminiApiKey(env: Record<string, string | undefined> = process.env): string | null {
  return env.GEMINI_API_KEY?.trim() || env.GOOGLE_API_KEY?.trim() || null;
}

export function isGeminiConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(getGeminiApiKey(env));
}

export function resolveGeminiModelName(
  tier: Tier,
  env: Record<string, string | undefined> = process.env,
): string {
  if (tier === 'vision') {
    const visionOverride = env.AI_VISION_MODEL_GEMINI?.trim();
    if (visionOverride) return visionOverride;
  }
  const override = env.AI_MODEL_GEMINI?.trim();
  if (override) return override;
  if (tier === 'reason') return DEFAULT_GEMINI_REASON_MODEL;
  if (tier === 'vision') return DEFAULT_GEMINI_VISION_MODEL;
  return DEFAULT_GEMINI_FAST_MODEL;
}

export function buildGeminiChatModel(apiKey: string, model: string): ChatModel {
  return new ChatGoogleGenerativeAI({
    apiKey,
    model,
    temperature: 0.4,
    maxRetries: 1,
  }) as unknown as ChatModel;
}
