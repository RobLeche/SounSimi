// Compares two analyzed tracks aspect by aspect. Pure functions, no I/O.
//
// Inputs are rows from track_features: CLAP embedding (overall sound), CLAP
// zero-shot profiles (vocals, beat, genre, mood, instruments) and librosa
// measurements (tempo, key, chroma, energy). Every score is 0..1.

export const ASPECTS = ["sound", "vocals", "beat", "genre", "mood", "instruments", "harmony", "tempo", "energy"];

// How much each aspect counts toward the overall "sounds like" score.
const WEIGHTS = { sound: 0.4, vocals: 0.1, beat: 0.12, genre: 0.12, mood: 0.06, instruments: 0.06, harmony: 0.06, tempo: 0.05, energy: 0.03 };

const clamp01 = (n) => Math.max(0, Math.min(1, n));
const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function cosine(a, b) {
  if (!a?.length || !b?.length || a.length !== b.length) return null;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : null;
}

// Camelot wheel position, the notation DJs use for harmonic mixing (8A = A minor).
export function camelot(key, mode) {
  if (key == null || mode == null) return null;
  const major = ((key * 7) % 12 + 7) % 12 + 1; // C major = 8B
  const num = mode === 1 ? major : ((((key + 3) % 12) * 7) % 12 + 7) % 12 + 1; // minor uses its relative major's number
  return { num, letter: mode === 1 ? "B" : "A", code: `${num}${mode === 1 ? "B" : "A"}` };
}

export const keyName = (key, mode) => (key == null ? null : `${NOTES[key]}${mode === 1 ? "" : "m"}`);

// 1 = same key; 0.85 = a classic harmonic mix (relative key or one step on the wheel).
export function keyCompat(a, b) {
  const ca = camelot(a.key, a.mode);
  const cb = camelot(b.key, b.mode);
  if (!ca || !cb) return null;
  if (ca.code === cb.code) return 1;
  const step = Math.min((ca.num - cb.num + 12) % 12, (cb.num - ca.num + 12) % 12);
  if (step === 0 || (step === 1 && ca.letter === cb.letter)) return 0.85;
  if (step === 2 && ca.letter === cb.letter) return 0.5;
  return 0.2;
}

// Tempo match that forgives half/double time (a 70 BPM song mixes with 140).
export function tempoSim(a, b) {
  if (!a || !b) return null;
  const r = b / a;
  const diff = Math.min(Math.abs(r - 1), Math.abs(r * 2 - 1), Math.abs(r / 2 - 1));
  return clamp01(1 - diff / 0.12);
}

// CLAP cosine between two pieces of music rarely drops below ~0.4, so stretch it.
const soundScale = (cos) => (cos == null ? null : clamp01((cos - 0.4) / 0.55));

export function compare(seed, t) {
  const s = {};
  s.sound = soundScale(cosine(seed.clap, t.clap));
  for (const a of ["vocals", "beat", "genre", "mood", "instruments"]) {
    const c = cosine(seed.aspects?.[a], t.aspects?.[a]);
    s[a] = c == null ? null : clamp01(c);
  }
  const chroma = cosine(seed.chroma, t.chroma);
  const kc = keyCompat(seed, t);
  // Harmony: the chroma profile (melody/chords) plus key compatibility, trusting the key less when it's unclear.
  const keyTrust = Math.min(seed.key_strength ?? 0.5, t.key_strength ?? 0.5);
  s.harmony = chroma == null && kc == null ? null : clamp01(0.6 * (chroma ?? 0.5) + 0.4 * (kc == null ? 0.5 : keyTrust * kc + (1 - keyTrust) * 0.5));
  s.tempo = tempoSim(seed.bpm, t.bpm);
  s.energy = seed.energy == null || t.energy == null ? null : clamp01(1 - Math.abs(seed.energy - t.energy) * 2);

  let sum = 0, w = 0;
  for (const [a, weight] of Object.entries(WEIGHTS)) {
    if (s[a] != null) {
      sum += s[a] * weight;
      w += weight;
    }
  }
  s.overall = w ? sum / w : 0;
  for (const k of Object.keys(s)) if (s[k] != null) s[k] = Math.round(s[k] * 100) / 100;
  return s;
}

// What the UI shows for an analyzed track.
export function readout(f) {
  const c = camelot(f.key, f.mode);
  return {
    bpm: f.bpm ? Math.round(f.bpm) : null,
    key: keyName(f.key, f.mode),
    camelot: c?.code || null,
    keyConfident: (f.key_strength ?? 0) >= 0.6,
    labels: f.labels || {},
  };
}

// A plain-language reason built only from measured facts.
export function soundWhy(seed, t, s) {
  const parts = [];
  const level = s.sound >= 0.8 ? "Very close" : s.sound >= 0.6 ? "Close" : "Related";
  parts.push(`${level} in overall sound`);
  const sharedLabel = (a) => ((s[a] ?? 0) >= 0.8 ? (t.labels?.[a] || []).find((l) => (seed.labels?.[a] || []).includes(l)) : null);
  const has = ["vocals", "beat"].map(sharedLabel).filter(Boolean);
  if (has.length) parts.push(`both have ${has.join(" and ")}`);
  const genre = sharedLabel("genre");
  if (genre) parts.push(`both read as ${genre}`);
  if ((s.tempo ?? 0) >= 0.8 && t.bpm) parts.push(`both near ${Math.round(t.bpm)} BPM`);
  const ca = camelot(seed.key, seed.mode);
  const cb = camelot(t.key, t.mode);
  if (ca && cb && keyCompat(seed, t) >= 0.85 && Math.min(seed.key_strength ?? 0, t.key_strength ?? 0) >= 0.6) {
    parts.push(ca.code === cb.code ? `same key (${cb.code})` : `${ca.code} to ${cb.code} mixes cleanly`);
  }
  return `${parts.join("; ")}.`;
}
