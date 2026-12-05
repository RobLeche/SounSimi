import { useCallback, useEffect, useRef, useState } from "react";
import { fetchConfig, fetchPopular, fetchRecommendations, fetchSound, loadRecent, previewUrl, saveRecent } from "./api.js";
import { readUrlState, shareResults, syncUrl, tracklistText } from "./lib/share.js";
import { completeSpotifyLogin, savePlaylist, startSpotifySave } from "./lib/spotify.js";
import { prepareAppleMusic, saveToAppleMusic } from "./lib/appleMusic.js";
import Artwork from "./components/Artwork.jsx";
import Crate from "./components/Crate.jsx";
import MatchCard, { MATCH_TAGS, SOURCE_LABELS } from "./components/MatchCard.jsx";
import SearchBox from "./components/SearchBox.jsx";
import TrackLinks from "./components/TrackLinks.jsx";
import Waveform from "./components/Waveform.jsx";
import { AppleMusicIcon, CheckIcon, CopyIcon, CrateIcon, PlusIcon, ShareIcon, SpinnerIcon, SpotifyIcon } from "./components/Icons.jsx";
import { crateKey, loadCrate, move, storeCrate, toCrateItem } from "./lib/crate.js";

const EXAMPLES = [
  { song: "Dreams", artist: "Fleetwood Mac" },
  { song: "Redbone", artist: "Childish Gambino" },
  { song: "Midnight City", artist: "M83" },
  { song: "Pink + White", artist: "Frank Ocean" },
];

const ERROR_HINTS = {
  not_found: "Pick the song from the list so we match the exact catalog entry.",
  network: "Check your connection, or start the app with `npm run dev` so the /api routes are available.",
  timeout: "One of the music services was slow. Trying again usually works.",
  slow_down: "Searches you've already run are cached and still load instantly.",
};

const STEER = [{ id: "all", label: "Everything" }, ...Object.entries(MATCH_TAGS).map(([id, label]) => ({ id, label }))];

// Measured aspects (from the sound check). Labels are what the chip says.
export const SOUND_ASPECTS = { sound: "Sound", vocals: "Vocals", beat: "Beat", genre: "Genre", mood: "Mood", harmony: "Harmony", tempo: "Tempo" };
const SOUND_STEER = [{ id: "all", label: "Everything" }, ...Object.entries(SOUND_ASPECTS).map(([id, label]) => ({ id, label }))];

// "Hears female vocals, four-on-the-floor kick drum, house music": the top reading per aspect.
function hears(labels) {
  const picks = ["vocals", "beat", "genre", "mood"].map((a) => labels?.[a]?.[0]).filter(Boolean);
  return picks.length ? picks.join(", ") : null;
}

// Measured steer: half the overall match, half the chosen aspect.
function soundSteered(list, steer) {
  if (!list || steer === "all") return list || [];
  const v = (m) => 0.5 * (m.scores?.overall ?? 0) + 0.5 * (m.scores?.[steer] ?? 0);
  return [...list].sort((a, b) => v(b) - v(a));
}

const HOW = [
  "Pick the exact song from the catalog, so we never guess which version you mean.",
  "We pull real candidates from Last.fm listening data and Deezer radio: tracks the same crowd actually plays.",
  "Each pick comes with the reason it fits, a 30-second preview, and a spot in your crate.",
];

function SkeletonSlot({ i }) {
  return (
    <div className="slot skeleton" style={{ "--i": i }} aria-hidden="true">
      <span className="slot-no mono">{String(i + 1).padStart(2, "0")}</span>
      <div className="sk sk-art" />
      <div className="sk-lines">
        <div className="sk sk-line" style={{ width: "45%" }} />
        <div className="sk sk-line" style={{ width: "25%" }} />
        <div className="sk sk-line" style={{ width: "80%" }} />
      </div>
    </div>
  );
}

function ChipRow({ label, items, onPick }) {
  if (!items.length) return null;
  return (
    <div className="chips">
      <span className="chips-label">{label}</span>
      <div className="chips-list">
        {items.map((ex) => (
          <button type="button" key={`${ex.song}-${ex.artist}`} className="chip" onClick={() => onPick(ex)}>
            {ex.song} <span>{ex.artist}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const playlistFrom = (results) => ({
  name: `SoundSimilar: ${results.query.song} – ${results.query.artist}`,
  description: `Songs with the same energy as "${results.query.song}" by ${results.query.artist}, found with SoundSimilar.`,
  tracks: [results.query, ...results.matches, ...results.sameArtistMatches].map((t) => ({ song: t.song, artist: t.artist })),
});

const cratePlaylist = (items) => ({
  name: `SoundSimilar crate · ${new Date().toLocaleDateString()}`,
  description: "A crate dug with SoundSimilar.",
  tracks: items.map((t) => ({ song: t.song, artist: t.artist })),
});

// Steer: picks that share the chosen quality move to the top, best match first.
function steered(list, steer) {
  if (!list || steer === "all") return list || [];
  const hit = list.filter((m) => m.tags?.[steer]);
  return [...hit, ...list.filter((m) => !m.tags?.[steer])];
}

export default function App() {
  const [current, setCurrent] = useState(() => readUrlState());
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState(() => readUrlState()?.tab || "other");
  const [recent, setRecent] = useState(loadRecent);
  const [popular, setPopular] = useState([]);
  const [config, setConfig] = useState({});
  const [playingUrl, setPlayingUrl] = useState(null);
  const [toast, setToast] = useState(null);
  const [saving, setSaving] = useState(null);
  const [progress, setProgress] = useState(0);
  const [steer, setSteer] = useState("all");
  const [sound, setSound] = useState(null); // { status: "loading" | "done" | "error", data?, error? }
  const [rankBy, setRankBy] = useState("sound");
  const soundAbort = useRef(null);
  const [crate, setCrate] = useState(loadCrate);
  const [crateOpen, setCrateOpen] = useState(false);
  const audioRef = useRef(null);
  const abortRef = useRef(null);
  const resultsRef = useRef(null);
  const toastTimer = useRef(null);

  const notify = useCallback((message, opts = {}) => {
    clearTimeout(toastTimer.current);
    setToast({ message, ...opts });
    toastTimer.current = setTimeout(() => setToast(null), opts.link ? 9000 : 4500);
  }, []);

  const search = useCallback(async ({ song, artist }, { push = true, tab = "other" } = {}) => {
    song = song?.trim();
    artist = artist?.trim();
    if (!song || !artist) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setCurrent({ song, artist });
    setLoading(true);
    setError(null);
    setResults(null);
    setActiveTab(tab);
    setSteer("all");
    soundAbort.current?.abort();
    setSound(null);
    audioRef.current?.pause();
    setPlayingUrl(null);
    if (push) syncUrl({ song, artist, tab });

    try {
      const data = await fetchRecommendations(song, artist, controller.signal);
      setResults(data);
      setCurrent({ song: data.query.song, artist: data.query.artist });
      syncUrl({ song: data.query.song, artist: data.query.artist, tab }, { replace: true });
      setRecent((cur) => saveRecent({ song: data.query.song, artist: data.query.artist }, cur));
      requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (err) {
      if (err.name !== "AbortError") setError({ message: err.message, code: err.code });
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  }, []);

  // Startup: config, popular list, return from Spotify login, shared links.
  useEffect(() => {
    let alive = true;
    fetchPopular().then((p) => alive && setPopular(p));
    fetchConfig().then(async (cfg) => {
      if (!alive) return;
      setConfig(cfg);
      if (!cfg.spotifyClientId) return;
      const params = new URLSearchParams(window.location.search);
      const returningFromSpotify = params.has("state") && (params.has("code") || params.has("error"));
      try {
        const done = await completeSpotifyLogin(cfg.spotifyClientId);
        // completeSpotifyLogin restored the pre-login URL — reload those results.
        const restored = returningFromSpotify && readUrlState();
        if (restored) search(restored, { push: false, tab: restored.tab });
        if (done?.pending) {
          setSaving("spotify");
          const r = await savePlaylist(done.token, done.pending);
          notify(`Saved ${r.added} songs to Spotify${r.missing ? ` (${r.missing} not found)` : ""}.`, { link: r.url, linkLabel: "Open playlist" });
        }
      } catch (err) {
        notify(err.message, { error: true });
      } finally {
        setSaving(null);
      }
    });

    const initial = readUrlState();
    if (initial) search(initial, { push: false, tab: initial.tab });

    const onPop = () => {
      const s = readUrlState();
      if (s) search(s, { push: false, tab: s.tab });
      else {
        abortRef.current?.abort();
        setResults(null);
        setCurrent(null);
        setError(null);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => {
      alive = false;
      window.removeEventListener("popstate", onPop);
      abortRef.current?.abort();
    };
  }, [search, notify]);

  useEffect(() => storeCrate(crate), [crate]);

  // Sound check: once listening-data results are in, ask the server to listen to the previews.
  const seedSong = results?.query.song;
  const seedArtist = results?.query.artist;
  useEffect(() => {
    if (!config.sound || !seedSong || !results?.query.deezerId) return;
    const ctrl = new AbortController();
    soundAbort.current = ctrl;
    setSound({ status: "loading" });
    fetchSound(seedSong, seedArtist, ctrl.signal)
      .then((data) => setSound({ status: "done", data }))
      .catch((err) => err.name !== "AbortError" && setSound({ status: "error", error: err.message }));
    return () => ctrl.abort();
  }, [config.sound, seedSong, seedArtist, results?.query.deezerId]);

  useEffect(() => {
    if (results && config.appleMusic) prepareAppleMusic().catch(() => {});
  }, [results, config.appleMusic]);

  const togglePreview = (url) => {
    const audio = audioRef.current;
    if (!audio || !url) return;
    if (playingUrl === url) {
      audio.pause();
      setPlayingUrl(null);
      return;
    }
    audio.src = url;
    audio.volume = 0.6;
    setProgress(0);
    audio.play().then(() => setPlayingUrl(url)).catch(() => {
      setPlayingUrl(null);
      notify("Preview isn't available for this track.", { error: true });
    });
  };

  const changeTab = (tab) => {
    setActiveTab(tab);
    if (results) syncUrl({ song: results.query.song, artist: results.query.artist, tab }, { replace: true });
  };

  const reset = () => {
    abortRef.current?.abort();
    audioRef.current?.pause();
    setPlayingUrl(null);
    setResults(null);
    setError(null);
    setCurrent(null);
    syncUrl(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const onShare = async () => {
    try {
      const how = await shareResults({ song: results.query.song, artist: results.query.artist, tab: activeTab });
      if (how === "copied") notify("Link copied — anyone who opens it sees these results.");
    } catch {
      notify("Couldn't copy the link.", { error: true });
    }
  };

  const onCopyList = async () => {
    try {
      await navigator.clipboard.writeText(tracklistText(results));
      notify("Tracklist copied. Paste it into TuneMyMusic or Soundiiz to import it into any streaming service.");
    } catch {
      notify("Couldn't copy the tracklist.", { error: true });
    }
  };

  const onSpotify = async (playlist = playlistFrom(results)) => {
    setSaving("spotify");
    try {
      const r = await startSpotifySave(config.spotifyClientId, playlist);
      notify(`Saved ${r.added} songs to Spotify${r.missing ? ` (${r.missing} not found)` : ""}.`, { link: r.url, linkLabel: "Open playlist" });
    } catch (err) {
      notify(err.message, { error: true });
    } finally {
      setSaving(null);
    }
  };

  const onApple = async (playlist = playlistFrom(results)) => {
    setSaving("apple");
    try {
      const r = await saveToAppleMusic(playlist);
      notify(`Saved ${r.added} songs to your Apple Music library${r.missing ? ` (${r.missing} not found)` : ""}.`);
    } catch (err) {
      notify(err?.message || "Apple Music sign-in was cancelled.", { error: true });
    } finally {
      setSaving(null);
    }
  };

  const inCrate = new Set(crate.map(crateKey));
  const toggleCrate = (track) => {
    const key = crateKey(track);
    setCrate((cur) => (cur.some((t) => crateKey(t) === key) ? cur.filter((t) => crateKey(t) !== key) : [...cur, toCrateItem(track, results?.query)]));
  };
  const addAllToCrate = () => {
    const fresh = list.filter((m) => !inCrate.has(crateKey(m)));
    setCrate((cur) => [...cur, ...fresh.map((m) => toCrateItem(m, results.query))]);
    notify(fresh.length ? `Added ${fresh.length} ${fresh.length === 1 ? "track" : "tracks"} to your crate.` : "These are all in your crate already.");
  };
  const onCopyCrate = async () => {
    try {
      await navigator.clipboard.writeText(`SoundSimilar crate\n\n${crate.map((t) => `${t.song} — ${t.artist}`).join("\n")}`);
      notify("Crate tracklist copied. Paste it into TuneMyMusic or Soundiiz to import it anywhere.");
    } catch {
      notify("Couldn't copy the tracklist.", { error: true });
    }
  };
  const clearCrate = () => {
    if (window.confirm(`Empty your crate? This removes ${crate.length} ${crate.length === 1 ? "track" : "tracks"}.`)) setCrate([]);
  };

  const soundData = sound?.status === "done" ? sound.data : null;
  const bySound = !!soundData && rankBy === "sound";
  const shown = bySound ? soundData : results;
  const rawList = activeTab === "other" ? shown?.matches : shown?.sameArtistMatches;
  const list = bySound ? soundSteered(rawList, steer) : steered(rawList, steer);
  const steerOptions = bySound ? SOUND_STEER : STEER;
  const canSteer = bySound || (rawList || []).some((m) => Object.values(m.tags || {}).some(Boolean));
  const steerHits = steer === "all" || bySound ? 0 : (rawList || []).filter((m) => m.tags?.[steer]).length;
  const seedSound = soundData?.query.sound;
  const changeRank = (next) => {
    setRankBy(next);
    setSteer("all");
  };
  const seedPreview = results ? previewUrl(results.query) : null;
  const seedPlaying = !!seedPreview && playingUrl === seedPreview;
  const popularChips = popular.length >= 3 ? popular.slice(0, 6) : EXAMPLES;
  const sourceNames = (results?.meta?.sources || []).map((s) => SOURCE_LABELS[s] || s);

  return (
    <div className="app">
      <div className="ambient" aria-hidden="true" />
      <audio
        ref={audioRef}
        onEnded={() => {
          setPlayingUrl(null);
          setProgress(0);
        }}
        onTimeUpdate={(e) => setProgress(e.currentTarget.duration ? e.currentTarget.currentTime / e.currentTarget.duration : 0)}
      />

      <header className="topbar">
        <button type="button" className="wordmark" onClick={reset} aria-label="SoundSimilar, start over">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
            <rect x="2" y="9" width="2.5" height="6" rx="1.25" /><rect x="7" y="5" width="2.5" height="14" rx="1.25" />
            <rect x="12" y="2" width="2.5" height="20" rx="1.25" /><rect x="17" y="7" width="2.5" height="10" rx="1.25" />
          </svg>
          SoundSimilar
        </button>
        <button type="button" className="btn btn-sm crate-btn" onClick={() => setCrateOpen(true)} aria-haspopup="dialog">
          <CrateIcon /> Crate <span className="mono count">{crate.length}</span>
        </button>
      </header>

      <main className="container">
        {!results && !loading && (
          <section className="intro">
            <h1>The next track, without the two hours of digging.</h1>
            <p className="lede">
              Drop in a song you love. Get real tracks with the same energy from other artists, plus deep cuts from the same one, each with a reason it fits. Free, no signup.
            </p>
          </section>
        )}

        <section className={`search glass ${results || loading ? "search-compact" : ""}`}>
          <SearchBox onPick={(t) => search(t)} busy={loading} initial={current} />
          {!results && !loading && (
            <>
              <ChipRow label="Recent" items={recent} onPick={(t) => search(t)} />
              <ChipRow label={popular.length >= 3 ? "Popular" : "Try"} items={popularChips} onPick={(t) => search(t)} />
            </>
          )}
        </section>

        {!results && !loading && !error && (
          <ol className="how">
            {HOW.map((text, i) => (
              <li key={i}>
                <span className="mono">{String(i + 1).padStart(2, "0")}</span>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        )}

        {error && (
          <div className="panel glass error rise" role="alert">
            <strong>That search didn't go through</strong>
            <p>{error.message}</p>
            {ERROR_HINTS[error.code] && <p className="muted small">{ERROR_HINTS[error.code]}</p>}
          </div>
        )}

        {loading && (
          <section className="results" aria-busy="true" aria-label="Digging for matches">
            <div className="list">{[0, 1, 2, 3].map((i) => <SkeletonSlot key={i} i={i} />)}</div>
          </section>
        )}

        {results && (
          <section ref={resultsRef} className="results">
            <div className="deck glass rise">
              <div className="deck-top">
                <Artwork track={results.query} size={96} playing={seedPlaying} onTogglePreview={() => togglePreview(seedPreview)} />
                <div className="deck-meta">
                  <p className="deck-label">Matching against</p>
                  <h2>{results.query.song}</h2>
                  <p className="deck-sub">
                    {results.query.artist}
                    {results.query.year ? <span className="mono"> · {results.query.year}</span> : null}
                    {results.query.genre ? ` · ${results.query.genre}` : ""}
                  </p>
                </div>
              </div>
              <Waveform
                seedText={`${results.query.song}${results.query.artist}`}
                src={seedPreview}
                playing={seedPlaying}
                progress={seedPlaying ? progress : 0}
                onToggle={() => togglePreview(seedPreview)}
                onSeek={(at) => {
                  const a = audioRef.current;
                  if (a?.duration) a.currentTime = at * a.duration;
                }}
                label={seedPlaying ? `Seek in the preview of ${results.query.song}` : `Play a 30-second preview of ${results.query.song}`}
              />
              {(seedSound || sound?.status === "loading") && (
                <div className="readouts" aria-live="polite">
                  {seedSound ? (
                    <>
                      {seedSound.bpm && <span className="mono">{seedSound.bpm} BPM</span>}
                      {seedSound.camelot && (
                        <span className="mono" title={seedSound.keyConfident ? "Key" : "Key (low confidence)"}>
                          {seedSound.camelot} · {seedSound.key}{seedSound.keyConfident ? "" : "?"}
                        </span>
                      )}
                      {hears(seedSound.labels) && <span className="hears">Hears {hears(seedSound.labels)}</span>}
                    </>
                  ) : (
                    <span className="listening"><SpinnerIcon /> Listening to the previews. The first check of a song takes up to a minute; after that it's instant.</span>
                  )}
                </div>
              )}
              {sound?.status === "error" && <p className="muted small deck-note">Sound check unavailable: {sound.error} Showing listening-data matches.</p>}
              {results.query.description && <p className="deck-desc">{results.query.description}</p>}
              <div className="deck-foot">
                <TrackLinks song={results.query.song} artist={results.query.artist} deezerUrl={results.query.deezerUrl} />
                <div className="toolbar">
                  <button type="button" className="btn btn-sm" onClick={onShare}><ShareIcon /> Share</button>
                  {config.spotifyClientId && (
                    <button type="button" className="btn btn-sm" onClick={() => onSpotify()} disabled={!!saving}>
                      {saving === "spotify" ? <SpinnerIcon /> : <SpotifyIcon />} Save list to Spotify
                    </button>
                  )}
                  {config.appleMusic && (
                    <button type="button" className="btn btn-sm" onClick={() => onApple()} disabled={!!saving}>
                      {saving === "apple" ? <SpinnerIcon /> : <AppleMusicIcon />} Save list to Apple Music
                    </button>
                  )}
                  <button type="button" className="btn btn-sm" onClick={onCopyList}><CopyIcon /> Copy tracklist</button>
                </div>
              </div>
            </div>

            {results.meta?.aiNotice && <p className="notice">{results.meta.aiNotice}</p>}

            {soundData && (
              <div className="rank-by" role="group" aria-label="Rank matches by">
                <span className="steer-label">Ranked by</span>
                <button type="button" className="chip chip-toggle" aria-pressed={rankBy === "sound"} onClick={() => changeRank("sound")}>How they sound</button>
                <button type="button" className="chip chip-toggle" aria-pressed={rankBy === "listeners"} onClick={() => changeRank("listeners")}>Who listens</button>
              </div>
            )}

            <div className="tabs" role="tablist" aria-label="Which matches">
              <button role="tab" aria-selected={activeTab === "other"} onClick={() => changeTab("other")}>
                Other artists <span className="mono">{shown.matches?.length || 0}</span>
              </button>
              <button role="tab" aria-selected={activeTab === "same"} onClick={() => changeTab("same")}>
                Similar by {results.query.artist} <span className="mono">{shown.sameArtistMatches?.length || 0}</span>
              </button>
            </div>

            <div className="list-head">
              {canSteer ? (
                <div className="steer" role="group" aria-label="Match on">
                  <span className="steer-label">Match on</span>
                  {steerOptions.map((s) => (
                    <button key={s.id} type="button" className="chip chip-toggle" aria-pressed={steer === s.id} onClick={() => setSteer(s.id)}>
                      {s.label}
                    </button>
                  ))}
                </div>
              ) : (
                <span />
              )}
              {list.length > 0 && (
                <button type="button" className="btn btn-sm btn-quiet" onClick={addAllToCrate}>
                  {list.every((m) => inCrate.has(crateKey(m))) ? <CheckIcon /> : <PlusIcon />} Add all to crate
                </button>
              )}
            </div>
            {steer !== "all" && bySound && (
              <p className="steer-note muted small" aria-live="polite">
                Sorted by {SOUND_ASPECTS[steer].toLowerCase()} first, measured from the previews.
              </p>
            )}
            {steer !== "all" && !bySound && (
              <p className="steer-note muted small" aria-live="polite">
                {steerHits ? `${steerHits} of ${rawList.length} share the ${MATCH_TAGS[steer].toLowerCase()}. They're at the top.` : `None of these share the ${MATCH_TAGS[steer].toLowerCase()} closely. Try another quality.`}
              </p>
            )}

            <div className="list" key={`${activeTab}-${steer}-${bySound}`}>
              {list.map((m, i) => (
                <MatchCard
                  key={`${m.song}-${m.artist}`}
                  match={m}
                  slot={i + 1}
                  steer={steer}
                  playing={!!previewUrl(m) && playingUrl === previewUrl(m)}
                  onTogglePreview={() => togglePreview(previewUrl(m))}
                  onExplore={(t) => search({ song: t.song, artist: t.artist })}
                  inCrate={inCrate.has(crateKey(m))}
                  onToggleCrate={() => toggleCrate(m)}
                />
              ))}
              {!list.length && <p className="muted">No matches in this list.</p>}
            </div>

            {bySound ? (
              <p className="footnote">
                Ranked by listening to {soundData.meta.analyzed} 30-second Deezer previews: an open-source audio model (CLAP) for overall sound, vocals, beat, genre and mood, plus measured tempo, key and energy.
                Listening data still counts for a quarter of each score.{soundData.meta.fromLibrary ? ` ${soundData.meta.fromLibrary} ${soundData.meta.fromLibrary === 1 ? "track" : "tracks"} came from earlier sound checks rather than listening data.` : ""}{" "}
                Tempo and key are estimates; vocals and beat are the model's best reading of a short clip.
              </p>
            ) : (
            <p className="footnote">
              Every track here is a real catalog entry{sourceNames.length ? `, found through ${sourceNames.join(" and ")}` : ""}.{" "}
              {results.meta?.model
                ? "Gemini ranked them and wrote the reasons, choosing only from that list, so it can't add songs that don't exist."
                : "They're ranked by listening data."}{" "}
              Matches come from what the same listeners play and what's known about each song.{config.sound ? " The sound check listens to the previews themselves." : " We don't analyze the audio itself yet."} Previews from Deezer.
            </p>
            )}
            <button type="button" className="btn btn-quiet" onClick={reset}>Start over</button>
          </section>
        )}
      </main>

      {crate.length > 0 && !crateOpen && (
        <button type="button" className="crate-dock glass" onClick={() => setCrateOpen(true)}>
          <CrateIcon /> <span>Crate</span> <span className="mono">{crate.length}</span>
          <span className="crate-dock-cta">Open</span>
        </button>
      )}

      {crateOpen && (
        <Crate
          items={crate}
          config={config}
          saving={saving}
          playingUrl={playingUrl}
          onTogglePreview={(t) => togglePreview(previewUrl(t))}
          onClose={() => setCrateOpen(false)}
          onMove={(from, to) => setCrate((cur) => move(cur, from, to))}
          onRemove={(i) => setCrate((cur) => cur.filter((_, j) => j !== i))}
          onClear={clearCrate}
          onCopy={onCopyCrate}
          onSpotify={() => onSpotify(cratePlaylist(crate))}
          onApple={() => onApple(cratePlaylist(crate))}
        />
      )}

      {toast && (
        <div className={`toast glass ${toast.error ? "toast-error" : ""}`} role="status">
          <span>{toast.message}</span>
          {toast.link && <a href={toast.link} target="_blank" rel="noreferrer">{toast.linkLabel || "Open"}</a>}
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setToast(null)}>×</button>
        </div>
      )}
    </div>
  );
}
