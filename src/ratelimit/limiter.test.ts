import { afterEach, describe, expect, it, vi } from "vitest";
import { createRateLimiter, type RateLimiterOptions } from "./limiter.js";

const asAny = <T>(value: unknown): T => value as T;

describe("createRateLimiter options validation", () => {
  it.each([undefined, null, [], "x", 5])("throws TypeError for options %j", (options) => {
    expect(() => createRateLimiter(asAny<RateLimiterOptions>(options))).toThrow(TypeError);
  });

  const badNumbers = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1];

  it.each(badNumbers)("throws RangeError for limit %s", (limit) => {
    expect(() => createRateLimiter({ limit, windowMs: 1000 })).toThrow(RangeError);
  });

  it.each(badNumbers)("throws RangeError for windowMs %s", (windowMs) => {
    expect(() => createRateLimiter({ limit: 1, windowMs })).toThrow(RangeError);
  });

  it.each([
    { limit: "10", windowMs: 1000 },
    { limit: 1, windowMs: "1000" },
    { windowMs: 1000 },
    { limit: 1 },
    {},
  ])("throws RangeError for non-number or missing fields %j", (options) => {
    expect(() => createRateLimiter(asAny<RateLimiterOptions>(options))).toThrow(RangeError);
  });

  it("copies options so later mutation has no effect", () => {
    const options = { limit: 1, windowMs: 1000 };
    const limiter = createRateLimiter(options);
    options.limit = 100;
    expect(limiter.consume("a", 0).allowed).toBe(true);
    expect(limiter.consume("a", 1).allowed).toBe(false);
  });
});

describe("consume counting", () => {
  it("allows exactly limit requests, then denies", () => {
    const limiter = createRateLimiter({ limit: 3, windowMs: 1000 });
    expect(limiter.consume("a", 0)).toEqual({ allowed: true, remaining: 2, resetAt: 1000 });
    expect(limiter.consume("a", 10)).toEqual({ allowed: true, remaining: 1, resetAt: 1000 });
    expect(limiter.consume("a", 20)).toEqual({ allowed: true, remaining: 0, resetAt: 1000 });
    expect(limiter.consume("a", 30)).toEqual({ allowed: false, remaining: 0, resetAt: 1000 });
  });

  it("does not count denied requests", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    limiter.consume("a", 0);
    for (let t = 1; t < 1000; t += 100) {
      expect(limiter.consume("a", t).allowed).toBe(false);
    }
    // Only the request at 0 was recorded, so the slot frees up at exactly 1000.
    expect(limiter.consume("a", 1000)).toEqual({ allowed: true, remaining: 0, resetAt: 2000 });
  });

  it("keeps keys independent", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    expect(limiter.consume("a", 0).allowed).toBe(true);
    expect(limiter.consume("b", 0).allowed).toBe(true);
    expect(limiter.consume("a", 1).allowed).toBe(false);
    expect(limiter.consume("b", 1).allowed).toBe(false);
  });
});

describe("window boundaries", () => {
  it("still counts a request at ts + windowMs - 1", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    limiter.consume("a", 500);
    expect(limiter.consume("a", 1499)).toEqual({ allowed: false, remaining: 0, resetAt: 1500 });
  });

  it("expires a request at exactly ts + windowMs", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    limiter.consume("a", 500);
    expect(limiter.consume("a", 1500)).toEqual({ allowed: true, remaining: 0, resetAt: 2500 });
  });

  it("expires a request at ts + windowMs + 1", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    limiter.consume("a", 500);
    expect(limiter.consume("a", 1501)).toEqual({ allowed: true, remaining: 0, resetAt: 2501 });
  });

  it("slides: only expired requests free slots", () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 1000 });
    limiter.consume("a", 0);
    limiter.consume("a", 600);
    expect(limiter.consume("a", 999)).toEqual({ allowed: false, remaining: 0, resetAt: 1000 });
    expect(limiter.consume("a", 1000)).toEqual({ allowed: true, remaining: 0, resetAt: 1600 });
    expect(limiter.consume("a", 1599)).toEqual({ allowed: false, remaining: 0, resetAt: 1600 });
    expect(limiter.consume("a", 1600)).toEqual({ allowed: true, remaining: 0, resetAt: 2000 });
  });

  it("works with limit 1 and windowMs 1", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1 });
    expect(limiter.consume("a", 0).allowed).toBe(true);
    expect(limiter.consume("a", 0).allowed).toBe(false);
    expect(limiter.consume("a", 1).allowed).toBe(true);
  });
});

describe("prototype-named keys", () => {
  it.each(["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"])(
    "treats %s as an ordinary key",
    (key) => {
      const protoBefore = Object.getOwnPropertyNames(Object.prototype).sort();
      const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
      expect(limiter.consume(key, 0)).toEqual({ allowed: true, remaining: 0, resetAt: 1000 });
      expect(limiter.consume(key, 1)).toEqual({ allowed: false, remaining: 0, resetAt: 1000 });
      expect(limiter.consume("other", 1).allowed).toBe(true);
      expect(limiter.size()).toBe(2);
      expect(Object.getOwnPropertyNames(Object.prototype).sort()).toEqual(protoBefore);
      expect(Object.getPrototypeOf({})).toBe(Object.prototype);
      expect({}.toString()).toBe("[object Object]");
    },
  );
});

describe("invalid key or now fails closed", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(["", 42, null, undefined, {}, Symbol("k")])("denies key %s without recording", (key) => {
    const limiter = createRateLimiter({ limit: 5, windowMs: 1000 });
    expect(limiter.consume(asAny<string>(key), 100)).toEqual({
      allowed: false,
      remaining: 0,
      resetAt: 1100,
    });
    expect(limiter.size()).toBe(0);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1, 1.5, "100", null, Number.MAX_SAFE_INTEGER + 1])(
    "denies now %s without recording",
    (now) => {
      vi.useFakeTimers();
      vi.setSystemTime(5000);
      const limiter = createRateLimiter({ limit: 5, windowMs: 1000 });
      expect(limiter.consume("a", asAny<number>(now))).toEqual({
        allowed: false,
        remaining: 0,
        resetAt: 6000,
      });
      expect(limiter.size()).toBe(0);
      expect(limiter.consume("a", 5000)).toEqual({ allowed: true, remaining: 4, resetAt: 6000 });
    },
  );

  it("accepts now = 0", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    expect(limiter.consume("a", 0)).toEqual({ allowed: true, remaining: 0, resetAt: 1000 });
  });
});

describe("clock moving backwards", () => {
  it("clamps now to the newest recorded timestamp for the key", () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 1000 });
    limiter.consume("a", 5000);
    // A backwards clock must not make the window look empty or reset anything.
    expect(limiter.consume("a", 100)).toEqual({ allowed: true, remaining: 0, resetAt: 6000 });
    expect(limiter.consume("a", 200)).toEqual({ allowed: false, remaining: 0, resetAt: 6000 });
    // Both entries were recorded at 5000, so they expire together at 6000.
    expect(limiter.consume("a", 5999).allowed).toBe(false);
    expect(limiter.consume("a", 6000)).toEqual({ allowed: true, remaining: 1, resetAt: 7000 });
  });
});

describe("memory cleanup", () => {
  it("drops keys that were already expired at the previous sweep", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    for (let i = 0; i < 10_000; i++) {
      limiter.consume(`user-${i}`, 0);
    }
    expect(limiter.size()).toBe(10_000);
    // The sweep deletes against the older of the two trigger times, so cleanup lags by one window.
    limiter.consume("t1", 1000);
    expect(limiter.size()).toBe(10_001);
    limiter.consume("t2", 2000);
    expect(limiter.size()).toBe(2);
  });

  it("keeps keys that still have live requests", () => {
    const limiter = createRateLimiter({ limit: 5, windowMs: 1000 });
    limiter.consume("old", 0);
    limiter.consume("live", 500);
    limiter.consume("t1", 1000);
    limiter.consume("t2", 2000);
    expect(limiter.size()).toBe(3);
    expect(limiter.consume("live", 1499)).toEqual({ allowed: true, remaining: 3, resetAt: 1500 });
  });

  it("does not sweep before a full window has passed", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    limiter.consume("a", 0);
    limiter.consume("b", 999);
    expect(limiter.size()).toBe(2);
  });

  it("keeps sweeping after a single far-future timestamp", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    limiter.consume("seed", 0);
    limiter.consume("outlier", 1_000_000);
    for (let i = 0; i < 1000; i++) {
      limiter.consume(`user-${i}`, 2000 + i);
    }
    limiter.consume("t1", 10_000);
    limiter.consume("t2", 20_000);
    // Only the outlier key and the two most recent trigger keys are still within reach of a live window.
    expect(limiter.size()).toBe(3);
  });

  it("does not let a far-future sweep delete keys that are live at normal times", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    expect(limiter.consume("a", 1000).allowed).toBe(true);
    limiter.consume("outlier", 1_000_000_000);
    expect(limiter.consume("a", 1500)).toEqual({ allowed: false, remaining: 0, resetAt: 2000 });
  });
});

describe("sweep never opens extra slots", () => {
  it("does not let another key's later time erase a live key", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    expect(limiter.consume("a", 0).allowed).toBe(true);
    expect(limiter.consume("a", 500).allowed).toBe(false);
    limiter.consume("b", 5000);
    expect(limiter.consume("a", 500)).toEqual({ allowed: false, remaining: 0, resetAt: 1000 });
  });

  it("denies a missing key whose time is before the last sweep cutoff", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    limiter.consume("a", 0);
    limiter.consume("b", 5000);
    limiter.consume("c", 10_000); // sweeps against 5000, which deletes "a"
    expect(limiter.size()).toBe(2);
    // "a" may have had live requests at 500, so its missing state cannot be trusted.
    expect(limiter.consume("a", 500)).toEqual({ allowed: false, remaining: 0, resetAt: 5000 });
    expect(limiter.consume("new", 4999)).toEqual({ allowed: false, remaining: 0, resetAt: 5000 });
    expect(limiter.consume("new", 5000)).toEqual({ allowed: true, remaining: 0, resetAt: 6000 });
  });
});

describe("resetAt stays a safe integer", () => {
  it("accepts the largest now whose resetAt is still safe", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    const now = Number.MAX_SAFE_INTEGER - 1000;
    expect(limiter.consume("a", now)).toEqual({
      allowed: true,
      remaining: 0,
      resetAt: Number.MAX_SAFE_INTEGER,
    });
  });

  it("denies now when now + windowMs would exceed MAX_SAFE_INTEGER", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    const result = limiter.consume("a", Number.MAX_SAFE_INTEGER - 999);
    expect(result.allowed).toBe(false);
    expect(Number.isSafeInteger(result.resetAt)).toBe(true);
    expect(limiter.size()).toBe(0);
  });
});
describe("default clock", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("uses Date.now() when now is omitted", () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
    expect(limiter.consume("a")).toEqual({ allowed: true, remaining: 0, resetAt: 11_000 });
    vi.setSystemTime(10_999);
    expect(limiter.consume("a")).toEqual({ allowed: false, remaining: 0, resetAt: 11_000 });
    vi.setSystemTime(11_000);
    expect(limiter.consume("a")).toEqual({ allowed: true, remaining: 0, resetAt: 12_000 });
  });
});
