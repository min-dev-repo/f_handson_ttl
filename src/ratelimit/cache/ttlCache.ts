interface Entry<V> {
  value: V;
  expiresAt: number;
}

const isPositiveSafeInteger = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0;

const isTimestamp = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;

const requirePositiveSafeInteger = (name: string, value: unknown): void => {
  if (typeof value !== "number") {
    throw new TypeError(`${name} must be a number`);
  }
  if (!isPositiveSafeInteger(value)) {
    throw new RangeError(`${name} must be a positive safe integer`);
  }
};

export class TtlCache<V> {
  // Map keeps keys apart from object properties and iterates in insertion order (oldest first = LRU).
  private store = new Map<string, Entry<V>>();
  // Lower bound on every stored expiresAt. Removing entries only raises the true minimum, so only set and prune update it.
  private earliestExpiresAt = Number.POSITIVE_INFINITY;

  constructor(
    private defaultTtlMs: number,
    private maxSize = 1024,
  ) {
    requirePositiveSafeInteger("defaultTtlMs", defaultTtlMs);
    requirePositiveSafeInteger("maxSize", maxSize);
  }

  set(key: string, value: V, ttlMs = this.defaultTtlMs): void {
    const now = Date.now();
    if (typeof key !== "string" || !isPositiveSafeInteger(ttlMs) || !isTimestamp(now)) {
      return;
    }
    const expiresAt = now + ttlMs;
    if (!Number.isSafeInteger(expiresAt)) {
      return;
    }
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxSize) {
      if (now >= this.earliestExpiresAt) {
        this.prune(now);
      }
      if (this.store.size >= this.maxSize) {
        const oldest = this.store.keys().next();
        if (!oldest.done) {
          this.store.delete(oldest.value);
        }
      }
    }
    this.store.set(key, { value, expiresAt });
    this.earliestExpiresAt = Math.min(this.earliestExpiresAt, expiresAt);
  }

  get(key: string): V | undefined {
    const entry = this.liveEntry(key);
    if (!entry) {
      return undefined;
    }
    // Re-insert to mark as most recently used; the expiry is unchanged.
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  has(key: string): true | undefined {
    return this.liveEntry(key) ? true : undefined;
  }

  prune(now = Date.now()): number {
    if (!isTimestamp(now)) {
      return 0;
    }
    let removed = 0;
    let earliest = Number.POSITIVE_INFINITY;
    for (const [key, entry] of this.store) {
      if (now >= entry.expiresAt) {
        this.store.delete(key);
        removed++;
      } else if (entry.expiresAt < earliest) {
        earliest = entry.expiresAt;
      }
    }
    this.earliestExpiresAt = earliest;
    return removed;
  }

  size(): number {
    return this.store.size;
  }

  private liveEntry(key: string): Entry<V> | undefined {
    if (typeof key !== "string") {
      return undefined;
    }
    const now = Date.now();
    if (!isTimestamp(now)) {
      return undefined;
    }
    const entry = this.store.get(key);
    if (!entry) {
      return undefined;
    }
    if (now >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry;
  }
}
