// Client for the Python sound worker (worker/ in this repo, deployed on Modal or anywhere).
import { ApiError } from "./http.js";

export async function analyzeTracks(worker, ids) {
  if (!ids.length) return { results: [], errors: {} };
  let res;
  try {
    res = await fetch(`${worker.url}/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${worker.token}` },
      body: JSON.stringify({ ids: ids.map(Number) }),
      signal: AbortSignal.timeout(240_000),
    });
  } catch (err) {
    throw new ApiError(504, "worker_unreachable", `The sound worker didn't answer (${err.name === "TimeoutError" ? "timed out" : "unreachable"}).`);
  }
  if (res.status === 401) throw new ApiError(502, "worker_auth", "The sound worker rejected our token. Check SOUND_WORKER_TOKEN matches on both sides.");
  if (!res.ok) throw new ApiError(502, "worker_error", `The sound worker returned HTTP ${res.status}.`);
  const body = await res.json().catch(() => null);
  if (!body || !Array.isArray(body.results)) throw new ApiError(502, "worker_error", "The sound worker sent an unreadable answer.");
  return body;
}
