import type { AIMessage, BaseMessage } from '@langchain/core/messages';
import type { Runnable } from '@langchain/core/runnables';
import type { Decision, Principal, Purpose, TenantPolicy, Tier } from '@aihub/ai-governance';

export type ChatModel = Runnable<BaseMessage[], AIMessage>;

export type GatewayModelSpec = {
  provider: string;
  model: string;
};

export type GatewayUsage = {
  provider: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costMicros: number;
  unknownPrice: boolean;
  latencyMs: number;
};

export type GatewayRequestContext = {
  principal: Principal;
  purpose: Purpose;
  tenant?: Partial<TenantPolicy>;
  hasPersonalData?: boolean;
  /** Optional tenant-level tier overrides, e.g. from Tenant.settings.ai */
  tierOverrides?: Partial<Record<Tier, string>>;
  onUsage?: (usage: GatewayUsage) => void;
};

export type GatewayErrorKind = 'rate_limit' | 'auth' | 'unavailable';

export type GatewayChatTurn = {
  role: 'user' | 'assistant';
  content: string;
};

export type GatewayReply = {
  text: string;
  tokensIn: number;
  tokensOut: number;
  costMicros: number;
  unknownPrice: boolean;
  provider: string;
  model: string;
  refused: boolean;
  decision: Decision;
};

export type GatewayResult = {
  model: ChatModel | null;
  decision: Decision;
  routes: GatewayModelSpec[];
  tier: Tier | null;
};
