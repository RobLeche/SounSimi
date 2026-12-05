// Minimal Supabase REST client for the track_features table (no SDK needed).
// Uses the secret (service) key, so it must only ever run on the server.
import { noteUpstreamFailure } from "./http.js";

const COLUMNS = "deezer_id,title,artist,deezer_artist_id,artwork,bpm,key,mode,key_strength,energy,brightness,onset_rate,pulse,chroma,clap,aspects,labels,analyzer";

function headers(db, extra = {}) {
  const h = { apikey: db.key, "Content-Type": "application/json", ...extra };
  // Legacy service_role keys are JWTs and go in Authorization too; new sb_secret_ keys don't.
  if (db.key.startsWith("eyJ")) h.Authorization = `Bearer ${db.key}`;
  return h;
}

async function call(db, path, init = {}) {
  try {
    const res = await fetch(`${db.url}/rest/v1/${path}`, { ...init, headers: headers(db, init.headers), signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      noteUpstreamFailure();
      console.error("[supabase]", res.status, (await res.text()).slice(0, 300));
      return null;
    }
    return res.status === 204 ? true : await res.json().catch(() => true);
  } catch (err) {
    noteUpstreamFailure();
    console.error("[supabase]", err.message);
    return null;
  }
}

// pgvector returns vectors as "[0.1,0.2,...]" strings.
const parseVec = (v) => (typeof v === "string" ? JSON.parse(v) : v);
const fromRow = (r) => ({ ...r, clap: parseVec(r.clap) });

export async function getFeatures(db, ids) {
  const list = [...new Set(ids.filter((id) => /^\d+$/.test(String(id))))];
  if (!list.length) return [];
  const rows = await call(db, `track_features?select=${COLUMNS}&deezer_id=in.(${list.join(",")})`);
  return Array.isArray(rows) ? rows.map(fromRow) : [];
}

export async function saveFeatures(db, rows) {
  if (!rows.length) return true;
  const body = rows.map((r) => {
    const row = {};
    for (const col of COLUMNS.split(",")) if (r[col] !== undefined) row[col] = r[col];
    row.clap = `[${r.clap.join(",")}]`;
    return row;
  });
  return call(db, "track_features?on_conflict=deezer_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(body),
  });
}

export async function nearest(db, clap, k, exclude) {
  const rows = await call(db, "rpc/nearest_tracks", {
    method: "POST",
    body: JSON.stringify({ query: `[${clap.join(",")}]`, k, exclude: exclude.map(Number) }),
  });
  return Array.isArray(rows) ? rows : [];
}
