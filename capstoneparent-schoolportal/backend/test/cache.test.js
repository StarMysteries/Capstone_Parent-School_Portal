const test = require("node:test");
const assert = require("node:assert/strict");
const cache = require("../src/utils/cache");
const { clampLimit } = require("../src/utils/pagination");

test("ttl expiry", async () => {
  cache.set("t:a", 1, 20);
  assert.equal(cache.get("t:a"), 1);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(cache.get("t:a"), undefined);
});

test("invalidatePrefix removes only matching keys", () => {
  cache.set("x:1", 1, 5000);
  cache.set("x:2", 2, 5000);
  cache.set("y:1", 3, 5000);
  cache.invalidatePrefix("x:");
  assert.equal(cache.get("x:1"), undefined);
  assert.equal(cache.get("x:2"), undefined);
  assert.equal(cache.get("y:1"), 3);
  cache.invalidatePrefix("");
});

test("wrapService caches per args, clones, and clears on write", async () => {
  let calls = 0;
  const svc = wrap();
  function wrap() {
    const raw = {
      async list(args) { calls += 1; return { rows: [args.user.user_id], when: new Date(0) }; },
      async create() { return true; },
      pure() { return 1; },
    };
    return cache.wrapService(raw, { ns: "w", reads: { list: 5000 }, pure: ["pure"] });
  }
  const a = { user: { user_id: 1, role: "Parent" }, page: 1 };
  const first = await svc.list(a);
  first.rows.push(99); // caller mutation must not leak
  const second = await svc.list({ page: 1, user: { role: "Parent", user_id: 1 } }); // key order irrelevant
  assert.deepEqual(second.rows, [1]);
  assert.ok(second.when instanceof Date);
  assert.equal(calls, 1);
  await svc.list({ user: { user_id: 2, role: "Parent" }, page: 1 }); // other user: no shared entry
  assert.equal(calls, 2);
  await svc.create();
  await svc.list(a);
  assert.equal(calls, 3);
  assert.equal(svc.pure(), 1);
});

test("read started before a write is not cached", async () => {
  let release;
  const raw = {
    read: () => new Promise((r) => { release = r; }),
    write: async () => {},
  };
  const svc = cache.wrapService(raw, { ns: "g", reads: { read: 5000 } });
  const p = svc.read();
  await svc.write();
  release("stale");
  assert.equal(await p, "stale");
  assert.equal(cache.get("g:read:[]"), undefined);
});

test("bounded size", () => {
  for (let i = 0; i < cache.MAX_ENTRIES + 50; i++) cache.set(`b:${i}`, i, 5000);
  assert.equal(cache.get("b:0"), undefined);
  cache.invalidatePrefix("");
});

test("clampLimit", () => {
  assert.equal(clampLimit("abc"), 10);
  assert.equal(clampLimit(5000), 1000);
  assert.equal(clampLimit("25"), 25);
  assert.equal(clampLimit(5000, 100000), 5000);
});
