# SoundSimilar

Drop in a song you love and get **real** tracks with the same energy, each with a reason it fits. Built for DJs and diggers who are tired of radio handing back the same songs. Free, no signup.

- **6 matches by other artists** and **5 deep cuts by the same artist**
- **Match on**: steer the list toward picks that share the sound, instruments, mood, energy or lyrics
- **Crate**: keep tracks across searches, reorder them, and save the crate to Spotify, Apple Music or a copied tracklist. Stored in the browser, no account
- 30-second previews, and the seed track's waveform drawn from its preview
- Links to Spotify, Apple Music, YouTube Music and Deezer
- **Shareable links**: every result page has its own URL (`?song=…&artist=…`)

- **Sound check** (optional): listens to the 30-second previews with open-source models and re-ranks the matches by how they actually sound: overall sound, vocals, beat, genre, mood, harmony, tempo. Shows BPM and key (Camelot) on every track. See [Sound check](#sound-check).

Without the sound check, matches come from what the same listeners play (Last.fm, Deezer) and what Gemini knows about each song, and the site says so.

## How it finds real songs (not made-up ones)

```
 your pick ──► Deezer (resolve the exact track)
                 │
                 ├─► Last.fm track.getSimilar      "listeners who play X also play Y"
                 ├─► Deezer artist radio            similar-sounding mix
                 ├─► Deezer related artists → top tracks
                 └─► Deezer + Last.fm artist top tracks (for deep cuts)
                          │
                          ▼
             ~40 real candidate tracks (each has an id)
                          │
                          ▼
   Gemini ranks + explains them ── it can ONLY return ids from the list,
                                    so it can't invent songs
```

- With **no Gemini key** (or once the free quota runs out), the app still works. It ranks by listening data and shows a notice instead of failing.
- For very obscure songs with no listening data, Gemini suggests songs, and **only those found on Deezer are kept**.

## Setup

```bash
npm install
cp .env.example .env   # fill in keys
npm run dev            # → http://127.0.0.1:5173
npm test               # Node's built-in test runner, no extra packages
```

| Variable | Needed? | Where to get it |
|---|---|---|
| `GEMINI_API_KEY` | For AI explanations | <https://aistudio.google.com/apikey> (free) |
| `LASTFM_API_KEY` | Strongly recommended | <https://www.last.fm/api/account/create> (free, instant) |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Optional cache | Vercel → Storage → **Upstash for Redis** (free tier). Added automatically when connected |
| `SPOTIFY_CLIENT_ID` | Optional | <https://developer.spotify.com/dashboard> |
| `SOUND_WORKER_URL`, `SOUND_WORKER_TOKEN` | Optional (sound check) | Deploy `worker/` on Modal: see [worker/README.md](worker/README.md) |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Optional (sound check) | Supabase → Project Settings → API Keys (secret key, server-only) |
| `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | Optional | Apple Developer → Keys → MusicKit (paid account) |

Deezer and iTunes need no key.

## Sound check

```
browser ──/api/recommend──▶ Vercel: listening-data matches (instant) + full candidate pool (kept server-side)
browser ──/api/sound──────▶ Vercel ──▶ Supabase: features already measured?
                                   ──▶ worker (Modal): analyze only the new previews ──▶ save to Supabase
                                   ──▶ pgvector: closest-sounding tracks from every earlier check
                                   ──▶ score each aspect, blend 75% sound / 25% listening data
```

- **Any song works.** Nothing is pre-built: each search analyzes the seed and up to 50 real candidates, and every track is analyzed once, ever. A first check takes up to a minute; repeats are instant.
- **Storage is small.** About 2 KB of numbers per track (no audio), so Supabase's free tier holds a few hundred thousand tracks.
- **It grows.** Tracks measured for one search can be suggested in later ones ("Found by sound") through the pgvector index, even when no listener data links them.
- **Same-artist matches** are ranked by sound too, so "Similar by <artist>" finds the songs in their catalog that sound closest.

Setup:

1. Deploy the worker: see [`worker/README.md`](worker/README.md) (Modal, about 5 minutes).
2. In Vercel, add `SOUND_WORKER_URL`, `SOUND_WORKER_TOKEN`, `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (Supabase → Project Settings → API Keys → secret key; never put it in a `VITE_` variable).
3. Redeploy and check `/api/health`: `sound.worker` and `sound.database` should both be `true`.

The database schema is in [`supabase/migrations`](supabase/migrations). It's already applied to the `soundsimilar` project.

## Deploying on Vercel

1. **Settings → Environment Variables**: add `GEMINI_API_KEY` and `LASTFM_API_KEY`. Tick **Production and Preview**.
2. **Redeploy.** Vercel only gives variables to deployments made after you add them. Go to Deployments → ⋯ → Redeploy.
3. Open **`https://<your-app>.vercel.app/api/health`**. It lists which keys the server can see (never their values) and what's missing.

## Caching (saves your free quota)

1. **Vercel's CDN** caches every `/api/recommend?song=…&artist=…` response for a day, then serves it stale for up to a week while refreshing in the background. Popular searches never reach the function or Gemini.
2. **Upstash Redis** (optional, free tier) stores AI results for 30 days, shared across all server instances.
3. **In-memory cache** inside each running function.

Results built while Deezer or Last.fm was failing (rate limit, outage) are cached for only 10 minutes, so one bad minute doesn't stick for a month. Results ranked without AI are cached for only an hour, so they're upgraded once Gemini is available again. The home screen shows **Popular** searches, tracked in Redis when it's connected. Only songs confirmed on Deezer are counted, so typed text can't reach the home page.

Fresh (uncached) searches are limited to 20 per minute per IP address, so one visitor can't burn the day's Gemini quota. When a Gemini model runs out of quota, the server falls back to the lighter models, which have their own quota.

## Save to Spotify

1. Create an app at <https://developer.spotify.com/dashboard> and choose **Web API**.
2. Add these Redirect URIs exactly (with the trailing slash):
   - `https://<your-app>.vercel.app/`
   - `http://127.0.0.1:5173/` (Spotify no longer accepts `localhost`)
3. Put the Client ID in `SPOTIFY_CLIENT_ID`. It isn't secret, and no client secret is needed (PKCE login).
4. **Spotify's 2026 limits for unapproved ("Development Mode") apps:** the app owner needs **Spotify Premium**, and only **5 users** can log in. Add them under *User Management* in the dashboard. Allowing everyone requires applying for Extended Quota, which Spotify only grants to established businesses. For everyone else, **Copy tracklist** works: paste it into TuneMyMusic or Soundiiz to import it anywhere.

## Save to Apple Music

1. Requires the **Apple Developer Program** ($99/yr).
2. Create a **Media ID**, then a **Key** with MusicKit enabled. Download the `.p8` file.
3. Set `APPLE_TEAM_ID`, `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY` (the whole `.p8` contents; `\n` line breaks are fine). Optionally set `APPLE_ALLOWED_ORIGINS` to your domain.
4. The server signs a MusicKit developer token at `/api/apple-token`. Listeners need an Apple Music subscription, and the playlist goes into their library.

The button only appears when this is configured.

## Free music data sources

| Source | Key | Good for | Used here |
|---|---|---|---|
| **Last.fm API** | free key | Similar tracks and artists from real listening data, tags, top tracks | ✅ |
| **Deezer API** | none | Search/autocomplete, artist radio (similar mix), related artists, 30 s previews, artwork, ISRCs | ✅ |
| **iTunes Search API** | none | Search fallback, artwork, previews (~20 req/min limit) | ✅ fallback |
| **ListenBrainz** (labs API) | none | Open similar-artist and similar-recording data from scrobbles | Good next addition |
| **MusicBrainz** | none (1 req/s, needs a User-Agent) | Canonical IDs, release dates, ISRC lookups | Good for exact years |
| **TheAudioDB** | free test key | Artist bios, genres, mood, artwork | Nice extra |
| **Discogs** | free token | Release details, credits, styles (great for vinyl and older music) | Nice extra |
| **Spotify Web API** | OAuth | Saving playlists and deep links only. Its recommendations, related artists and audio features were removed for new apps | ✅ playlists |
| ~~AcousticBrainz~~ | — | Shut down in 2022 | ❌ |

## API routes

| Route | What it does |
|---|---|
| `GET /api/recommend?song=&artist=` | Recommendations (CDN-cacheable) |
| `GET /api/search?q=` | Autocomplete (real catalog tracks) |
| `GET /api/preview?id=` | Redirects to a fresh Deezer preview |
| `GET /api/popular` | Most-searched songs |
| `GET /api/config` | Which optional features are on |
| `GET /api/apple-token` | MusicKit developer token |
| `GET /api/health` | Configuration diagnostics |

## Project layout

```
api/                 Vercel functions (thin wrappers)
server/handlers.js   Route handlers + caching headers
server/recommend.js  Candidate gathering, ranking, fallbacks
server/gemini.js     Gemini ranking (constrained to real candidate ids)
server/sources/      Deezer, Last.fm, iTunes clients
server/cache.js      Memory + Upstash Redis cache, popular searches
server/sound.js      Sound check: features from Supabase/worker, library neighbors, ranking
server/similarity.js Per-aspect scoring, Camelot keys, tempo matching (pure functions)
worker/              Python sound worker: CLAP + librosa, Modal or Docker
supabase/            Database schema (pgvector)
src/                 React app (SearchBox autocomplete, deck + waveform, crate, playlists, sharing)
test/                Pipeline tests (Gemini can't add songs, title matching, failure tracking)
```

## Design

Built around the customer docs: a hobbyist DJ who digs for tracks late at night and distrusts hype. The look is a DJ booth at 1 a.m.: warm dark surfaces with restrained glass, one accent (Amber Glow `#FF9A3C`), and the six-color brand gradient used only on the waveform. Score, slot and year readouts are monospace, like a deck display. Design pass done with unslop by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), CC BY 4.0.
