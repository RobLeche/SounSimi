// The crate: tracks you keep across searches. Stored in this browser only.
const KEY = "soundsimilar:crate:v1";
const MAX = 100;

export const crateKey = (t) => `${t.song}\u0000${t.artist}`.toLowerCase();

export function loadCrate() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(list) ? list.filter((t) => t?.song && t?.artist) : [];
  } catch {
    return [];
  }
}

export function storeCrate(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    /* private mode or full storage: the crate still works for this visit */
  }
}

export function toCrateItem(track, from) {
  return {
    song: track.song,
    artist: track.artist,
    artwork: track.artwork || null,
    deezerId: track.deezerId || null,
    deezerUrl: track.deezerUrl || null,
    from: from ? `${from.song} – ${from.artist}` : null,
  };
}

export function move(list, from, to) {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
