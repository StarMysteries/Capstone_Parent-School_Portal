// Loaded on first use so modules that only import this file (storage helpers, tests of pure
// code) do not open a database connection.
const defaultDb = () => require("../config/database");

// Thin wrapper over pgmq. Every call is a parameterised raw query, so it also runs inside a
// Prisma transaction: pass the `tx` client and the message commits or rolls back with your writes.
const QUEUES = Object.freeze({
  EMAIL: "email_notifications",
  FILES: "file_processing",
});

const toNumber = (value) => (typeof value === "bigint" ? Number(value) : Number(value));

/** Adds a message; returns its id. `tx` makes the enqueue part of the caller's transaction. */
const enqueue = async (queueName, payload, { delaySeconds = 0, tx } = {}) => {
  const rows = await (tx ?? defaultDb()).$queryRaw`
    SELECT * FROM pgmq.send(${queueName}::text, ${JSON.stringify(payload)}::jsonb, ${delaySeconds}::integer)`;
  return toNumber(rows[0].send);
};

/** Reads up to `batchSize` messages and hides them from other readers for the visibility timeout. */
const readMessages = async (
  queueName,
  { visibilityTimeoutSeconds = 30, batchSize = 5 } = {},
  db,
) => {
  const rows = await (db ?? defaultDb()).$queryRaw`
    SELECT msg_id, read_ct, enqueued_at, vt, message
    FROM pgmq.read(${queueName}::text, ${visibilityTimeoutSeconds}::integer, ${batchSize}::integer)`;
  return rows.map((row) => ({
    msg_id: toNumber(row.msg_id),
    read_ct: toNumber(row.read_ct),
    enqueued_at: row.enqueued_at,
    vt: row.vt,
    message: row.message,
  }));
};

/** Deletes a message after it was handled successfully. */
const ackMessage = async (queueName, msgId, db) => {
  const rows = await (db ?? defaultDb()).$queryRaw`SELECT pgmq.delete(${queueName}::text, ${msgId}::bigint) AS ok`;
  return rows[0].ok === true;
};

/** Moves a permanently failed message to the queue's archive table (kept for inspection). */
const archiveMessage = async (queueName, msgId, db) => {
  const rows = await (db ?? defaultDb()).$queryRaw`SELECT pgmq.archive(${queueName}::text, ${msgId}::bigint) AS ok`;
  return rows[0].ok === true;
};

/** Makes a message invisible for `offsetSeconds` from now: used for retry backoff and long jobs. */
const extendVisibility = async (queueName, msgId, offsetSeconds, db) => {
  await (db ?? defaultDb()).$queryRaw`
    SELECT msg_id FROM pgmq.set_vt(${queueName}::text, ${msgId}::bigint, ${Math.max(0, Math.ceil(offsetSeconds))}::integer)`;
};

module.exports = { QUEUES, enqueue, readMessages, ackMessage, archiveMessage, extendVisibility };
