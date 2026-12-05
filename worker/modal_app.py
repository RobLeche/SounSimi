"""Deploy the worker on Modal (https://modal.com): scales to zero, pay per second.

    pip install modal && modal setup
    modal secret create soundsimilar-worker SOUND_WORKER_TOKEN=<long random string>
    modal deploy modal_app.py

The deploy prints a URL like https://<you>--soundsimilar-worker-web.modal.run
Put it in Vercel as SOUND_WORKER_URL, and the same token as SOUND_WORKER_TOKEN.

Smoke test with real songs (runs the real CLAP model on Modal, prints what it hears):

    modal run modal_app.py
"""
import modal

MODEL_ID = "laion/larger_clap_music"


def download_model():
    from transformers import ClapModel, ClapProcessor

    ClapModel.from_pretrained(MODEL_ID)
    ClapProcessor.from_pretrained(MODEL_ID)


image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg", "libsndfile1")
    .pip_install("torch==2.6.0", index_url="https://download.pytorch.org/whl/cpu")
    .pip_install_from_requirements("requirements.txt")
    .env({"HF_HOME": "/models"})
    .run_function(download_model)  # bake the weights into the image: no download on cold start
    .add_local_python_source("soundsimilar_worker")
)

app = modal.App("soundsimilar-worker")
secret = modal.Secret.from_name("soundsimilar-worker")


@app.cls(image=image, cpu=2.0, memory=4096, scaledown_window=300, max_containers=12)
@modal.concurrent(max_inputs=3)
class Worker:
    @modal.enter()
    def load(self):
        from soundsimilar_worker.analyze import Analyzer

        self.analyzer = Analyzer()

    @modal.method()
    def analyze_one(self, deezer_id: int) -> dict:
        return self.analyzer.analyze_deezer(deezer_id)


@app.function(image=image, secrets=[secret], scaledown_window=300)
@modal.asgi_app()
def web():
    from fastapi import FastAPI, Header
    from soundsimilar_worker.server import Req, check_token

    api = FastAPI(title="SoundSimilar worker")

    @api.get("/health")
    def health():
        return {"ok": True}

    @api.post("/analyze")
    def analyze(req: Req, authorization: str | None = Header(default=None)):
        check_token(authorization)
        ids = list(dict.fromkeys(req.ids))
        results, errors = [], {}
        # Fan out: each preview is analyzed in parallel across containers.
        for i, res in zip(ids, Worker().analyze_one.map(ids, return_exceptions=True)):
            if isinstance(res, BaseException):
                errors[str(i)] = f"{type(res).__name__}: {res}"[:200]
            else:
                results.append(res)
        return {"results": results, "errors": errors}

    return api


@app.local_entrypoint()
def smoke():
    """Analyze 8 well-known songs and print tempo, key, labels and which ones sound alike."""
    import json
    import urllib.parse
    import urllib.request

    songs = [("Dreams", "Fleetwood Mac"), ("Rhiannon", "Fleetwood Mac"), ("Dreams", "The Cranberries"),
             ("Edge of Seventeen", "Stevie Nicks"), ("Lose Yourself", "Eminem"), ("HUMBLE.", "Kendrick Lamar"),
             ("Strobe", "deadmau5"), ("Midnight City", "M83")]
    ids = []
    for title, artist in songs:
        q = urllib.parse.quote(f'track:"{title}" artist:"{artist}"')
        with urllib.request.urlopen(f"https://api.deezer.com/search?q={q}&limit=1") as r:
            data = json.load(r)["data"]
        if data:
            ids.append(data[0]["id"])
    out = [r for r in Worker().analyze_one.map(ids, return_exceptions=True) if isinstance(r, dict)]
    names = "C C# D D# E F F# G G# A A# B".split()
    for r in out:
        key = names[r["key"]] + ("" if r["mode"] else "m")
        print(f"{r['title'][:24]:24} {r['artist'][:16]:16} {r['bpm']:6} BPM  {key:3}  {r['labels']}")
    print("\nSounds most like (cosine of CLAP embeddings):")
    for a in out:
        sims = sorted(((sum(x * y for x, y in zip(a["clap"], b["clap"])), b["title"]) for b in out if b is not a), reverse=True)
        print(f"{a['title'][:24]:24} -> " + ", ".join(f"{t[:18]} {s:.2f}" for s, t in sims[:3]))
