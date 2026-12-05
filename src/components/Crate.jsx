import { useEffect, useRef } from "react";
import Artwork from "./Artwork.jsx";
import { previewUrl } from "../api.js";
import { AppleMusicIcon, ChevronDownIcon, ChevronUpIcon, CopyIcon, SpinnerIcon, SpotifyIcon, TrashIcon, XIcon } from "./Icons.jsx";

export default function Crate({ items, onClose, onMove, onRemove, onClear, onSpotify, onApple, onCopy, config, saving, playingUrl, onTogglePreview }) {
  const panelRef = useRef(null);

  useEffect(() => {
    const prev = document.activeElement;
    panelRef.current?.focus();
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [onClose]);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <aside
        ref={panelRef}
        className="sheet glass"
        role="dialog"
        aria-modal="true"
        aria-labelledby="crate-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sheet-head">
          <div>
            <h2 id="crate-title">Your crate</h2>
            <p className="muted small">
              <span className="mono">{items.length}</span> {items.length === 1 ? "track" : "tracks"}. Saved in this browser.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close crate"><XIcon /></button>
        </header>

        {items.length === 0 ? (
          <p className="sheet-empty muted">Nothing here yet. Hit “Add to crate” on any match and it stays here while you keep digging.</p>
        ) : (
          <ol className="crate-list">
            {items.map((t, i) => (
              <li key={`${t.song}-${t.artist}`}>
                <span className="slot-no mono" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
                <Artwork track={t} size={44} playing={!!previewUrl(t) && playingUrl === previewUrl(t)} onTogglePreview={() => onTogglePreview(t)} />
                <div className="crate-text">
                  <b>{t.song}</b>
                  <span className="muted">{t.artist}</span>
                </div>
                <div className="crate-ctrl">
                  <button type="button" className="icon-btn" onClick={() => onMove(i, i - 1)} disabled={i === 0} aria-label={`Move ${t.song} up`}><ChevronUpIcon /></button>
                  <button type="button" className="icon-btn" onClick={() => onMove(i, i + 1)} disabled={i === items.length - 1} aria-label={`Move ${t.song} down`}><ChevronDownIcon /></button>
                  <button type="button" className="icon-btn" onClick={() => onRemove(i)} aria-label={`Remove ${t.song}`}><XIcon /></button>
                </div>
              </li>
            ))}
          </ol>
        )}

        {items.length > 0 && (
          <footer className="sheet-foot">
            {config.spotifyClientId && (
              <button type="button" className="btn" onClick={onSpotify} disabled={!!saving}>
                {saving === "spotify" ? <SpinnerIcon /> : <SpotifyIcon />} Save to Spotify
              </button>
            )}
            {config.appleMusic && (
              <button type="button" className="btn" onClick={onApple} disabled={!!saving}>
                {saving === "apple" ? <SpinnerIcon /> : <AppleMusicIcon />} Save to Apple Music
              </button>
            )}
            <button type="button" className="btn" onClick={onCopy}><CopyIcon /> Copy tracklist</button>
            <button type="button" className="btn btn-quiet" onClick={onClear}><TrashIcon /> Empty crate</button>
          </footer>
        )}
      </aside>
    </div>
  );
}
