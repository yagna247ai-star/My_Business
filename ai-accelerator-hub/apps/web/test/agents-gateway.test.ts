// docs/AGENT_ORCHESTRATION_SPEC.md §3.2 & §3.12 · docs/AGENT_P0_BUILD_PLAN.md T3
import { describe, it, expect, vi } from 'vitest';
import { AIMessage, HumanMessage, type BaseMessage } from '@langchain/core/messages';
import { RunnableLambda } from '@langchain/core/runnables';
import type { Principal } from '@aihub/ai-governance';
import {
  CircuitBreaker,
  classifyGatewayError,
  estimateCostMicros,
  getModel,
  invokeGatewayChat,
  isAgentsV2Enabled,
  type ChatModel,
  type GatewayModelSpec,
  type GatewayUsage,
} from '@/lib/agents/gateway';

const adult: Principal = { kind: 'user', id: 'u1', tenantId: 't1', role: 'learner', ageBand: 'adult' };
const svc: Principal = { kind: 'service', id: 'svc:i18n', tenantId: 't1', role: 'service', ageBand: 'unknown' };

function fakeChatModel(
  spec: GatewayModelSpec,
  impl: (msgs: BaseMessage[]) => Promise<AIMessage> | AIMessage,
): ChatModel {
  return RunnableLambda.from<BaseMessage[], AIMessage>(async (msgs) => {
    const out = await impl(msgs);
    return out;
  }) as unknown as ChatModel;
}

describe('In-app model gateway (T3)', () => {
  it('AGENTS_V2 flag defaults to off', () => {
    expect(isAgentsV2Enabled({})).toBe(false);
    expect(isAgentsV2Enabled({ AGENTS_V2: 'off' })).toBe(false);
    expect(isAgentsV2Enabled({ AGENTS_V2: 'on' })).toBe(true);
  });

  it('swapping AI_TIER_FAST changes the model with no code change', async () => {
    const calls: GatewayModelSpec[] = [];
    const factory = (spec: GatewayModelSpec) =>
      fakeChatModel(spec, () => {
        calls.push(spec);
        return new AIMessage({
          content: `reply from ${spec.provider}:${spec.model}`,
          usage_metadata: { input_tokens: 100, output_tokens: 50, total_tokens: 150 },
        });
      });

    const first = await invokeGatewayChat(
      'fast',
      { principal: adult, purpose: 'learner_help' },
      'sys',
      [{ role: 'user', content: 'hi' }],
      { env: { AI_TIER_FAST: 'gemini:gemini-2.5-flash' }, breaker: new CircuitBreaker(), modelFactory: factory },
    );
    expect(first.provider).toBe('gemini');
    expect(first.model).toBe('gemini-2.5-flash');
    expect(first.text).toBe('reply from gemini:gemini-2.5-flash');

    const second = await invokeGatewayChat(
      'fast',
      { principal: adult, purpose: 'learner_help' },
      'sys',
      [{ role: 'user', content: 'hi' }],
      { env: { AI_TIER_FAST: 'openai:gpt-4o-mini' }, breaker: new CircuitBreaker(), modelFactory: factory },
    );
    expect(second.provider).toBe('openai');
    expect(second.model).toBe('gpt-4o-mini');
    expect(calls.map((c) => `${c.provider}:${c.model}`)).toEqual([
      'gemini:gemini-2.5-flash',
      'openai:gpt-4o-mini',
    ]);
  });

  it('routes hub-gateway first when configured and falls back to direct provider on failure', async () => {
    const seen: string[] = [];
    const factory = (spec: GatewayModelSpec) =>
      fakeChatModel(spec, () => {
        seen.push(spec.provider);
        if (spec.provider === 'hub-gateway') throw new Error('ECONNREFUSED');
        return new AIMessage({
          content: 'direct gemini answer',
          usage_metadata: { input_tokens: 20, output_tokens: 10, total_tokens: 30 },
        });
      });

    const reply = await invokeGatewayChat(
      'fast',
      { principal: adult, purpose: 'learner_help' },
      'sys',
      [{ role: 'user', content: 'explain joins' }],
      {
        env: {
          AI_GATEWAY_URL: 'https://ai-gw.example.test',
          AI_GATEWAY_TOKEN: 'gw-token-test',
          AI_TIER_FAST: 'gemini:gemini-2.5-flash',
        },
        breaker: new CircuitBreaker(),
        modelFactory: factory,
      },
    );

    expect(seen).toEqual(['hub-gateway', 'gemini']);
    expect(reply.provider).toBe('gemini');
    expect(reply.text).toBe('direct gemini answer');
  });

  it('falls back between two fake chat models and opens circuit breaker after 3 failures in 60s for 2 minutes', async () => {
    let nowMs = 1_000_000;
    const breaker = new CircuitBreaker({ now: () => nowMs });
    let primaryAttempts = 0;
    let secondaryAttempts = 0;

    const factory = (spec: GatewayModelSpec) =>
      fakeChatModel(spec, () => {
        if (spec.provider === 'gemini') {
          primaryAttempts++;
          throw new Error('503 upstream down');
        }
        secondaryAttempts++;
        return new AIMessage({
          content: 'secondary reply',
          usage_metadata: { input_tokens: 10, output_tokens: 10, total_tokens: 20 },
        });
      });

    const env = { AI_TIER_FAST: 'gemini:gemini-2.5-flash,openai:gpt-4o-mini' };

    // First 3 calls try primary (gemini), fail, and fall back to secondary (openai).
    for (let i = 0; i < 3; i++) {
      nowMs += 5_000;
      const r = await invokeGatewayChat(
        'fast',
        { principal: adult, purpose: 'learner_help' },
        'sys',
        [{ role: 'user', content: `q${i}` }],
        { env, breaker, modelFactory: factory },
      );
      expect(r.provider).toBe('openai');
      expect(r.text).toBe('secondary reply');
    }
    expect(primaryAttempts).toBe(3);
    expect(secondaryAttempts).toBe(3);
    expect(breaker.isOpen('gemini')).toBe(true);

    // 4th call within 2 minutes skips primary completely (breaker is open).
    nowMs += 60_000;
    const fourth = await invokeGatewayChat(
      'fast',
      { principal: adult, purpose: 'learner_help' },
      'sys',
      [{ role: 'user', content: 'q4' }],
      { env, breaker, modelFactory: factory },
    );
    expect(fourth.provider).toBe('openai');
    expect(primaryAttempts).toBe(3); // primary was skipped
    expect(secondaryAttempts).toBe(4);

    // After 2 minutes (120_000 ms) from the 3rd failure, breaker closes and primary is tried again.
    nowMs += 61_000;
    expect(breaker.isOpen('gemini')).toBe(false);
    const resAfterCooldown = getModel(
      'fast',
      { principal: adult, purpose: 'learner_help' },
      { env, breaker, modelFactory: factory },
    );
    expect(resAfterCooldown.routes.map((r) => r.provider)).toEqual(['gemini', 'openai']);
  });

  it('computes per-provider:model cost and flags unknown models with cost 0', async () => {
    expect(estimateCostMicros('gemini', 'gemini-2.5-flash', 1_000, 500)).toEqual({
      costMicros: Math.round(1_000 * 0.15 + 500 * 0.6),
      unknownPrice: false,
    });
    expect(estimateCostMicros('custom', 'mystery-model-99', 1_000, 500)).toEqual({
      costMicros: 0,
      unknownPrice: true,
    });

    const usages: GatewayUsage[] = [];
    const factory = (spec: GatewayModelSpec) =>
      fakeChatModel(
        spec,
        () =>
          new AIMessage({
            content: 'ok',
            usage_metadata: { input_tokens: 2000, output_tokens: 1000, total_tokens: 3000 },
          }),
      );

    const out = await invokeGatewayChat(
      'fast',
      { principal: adult, purpose: 'learner_help', onUsage: (u) => usages.push(u) },
      'sys',
      [{ role: 'user', content: 'hello' }],
      { env: { AI_TIER_FAST: 'gemini:gemini-2.5-flash' }, breaker: new CircuitBreaker(), modelFactory: factory },
    );
    expect(out.costMicros).toBe(Math.round(2000 * 0.15 + 1000 * 0.6));
    expect(out.unknownPrice).toBe(false);
    expect(usages).toHaveLength(1);
    expect(usages[0].tokensIn).toBe(2000);
    expect(usages[0].tokensOut).toBe(1000);
  });

  it('with AI_LEARNER_LLM=off, returns null model and invokes zero LLM calls for learners while allowing content jobs', async () => {
    const spy = vi.fn();
    const factory = (spec: GatewayModelSpec) =>
      fakeChatModel(spec, () => {
        spy();
        return new AIMessage('should not run for learner');
      });

    const env = { AI_LEARNER_LLM: 'off', AI_TIER_FAST: 'gemini:gemini-2.5-flash' };
    const learnerRes = getModel('fast', { principal: adult, purpose: 'learner_help' }, { env, breaker: new CircuitBreaker(), modelFactory: factory });
    expect(learnerRes.model).toBeNull();
    expect(learnerRes.decision.mode).toBe('deterministic_only');
    expect(learnerRes.decision.reasons).toContain('R4:learner_llm_off');
    expect(spy).not.toHaveBeenCalled();

    // Service content job still gets a model even when AI_LEARNER_LLM=off.
    const contentRes = getModel('fast', { principal: svc, purpose: 'content' }, { env, breaker: new CircuitBreaker(), modelFactory: factory });
    expect(contentRes.model).not.toBeNull();
    await contentRes.model!.invoke([new HumanMessage('translate')]);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('blocks :free pool models for learner data and honours Restricted mode allowedProviders and budget downgrade', () => {
    const factory = (spec: GatewayModelSpec) => fakeChatModel(spec, () => new AIMessage('ok'));

    // Free pool blocked for learner_help
    const learnerFree = getModel(
      'fast',
      { principal: adult, purpose: 'learner_help' },
      {
        env: { AI_TIER_FAST: 'openrouter:meta-llama/llama-3.3-70b-instruct:free,gemini:gemini-2.5-flash' },
        breaker: new CircuitBreaker(),
        modelFactory: factory,
      },
    );
    expect(learnerFree.routes.map((r) => r.provider)).toEqual(['gemini']);

    // Free pool allowed for service content without personal data
    const contentFree = getModel(
      'fast',
      { principal: svc, purpose: 'content', hasPersonalData: false },
      {
        env: { AI_TIER_FAST: 'openrouter:meta-llama/llama-3.3-70b-instruct:free,gemini:gemini-2.5-flash' },
        breaker: new CircuitBreaker(),
        modelFactory: factory,
      },
    );
    expect(contentFree.routes.map((r) => r.provider)).toEqual(['openrouter', 'gemini']);

    // Restricted mode filters to allowedProviders only
    const restricted = getModel(
      'fast',
      {
        principal: adult,
        purpose: 'learner_help',
        tenant: { mode: 'restricted', learnerLlm: true, code: 'INST1', allowedProviders: ['gemini'] },
      },
      {
        env: { AI_TIER_FAST: 'anthropic:claude-haiku-5-5,gemini:gemini-2.5-flash' },
        breaker: new CircuitBreaker(),
        modelFactory: factory,
      },
    );
    expect(restricted.routes.map((r) => r.provider)).toEqual(['gemini']);

    // Budget >= 100% downgrades reason tier to fast tier
    const downgraded = getModel(
      'reason',
      {
        principal: adult,
        purpose: 'learner_help',
        tenant: { mode: 'managed', learnerLlm: true, budget: { spentUsd: 100, budgetUsd: 100 } },
      },
      {
        env: { AI_TIER_REASON: 'gemini:gemini-2.5-pro', AI_TIER_FAST: 'gemini:gemini-2.5-flash' },
        breaker: new CircuitBreaker(),
        modelFactory: factory,
      },
    );
    expect(downgraded.tier).toBe('fast');
    expect(downgraded.routes[0]?.model).toBe('gemini-2.5-flash');
  });

  it('classifies HTTP, LangChain, and Gemini errors without vendor SDK imports', () => {
    expect(classifyGatewayError({ status: 429, message: 'Too many requests' })).toBe('rate_limit');
    expect(classifyGatewayError(new Error('RESOURCE_EXHAUSTED: quota exceeded'))).toBe('rate_limit');
    expect(classifyGatewayError({ status: 401, message: 'Unauthorized' })).toBe('auth');
    expect(classifyGatewayError(new Error('API_KEY_INVALID'))).toBe('auth');
    expect(classifyGatewayError(new Error('network timeout'))).toBe('unavailable');
  });
});
