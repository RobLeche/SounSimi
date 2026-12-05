"""Overall sound + per-aspect descriptions with CLAP (laion/larger_clap_music, Apache-2.0).

CLAP maps audio and text into the same space:
- the audio embedding captures overall sound (production, timbre, vocals, groove)
- comparing it with short text descriptions gives a probability profile for each
  aspect (vocals, beat, genre, mood, instruments). Two songs whose profiles agree
  "sound alike" on that aspect. These are zero-shot guesses, not ground truth.
"""
from __future__ import annotations

import numpy as np

MODEL_ID = "laion/larger_clap_music"
CLAP_SR = 48000
WINDOW_S = 10  # CLAP is trained on 10-second clips

ASPECTS: dict[str, list[str]] = {
    "vocals": [
        "deep male vocals", "high male vocals", "female vocals", "rap vocals",
        "soft breathy singing", "powerful belting vocals", "autotuned vocals",
        "choir or group harmonies", "spoken word", "instrumental with no vocals",
    ],
    "beat": [
        "four-on-the-floor kick drum", "trap hi-hats and 808 bass", "boom bap drums",
        "breakbeat drums", "live acoustic drum kit", "reggaeton dembow rhythm",
        "half-time heavy groove", "swing shuffle rhythm", "drum machine pop beat", "no drums",
    ],
    "genre": [
        "pop", "rock", "hip hop", "r&b", "house music", "techno", "drum and bass",
        "edm", "indie", "folk", "country", "jazz", "soul and funk", "latin",
        "reggae", "metal", "classical", "ambient", "afrobeats", "disco",
    ],
    "mood": [
        "happy and upbeat", "melancholic and sad", "dark and tense", "dreamy and hazy",
        "aggressive and intense", "romantic", "chill and relaxed", "euphoric", "nostalgic",
    ],
    "instruments": [
        "electric guitar", "acoustic guitar", "piano", "synthesizers", "string section",
        "brass section", "heavy bass", "saxophone", "organ", "rhodes electric piano",
    ],
}


class Clap:
    def __init__(self, device: str | None = None):
        import torch
        from transformers import ClapModel, ClapProcessor

        self.torch = torch
        self.device = device or ("cuda" if torch.cuda.is_available() else "cpu")
        self.model = ClapModel.from_pretrained(MODEL_ID).to(self.device).eval()
        self.processor = ClapProcessor.from_pretrained(MODEL_ID)
        self.logit_scale = float(self.model.logit_scale_a.exp().item()) if hasattr(self.model, "logit_scale_a") else 100.0
        self.text = {aspect: self._embed_text([f"music with {d}" if aspect != "genre" else f"{d} music" for d in prompts])
                     for aspect, prompts in ASPECTS.items()}

    def _norm(self, x):
        return x / (x.norm(dim=-1, keepdim=True) + 1e-9)

    def _embed_text(self, texts):
        with self.torch.no_grad():
            inputs = self.processor(text=texts, return_tensors="pt", padding=True).to(self.device)
            return self._norm(self.model.get_text_features(**inputs))

    def embed(self, y48: np.ndarray) -> tuple[list[float], dict, dict]:
        """Audio at 48 kHz mono → (512-d unit vector, aspect profiles, top labels)."""
        win = WINDOW_S * CLAP_SR
        chunks = [y48[i : i + win] for i in range(0, max(1, len(y48) - win // 2), win)] or [y48]
        chunks = [c for c in chunks if len(c) >= CLAP_SR * 3] or [y48]
        with self.torch.no_grad():
            inputs = self.processor(audio=chunks, sampling_rate=CLAP_SR, return_tensors="pt").to(self.device)
            emb = self._norm(self.model.get_audio_features(**inputs))
            audio = self._norm(emb.mean(dim=0, keepdim=True))  # average the windows
            aspects, labels = {}, {}
            for aspect, text in self.text.items():
                probs = (self.logit_scale * audio @ text.T).softmax(dim=-1)[0].cpu().numpy()
                aspects[aspect] = [round(float(p), 4) for p in probs]
                top = np.argsort(-probs)[:2]
                labels[aspect] = [ASPECTS[aspect][i] for i in top if probs[i] >= 0.15]
        return [round(float(v), 5) for v in audio[0].cpu().numpy()], aspects, labels
