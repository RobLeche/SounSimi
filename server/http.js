import { AsyncLocalStorage } from "node:async_hooks";

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function sendJson(res, status, payload, headers = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(payload));
}

export function getQuery(req) {
  return Object.fromEntries(new URL(req.url || "/", "http://localhost").searchParams);
}

// Per-request record of upstream failures (rate limits, timeouts, 5xx), so a
// search that ran with missing sources isn't cached as if it were complete.
const upstream = new AsyncLocalStorage();
export const trackUpstream = (fn) => {
  const store = { failures: 0 };
  return upstream.run(store, async () => ({ value: await fn(), failures: store.failures }));
};
export function noteUpstreamFailure() {
  const store = upstream.getStore();
  if (store) store.failures++;
}

// Wrap a handler so thrown ApiErrors become JSON responses.
export function route(fn) {
  return async (req, res, env = process.env) => {
    try {
      await fn(req, res, env);
    } catch (err) {
      if (err instanceof ApiError) return sendJson(res, err.status, { error: err.message, code: err.code }, { "Cache-Control": "no-store" });
      if (err?.name === "TimeoutError") return sendJson(res, 504, { error: "An upstream music service took too long. Try again.", code: "timeout" }, { "Cache-Control": "no-store" });
      console.error("[api]", err);
      sendJson(res, 500, { error: "Unexpected server error.", code: "internal" }, { "Cache-Control": "no-store" });
    }
  };
}

export async function fetchJson(url, opts = {}, timeout = 8000) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeout) });
  const body = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, body };
}
