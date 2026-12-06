// Polling loop for one pgmq queue. Queue operations and handlers are injected so the loop is
// testable without a database. Delivery is at-least-once: a message is deleted only after its
// handler returns, so handlers must be idempotent.
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const backoffSeconds = (readCount, { baseSeconds = 5, maxSeconds = 600 } = {}) =>
  Math.min(maxSeconds, baseSeconds * 2 ** Math.max(0, readCount - 1));

const createQueueRunner = ({
  queueName,
  queue, // { readMessages, ackMessage, archiveMessage, extendVisibility }
  handlers, // { [type]: async (data, ctx) => void }
  concurrency = 2,
  pollIntervalMs = 2000,
  visibilityTimeoutSeconds = 60,
  maxAttempts = 5,
  backoff = {},
  log = console,
}) => {
  let running = false;
  const active = new Set();
  let loop = null;

  // Keeps a long job invisible to other workers by renewing the visibility timeout.
  const startHeartbeat = (msgId) => {
    const timer = setInterval(() => {
      queue
        .extendVisibility(queueName, msgId, visibilityTimeoutSeconds)
        .catch((error) => log.error(`[worker:${queueName}] heartbeat failed for ${msgId}: ${error.message}`));
    }, (visibilityTimeoutSeconds * 1000) / 2);
    timer.unref?.();
    return () => clearInterval(timer);
  };

  const fail = async (msg, reason) => {
    if (msg.read_ct >= maxAttempts) {
      log.error(`[worker:${queueName}] archiving ${msg.msg_id} after ${msg.read_ct} attempts: ${reason}`);
      await queue.archiveMessage(queueName, msg.msg_id);
      return "archived";
    }
    const delay = backoffSeconds(msg.read_ct, backoff);
    log.warn(`[worker:${queueName}] ${msg.msg_id} failed (attempt ${msg.read_ct}), retry in ${delay}s: ${reason}`);
    await queue.extendVisibility(queueName, msg.msg_id, delay);
    return "retry";
  };

  const handle = async (msg) => {
    const { type, jobId, data } = msg.message ?? {};
    const handler = handlers[type];
    if (!handler) return fail({ ...msg, read_ct: maxAttempts }, `unknown job type "${type}"`);
    const stopHeartbeat = startHeartbeat(msg.msg_id);
    try {
      await handler(data, {
        jobId,
        msgId: msg.msg_id,
        attempt: msg.read_ct,
        extendVisibility: (seconds) => queue.extendVisibility(queueName, msg.msg_id, seconds),
      });
    } catch (error) {
      stopHeartbeat();
      return fail(msg, error.message);
    }
    stopHeartbeat();
    await queue.ackMessage(queueName, msg.msg_id);
    return "done";
  };

  const track = (msg) => {
    const job = handle(msg)
      .catch((error) => log.error(`[worker:${queueName}] ${msg.msg_id} bookkeeping failed: ${error.message}`))
      .finally(() => active.delete(job));
    active.add(job);
  };

  // One poll: fill free slots. Returns the number of messages picked up.
  const pollOnce = async () => {
    const free = concurrency - active.size;
    if (free <= 0) return 0;
    const messages = await queue.readMessages(queueName, { visibilityTimeoutSeconds, batchSize: free });
    messages.forEach(track);
    return messages.length;
  };

  const run = async () => {
    while (running) {
      let picked = 0;
      try {
        picked = await pollOnce();
      } catch (error) {
        log.error(`[worker:${queueName}] poll failed: ${error.message}`);
      }
      if (running && picked === 0) await sleep(pollIntervalMs);
    }
  };

  return {
    start() {
      if (running) return;
      running = true;
      loop = run();
    },
    // Stops polling, then waits for in-flight jobs to finish.
    async stop() {
      running = false;
      await loop;
      await Promise.allSettled([...active]);
    },
    pollOnce,
    get activeCount() {
      return active.size;
    },
  };
};

module.exports = { createQueueRunner, backoffSeconds };
