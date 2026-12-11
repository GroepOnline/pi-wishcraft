/**
 * Cost circuit breaker, not a provider cache fix.
 * Use provider-reported cache counters, compare only consecutive requests on the
 * same model, and stop only at a completed tool-turn boundary.
 */
export interface CacheUsage {
  provider: string;
  model: string;
  timestamp: number;
  input: number;
  cacheRead: number;
  cacheWrite: number;
}

export const LARGE_MISS_TOKENS = 20_000;
export const MAX_IDLE_MS = 5 * 60_000;

export class CacheMissGuard {
  private previous: CacheUsage | undefined;
  private observedCache = false;
  private consecutive = 0;
  private wasted = 0;

  reset(): void {
    this.previous = undefined;
    this.observedCache = false;
    this.consecutive = 0;
    this.wasted = 0;
  }

  observe(next: CacheUsage): { missedTokens: number; consecutive: number } | undefined {
    if (
      next.provider !== "openscale" ||
      ![next.timestamp, next.input, next.cacheRead, next.cacheWrite].every(
        (n) => Number.isFinite(n) && n >= 0,
      )
    ) {
      this.reset();
      return;
    }
    const previous = this.previous;
    this.previous = next;
    if (
      !previous ||
      previous.provider !== next.provider ||
      previous.model !== next.model ||
      next.timestamp < previous.timestamp ||
      next.timestamp - previous.timestamp >= MAX_IDLE_MS
    ) {
      this.observedCache = next.cacheRead > 0;
      this.consecutive = 0;
      this.wasted = 0;
      return;
    }
    if (!this.observedCache) {
      this.observedCache = next.cacheRead > 0;
      return;
    }
    const previousPrompt = previous.input + previous.cacheRead + previous.cacheWrite;
    const prompt = next.input + next.cacheRead + next.cacheWrite;
    const missed = Math.max(0, Math.min(previousPrompt, prompt) - next.cacheRead);
    if (missed < LARGE_MISS_TOKENS) {
      this.consecutive = 0;
      this.wasted = 0;
      return;
    }
    this.consecutive++;
    this.wasted += missed;
    if (this.consecutive >= 2) {
      return { missedTokens: this.wasted, consecutive: this.consecutive };
    }
  }
}
