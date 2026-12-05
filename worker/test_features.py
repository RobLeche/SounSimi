"""Sanity checks on synthetic audio: a known tempo and a known key."""
import numpy as np
from soundsimilar_worker.features import SR, measure

NOTE = lambda midi: 440.0 * 2 ** ((midi - 69) / 12)


def tone(freqs, seconds, sr=SR):
    t = np.arange(int(seconds * sr)) / sr
    return sum(np.sin(2 * np.pi * f * t) for f in freqs) / len(freqs)


def clip(bpm, chord_midis, seconds=20, sr=SR):
    y = 0.3 * tone([NOTE(m) for m in chord_midis], seconds, sr)
    beat = 60.0 / bpm
    click = np.exp(-np.arange(int(0.05 * sr)) / (0.008 * sr)) * np.random.default_rng(0).standard_normal(int(0.05 * sr))
    for i in range(int(seconds / beat)):
        s = int(i * beat * sr)
        y[s : s + click.size] += 0.8 * click[: max(0, min(click.size, y.size - s))]
    return y.astype(np.float32)


def test_tempo_and_minor_key():
    # A minor progression: Am, Dm, Em, Am chords, one bar each, repeated.
    bars = [[57, 60, 64, 69], [62, 65, 69, 74], [64, 67, 71, 76], [57, 60, 64, 69]]
    y = np.concatenate([clip(124, b, seconds=4) for b in bars * 2])
    f = measure(y)
    print(f)
    assert abs(f["bpm"] - 124) < 4, f["bpm"]
    assert (f["key"], f["mode"]) == (9, 0), (f["key"], f["mode"])  # A minor
    assert len(f["chroma"]) == 12


def test_major_key_and_bpm_folding():
    bars = [[60, 64, 67], [65, 69, 72], [67, 71, 74], [60, 64, 67]]  # C F G C
    y = np.concatenate([clip(174, b, seconds=4) for b in bars * 2])
    f = measure(y)
    print(f)
    assert 70 <= f["bpm"] <= 180
    assert (f["key"], f["mode"]) == (0, 1), (f["key"], f["mode"])  # C major


if __name__ == "__main__":
    test_tempo_and_minor_key()
    test_major_key_and_bpm_folding()
    print("ok")
