"""Measurable features with librosa: tempo, key, energy, brightness, rhythm, chroma.

Everything here is classic signal processing (no model), so it is cheap and
fully explainable. Key detection uses the Krumhansl-Kessler profiles.
"""
from __future__ import annotations

import numpy as np
import librosa

SR = 22050

# Krumhansl-Kessler key profiles (major, minor), starting at the tonic.
_MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
_MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])


def _estimate_key(chroma_mean: np.ndarray) -> tuple[int, int, float]:
    """Return (pitch class 0-11, mode 1=major/0=minor, strength 0-1)."""
    scores = []
    for mode, profile in ((1, _MAJOR), (0, _MINOR)):
        for tonic in range(12):
            r = np.corrcoef(chroma_mean, np.roll(profile, tonic))[0, 1]
            scores.append((0.0 if np.isnan(r) else float(r), tonic, mode))
    scores.sort(reverse=True)
    best = scores[0]
    # Strength = correlation with the best key profile. Below ~0.6 the key is a guess.
    return best[1], best[2], float(np.clip(best[0], 0, 1))


def _clean_bpm(bpm: float) -> float:
    """Fold tempo into a DJ-friendly 70-180 range (librosa often halves or doubles)."""
    if bpm <= 0:
        return 0.0
    while bpm < 70:
        bpm *= 2
    while bpm > 180:
        bpm /= 2
    return round(float(bpm), 1)


def measure(y: np.ndarray, sr: int = SR) -> dict:
    """Measure one mono clip. `y` should already be at `sr`."""
    if y.size < sr * 3:
        raise ValueError("clip too short to analyze")

    onset_env = librosa.onset.onset_strength(y=y, sr=sr)
    tempo, beats = librosa.beat.beat_track(onset_envelope=onset_env, sr=sr)
    bpm = _clean_bpm(float(np.atleast_1d(tempo)[0]))

    # Pulse: how much stronger onsets are on the beat than on average (0..1).
    if len(beats) > 4:
        on_beat = float(np.mean(onset_env[beats]))
        pulse = float(np.clip((on_beat / (np.mean(onset_env) + 1e-9) - 1) / 2, 0, 1))
    else:
        pulse = 0.0

    harmonic = librosa.effects.harmonic(y)
    chroma = librosa.feature.chroma_cqt(y=harmonic, sr=sr)
    chroma_mean = chroma.mean(axis=1)
    key, mode, key_strength = _estimate_key(chroma_mean)
    chroma_norm = chroma_mean / (np.linalg.norm(chroma_mean) + 1e-9)

    rms_db = librosa.amplitude_to_db(librosa.feature.rms(y=y)[0], ref=1.0)
    energy = float(np.clip((np.mean(rms_db) + 35) / 30, 0, 1))  # -35 dB → 0, -5 dB → 1

    centroid = librosa.feature.spectral_centroid(y=y, sr=sr)[0]
    brightness = float(np.clip(np.mean(centroid) / 4000, 0, 1))

    onsets = librosa.onset.onset_detect(onset_envelope=onset_env, sr=sr)
    onset_rate = float(len(onsets) / (len(y) / sr))

    return {
        "bpm": bpm,
        "key": int(key),
        "mode": int(mode),
        "key_strength": round(key_strength, 3),
        "energy": round(energy, 3),
        "brightness": round(brightness, 3),
        "onset_rate": round(onset_rate, 2),
        "pulse": round(pulse, 3),
        "chroma": [round(float(v), 4) for v in chroma_norm],
    }
