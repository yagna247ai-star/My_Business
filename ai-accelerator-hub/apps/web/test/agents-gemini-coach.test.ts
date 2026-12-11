// Gemini coach adapter through the in-app model gateway (AGENTS_V2 stays off).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { AIMessage, type BaseMessage } from '@langchain/core/messages';
import { RunnableLambda } from '@langchain/core/runnables';
import type { Principal } from '@aihub/ai-governance';
import {
  CircuitBreaker,
  createCoachGatewayProvider,
  DEFAULT_GEMINI_FAST_MODEL,
  DEFAULT_GEMINI_REASON_MODEL,
  estimateCostMicros,
  isAgentsV2Enabled,
  isGeminiConfigured,
  resolveGeminiModelName,
  type ChatModel,
  type GatewayModelSpec,
} from '@/lib/agents/gateway';
import { activeProvider, mapCoachError } from '@/lib/ai/coach';

const adult: Principal = { kind: 'user', id: 'u-gemini', tenantId: 't-hub', role: 'learner', ageBand: 'adult' };

describe('Gemini coach adapter through the gateway', () => {
  const envSnapshot: Record<string, string | undefined> = {};
  const KEYS = [
    'GEMINI_API_KEY',
    'GOOGLE_API_KEY',
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_AUTH_TOKEN',
    'OPENAI_API_KEY',
    'OPENROUTER_API_KEY',
    'XAI_API_KEY',
    'ZHIPU_API_KEY',
    'GLM_API_KEY',
    'CEREBRAS_API_KEY',
    'AI_API_KEY',
    'AI_GATEWAY_URL',
    'AI_GATEWAY_TOKEN',
    'AI_LEARNER_LLM',
    'AGENTS_V2',
    'AI_TIER_FAST',
    'AI_MODEL_GEMINI',
  ];

  beforeEach(() => {
    for (const k of KEYS) {
      envSnapshot[k] = process.env[k];
      delete process.env[k];
    }
  });

  afterEach(() => {
    for (const k of KEYS) {
      if (envSnapshot[k] === undefined) delete process.env[k];
      else process.env[k] = envSnapshot[k];
    }
  });

  it('recognises GEMINI_API_KEY (and GOOGLE_API_KEY) and activates coach provider without Anthropic', () => {
    expect(isAgentsV2Enabled()).toBe(false);
    expect(isGeminiConfigured()).toBe(false);
    expect(activeProvider()).toBeNull();

    process.env.GEMINI_API_KEY = 'test-gemini-key-only';
    expect(isGeminiConfigured()).toBe(true);
    const provider = activeProvider();
    expect(provider).not.toBeNull();
    expect(provider?.name).toBe('gateway:gemini');
    expect(isAgentsV2Enabled()).toBe(false);
  });

  it('resolves Gemini tier models and respects AI_MODEL_GEMINI override', () => {
    expect(resolveGeminiModelName('fast', {})).toBe(DEFAULT_GEMINI_FAST_MODEL);
    expect(resolveGeminiModelName('reason', {})).toBe(DEFAULT_GEMINI_REASON_MODEL);
    expect(resolveGeminiModelName('fast', { AI_MODEL_GEMINI: 'gemini-3-flash' })).toBe('gemini-3-flash');
  });

  it('routes coach chat through the gateway using GEMINI_API_KEY, forwarding system+turns and computing Gemini cost', async () => {
    const receivedSpecs: GatewayModelSpec[] = [];
    const receivedMessages: BaseMessage[][] = [];

    const factory = (spec: GatewayModelSpec) =>
      RunnableLambda.from<BaseMessage[], AIMessage>((msgs) => {
        receivedSpecs.push(spec);
        receivedMessages.push(msgs);
        return new AIMessage({
          content: 'Use HAVING to filter aggregated groups.',
          usage_metadata: { input_tokens: 1200, output_tokens: 300, total_tokens: 1500 },
          response_metadata: { model_name: 'gemini-2.5-flash', finishReason: 'STOP' },
        });
      }) as unknown as ChatModel;

    const coachAdapter = createCoachGatewayProvider({
      env: { GEMINI_API_KEY: 'test-gemini-key' },
      breaker: new CircuitBreaker(),
      modelFactory: factory,
    });

    expect(coachAdapter.configured()).toBe(true);
    expect(coachAdapter.name).toBe('gateway:gemini');

    const reply = await coachAdapter.chat(
      'claude-haiku-5-5', // legacy DB assistant.model must NOT force Anthropic when GEMINI_API_KEY is configured
      'You are an SQL coach.',
      [
        { role: 'user', content: 'Why does WHERE SUM(amount) > 100 fail?' },
        { role: 'assistant', content: 'Think about when WHERE runs.' },
        { role: 'user', content: 'Before GROUP BY?' },
      ],
      adult,
    );

    expect(receivedSpecs).toEqual([{ provider: 'gemini', model: 'gemini-2.5-flash' }]);
    expect(receivedMessages[0]).toHaveLength(4); // 1 system + 3 turns
    expect(reply).toEqual({
      text: 'Use HAVING to filter aggregated groups.',
      tokensIn: 1200,
      tokensOut: 300,
      model: 'gemini-2.5-flash',
      provider: 'gemini',
      refused: false,
    });

    const { costMicros, unknownPrice } = estimateCostMicros(
      reply.provider,
      reply.model,
      reply.tokensIn,
      reply.tokensOut,
    );
    expect(unknownPrice).toBe(false);
    expect(costMicros).toBe(Math.round(1200 * 0.15 + 300 * 0.6));
  });

  it('marks Gemini SAFETY finishReason as refused and maps Gemini API errors cleanly', async () => {
    const factory = () =>
      RunnableLambda.from<BaseMessage[], AIMessage>(
        () =>
          new AIMessage({
            content: '',
            response_metadata: { model_name: 'gemini-2.5-flash', finishReason: 'SAFETY' },
          }),
      ) as unknown as ChatModel;

    const coachAdapter = createCoachGatewayProvider({
      env: { GEMINI_API_KEY: 'test-gemini-key' },
      breaker: new CircuitBreaker(),
      modelFactory: factory,
    });

    const reply = await coachAdapter.chat('gemini-2.5-flash', 'sys', [{ role: 'user', content: 'hi' }], adult);
    expect(reply.refused).toBe(true);

    expect(mapCoachError(new Error('429 RESOURCE_EXHAUSTED: Quota exceeded for Gemini'))).toMatchObject({
      status: 503,
      code: 'AI_BUSY',
    });
    expect(mapCoachError(new Error('API_KEY_INVALID: API key not valid'))).toMatchObject({
      status: 503,
      code: 'AI_NOT_CONFIGURED',
    });
  });

  it('respects AI_LEARNER_LLM=off even when GEMINI_API_KEY is set', () => {
    const coachAdapter = createCoachGatewayProvider({
      env: { GEMINI_API_KEY: 'test-gemini-key', AI_LEARNER_LLM: 'off' },
      breaker: new CircuitBreaker(),
    });
    expect(coachAdapter.configured()).toBe(false);
  });
});
