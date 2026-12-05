const { test } = require("node:test");
const assert = require("node:assert/strict");
const { runInBackground } = require("../src/utils/backgroundJobs");

const opts = { retryDelayMs: 1 };
const silence = () => {
  const orig = console.error;
  const logs = [];
  console.error = (m) => logs.push(m);
  return { logs, restore: () => (console.error = orig) };
};

test("success runs once", async () => {
  let n = 0;
  await runInBackground("ok", async () => { n++; return true; }, opts);
  assert.equal(n, 1);
});

test("retries once after throw then succeeds, no log", async () => {
  const s = silence();
  let n = 0;
  await runInBackground("flaky", async () => { if (++n === 1) throw new Error("x"); }, opts);
  s.restore();
  assert.equal(n, 2);
  assert.equal(s.logs.length, 0);
});

test("false result retries then logs, never throws", async () => {
  const s = silence();
  let n = 0;
  await runInBackground("bad", async () => { n++; return false; }, opts);
  s.restore();
  assert.equal(n, 2);
  assert.match(s.logs[0], /bad failed/);
});

test("sync throw swallowed; caller not blocked", async () => {
  const s = silence();
  const p = runInBackground("sync", () => { throw new Error("boom"); }, opts);
  assert.ok(p instanceof Promise);
  await p;
  s.restore();
  assert.match(s.logs[0], /boom/);
});

test("returns before slow job finishes when not awaited", async () => {
  let done = false;
  runInBackground("slow", () => new Promise((r) => setTimeout(() => { done = true; r(); }, 20)), opts);
  assert.equal(done, false);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(done, true);
});
