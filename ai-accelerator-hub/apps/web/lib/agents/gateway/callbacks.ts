/**
 * LangChain callback handler for capturing token usage, latency, and cost (spec §3.2, P0 T3).
 */
import { BaseCallbackHandler } from '@langchain/core/callbacks/base';
import type { LLMResult } from '@langchain/core/outputs';
import { estimateCostMicros } from './pricing';
import type { GatewayUsage } from './types';

export class GatewayUsageCallback extends BaseCallbackHandler {
  name = 'hub_gateway_usage';
  private startedAt = 0;
  private readonly provider: string;
  private readonly model: string;
  private readonly onUsage?: (usage: GatewayUsage) => void;
  public lastUsage: GatewayUsage | null = null;

  constructor(opts: { provider: string; model: string; onUsage?: (usage: GatewayUsage) => void }) {
    super();
    this.provider = opts.provider;
    this.model = opts.model;
    this.onUsage = opts.onUsage;
  }

  override handleChatModelStart(): void {
    this.startedAt = Date.now();
  }

  override handleLLMStart(): void {
    this.startedAt = Date.now();
  }

  override handleLLMEnd(output: LLMResult): void {
    const latencyMs = this.startedAt ? Math.max(0, Date.now() - this.startedAt) : 0;
    const firstGen = output.generations?.[0]?.[0] as
      | { message?: { usage_metadata?: { input_tokens?: number; output_tokens?: number }; response_metadata?: Record<string, unknown> } }
      | undefined;

    const metaUsage = firstGen?.message?.usage_metadata;
    const llmUsage = (output.llmOutput?.tokenUsage ?? output.llmOutput?.usage ?? {}) as Record<string, number | undefined>;

    const tokensIn = metaUsage?.input_tokens ?? llmUsage.promptTokens ?? llmUsage.input_tokens ?? 0;
    const tokensOut = metaUsage?.output_tokens ?? llmUsage.completionTokens ?? llmUsage.output_tokens ?? 0;
    const actualModel = String(
      firstGen?.message?.response_metadata?.model_name ??
        firstGen?.message?.response_metadata?.model ??
        this.model,
    );

    const { costMicros, unknownPrice } = estimateCostMicros(this.provider, actualModel, tokensIn, tokensOut);
    this.lastUsage = {
      provider: this.provider,
      model: actualModel,
      tokensIn,
      tokensOut,
      costMicros,
      unknownPrice,
      latencyMs,
    };
    this.onUsage?.(this.lastUsage);
  }
}
