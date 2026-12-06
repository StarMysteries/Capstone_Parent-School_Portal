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

test("falsy results (null, 0, '', false, []) are cache hits", async () => {
  for (const falsy of [null, 0, "", false, []]) {
    let calls = 0;
    const svc = cache.wrapService({ read: async () => { calls += 1; return falsy; } }, { ns: "f", reads: { read: 5000 } });
    await svc.read();
    assert.deepEqual(await svc.read(), falsy);
    assert.equal(calls, 1);
    cache.invalidatePrefix("");
  }
});

test("clone keeps Decimal, Date, Buffer and typed arrays intact and independent", () => {
  const { Decimal } = require("@prisma/client/runtime/library");
  const src = { fine: new Decimal("12.50"), at: new Date(5), buf: Buffer.from("ab"), u8: new Uint8Array([1, 2]), big: 3n, n: null };
  const copy = cache.clone(src);
  assert.ok(copy.fine instanceof Decimal);
  assert.equal(copy.fine.toFixed(2), "12.50");
  assert.equal(copy.fine.plus(1).toString(), "13.5");
  assert.notEqual(copy.fine, src.fine);
  assert.ok(copy.at instanceof Date && copy.at !== src.at);
  assert.ok(Buffer.isBuffer(copy.buf) && copy.buf !== src.buf);
  copy.buf[0] = 0;
  assert.equal(src.buf[0], 97);
  assert.ok(copy.u8 instanceof Uint8Array);
  assert.deepEqual([...copy.u8], [1, 2]);
  assert.equal(copy.big, 3n);
});

test("methods in pure never clear the cache; others do", async () => {
  const svc = cache.wrapService(
    { read: async () => 1, ping: async () => 2, write: async () => 3 },
    { ns: "p", reads: { read: 5000 }, pure: ["ping"] },
  );
  await svc.read();
  await svc.ping();
  assert.equal(cache.get('p:read:[]').value, 1);
  await svc.write();
  assert.equal(cache.get('p:read:[]'), undefined);
});

// Static guard: a write mislisted as read/pure would leave stale data (no invalidation).
test("service wiring: listed methods exist, are disjoint, and read/pure bodies have no DB writes", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const dir = path.join(__dirname, "../src/services");
  const WRITE = /\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(|\$transaction|\$execute|queue\w*\(/;
  // Auth pure methods write only OTP/device/reset-token tables, which no cached read returns.
  const allowWrites = { "auth.service.js": ["login", "sendOTP", "verifyOTP", "forgotPassword", "getResetPasswordInfo"] };
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".service.js"))) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    const m = src.match(/wrapService\([^,]+,\s*\{([\s\S]*)\}\);?\s*$/);
    if (!m) continue;
    const reads = [...((m[1].match(/reads:\s*\{([^}]*)\}/) || [, ""])[1]).matchAll(/"?(\w+)"?\s*:/g)].map((x) => x[1]);
    const pure = [...((m[1].match(/pure:\s*\[([^\]]*)\]/) || [, ""])[1]).matchAll(/"(\w+)"/g)].map((x) => x[1]);
    assert.deepEqual(reads.filter((r) => pure.includes(r)), [], `${f}: read also in pure`);
    const lines = src.split("\n");
    const starts = [];
    lines.forEach((l, i) => { const mm = l.match(/^  (?:async\s+)?(\w+)\s*\(/); if (mm) starts.push([mm[1], i]); });
    for (const name of [...reads, ...pure]) {
      const k = starts.findIndex((s) => s[0] === name);
      assert.ok(k >= 0, `${f}: ${name} not found`);
      if ((allowWrites[f] || []).includes(name)) continue;
      const body = lines.slice(starts[k][1], (starts[k + 1] || [0, lines.length])[1]);
      const bad = body.find((l) => WRITE.test(l));
      assert.equal(bad, undefined, `${f}: ${name} writes: ${bad}`);
    }
  }
});
