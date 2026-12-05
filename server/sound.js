// Sound check: re-rank real candidates by how they actually sound.
//
//   1. Take the seed + its real candidates (Last.fm / Deezer) that have Deezer previews
//   2. Load measured features from Supabase; send only unseen tracks to the worker
//   3. Save new features, so every track is analyzed once, ever
//   4. Add close-sounding tracks from everything analyzed before (pgvector)
//   5. Score each one per aspect and blend with listening data
import { ApiError } from "./http.js";
import { getFeatures, nearest, saveFeatures } from "./supabase.js";
import { analyzeTracks } from "./worker.js";
import { compare, readout, soundWhy } from "./similarity.js";

const MAX_OTHERS = 30;
const MAX_SAME = 20;
const FROM_LIBRARY = 15;

function diverse(list, maxPerArtist, n) {
  const counts = new Map();
  const out = [];
  for (const x of list) {
    const k = x.artist.toLowerCase();
    if ((counts.get(k) || 0) >= maxPerArtist) continue;
    counts.set(k, (counts.get(k) || 0) + 1);
    out.push(x);
    if (out.length === n) break;
  }
  return out;
}

export async function soundCheck(cfg, rec) {
  const seedId = rec.query.deezerId;
  if (!seedId) throw new ApiError(422, "no_preview", "We can't hear this one: it has no Deezer preview.");
  const pool = rec.pool || { others: [], same: [] };
  const others = pool.others.slice(0, MAX_OTHERS);
  const same = pool.same.slice(0, MAX_SAME);
  const ids = [seedId, ...others.map((c) => c.deezerId), ...same.map((c) => c.deezerId)].map(String);

  // 1-3. Known features first; analyze only what's new.
  const known = new Map((await getFeatures(cfg.db, ids)).map((f) => [String(f.deezer_id), f]));
  const missing = ids.filter((id) => !known.has(id));
  let failed = 0;
  if (missing.length) {
    const { results, errors } = await analyzeTracks(cfg.worker, missing);
    failed = Object.keys(errors || {}).length;
    const fresh = results.filter((r) => r?.deezer_id && Array.isArray(r.clap) && r.clap.length === 512);
    await saveFeatures(cfg.db, fresh);
    fresh.forEach((f) => known.set(String(f.deezer_id), f));
  }
  const seed = known.get(String(seedId));
  if (!seed) throw new ApiError(502, "seed_failed", "We couldn't listen to this song's preview. Try again in a minute.");

  // 4. Library: the closest-sounding tracks we've analyzed for earlier searches.
  const libRows = await nearest(cfg.db, seed.clap, FROM_LIBRARY, ids.map(Number));
  const libFeatures = await getFeatures(cfg.db, libRows.map((r) => r.deezer_id));
  const seedArtist = seed.deezer_artist_id || pool.seedArtistId;
  const library = libFeatures
    .filter((f) => f.deezer_artist_id !== seedArtist)
    .map((f) => ({ deezerId: f.deezer_id, song: f.title, artist: f.artist, artwork: f.artwork, deezerUrl: `https://www.deezer.com/track/${f.deezer_id}`, listen: null, sources: ["library"] }));
  library.forEach((c) => known.set(String(c.deezerId), libFeatures.find((f) => f.deezer_id === c.deezerId)));

  // Keep the AI's reasons for tracks it already picked.
  const aiWhy = new Map([...rec.matches, ...rec.sameArtistMatches].filter((m) => m.deezerId).map((m) => [String(m.deezerId), m.why]));

  // 5. Score.
  const score = (c) => {
    const f = known.get(String(c.deezerId));
    if (!f) return null;
    const s = compare(seed, f);
    // Listening data still counts: people who play the seed also play this.
    const listen = c.listen == null ? null : (c.listen - 50) / 47;
    const blended = listen == null ? s.overall : 0.75 * s.overall + 0.25 * listen;
    return {
      song: c.song,
      artist: c.artist,
      artwork: c.artwork || f.artwork || null,
      deezerId: c.deezerId,
      deezerUrl: c.deezerUrl,
      sources: c.sources,
      matchScore: Math.max(1, Math.min(99, Math.round(blended * 100))),
      scores: s,
      sound: readout(f),
      why: aiWhy.get(String(c.deezerId)) || soundWhy(seed, f, s),
      measured: soundWhy(seed, f, s),
      fromLibrary: c.sources.includes("library"),
    };
  };
  const byScore = (a, b) => b.matchScore - a.matchScore;
  const otherScored = [...others, ...library].map(score).filter(Boolean).sort(byScore);
  const sameScored = same.map(score).filter(Boolean).sort(byScore);

  return {
    query: { ...rec.query, sound: readout(seed) },
    matches: diverse(otherScored, 1, 8),
    sameArtistMatches: sameScored.slice(0, 6),
    meta: {
      analyzed: ids.filter((id) => known.has(id)).length,
      newlyAnalyzed: missing.length - failed,
      failed,
      fromLibrary: library.length,
      analyzer: seed.analyzer,
      generatedAt: new Date().toISOString(),
    },
  };
}
