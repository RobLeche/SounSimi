"""Fetch a Deezer preview and measure it. Stateless: returns numbers, stores nothing."""
from __future__ import annotations

import io
import json
import os
import tempfile
import urllib.request

import librosa
import numpy as np

from .clap import CLAP_SR, MODEL_ID, Clap
from .features import SR, measure

ANALYZER = f"clap:{MODEL_ID}+librosa:{librosa.__version__}+v1"
UA = {"User-Agent": "SoundSimilar-worker/1.0 (open source)"}


def _get(url: str, timeout: float = 15) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.read()


def deezer_track(deezer_id: int) -> dict:
    body = json.loads(_get(f"https://api.deezer.com/track/{int(deezer_id)}"))
    if body.get("error"):
        raise LookupError(body["error"].get("message", "deezer error"))
    return body


def load_audio(data: bytes) -> tuple[np.ndarray, np.ndarray]:
    """Decode an MP3 (or any ffmpeg-readable file) → (22.05 kHz mono, 48 kHz mono)."""
    with tempfile.NamedTemporaryFile(suffix=".mp3") as f:
        f.write(data)
        f.flush()
        y48, _ = librosa.load(f.name, sr=CLAP_SR, mono=True)
    y22 = librosa.resample(y48, orig_sr=CLAP_SR, target_sr=SR)
    return y22, y48


class Analyzer:
    def __init__(self, clap: Clap | None = None):
        self.clap = clap or Clap()

    def analyze_audio(self, data: bytes) -> dict:
        y22, y48 = load_audio(data)
        feats = measure(y22, SR)
        clap, aspects, labels = self.clap.embed(y48)
        return {**feats, "clap": clap, "aspects": aspects, "labels": labels, "analyzer": ANALYZER}

    def analyze_deezer(self, deezer_id: int) -> dict:
        t = deezer_track(deezer_id)
        if not t.get("preview"):
            raise LookupError("no preview")
        out = self.analyze_audio(_get(t["preview"]))
        return {
            "deezer_id": int(t["id"]),
            "title": t.get("title_short") or t.get("title"),
            "artist": (t.get("artist") or {}).get("name"),
            "deezer_artist_id": (t.get("artist") or {}).get("id"),
            "artwork": (t.get("album") or {}).get("cover_medium"),
            **out,
        }
