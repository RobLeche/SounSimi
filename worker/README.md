# SoundSimilar sound worker

Listens to a track's 30-second Deezer preview and measures how it sounds. Stateless: it returns numbers and never stores audio. Everything is open source.

| What | How | License |
|---|---|---|
| Overall sound, vocals, beat, genre, mood, instruments | [CLAP](https://huggingface.co/laion/larger_clap_music) audio embedding + zero-shot text descriptions | Apache-2.0 |
| Tempo (BPM), key, energy, brightness, rhythm, chroma | [librosa](https://librosa.org) | ISC |
| Serving | FastAPI, on Modal or any Docker host | MIT |

MERT was considered and left out: its weights are CC-BY-NC (non-commercial only).

## API

`POST /analyze` with `Authorization: Bearer $SOUND_WORKER_TOKEN`

```json
{ "ids": [3135556, 916424] }
```

returns `{ "results": [{ "deezer_id", "bpm", "key", "mode", "key_strength", "energy", "chroma", "clap": [512 floats], "aspects": {...}, "labels": {...} }], "errors": { "id": "reason" } }`.

The Vercel app (`server/sound.js`) calls this only for tracks that aren't in Supabase yet, saves the results, and does all the comparing itself.

## Deploy on Modal (recommended)

Scales to zero and bills per second; Modal's monthly free credit covers a class project.

```bash
pip install modal
modal setup
modal secret create soundsimilar-worker SOUND_WORKER_TOKEN=$(openssl rand -hex 24)
cd worker
modal run modal_app.py      # smoke test: analyzes 8 real songs and prints what it hears
modal deploy modal_app.py   # prints the URL for SOUND_WORKER_URL
```

The first deploy builds an image with the model baked in (a few minutes). After that, a cold start is roughly 10–20 seconds and a warm request handles each preview in a few seconds, spread over up to 12 containers.

## Run anywhere else

```bash
docker build -t soundsimilar-worker worker/
docker run -p 7860:7860 -e SOUND_WORKER_TOKEN=... soundsimilar-worker
```

## Tests

```bash
pip install librosa soundfile numpy
python worker/test_features.py   # tempo and key on synthetic audio, no model needed
```

## Accuracy notes

- Tempo is folded into 70–180 BPM; very slow or very fast songs can read as half or double.
- Key detection uses Krumhansl-Kessler profiles. `key_strength` below ~0.6 means it's a guess, and the UI marks it with "?".
- Vocals, beat and genre come from comparing the clip with short text descriptions. They're the model's best reading of 30 seconds, not ground truth.
