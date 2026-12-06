// Checks the queue service against a real database: node backend/scripts/verify-pgmq.js
// Uses DATABASE_URL from backend/.env (use a dev database). It creates a throwaway queue, never
// touches email_notifications or file_processing, and drops the queue when it finishes.
require("dotenv").config({ path: require("path").join(__dirname, "../.env") });
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const prisma = require("../src/config/database");
const queue = require("../src/services/queue.service");

const name = `verify_${crypto.randomBytes(4).toString("hex")}`; // letters and digits only
const length = async () =>
  Number((await prisma.$queryRaw`SELECT queue_length FROM pgmq.metrics(${name}::text)`)[0].queue_length);
const archived = async () =>
  Number((await prisma.$queryRawUnsafe(`SELECT count(*) AS n FROM pgmq."a_${name}"`))[0].n);

const steps = [];
const step = async (label, fn) => {
  await fn();
  steps.push(label);
  console.log(`ok  ${label}`);
};

(async () => {
  let failed = false;
  try {
    await prisma.$executeRaw`SELECT pgmq.create(${name}::text)`;

    let id;
    await step("enqueue returns a numeric message id", async () => {
      id = await queue.enqueue(name, { hello: "world" });
      assert.equal(typeof id, "number");
      assert.equal(await length(), 1);
    });

    await step("readMessages returns the payload, read_ct 1, and hides it", async () => {
      const [msg] = await queue.readMessages(name, { visibilityTimeoutSeconds: 30, batchSize: 5 });
      assert.equal(msg.msg_id, id);
      assert.equal(msg.read_ct, 1);
      assert.deepEqual(msg.message, { hello: "world" });
      assert.deepEqual(await queue.readMessages(name, { visibilityTimeoutSeconds: 30 }), []);
    });

    await step("enqueue inside a rolled-back transaction leaves no message", async () => {
      const before = await length();
      await assert.rejects(
        prisma.$transaction(async (tx) => {
          await queue.enqueue(name, { rolled: "back" }, { tx });
          throw new Error("force rollback");
        }),
        /force rollback/,
      );
      assert.equal(await length(), before);
    });

    await step("enqueue inside a committed transaction is stored", async () => {
      const before = await length();
      await prisma.$transaction(async (tx) => {
        await queue.enqueue(name, { committed: true }, { tx });
      });
      assert.equal(await length(), before + 1);
    });

    await step("extendVisibility(0) makes the message readable again with read_ct 2", async () => {
      await queue.extendVisibility(name, id, 0);
      const msgs = await queue.readMessages(name, { visibilityTimeoutSeconds: 30, batchSize: 10 });
      const again = msgs.find((m) => m.msg_id === id);
      assert.ok(again, "message should be visible again");
      assert.equal(again.read_ct, 2);
    });

    await step("extendVisibility(60) keeps a message hidden", async () => {
      await queue.extendVisibility(name, id, 60);
      const msgs = await queue.readMessages(name, { visibilityTimeoutSeconds: 30, batchSize: 10 });
      assert.ok(!msgs.some((m) => m.msg_id === id));
    });

    await step("ackMessage deletes the message", async () => {
      assert.equal(await queue.ackMessage(name, id), true);
      await queue.extendVisibility(name, id, 0); // no-op on a deleted message
      const msgs = await queue.readMessages(name, { visibilityTimeoutSeconds: 1, batchSize: 10 });
      assert.ok(!msgs.some((m) => m.msg_id === id));
    });

    await step("archiveMessage moves a message to the archive table", async () => {
      const other = await queue.enqueue(name, { fail: true });
      await queue.readMessages(name, { visibilityTimeoutSeconds: 30, batchSize: 10 });
      const before = await archived();
      assert.equal(await queue.archiveMessage(name, other), true);
      assert.equal(await archived(), before + 1);
    });

    console.log(`\nAll ${steps.length} checks passed.`);
  } catch (error) {
    failed = true;
    console.error(`\nFAILED after ${steps.length} passing checks:\n`, error);
  } finally {
    try {
      await prisma.$executeRaw`SELECT pgmq.drop_queue(${name}::text)`;
    } catch (error) {
      console.error(`Could not drop test queue "${name}": ${error.message}`);
    }
    await prisma.$disconnect();
    process.exit(failed ? 1 : 0);
  }
})();
