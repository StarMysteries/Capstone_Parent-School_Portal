const { LRUCache } = require("lru-cache");

const MAX_ENTRIES = 500;
const store = new LRUCache({ max: MAX_ENTRIES });
// Bumped on every invalidation so a read that started before a write never caches its stale result.
let generation = 0;

const get = (key) => store.get(key);

const set = (key, value, ttlMs) => {
  store.set(key, value, ttlMs > 0 ? { ttl: ttlMs } : undefined);
};

const invalidatePrefix = (prefix = "") => {
  generation += 1;
  for (const key of [...store.keys()]) {
    if (key.startsWith(prefix)) store.delete(key);
  }
};

// Deep copy that keeps prototypes (Date, Prisma Decimal, ...), so callers can mutate results safely.
const clone = (value) => {
  if (value === null || typeof value !== "object") return value;
  if (ArrayBuffer.isView(value)) return Buffer.isBuffer(value) ? Buffer.from(value) : value.slice();
  if (value instanceof Date) return new Date(value.getTime());
  if (Array.isArray(value)) return value.map(clone);
  const copy = Object.create(Object.getPrototypeOf(value));
  for (const k of Object.keys(value)) copy[k] = clone(value[k]);
  return copy;
};

// JSON with sorted object keys, so equal params always give the same key.
const stableKey = (value) =>
  JSON.stringify(value, (_k, v) => {
    if (typeof v === "bigint") return v.toString();
    if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)) {
      return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)));
    }
    return v;
  });

/**
 * Wraps a service object. `reads` maps method name -> TTL ms; those are cached by
 * `ns:method:args`. Every argument (user, roles, parent_id, ...) is part of the key, so
 * user-scoped reads never share entries. Any other method counts as a write and clears the
 * whole cache before and after it runs, unless listed in `pure` (no DB writes).
 * Methods keep calling the raw service via `this`, so inner calls are never served stale.
 */
const wrapService = (service, { ns, reads = {}, pure = [] }) => {
  const wrapped = {};
  for (const [name, fn] of Object.entries(service)) {
    if (typeof fn !== "function" || pure.includes(name)) {
      wrapped[name] = typeof fn === "function" ? fn.bind(service) : fn;
    } else if (name in reads) {
      wrapped[name] = async (...args) => {
        const key = `${ns}:${name}:${stableKey(args)}`;
        const hit = get(key);
        if (hit) return clone(hit.value);
        const startedAt = generation;
        const value = await fn.apply(service, args);
        if (startedAt === generation) set(key, { value: clone(value) }, reads[name]);
        return value;
      };
    } else {
      wrapped[name] = (...args) => {
        invalidatePrefix("");
        const result = fn.apply(service, args);
        if (result && typeof result.then === "function") return result.finally(() => invalidatePrefix(""));
        invalidatePrefix("");
        return result;
      };
    }
  }
  return wrapped;
};

module.exports = { get, set, invalidatePrefix, wrapService, clone, stableKey, MAX_ENTRIES };
