type Attempt = { count: number; resetAt: number };

export class BoundedRateLimit {
  readonly #attempts = new Map<string, Attempt>();

  constructor(
    readonly limit: number,
    readonly windowMs: number,
    readonly maxKeys = 2_048,
  ) {}

  consume(key: string, now = performance.now()) {
    for (const [expiredKey, attempt] of this.#attempts) {
      if (attempt.resetAt > now) break;
      this.#attempts.delete(expiredKey);
    }
    const current = this.#attempts.get(key);
    if (current) {
      if (current.count >= this.limit) return false;
      current.count += 1;
      return true;
    }
    if (this.#attempts.size >= this.maxKeys) return false;
    this.#attempts.set(key, { count: 1, resetAt: now + this.windowMs });
    return true;
  }

  clear(key: string) {
    this.#attempts.delete(key);
  }

  get size() {
    return this.#attempts.size;
  }
}
