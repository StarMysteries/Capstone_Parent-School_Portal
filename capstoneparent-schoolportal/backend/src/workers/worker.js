// Standalone background worker: `npm run worker`. Reads durable jobs from pgmq and runs them.
// Email and file queues have their own runner, so slow file jobs never delay emails.
const path = require("path");
const dotenv = require("dotenv");

// Match server.js (backend/.env) and fall back to root .env for local runs; platform env vars win.
dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const prisma = require("../config/database");
const queue = require("../services/queue.service");
const { createQueueRunner } = require("./runner");
const { emailHandlers, fileHandlers } = require("./handlers");

const int = (name, fallback) => {
  const value = Number.parseInt(process.env[name], 10);
  return Number.isInteger(value) && value > 0 ? value : fallback;
};

const startWorker = () => {
  const runners = [
    createQueueRunner({
      queueName: queue.QUEUES.EMAIL,
      queue,
      handlers: emailHandlers,
      concurrency: int("WORKER_EMAIL_CONCURRENCY", 3),
      pollIntervalMs: int("WORKER_EMAIL_POLL_MS", 1000),
      visibilityTimeoutSeconds: int("WORKER_EMAIL_VT_SECONDS", 30),
      maxAttempts: int("WORKER_MAX_ATTEMPTS", 5),
    }),
    createQueueRunner({
      queueName: queue.QUEUES.FILES,
      queue,
      handlers: fileHandlers,
      concurrency: int("WORKER_FILE_CONCURRENCY", 2),
      pollIntervalMs: int("WORKER_FILE_POLL_MS", 2000),
      visibilityTimeoutSeconds: int("WORKER_FILE_VT_SECONDS", 120),
      maxAttempts: int("WORKER_MAX_ATTEMPTS", 5),
    }),
  ];
  runners.forEach((runner) => runner.start());
  console.log("[worker] started: email_notifications, file_processing");

  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`[worker] ${signal} received, finishing active jobs`);
    await Promise.all(runners.map((runner) => runner.stop()));
    await prisma.$disconnect();
    console.log("[worker] stopped");
    process.exit(0);
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
};

if (require.main === module) startWorker();

module.exports = { startWorker };
