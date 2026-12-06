// Logs "[timing] METHOD route status ms" for requests slower than TIMING_LOG_MIN_MS (default 300),
// so slow routes can be found in the deployment logs. Set TIMING_LOG_MIN_MS=0 to log every request.
const requestTiming = (req, res, next) => {
  const minMs = Number(process.env.TIMING_LOG_MIN_MS ?? 300);
  const start = process.hrtime.bigint();
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    if (ms < minMs) return;
    const route = `${req.baseUrl}${req.route?.path ?? ""}` || req.path;
    console.log(`[timing] ${req.method} ${route} ${res.statusCode} ${ms.toFixed(0)}ms`);
  });
  next();
};

module.exports = requestTiming;
