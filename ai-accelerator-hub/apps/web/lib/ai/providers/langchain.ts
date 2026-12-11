/**
 * Compatibility facade over the in-app model gateway (`apps/web/lib/agents/gateway/`).
 * All vendor SDK imports now live exclusively inside `lib/agents/gateway/` (P0 T4).
 */
import type { AiProvider, ChatTurn, ProviderReply } from '@/lib/ai/coach';
import type { Principal } from '@aihub/ai-governance';
import {
  configuredDirectDefs,
  discoverGeminiModel,
  getModel,
  invokeGatewayChat,
  invokeGatewayVision,
  pickGeminiModel,
  PROVIDER_DEFS,
} from '@/lib/agents/gateway';

export { PROVIDER_DEFS, pickGeminiModel, discoverGeminiModel };

/** Configured direct providers in chain order. */
export const configuredDefs = () => configuredDirectDefs();

const DEFAULT_LEARNER_PRINCIPAL: Principal = {
  kind: 'user',
  id: 'learner:compat',
  tenantId: 'platform',
  role: 'learner',
  ageBand: 'unknown',
};

const DEFAULT_CONTENT_PRINCIPAL: Principal = {
  kind: 'service',
  id: 'svc:compat',
  tenantId: 'platform',
  role: 'service',
  ageBand: 'unknown',
};

/** One AiProvider facade backed by the in-app model gateway. */
export const langchainProvider: AiProvider = {
  name: 'hub-model-gateway',
  configured: () => {
    const learnerRes = getModel('fast', { principal: DEFAULT_LEARNER_PRINCIPAL, purpose: 'learner_help' });
    if (learnerRes.model) return true;
    return configuredDirectDefs().length > 0;
  },
  async chat(model: string, system: string, turns: ChatTurn[]): Promise<ProviderReply> {
    const isContent = model === 'translation';
    const reply = await invokeGatewayChat(
      'fast',
      isContent
        ? { principal: DEFAULT_CONTENT_PRINCIPAL, purpose: 'content', hasPersonalData: false }
        : { principal: DEFAULT_LEARNER_PRINCIPAL, purpose: 'learner_help', hasPersonalData: false },
      system,
      turns,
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
  async vision(_model: string, system: string, prompt: string, image: { bytes: Buffer; mime: string }): Promise<ProviderReply> {
    const reply = await invokeGatewayVision(
      { principal: DEFAULT_LEARNER_PRINCIPAL, purpose: 'learner_help', hasPersonalData: false },
      system,
      prompt,
      image,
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
