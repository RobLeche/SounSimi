import { useEffect, useId, useState } from "react";

const BARS = 96;
const peaksCache = new Map();

// Stand-in shape for when the real audio can't be read (no preview, or the
// browser blocks decoding it). Seeded by the track so it never jumps around.
function seededPeaks(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const rand = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) / 4294967296);
  return Array.from({ length: BARS }, (_, i) => {
    const swell = 0.55 + 0.35 * Math.sin((i / BARS) * Math.PI * 3 + rand());
    return Math.min(1, Math.max(0.12, swell * (0.6 + 0.4 * rand())));
  });
}

// Real peaks from the 30-second preview, when the browser lets us decode it.
async function realPeaks(url) {
  if (peaksCache.has(url)) return peaksCache.get(url);
  const buf = await (await fetch(url)).arrayBuffer();
  const ctx = new OfflineAudioContext(1, 44100, 44100);
  const audio = await ctx.decodeAudioData(buf);
  const data = audio.getChannelData(0);
  const step = Math.floor(data.length / BARS);
  const peaks = Array.from({ length: BARS }, (_, i) => {
    let sum = 0;
    for (let j = i * step; j < (i + 1) * step; j += 16) sum += data[j] * data[j];
    return Math.sqrt(sum / (step / 16));
  });
  const max = Math.max(...peaks) || 1;
  const out = peaks.map((p) => Math.max(0.08, p / max));
  peaksCache.set(url, out);
  return out;
}

// The deck's waveform strip, drawn in the brand gradient. Click to play or seek.
export default function Waveform({ seedText, src, progress = 0, playing, onToggle, onSeek, label }) {
  const id = useId().replace(/:/g, "");
  const [peaks, setPeaks] = useState(() => seededPeaks(seedText));

  useEffect(() => {
    let alive = true;
    setPeaks(seededPeaks(seedText));
    if (src) realPeaks(src).then((p) => alive && setPeaks(p)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [seedText, src]);

  const W = BARS * 6;
  const H = 64;
  const split = playing || progress > 0;

  const onClick = (e) => {
    if (!src) return;
    const box = e.currentTarget.getBoundingClientRect();
    const at = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    if (playing) onSeek?.(at);
    else onToggle?.();
  };

  const bars = (
    <>
      {peaks.map((p, i) => {
        const h = Math.max(3, p * H);
        return <rect key={i} x={i * 6} y={(H - h) / 2} width="3" height={h} rx="1.5" />;
      })}
    </>
  );

  return (
    <button
      type="button"
      className={`wave ${src ? "" : "wave-static"}`}
      onClick={onClick}
      disabled={!src}
      aria-label={src ? label : undefined}
      aria-hidden={src ? undefined : true}
      tabIndex={src ? 0 : -1}
    >
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" width="100%" height={H}>
        <defs>
          <linearGradient id={`g${id}`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={W} y2="0">
            <stop offset="0" stopColor="#3B1FA8" />
            <stop offset="0.2" stopColor="#7B2FF7" />
            <stop offset="0.4" stopColor="#C026D3" />
            <stop offset="0.6" stopColor="#FF4F81" />
            <stop offset="0.8" stopColor="#FF9A3C" />
            <stop offset="1" stopColor="#22D3C5" />
          </linearGradient>
          <clipPath id={`c${id}`}>
            <rect x="0" y="0" width={W * progress} height={H} />
          </clipPath>
        </defs>
        <g fill={`url(#g${id})`} opacity={split ? 0.3 : 0.9}>{bars}</g>
        {split && <g fill={`url(#g${id})`} clipPath={`url(#c${id})`}>{bars}</g>}
        {split && <rect className="playhead" x={W * progress - 1} y="0" width="2" height={H} />}
      </svg>
    </button>
  );
}
