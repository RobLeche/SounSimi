import Artwork from "./Artwork.jsx";
import TrackLinks from "./TrackLinks.jsx";
import { CheckIcon, LoopIcon, PlusIcon } from "./Icons.jsx";

export const SOURCE_LABELS = { lastfm: "Last.fm", deezer: "Deezer", gemini: "Gemini (verified on Deezer)" };

// What Gemini says a pick shares with the seed. Order = steer chip order.
export const MATCH_TAGS = {
  sound: "Sound",
  instruments: "Instruments",
  emotion: "Mood",
  energy: "Energy",
  lyrics: "Lyrics",
};

// Measured aspects shown on a card, strongest first.
const SOUND_LABELS = { sound: "sound", vocals: "vocals", beat: "beat", genre: "genre", mood: "mood", harmony: "harmony", tempo: "tempo" };

export default function MatchCard({ match, slot, playing, onTogglePreview, onExplore, inCrate, onToggleCrate, steer }) {
  const shared = match.scores ? [] : Object.keys(MATCH_TAGS).filter((k) => match.tags?.[k]);
  const top = match.scores
    ? Object.keys(SOUND_LABELS)
        .filter((k) => match.scores[k] != null)
        .sort((a, b) => match.scores[b] - match.scores[a])
        .slice(0, 3)
    : [];
  const sound = match.sound;
  const score = Math.max(0, Math.min(100, match.matchScore || 0));
  return (
    <article className="slot rise" style={{ "--i": Math.min(slot - 1, 6) }}>
      <span className="slot-no mono" aria-hidden="true">{String(slot).padStart(2, "0")}</span>
      <Artwork track={match} size={64} playing={playing} onTogglePreview={onTogglePreview} />
      <div className="slot-body">
        <div className="slot-head">
          <div className="slot-title">
            <h3>{match.song}</h3>
            <p>
              {match.artist}
              {match.year ? <span className="mono"> · {match.year}</span> : null}
            </p>
            {sound && (sound.bpm || sound.camelot) && (
              <p className="slot-readout mono">
                {sound.bpm ? `${sound.bpm} BPM` : ""}
                {sound.bpm && sound.camelot ? " · " : ""}
                {sound.camelot ? `${sound.camelot}${sound.keyConfident ? "" : "?"}` : ""}
              </p>
            )}
          </div>
          <div className="readout" title="How closely this pick matches, from 0 to 100">
            <span className="mono">{score}</span>
            <span className="readout-bar" aria-hidden="true"><i style={{ width: `${score}%` }} /></span>
            <span className="sr-only">percent match</span>
          </div>
        </div>
        <p className="why">{match.why}</p>
        {match.measured && match.measured !== match.why && <p className="measured">Measured: {match.measured}</p>}
        {(top.length > 0 || match.fromLibrary) && (
          <p className="shared">
            {match.fromLibrary && <span className="badge" title="Not suggested by listening data: found because it sounds close">Found by sound</span>}
            {top.length > 0 && (
              <span>
                Closest on{" "}
                {top.map((k, i) => (
                  <span key={k}>
                    {i > 0 && ", "}
                    <b className={steer === k ? "hit" : ""}>{SOUND_LABELS[k]}</b> <span className="mono">{Math.round(match.scores[k] * 100)}</span>
                  </span>
                ))}
              </span>
            )}
          </p>
        )}
        {(match.hiddenGem || shared.length > 0) && (
          <p className="shared">
            {match.hiddenGem && <span className="badge">Deep cut</span>}
            {shared.length > 0 && (
              <span>
                Shares{" "}
                {shared.map((k, i) => (
                  <span key={k}>
                    {i > 0 && (i === shared.length - 1 ? " and " : ", ")}
                    <b className={steer === k ? "hit" : ""}>{MATCH_TAGS[k].toLowerCase()}</b>
                  </span>
                ))}
              </span>
            )}
          </p>
        )}
        <div className="slot-actions">
          <button type="button" className={`btn btn-sm ${inCrate ? "btn-on" : ""}`} aria-pressed={inCrate} onClick={onToggleCrate}>
            {inCrate ? <CheckIcon /> : <PlusIcon />} {inCrate ? "In crate" : "Add to crate"}
          </button>
          <button type="button" className="btn btn-sm btn-quiet" onClick={() => onExplore(match)}>
            <LoopIcon /> More like this
          </button>
          <TrackLinks song={match.song} artist={match.artist} deezerUrl={match.deezerUrl} compact />
        </div>
      </div>
    </article>
  );
}
