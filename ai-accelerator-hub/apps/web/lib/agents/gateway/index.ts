/**
 * In-app Model Gateway (docs/AGENT_ORCHESTRATION_SPEC.md §3.2 & §3.12, P0 task T3).
 *
 * One governed entry point for every model call:
 *   1. Evaluates policy via `@aihub/ai-governance` (`decide`). When learner LLM is off or policy denies,
 *      returns `{ model: null }` so NO model call can occur.
 *   2. Resolves routes for the effective tier: `hub-gateway` first (when configured), then direct
 *      providers from `AI_TIER_<TIER>` (or configured `PROVIDER_DEFS` fallback).
 *   3. Enforces provider allowlist (Restricted mode), free-pool prohibition for learner/minor data,
 *      and per-provider circuit breaking (3 failures in 60s → open 2 min).
 *   4. Captures usage and per-`provider:model` cost through LangChain callbacks.
 */
import { AIMessage, HumanMessage, SystemMessage, type BaseMessage } from '@langchain/core/messages';
import { RunnableLambda } from '@langchain/core/runnables';
import { decide, type Principal, type TenantPolicy, type Tier } from '@aihub/ai-governance';
import { CircuitBreaker, defaultBreaker } from './breaker';
import { GatewayUsageCallback } from './callbacks';
import { estimateCostMicros } from './pricing';
import {
  buildProviderModel,
  configuredDirectDefs,
  defaultModelForTier,
  HUB_GATEWAY_PROVIDER_ID,
  keyForProvider,
  parseTierSpecs,
  VISION_IDS,
} from './providers';
import type {
  ChatModel,
  GatewayChatTurn,
  GatewayModelSpec,
  GatewayReply,
  GatewayRequestContext,
  GatewayResult,
  GatewayUsage,
} from './types';

export * from './types';
export * from './pricing';
export * from './breaker';
export * from './errors';
export * from './callbacks';
export * from './providers';
export * from './gemini';

/** Feature flag for P1/T14 V2 agent orchestration. Stays OFF by default until explicitly enabled. */
export function isAgentsV2Enabled(env: Record<string, string | undefined> = process.env): boolean {
  const raw = env.AGENTS_V2?.trim().toLowerCase();
  return raw === 'on' || raw === 'true' || raw === '1';
}

export function isLearnerLlmEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const raw = env.AI_LEARNER_LLM?.trim().toLowerCase();
  if (raw === 'off' || raw === 'false' || raw === '0') return false;
  if (raw === 'on' || raw === 'true' || raw === '1') return true;
  return true;
}

export type GetModelOptions = {
  env?: Record<string, string | undefined>;
  breaker?: CircuitBreaker;
  /** Injectable model factory for pure unit tests (e.g. two fake chat models). */
  modelFactory?: (spec: GatewayModelSpec) => ChatModel | null;
};

function isFreePoolModel(spec: GatewayModelSpec): boolean {
  return spec.model.toLowerCase().endsWith(':free') || spec.model.toLowerCase().includes(':free');
}

function resolveTenantPolicy(
  ctx: GatewayRequestContext,
  env: Record<string, string | undefined>,
): TenantPolicy {
  const envLearnerLlm = isLearnerLlmEnabled(env);
  const requestedLearnerLlm = ctx.tenant?.learnerLlm ?? envLearnerLlm;
  return {
    mode: ctx.tenant?.mode ?? 'managed',
    // If the global kill-switch AI_LEARNER_LLM=off is set, learner LLM stays off regardless.
    learnerLlm: envLearnerLlm && requestedLearnerLlm,
    allowedProviders: ctx.tenant?.allowedProviders,
    code: ctx.tenant?.code,
    fallbackToPlatform: ctx.tenant?.fallbackToPlatform,
    budget: ctx.tenant?.budget,
  };
}

function candidateRoutesForTier(
  tier: Tier,
  profile: string | null,
  ctx: GatewayRequestContext,
  env: Record<string, string | undefined>,
  hasCustomFactory: boolean,
): GatewayModelSpec[] {
  const routes: GatewayModelSpec[] = [];

  // 1. hub-gateway is always the first route when configured.
  if (keyForProvider(HUB_GATEWAY_PROVIDER_ID, env)) {
    routes.push({
      provider: HUB_GATEWAY_PROVIDER_ID,
      model: profile || `auto:${tier}`,
    });
  }

  // 2. Explicit tier override (tenant override or AI_TIER_<TIER> env var).
  const tierEnvKey = `AI_TIER_${tier.toUpperCase()}`;
  const rawOverride = ctx.tierOverrides?.[tier] ?? env[tierEnvKey];
  const configuredSpecs = parseTierSpecs(rawOverride);

  if (configuredSpecs.length > 0) {
    for (const spec of configuredSpecs) {
      if (hasCustomFactory || keyForProvider(spec.provider, env)) {
        routes.push(spec);
      }
    }
    return routes;
  }

  // 3. Fallback to configured direct providers in chain order.
  const direct = configuredDirectDefs(env).filter(({ def }) => {
    if (tier !== 'vision') return true;
    return VISION_IDS.has(def.id) || !!env[`AI_VISION_MODEL_${def.id.toUpperCase()}`]?.trim();
  });
  for (const { def } of direct) {
    routes.push({
      provider: def.id,
      model: defaultModelForTier(def, tier, env),
    });
  }

  return routes;
}

function wrapWithBreakerAndUsage(
  candidates: Array<{ spec: GatewayModelSpec; runnable: ChatModel }>,
  breaker: CircuitBreaker,
  onUsage?: (usage: GatewayUsage) => void,
): ChatModel {
  return RunnableLambda.from<BaseMessage[], AIMessage>(async (messages, config) => {
    let lastError: unknown = new Error('No healthy AI provider available');
    let triedAny = false;

    for (const { spec, runnable } of candidates) {
      if (breaker.isOpen(spec.provider)) continue;
      triedAny = true;

      const cb = new GatewayUsageCallback({
        provider: spec.provider,
        model: spec.model,
        onUsage,
      });

      const started = Date.now();
      try {
        const existingCallbacks = Array.isArray(config?.callbacks) ? config.callbacks : [];
        const res = await runnable.invoke(messages, {
          ...config,
          callbacks: [...existingCallbacks, cb],
        });
        breaker.recordSuccess(spec.provider);

        // If the underlying runnable (e.g. a lightweight fake in tests) didn't fire LangChain callbacks,
        // still extract usage_metadata and notify onUsage so cost accounting is never lost.
        if (!cb.lastUsage && onUsage) {
          const usageMeta = res.usage_metadata;
          const tokensIn = usageMeta?.input_tokens ?? 0;
          const tokensOut = usageMeta?.output_tokens ?? 0;
          const actualModel = String(
            res.response_metadata?.model_name ?? res.response_metadata?.model ?? spec.model,
          );
          const { costMicros, unknownPrice } = estimateCostMicros(
            spec.provider,
            actualModel,
            tokensIn,
            tokensOut,
          );
          onUsage({
            provider: spec.provider,
            model: actualModel,
            tokensIn,
            tokensOut,
            costMicros,
            unknownPrice,
            latencyMs: Math.max(0, Date.now() - started),
          });
        }

        // Stamp resolved provider/model into response_metadata if missing.
        if (!res.response_metadata?.provider) {
          res.response_metadata = {
            ...res.response_metadata,
            provider: spec.provider,
            model_name: String(res.response_metadata?.model_name ?? res.response_metadata?.model ?? spec.model),
          };
        }
        return res;
      } catch (err) {
        breaker.recordFailure(spec.provider);
        lastError = err;
      }
    }

    if (!triedAny) {
      throw new Error('All configured AI providers have open circuit breakers');
    }
    throw lastError;
  }) as unknown as ChatModel;
}

/**
 * Resolve a governed chat model for the given tier and principal/request context.
 * Returns `model: null` whenever policy disallows LLM usage (e.g. `AI_LEARNER_LLM=off`),
 * no provider is configured, or all candidate providers are tripped in the circuit breaker.
 */
export function getModel(
  tier: Tier,
  ctx: GatewayRequestContext,
  opts: GetModelOptions = {},
): GatewayResult {
  const env = opts.env ?? process.env;
  const breaker = opts.breaker ?? defaultBreaker;
  const tenant = resolveTenantPolicy(ctx, env);

  const decision = decide({
    principal: ctx.principal,
    purpose: ctx.purpose,
    tier,
    tenant,
    hasPersonalData: ctx.hasPersonalData ?? false,
  });

  if (!decision.allow || decision.mode !== 'llm' || !decision.tier) {
    return { model: null, decision, routes: [], tier: decision.tier };
  }

  const effectiveTier = decision.tier;
  const rawRoutes = candidateRoutesForTier(
    effectiveTier,
    decision.profile,
    ctx,
    env,
    Boolean(opts.modelFactory),
  );

  // Filter by policy (Restricted providers allowlist, free-pool ban) and circuit breaker state.
  const filteredRoutes = rawRoutes.filter((spec) => {
    if (breaker.isOpen(spec.provider)) return false;
    if (!decision.allowFreePool && isFreePoolModel(spec)) return false;
    if (decision.providers && spec.provider !== HUB_GATEWAY_PROVIDER_ID) {
      return decision.providers.includes(spec.provider);
    }
    return true;
  });

  const built: Array<{ spec: GatewayModelSpec; runnable: ChatModel }> = [];
  for (const spec of filteredRoutes) {
    const runnable = opts.modelFactory
      ? opts.modelFactory(spec)
      : buildProviderModel(spec, env);
    if (runnable) built.push({ spec, runnable });
  }

  if (built.length === 0) {
    return { model: null, decision, routes: [], tier: effectiveTier };
  }

  return {
    model: wrapWithBreakerAndUsage(built, breaker, ctx.onUsage),
    decision,
    routes: built.map((b) => b.spec),
    tier: effectiveTier,
  };
}

export function messageTextOf(m: AIMessage): string {
  return typeof m.content === 'string'
    ? m.content
    : m.content
        .map((part) => (typeof part === 'object' && part && 'text' in part ? String(part.text) : ''))
        .join('');
}

/** High-level governed chat helper using `getModel`. */
export async function invokeGatewayChat(
  tier: Tier,
  ctx: GatewayRequestContext,
  system: string,
  turns: GatewayChatTurn[],
  opts: GetModelOptions = {},
): Promise<GatewayReply> {
  const usageBox: { current: GatewayUsage | null } = { current: null };
  const res = getModel(
    tier,
    {
      ...ctx,
      onUsage: (u) => {
        usageBox.current = u;
        ctx.onUsage?.(u);
      },
    },
    opts,
  );

  if (!res.model) {
    throw new Error(`No AI model available (mode=${res.decision.mode}, reasons=${res.decision.reasons.join(',')})`);
  }

  const messages: BaseMessage[] = [
    ...(system ? [new SystemMessage(system)] : []),
    ...turns.map((t) => (t.role === 'assistant' ? new AIMessage(t.content) : new HumanMessage(t.content))),
  ];

  const aiMsg = await res.model.invoke(messages);
  const provider = String(aiMsg.response_metadata?.provider ?? res.routes[0]?.provider ?? 'unknown');
  const model = String(
    aiMsg.response_metadata?.model_name ??
      aiMsg.response_metadata?.model ??
      res.routes[0]?.model ??
      'unknown',
  );
  const tokensIn = usageBox.current?.tokensIn ?? aiMsg.usage_metadata?.input_tokens ?? 0;
  const tokensOut = usageBox.current?.tokensOut ?? aiMsg.usage_metadata?.output_tokens ?? 0;
  const { costMicros, unknownPrice } = estimateCostMicros(provider, model, tokensIn, tokensOut);

  const finishReason = String(
    aiMsg.response_metadata?.finishReason ??
      aiMsg.response_metadata?.finish_reason ??
      aiMsg.response_metadata?.stop_reason ??
      '',
  ).toLowerCase();
  const refused = finishReason === 'refusal' || finishReason === 'safety' || finishReason === 'recitation';

  return {
    text: messageTextOf(aiMsg).trim(),
    tokensIn,
    tokensOut,
    costMicros,
    unknownPrice,
    provider,
    model,
    refused,
    decision: res.decision,
  };
}

/** High-level governed vision helper using `getModel('vision', ...)`. */
export async function invokeGatewayVision(
  ctx: GatewayRequestContext,
  system: string,
  prompt: string,
  image: { bytes: Buffer; mime: string },
  opts: GetModelOptions = {},
): Promise<GatewayReply> {
  const usageBox: { current: GatewayUsage | null } = { current: null };
  const res = getModel(
    'vision',
    {
      ...ctx,
      onUsage: (u) => {
        usageBox.current = u;
        ctx.onUsage?.(u);
      },
    },
    opts,
  );

  if (!res.model) {
    throw new Error(`No vision AI model available (mode=${res.decision.mode})`);
  }

  const aiMsg = await res.model.invoke([
    new SystemMessage(system),
    new HumanMessage({
      content: [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.bytes.toString('base64')}` } },
      ],
    }),
  ]);
  const provider = String(aiMsg.response_metadata?.provider ?? res.routes[0]?.provider ?? 'unknown');
  const model = String(
    aiMsg.response_metadata?.model_name ??
      aiMsg.response_metadata?.model ??
      res.routes[0]?.model ??
      'unknown',
  );
  const tokensIn = usageBox.current?.tokensIn ?? aiMsg.usage_metadata?.input_tokens ?? 0;
  const tokensOut = usageBox.current?.tokensOut ?? aiMsg.usage_metadata?.output_tokens ?? 0;
  const { costMicros, unknownPrice } = estimateCostMicros(provider, model, tokensIn, tokensOut);

  return {
    text: messageTextOf(aiMsg).trim(),
    tokensIn,
    tokensOut,
    costMicros,
    unknownPrice,
    provider,
    model,
    refused: false,
    decision: res.decision,
  };
}

export type CoachGatewayProvider = {
  name: string;
  configured: () => boolean;
  chat: (
    model: string,
    system: string,
    turns: GatewayChatTurn[],
    principal?: Principal,
  ) => Promise<{
    text: string;
    tokensIn: number;
    tokensOut: number;
    model: string;
    provider: string;
    refused: boolean;
  }>;
  vision: (
    model: string,
    system: string,
    prompt: string,
    image: { bytes: Buffer; mime: string },
    principal?: Principal,
  ) => Promise<{
    text: string;
    tokensIn: number;
    tokensOut: number;
    model: string;
    provider: string;
    refused: boolean;
  }>;
};

const DEFAULT_COACH_PRINCIPAL: Principal = {
  kind: 'user',
  id: 'learner:coach',
  tenantId: 'platform',
  role: 'learner',
  ageBand: 'unknown',
};

/**
 * Coach-facing gateway adapter (works with `GEMINI_API_KEY` or any configured gateway provider).
 * Routes through `getModel` / `invokeGatewayChat` so T1 policy, circuit breaker, tier config,
 * and pricing apply while keeping `AGENTS_V2` off by default.
 */
export function createCoachGatewayProvider(opts: GetModelOptions = {}): CoachGatewayProvider {
  const resolveConfigured = (principal: Principal = DEFAULT_COACH_PRINCIPAL) =>
    getModel('fast', { principal, purpose: 'learner_help', hasPersonalData: false }, opts);

  return {
    get name() {
      const first = resolveConfigured().routes[0]?.provider;
      return first ? `gateway:${first}` : 'hub-model-gateway';
    },
    configured: () => Boolean(resolveConfigured().model),
    async chat(_model, system, turns, principal = DEFAULT_COACH_PRINCIPAL) {
      const reply = await invokeGatewayChat(
        'fast',
        { principal, purpose: 'learner_help', hasPersonalData: false },
        system,
        turns,
        opts,
      );
      return {
        text: reply.text,
        tokensIn: reply.tokensIn,
        tokensOut: reply.tokensOut,
        model: reply.model,
        provider: reply.provider,
        refused: reply.refused,
      };
    },
    async vision(_model, system, prompt, image, principal = DEFAULT_COACH_PRINCIPAL) {
      const reply = await invokeGatewayVision(
        { principal, purpose: 'learner_help', hasPersonalData: false },
        system,
        prompt,
        image,
        opts,
      );
      return {
        text: reply.text,
        tokensIn: reply.tokensIn,
        tokensOut: reply.tokensOut,
        model: reply.model,
        provider: reply.provider,
        refused: reply.refused,
      };
    },
  };
}
