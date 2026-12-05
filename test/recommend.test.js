// Run with: npm test  (Node's built-in test runner, no extra packages)
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { recommend } from "../server/recommend.js";
import { findTrack } from "../server/sources/deezer.js";
import { trackUpstream } from "../server/http.js";

const artist = (id, name) => ({ id, name });
const SEED_ARTIST = artist(1, "Seed Artist");
const track = (id, title, a) => ({ id, type: "track", title, link: `https://deezer.test/${id}`, rank: 1000, artist: a, album: { title: "LP" } });
const SEED = track(10, "Seed Song", SEED_ARTIST);
const RADIO = [track(20, "Real One", artist(2, "Band Two")), track(21, "Real Two", artist(3, "Band Three")), track(22, "Real Three", artist(4, "Band Four"))];
const CATALOG = [SEED, track(11, "Seed B-Side", SEED_ARTIST), ...RADIO];

let geminiReply;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.host === "api.deezer.com") {
      if (url.pathname === "/search") {
        const words = url.searchParams.get("q").toLowerCase().split(/\s+/);
        return json({ data: CATALOG.filter((t) => words.every((w) => `${t.title} ${t.artist.name}`.toLowerCase().includes(w))) });
      }
      if (url.pathname === "/artist/1/radio") return json({ data: RADIO });
      if (url.pathname === "/artist/1/top") return json({ data: [SEED, CATALOG[1]] });
      if (url.pathname === "/artist/1/related") return json({ data: [] });
      if (url.pathname === "/fail") return json({ error: { code: 4, message: "Quota limit exceeded" } });
      return json({ data: [] });
    }
    if (url.host === "generativelanguage.googleapis.com") {
      return json({ candidates: [{ content: { parts: [{ text: JSON.stringify(geminiReply) }] } }] });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
});

test("Gemini can only pick from real candidates; invented ids are dropped", async () => {
  geminiReply = {
    query: { description: "test" },
    matches: [
      { id: "o1", why: "real", matchScore: 90, tags: {} },
      { id: "o999", why: "made-up song", matchScore: 99, tags: {} },
      { id: "invented", why: "made-up song", matchScore: 99, tags: {} },
    ],
    sameArtistMatches: [{ id: "o2", why: "wrong list", matchScore: 99, tags: {} }],
  };
  const cfg = { geminiKey: "k", lastfmKey: null, redis: null };
  const out = await recommend(cfg, "Seed Song", "Seed Artist");
  const realTitles = new Set(CATALOG.map((t) => t.title));
  for (const m of [...out.matches, ...out.sameArtistMatches]) {
    assert.ok(realTitles.has(m.song), `"${m.song}" is not a real candidate`);
    assert.notEqual(m.why, "made-up song");
  }
  assert.equal(out.matches[0].why, "real");
  assert.ok(!out.sameArtistMatches.some((m) => m.why === "wrong list"), "an other-artist id can't land in the same-artist list");
});

test("a title made only of brackets doesn't match an arbitrary track", async () => {
  globalThis.fetch = async () => json({ data: CATALOG }); // search returns the whole catalog
  assert.equal(await findTrack("(Interlude)", "Seed Artist"), null);
  assert.equal((await findTrack("Seed Song", "Seed Artist"))?.deezerId, 10);
});

test("upstream failures are counted so partial results get a short cache", async () => {
  const run = await trackUpstream(async () => {
    const { getTrack } = await import("../server/sources/deezer.js");
    globalThis.fetch = async () => json({ error: { code: 4, message: "Quota limit exceeded" } });
    return getTrack("1");
  });
  assert.equal(run.value, null);
  assert.equal(run.failures, 1);
});
