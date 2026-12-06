import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TtlCache } from "./ttlCache.js";

const asAny = <T>(value: unknown): T => value as T;

const T0 = 10_000;
const MAX = Number.MAX_SAFE_INTEGER;
const badNumbers = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, MAX + 1];
const badTimestamps = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1, 1.5, MAX + 1];
const unsafeKeys = ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf", "prototype"];

const at = (ms: number): void => {
  vi.setSystemTime(ms);
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("constructor validation", () => {
  it.each([undefined, null, "1000", true, {}, [], 1n])("throws TypeError for defaultTtlMs %s", (ttl) => {
    expect(() => new TtlCache(asAny<number>(ttl))).toThrow(TypeError);
  });

  it.each(badNumbers)("throws RangeError for defaultTtlMs %s", (ttl) => {
    expect(() => new TtlCache(ttl)).toThrow(RangeError);
  });

  it.each([null, "2", true, {}, 1n])("throws TypeError for maxSize %s", (maxSize) => {
    expect(() => new TtlCache(1000, asAny<number>(maxSize))).toThrow(TypeError);
  });

  it.each(badNumbers)("throws RangeError for maxSize %s", (maxSize) => {
    expect(() => new TtlCache(1000, maxSize)).toThrow(RangeError);
  });

  it("accepts the smallest and largest valid values", () => {
    expect(() => new TtlCache(1, 1)).not.toThrow();
    expect(() => new TtlCache(MAX, MAX)).not.toThrow();
  });

  it("defaults maxSize to 1024", () => {
    const cache = new TtlCache<number>(1000);
    for (let i = 0; i < 1024; i++) cache.set(`k${i}`, i);
    expect(cache.size()).toBe(1024);
    expect(cache.has("k0")).toBe(true);
    cache.set("k1024", 1024);
    expect(cache.size()).toBe(1024);
    expect(cache.has("k0")).toBeUndefined();
    expect(cache.has("k1")).toBe(true);
    expect(cache.has("k1024")).toBe(true);
  });
});

describe("no timers", () => {
  it("schedules no timers while created and used", () => {
    const cache = new TtlCache<string>(1000, 2);
    cache.set("a", "1");
    cache.get("a");
    cache.has("a");
    cache.set("b", "2");
    cache.set("c", "3");
    cache.prune();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("expiry boundaries", () => {
  it("get returns the value at expiresAt - 1", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("a", "v");
    at(T0 + 999);
    expect(cache.get("a")).toBe("v");
    expect(cache.size()).toBe(1);
  });

  it("get treats now === expiresAt as expired and deletes the entry", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("a", "v");
    at(T0 + 1000);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.size()).toBe(0);
  });

  it("get deletes the entry at expiresAt + 1", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("a", "v");
    at(T0 + 1001);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.size()).toBe(0);
  });

  it("has returns true at expiresAt - 1", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("a", "v");
    at(T0 + 999);
    expect(cache.has("a")).toBe(true);
    expect(cache.size()).toBe(1);
  });

  it("has treats now === expiresAt as expired and deletes the entry", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("a", "v");
    at(T0 + 1000);
    expect(cache.has("a")).toBeUndefined();
    expect(cache.size()).toBe(0);
  });

  it("has deletes the entry at expiresAt + 1", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("a", "v");
    at(T0 + 1001);
    expect(cache.has("a")).toBeUndefined();
    expect(cache.size()).toBe(0);
  });

  it("keeps returning undefined after deletion", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("a", "v");
    at(T0 + 1000);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("a")).toBeUndefined();
    expect(cache.has("a")).toBeUndefined();
    expect(cache.size()).toBe(0);
  });

  it("handles a 1 ms TTL", () => {
    const cache = new TtlCache<string>(1);
    cache.set("a", "v");
    expect(cache.has("a")).toBe(true);
    at(T0 + 1);
    expect(cache.get("a")).toBeUndefined();
  });

  it("uses a per-entry TTL over the default", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("short", "s", 50);
    cache.set("default", "d");
    at(T0 + 49);
    expect(cache.get("short")).toBe("s");
    at(T0 + 50);
    expect(cache.get("short")).toBeUndefined();
    expect(cache.get("default")).toBe("d");
    at(T0 + 1000);
    expect(cache.get("default")).toBeUndefined();
  });

  it("uses the default TTL when ttlMs is undefined", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("a", "v", undefined);
    at(T0 + 999);
    expect(cache.get("a")).toBe("v");
    at(T0 + 1000);
    expect(cache.get("a")).toBeUndefined();
  });

  it("does not renew the TTL on reads", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("a", "v");
    at(T0 + 500);
    expect(cache.get("a")).toBe("v");
    expect(cache.has("a")).toBe(true);
    at(T0 + 1000);
    expect(cache.get("a")).toBeUndefined();
  });

  it("resets expiry on overwrite without growing size", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("a", "v1");
    at(T0 + 500);
    cache.set("a", "v2");
    expect(cache.size()).toBe(1);
    at(T0 + 1499);
    expect(cache.get("a")).toBe("v2");
    at(T0 + 1500);
    expect(cache.get("a")).toBeUndefined();
  });

  it("counts untouched expired entries in size until cleanup", () => {
    const cache = new TtlCache<string>(1000, 3);
    cache.set("a", "1", 100);
    at(T0 + 100);
    cache.set("b", "2");
    expect(cache.size()).toBe(2);
    expect(cache.prune()).toBe(1);
    expect(cache.size()).toBe(1);
  });
});

describe("prune", () => {
  it("removes only expired entries and returns the count", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("a", "1", 100);
    cache.set("b", "2", 200);
    cache.set("c", "3", 300);
    expect(cache.prune(T0 + 199)).toBe(1);
    expect(cache.size()).toBe(2);
    expect(cache.has("b")).toBe(true);
    expect(cache.prune(T0 + 200)).toBe(1);
    expect(cache.has("c")).toBe(true);
    expect(cache.prune(T0 + 299)).toBe(0);
    expect(cache.prune(T0 + 300)).toBe(1);
    expect(cache.size()).toBe(0);
  });

  it("defaults now to Date.now()", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("a", "1");
    at(T0 + 999);
    expect(cache.prune()).toBe(0);
    at(T0 + 1000);
    expect(cache.prune()).toBe(1);
    expect(cache.size()).toBe(0);
  });

  it("accepts now = 0", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("a", "1");
    expect(cache.prune(0)).toBe(0);
    expect(cache.size()).toBe(1);
  });

  it.each([...badTimestamps, "20000", null])("returns 0 without mutation for now %s", (now) => {
    const cache = new TtlCache<string>(1000);
    cache.set("a", "1");
    expect(cache.prune(asAny<number>(now))).toBe(0);
    expect(cache.size()).toBe(1);
    expect(cache.get("a")).toBe("1");
  });
});

describe("fail-closed set", () => {
  it.each([42, null, undefined, {}, [], true, Symbol("k")])("ignores key %s", (key) => {
    const cache = new TtlCache<string>(1000);
    cache.set(asAny<string>(key), "v");
    expect(cache.size()).toBe(0);
    expect(cache.get(asAny<string>(key))).toBeUndefined();
    expect(cache.has(asAny<string>(key))).toBeUndefined();
    expect(cache.get("42")).toBeUndefined();
  });

  it("accepts the empty string as a key", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("", "v");
    expect(cache.get("")).toBe("v");
    expect(cache.has("")).toBe(true);
  });

  it.each([...badNumbers, "1000", null])("ignores ttlMs %s", (ttl) => {
    const cache = new TtlCache<string>(1000);
    cache.set("a", "v", asAny<number>(ttl));
    expect(cache.size()).toBe(0);
    expect(cache.get("a")).toBeUndefined();
  });

  it("does not overwrite or renew an entry on a rejected write", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("a", "old");
    at(T0 + 500);
    cache.set("a", "new", 0);
    expect(cache.get("a")).toBe("old");
    at(T0 + 1000);
    expect(cache.get("a")).toBeUndefined();
  });

  it("does not prune or evict on a rejected write at capacity", () => {
    const cache = new TtlCache<string>(1000, 2);
    cache.set("expired", "x", 100);
    cache.set("live", "y");
    at(T0 + 100);
    cache.set("new", "z", -1);
    expect(cache.size()).toBe(2);
    expect(cache.has("live")).toBe(true);
    expect(cache.has("new")).toBeUndefined();
  });

  it("does not reorder recency on a rejected write", () => {
    const cache = new TtlCache<string>(1000, 2);
    cache.set("a", "1");
    cache.set("b", "2");
    cache.set("a", "bad", 1.5);
    cache.set("c", "3");
    expect(cache.has("a")).toBeUndefined();
    expect(cache.has("b")).toBe(true);
    expect(cache.has("c")).toBe(true);
  });

  it("accepts the last safe expiry and rejects overflow", () => {
    const cache = new TtlCache<string>(1000);
    cache.set("last", "v", MAX - T0);
    cache.set("overflow", "v", MAX - T0 + 1);
    expect(cache.has("last")).toBe(true);
    expect(cache.has("overflow")).toBeUndefined();
    expect(cache.size()).toBe(1);
    expect(cache.prune(MAX - 1)).toBe(0);
    expect(cache.prune(MAX)).toBe(1);
  });

  it.each(badTimestamps)("fails closed when Date.now() returns %s", (now) => {
    const cache = new TtlCache<string>(1000, 1);
    cache.set("a", "v");
    const spy = vi.spyOn(Date, "now").mockReturnValue(now);
    cache.set("b", "w");
    expect(cache.get("a")).toBeUndefined();
    expect(cache.has("a")).toBeUndefined();
    expect(cache.prune()).toBe(0);
    spy.mockRestore();
    expect(cache.size()).toBe(1);
    expect(cache.has("b")).toBeUndefined();
    expect(cache.get("a")).toBe("v");
  });
});

describe("prototype-named keys", () => {
  it.each(unsafeKeys)("treats %s as an ordinary key", (key) => {
    const protoBefore = Object.getOwnPropertyNames(Object.prototype).sort();
    const cache = new TtlCache<{ polluted: boolean }>(1000);
    expect(cache.get(key)).toBeUndefined();
    expect(cache.has(key)).toBeUndefined();
    cache.set(key, { polluted: true });
    expect(cache.get(key)).toEqual({ polluted: true });
    expect(cache.has(key)).toBe(true);
    expect(cache.size()).toBe(1);
    expect(cache.get("other")).toBeUndefined();
    at(T0 + 1000);
    expect(cache.get(key)).toBeUndefined();
    expect(cache.size()).toBe(0);
    expect(Object.getOwnPropertyNames(Object.prototype).sort()).toEqual(protoBefore);
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
    expect(asAny<Record<string, unknown>>({}).polluted).toBeUndefined();
    expect({}.toString()).toBe("[object Object]");
  });

  it("distinguishes a stored undefined from a miss with has", () => {
    const cache = new TtlCache<string | undefined>(1000);
    cache.set("a", undefined);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.has("a")).toBe(true);
    expect(cache.has("missing")).toBeUndefined();
    expect(cache.size()).toBe(1);
    at(T0 + 1000);
    expect(cache.has("a")).toBeUndefined();
    expect(cache.size()).toBe(0);
  });
});

describe("LRU capacity", () => {
  it("keeps all keys one below and exactly at maxSize", () => {
    const cache = new TtlCache<string>(1000, 3);
    cache.set("a", "1");
    cache.set("b", "2");
    expect(cache.size()).toBe(2);
    cache.set("c", "3");
    expect(cache.size()).toBe(3);
    expect([cache.has("a"), cache.has("b"), cache.has("c")]).toEqual([true, true, true]);
  });

  it("evicts the least recently used key one insert beyond maxSize", () => {
    const cache = new TtlCache<string>(1000, 3);
    cache.set("a", "1");
    cache.set("b", "2");
    cache.set("c", "3");
    cache.set("d", "4");
    expect(cache.size()).toBe(3);
    expect(cache.has("a")).toBeUndefined();
    expect([cache.has("b"), cache.has("c"), cache.has("d")]).toEqual([true, true, true]);
  });

  it("works with maxSize 1", () => {
    const cache = new TtlCache<string>(1000, 1);
    cache.set("a", "1");
    cache.set("b", "2");
    expect(cache.size()).toBe(1);
    expect(cache.has("a")).toBeUndefined();
    expect(cache.get("b")).toBe("2");
    cache.set("b", "3");
    expect(cache.size()).toBe(1);
    expect(cache.get("b")).toBe("3");
  });

  it("refreshes recency on a successful get", () => {
    const cache = new TtlCache<string>(1000, 3);
    cache.set("a", "1");
    cache.set("b", "2");
    cache.set("c", "3");
    expect(cache.get("a")).toBe("1");
    cache.set("d", "4");
    expect(cache.has("b")).toBeUndefined();
    expect([cache.has("a"), cache.has("c"), cache.has("d")]).toEqual([true, true, true]);
  });

  it("does not refresh recency on has", () => {
    const cache = new TtlCache<string>(1000, 3);
    cache.set("a", "1");
    cache.set("b", "2");
    cache.set("c", "3");
    expect(cache.has("a")).toBe(true);
    cache.set("d", "4");
    expect(cache.has("a")).toBeUndefined();
    expect([cache.has("b"), cache.has("c"), cache.has("d")]).toEqual([true, true, true]);
  });

  it("refreshes recency on overwrite without evicting", () => {
    const cache = new TtlCache<string>(1000, 3);
    cache.set("a", "1");
    cache.set("b", "2");
    cache.set("c", "3");
    cache.set("a", "1b");
    expect(cache.size()).toBe(3);
    cache.set("d", "4");
    expect(cache.has("b")).toBeUndefined();
    expect(cache.get("a")).toBe("1b");
  });

  it("reclaims an expired entry before evicting a live one", () => {
    const cache = new TtlCache<string>(1000, 3);
    cache.set("a", "1");
    cache.set("short", "s", 100);
    cache.set("c", "3");
    at(T0 + 100);
    cache.set("d", "4");
    expect(cache.size()).toBe(3);
    expect(cache.has("short")).toBeUndefined();
    expect([cache.has("a"), cache.has("c"), cache.has("d")]).toEqual([true, true, true]);
  });

  it("reclaims every expired entry and evicts nothing live", () => {
    const cache = new TtlCache<string>(1000, 3);
    cache.set("x", "1", 100);
    cache.set("y", "2", 100);
    cache.set("live", "3");
    at(T0 + 100);
    cache.set("d", "4");
    expect(cache.size()).toBe(2);
    expect([cache.has("live"), cache.has("d")]).toEqual([true, true]);
  });

  it("skips the expiry scan until the earliest entry can have expired", () => {
    const cache = new TtlCache<string>(1000, 3);
    cache.set("a", "1");
    cache.set("short", "s", 500);
    cache.set("c", "3");
    const prune = vi.spyOn(cache, "prune");
    at(T0 + 499);
    cache.set("d", "4");
    expect(prune).not.toHaveBeenCalled();
    expect(cache.has("a")).toBeUndefined();
    at(T0 + 500);
    cache.set("e", "5");
    expect(prune).toHaveBeenCalledTimes(1);
    expect(cache.has("short")).toBeUndefined();
    expect([cache.has("c"), cache.has("d"), cache.has("e")]).toEqual([true, true, true]);
  });

  it("keeps reclaiming expired entries across successive scans", () => {
    const cache = new TtlCache<string>(1000, 3);
    cache.set("a", "1");
    cache.set("s1", "x", 100);
    cache.set("s2", "y", 200);
    at(T0 + 100);
    cache.set("d", "4");
    expect(cache.has("s1")).toBeUndefined();
    at(T0 + 200);
    cache.set("e", "5");
    expect(cache.size()).toBe(3);
    expect(cache.has("s2")).toBeUndefined();
    expect([cache.has("a"), cache.has("d"), cache.has("e")]).toEqual([true, true, true]);
  });
});
