// In-process fire-and-forget runner. Never throws, never blocks the caller.
// shortcut: jobs are lost on process restart and not shared across instances; move to a durable queue (e.g. BullMQ) if that matters.
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A job fails if it throws or resolves to `false` (emailUtil/deleteFileQuietly return false on failure).
const runOnce = async (fn) => {
  const result = await fn();
  if (result === false) throw new Error("job returned false");
};

const runInBackground = (label, fn, { retries = 1, retryDelayMs = 1000 } = {}) => {
  const attempt = async (left) => {
    try {
      await runOnce(fn);
    } catch (error) {
      if (left > 0) {
        await sleep(retryDelayMs);
        return attempt(left - 1);
      }
      console.error(`[backgroundJobs] ${label} failed: ${error.message}`);
    }
  };
  // Returned promise always resolves; callers may ignore it (tests await it).
  return attempt(retries);
};

module.exports = { runInBackground };
