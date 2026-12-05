import { useState } from "react";
import { PauseIcon, PlayIcon } from "./Icons.jsx";
import { previewUrl } from "../api.js";

export default function Artwork({ track, size = 64, playing, onTogglePreview }) {
  const [broken, setBroken] = useState(null);
  const src = previewUrl(track);
  return (
    <div className={`art ${playing ? "is-playing" : ""}`} style={{ width: size, height: size }}>
      {track.artwork && broken !== track.artwork ? (
        <img src={track.artwork} alt="" loading="lazy" onError={() => setBroken(track.artwork)} />
      ) : (
        <div className="art-fallback" aria-hidden="true">{(track.song || "?").trim().charAt(0)}</div>
      )}
      {src && (
        <button
          type="button"
          className="art-play"
          onClick={onTogglePreview}
          aria-label={playing ? `Pause preview of ${track.song}` : `Play 30-second preview of ${track.song}`}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
      )}
    </div>
  );
}
