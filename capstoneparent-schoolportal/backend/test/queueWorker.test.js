const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

// queue.service imports the Prisma singleton, which connects on load; swap in a fake.
const dbPath = require.resolve("../src/config/database");
const calls = [];
const fakeClient = (label) => ({
  $queryRaw: async (strings, ...values) => {
    calls.push({ label, sql: strings.join("?"), values });
    return [{ send: 42n, ok: true }];
  },
});
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakeClient("default") };

const queueService = require("../src/services/queue.service");
const { createQueueRunner, backoffSeconds } = require("../src/workers/runner");
const { encryptSecret, decryptSecret } = require("../src/utils/payloadCrypto");

const silent = { error() {}, warn() {}, log() {} };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const fakeQueue = (messages) => {
  const log = { acked: [], archived: [], extended: [] };
  return {
    log,
    readMessages: async () => messages.splice(0),
    ackMessage: async (_q, id) => log.acked.push(id),
    archiveMessage: async (_q, id) => log.archived.push(id),
    extendVisibility: async (_q, id, seconds) => log.extended.push([id, seconds]),
  };
};
const msg = (msg_id, read_ct, type = "ok") => ({ msg_id, read_ct, message: { type, jobId: `j${msg_id}`, data: {} } });
const runner = (queue, handlers, extra = {}) =>
  createQueueRunner({ queueName: "q", queue, handlers, log: silent, ...extra });

test("enqueue uses the transaction client when given and returns the message id", async () => {
  calls.length = 0;
  const id = await queueService.enqueue("email_notifications", { a: 1 }, { tx: fakeClient("tx") });
  assert.equal(id, 42);
  assert.equal(calls[0].label, "tx");
  assert.match(calls[0].sql, /pgmq\.send/);
  assert.equal(calls[0].values[1], '{"a":1}');
  await queueService.enqueue("file_processing", {});
  assert.equal(calls[1].label, "default");
});

test("successful job is acknowledged, not archived", async () => {
  const q = fakeQueue([msg(1, 1)]);
  const r = runner(q, { ok: async () => {} });
  await r.pollOnce();
  await r.stop();
  assert.deepEqual(q.log.acked, [1]);
  assert.deepEqual(q.log.archived, []);
});

test("failed job is retried later with exponential backoff and is not acknowledged", async () => {
  const q = fakeQueue([msg(1, 1), msg(2, 3)]);
  const r = runner(q, { ok: async () => { throw new Error("boom"); } }, { concurrency: 2 });
  await r.pollOnce();
  await r.stop();
  assert.deepEqual(q.log.acked, []);
  assert.deepEqual(q.log.extended.sort(), [[1, 5], [2, 20]]);
  assert.equal(backoffSeconds(20), 600);
});

test("job is archived after the maximum attempts; unknown job types are archived at once", async () => {
  const q = fakeQueue([msg(1, 5), msg(2, 1, "mystery")]);
  const r = runner(q, { ok: async () => { throw new Error("boom"); } }, { concurrency: 2, maxAttempts: 5 });
  await r.pollOnce();
  await r.stop();
  assert.deepEqual(q.log.archived.sort(), [1, 2]);
  assert.deepEqual(q.log.acked, []);
});

test("visibility timeout is renewed while a long job runs", async () => {
  const q = fakeQueue([msg(1, 1)]);
  const r = runner(q, { ok: () => wait(120) }, { visibilityTimeoutSeconds: 0.05 });
  await r.pollOnce();
  await r.stop();
  assert.ok(q.log.extended.length >= 2, "heartbeat should extend visibility");
  assert.deepEqual(q.log.acked, [1]);
});

test("stop waits for the active job and polls no more", async () => {
  const messages = [msg(1, 1)];
  const q = fakeQueue(messages);
  let finished = false;
  const r = runner(q, { ok: async () => { await wait(60); finished = true; } }, { pollIntervalMs: 5 });
  r.start();
  await wait(20);
  assert.equal(r.activeCount, 1);
  await r.stop();
  assert.equal(finished, true);
  assert.deepEqual(q.log.acked, [1]);
  messages.push(msg(2, 1));
  await wait(30);
  assert.equal(messages.length, 1, "no polling after stop");
});

test("free slots limit how many messages are read", async () => {
  let asked;
  const q = { ...fakeQueue([]), readMessages: async (_n, opts) => ((asked = opts.batchSize), []) };
  await runner(q, {}, { concurrency: 4 }).pollOnce();
  assert.equal(asked, 4);
});

test("payload secrets round trip, differ per call and fail when tampered", () => {
  process.env.JWT_SECRET = "test-secret";
  const a = encryptSecret("Temp#Pass1");
  assert.notEqual(a, encryptSecret("Temp#Pass1"));
  assert.equal(decryptSecret(a), "Temp#Pass1");
  assert.ok(!a.includes("Temp#Pass1"));
  const [iv, tag, data] = a.split(".");
  assert.throws(() => decryptSecret([iv, tag, Buffer.from("x").toString("base64")].join(".")));
});
