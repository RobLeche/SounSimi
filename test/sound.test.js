import { test } from "node:test";
import assert from "node:assert/strict";
import { camelot, compare, keyCompat, soundWhy, tempoSim } from "../server/similarity.js";
import { soundCheck } from "../server/sound.js";

test("Camelot codes match the DJ wheel", () => {
  assert.equal(camelot(0, 1).code, "8B"); // C major
  assert.equal(camelot(9, 0).code, "8A"); // A minor
  assert.equal(camelot(7, 1).code, "9B"); // G major
  assert.equal(camelot(4, 0).code, "9A"); // E minor
  assert.equal(camelot(11, 1).code, "1B"); // B major
  assert.equal(camelot(5, 1).code, "7B"); // F major
});

test("key and tempo compatibility", () => {
  assert.equal(keyCompat({ key: 9, mode: 0 }, { key: 0, mode: 1 }), 0.85); // relative keys
  assert.equal(keyCompat({ key: 9, mode: 0 }, { key: 4, mode: 0 }), 0.85); // 8A → 9A
  assert.equal(keyCompat({ key: 9, mode: 0 }, { key: 1, mode: 1 }), 0.2);
  assert.equal(tempoSim(124, 124), 1);
  assert.ok(tempoSim(70, 140) > 0.99, "double time counts as a match");
  assert.equal(tempoSim(100, 130), 0);
});

const unit = (i, n = 512) => Array.from({ length: n }, (_, j) => (j === i ? 1 : 0));
const mix = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);
const prof = (i, n = 10) => Array.from({ length: n }, (_, j) => (j === i ? 0.8 : 0.2 / (n - 1)));
const feat = (id, artistId, clap, extra = {}) => ({
  deezer_id: id, title: `T${id}`, artist: `A${artistId}`, deezer_artist_id: artistId, artwork: null,
  bpm: 120, key: 9, mode: 0, key_strength: 0.8, energy: 0.6, chroma: Array(12).fill(0.3), clap,
  aspects: { vocals: prof(2), beat: prof(0), genre: prof(4, 20), mood: prof(3, 9), instruments: prof(3) },
  labels: { vocals: ["female vocals"], beat: ["four-on-the-floor kick drum"] }, analyzer: "test", ...extra,
});

test("compare: closer audio scores higher, and the reason uses only measured facts", () => {
  const seed = feat(1, 1, unit(0));
  const close = feat(2, 2, mix(unit(0), unit(1), 0.2));
  const far = feat(3, 3, unit(5), { bpm: 90, key: 1, mode: 1, aspects: { vocals: prof(3), beat: prof(1), genre: prof(1, 20), mood: prof(0, 9), instruments: prof(0) } });
  const a = compare(seed, close);
  const b = compare(seed, far);
  assert.ok(a.overall > b.overall + 0.3, `${a.overall} vs ${b.overall}`);
  assert.match(soundWhy(seed, close, a), /female vocals/);
  assert.match(soundWhy(seed, close, a), /120 BPM/);
  assert.doesNotMatch(soundWhy(seed, far, b), /BPM|female/);
});

test("soundCheck: analyzes only unseen tracks, saves them, and ranks by sound", async () => {
  const db = new Map([[10, feat(10, 1, unit(0))], [20, feat(20, 2, unit(9))]]); // seed + one known far track
  const workerAsked = [];
  const saved = [];
  const cfg = { db: { url: "https://db.test", key: "sb_secret_x" }, worker: { url: "https://worker.test", token: "t" } };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
    if (url.host === "db.test" && url.pathname.endsWith("/track_features") && (init.method || "GET") === "GET") {
      const ids = url.searchParams.get("deezer_id").match(/\d+/g).map(Number);
      return json(ids.filter((i) => db.has(i)).map((i) => ({ ...db.get(i), clap: JSON.stringify(db.get(i).clap) })));
    }
    if (url.host === "db.test" && init.method === "POST" && url.pathname.endsWith("/track_features")) {
      for (const r of JSON.parse(init.body)) { saved.push(r.deezer_id); db.set(r.deezer_id, { ...r, clap: JSON.parse(r.clap) }); }
      return new Response(null, { status: 201 });
    }
    if (url.pathname.endsWith("/rpc/nearest_tracks")) return json([]);
    if (url.host === "worker.test") {
      const { ids } = JSON.parse(init.body);
      workerAsked.push(...ids);
      return json({ results: ids.filter((i) => i !== 40).map((i) => feat(i, i === 31 ? 1 : i, i === 30 ? mix(unit(0), unit(1), 0.1) : unit(7))), errors: { 40: "no preview" } });
    }
    throw new Error(`unexpected ${url}`);
  };
  const rec = {
    query: { song: "Seed", artist: "A1", deezerId: 10 },
    matches: [], sameArtistMatches: [],
    pool: {
      seedArtistId: 1,
      others: [20, 30, 40].map((id) => ({ deezerId: id, song: `T${id}`, artist: `A${id}`, listen: 70, sources: ["lastfm"] })),
      same: [{ deezerId: 31, song: "T31", artist: "A1", listen: 60, sources: ["deezer-top"] }],
    },
  };
  const out = await soundCheck(cfg, rec);
  assert.deepEqual(workerAsked.sort(), [30, 31, 40], "known tracks are not re-analyzed");
  assert.deepEqual(saved.sort(), [30, 31]);
  assert.equal(out.matches[0].song, "T30", "the closest-sounding track ranks first");
  assert.equal(out.meta.failed, 1);
  assert.equal(out.query.sound.camelot, "8A");
  assert.equal(out.sameArtistMatches[0].song, "T31");
});
