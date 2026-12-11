/**
 * In-memory per-provider circuit breaker (docs/AGENT_P0_BUILD_PLAN.md T3).
 * Default policy: 3 failures within 60 seconds → circuit opens for 2 minutes (120,000 ms).
 */

export type BreakerOptions = {
  failureThreshold?: number;
  windowMs?: number;
  openMs?: number;
  now?: () => number;
};

type BreakerEntry = {
  failures: number[];
  openedUntil: number;
};

export class CircuitBreaker {
  private readonly failureThreshold: number;
  private readonly windowMs: number;
  private readonly openMs: number;
  private readonly now: () => number;
  private readonly state = new Map<string, BreakerEntry>();

  constructor(opts: BreakerOptions = {}) {
    this.failureThreshold = opts.failureThreshold ?? 3;
    this.windowMs = opts.windowMs ?? 60_000;
    this.openMs = opts.openMs ?? 120_000;
    this.now = opts.now ?? (() => Date.now());
  }

  private entry(key: string): BreakerEntry {
    let e = this.state.get(key);
    if (!e) {
      e = { failures: [], openedUntil: 0 };
      this.state.set(key, e);
    }
    return e;
  }

  isOpen(key: string): boolean {
    const e = this.state.get(key);
    if (!e) return false;
    return this.now() < e.openedUntil;
  }

  recordFailure(key: string): { opened: boolean; failureCount: number } {
    const t = this.now();
    const e = this.entry(key);
    e.failures = e.failures.filter((ts) => t - ts <= this.windowMs);
    e.failures.push(t);
    if (e.failures.length >= this.failureThreshold) {
      e.openedUntil = t + this.openMs;
      return { opened: true, failureCount: e.failures.length };
    }
    return { opened: false, failureCount: e.failures.length };
  }

  recordSuccess(key: string): void {
    this.state.delete(key);
  }

  reset(key?: string): void {
    if (key) this.state.delete(key);
    else this.state.clear();
  }
}

export const defaultBreaker = new CircuitBreaker();
