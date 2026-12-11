// docs/AGENT_ORCHESTRATION_SPEC.md §3.2 · docs/AGENT_P0_BUILD_PLAN.md T4
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';
import { AIMessage, type BaseMessage } from '@langchain/core/messages';
import { RunnableLambda } from '@langchain/core/runnables';
import { CircuitBreaker, type ChatModel, type GatewayModelSpec } from '@/lib/agents/gateway';
import { mapCoachError } from '@/lib/ai/coach';
import { gatewayHintModel, runStuckHelper, FALLBACK } from '@/lib/ai/stuckHelper';
import { translateStrings } from '@/lib/i18n/machine';

const WEB_ROOT = join(__dirname, '..');

const BANNED_VENDOR_PACKAGES = [
  '@anthropic-ai/sdk',
  'openai',
  '@google/genai',
  '@google/generative-ai',
  '@langchain/anthropic',
  '@langchain/google-genai',
  '@langchain/openai',
];

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.next' || entry === '_retired' || entry === '_legacy_student') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkTsFiles(full));
    else if (/\.(ts|tsx|mjs|cjs|js)$/.test(entry)) out.push(full);
  }
  return out;
}

describe('P0 T4: no vendor SDK coupling outside lib/agents/gateway/', () => {
  it('grep/AST scan finds zero vendor SDK imports outside lib/agents/gateway/', () => {
    const files = [...walkTsFiles(join(WEB_ROOT, 'lib')), ...walkTsFiles(join(WEB_ROOT, 'app'))];
    const violations: string[] = [];

    for (const file of files) {
      const rel = relative(WEB_ROOT, file).replace(/\\/g, '/');
      if (rel.startsWith('lib/agents/gateway/')) continue;
      const src = readFileSync(file, 'utf8');
      for (const pkg of BANNED_VENDOR_PACKAGES) {
        const re = new RegExp(`(?:from|import|require\\()\\s*['"]${pkg.replace('/', '\\/')}['"]`);
        if (re.test(src)) violations.push(`${rel} imports ${pkg}`);
      }
    }

    expect(violations).toEqual([]);
  });

  it('.eslintrc.json enforces no-restricted-imports for vendor SDKs with override only for lib/agents/gateway/**', () => {
    const cfg = JSON.parse(readFileSync(join(WEB_ROOT, '.eslintrc.json'), 'utf8'));
    const rule = cfg.rules['no-restricted-imports'];
    expect(rule[0]).toBe('error');
    const restrictedNames = (rule[1].paths as Array<{ name: string }>).map((p) => p.name);
    for (const pkg of BANNED_VENDOR_PACKAGES) {
      expect(restrictedNames).toContain(pkg);
    }
    const gwOverride = (cfg.overrides as Array<{ files: string[]; rules: Record<string, string> }>).find((o) =>
      o.files.includes('lib/agents/gateway/**'),
    );
    expect(gwOverride?.rules['no-restricted-imports']).toBe('off');
  });

  it('coach.ts drops @anthropic-ai/sdk and dead anthropicProvider and maps gateway errors cleanly', () => {
    const coachSrc = readFileSync(join(WEB_ROOT, 'lib/ai/coach.ts'), 'utf8');
    expect(coachSrc).not.toContain('@anthropic-ai/sdk');
    expect(coachSrc).not.toContain('anthropicProvider');

    expect(mapCoachError({ status: 429, message: 'rate limit' })).toMatchObject({ status: 503, code: 'AI_BUSY' });
    expect(mapCoachError(new Error('RESOURCE_EXHAUSTED'))).toMatchObject({ status: 503, code: 'AI_BUSY' });
    expect(mapCoachError({ status: 401, message: 'bad key' })).toMatchObject({ status: 503, code: 'AI_NOT_CONFIGURED' });
    expect(mapCoachError(new Error('API_KEY_INVALID'))).toMatchObject({ status: 503, code: 'AI_NOT_CONFIGURED' });
    expect(mapCoachError(new Error('timeout'))).toMatchObject({ status: 503, code: 'AI_UNAVAILABLE' });
  });

  it('stuckHelper.ts uses gateway fast tier (no direct Gemini coupling) and respects AI_LEARNER_LLM=off', async () => {
    const stuckSrc = readFileSync(join(WEB_ROOT, 'lib/ai/stuckHelper.ts'), 'utf8');
    expect(stuckSrc).not.toContain('PROVIDER_DEFS');

    const picked: GatewayModelSpec[] = [];
    const factory = (spec: GatewayModelSpec) =>
      RunnableLambda.from<BaseMessage[], AIMessage>(() => {
        picked.push(spec);
        return new AIMessage('Check your HAVING clause.');
      }) as unknown as ChatModel;

    const hintFn = gatewayHintModel(undefined, {
      env: { AI_TIER_FAST: 'openai:gpt-4o-mini' },
      breaker: new CircuitBreaker(),
      modelFactory: factory,
    });
    expect(hintFn).not.toBeNull();
    const res = await runStuckHelper(
      { question: 'Filter grouped totals', tried: 'WHERE SUM(x) > 5', hints: [], levelTitle: 'SQL' },
      hintFn,
    );
    expect(res.step).toBe('hint');
    expect(res.reply).toBe('Check your HAVING clause.');
    expect(picked).toEqual([{ provider: 'openai', model: 'gpt-4o-mini' }]);

    // When AI_LEARNER_LLM=off, gateway returns null and stuckHelper falls back cleanly.
    const offModel = gatewayHintModel(undefined, {
      env: { AI_LEARNER_LLM: 'off', AI_TIER_FAST: 'gemini:gemini-2.5-flash' },
      breaker: new CircuitBreaker(),
      modelFactory: factory,
    });
    expect(offModel).toBeNull();
    const fallbackRes = await runStuckHelper(
      { question: 'q', tried: 'tried something', hints: [], levelTitle: 'SQL' },
      offModel,
    );
    expect(fallbackRes.step).toBe('fallback');
    expect(fallbackRes.reply).toBe(FALLBACK);
  });

  it('i18n translators route through the gateway with purpose=content (even when AI_LEARNER_LLM=off)', async () => {
    const factory = (_spec: GatewayModelSpec) =>
      RunnableLambda.from<BaseMessage[], AIMessage>(() => new AIMessage('["నమస్కారం"]')) as unknown as ChatModel;

    const res = await translateStrings('te', ['Hello'], {
      env: { AI_LEARNER_LLM: 'off', AI_TIER_FAST: 'openrouter:meta-llama/llama-3.3-70b-instruct:free' },
      breaker: new CircuitBreaker(),
      modelFactory: factory,
    });
    expect(res.out).toEqual(['నమస్కారం']);
    expect(res.model).toBe('meta-llama/llama-3.3-70b-instruct:free');
  });
});
