import { AppleMusicIcon, DeezerIcon, SpotifyIcon, YouTubeIcon } from "./Icons.jsx";

const q = (song, artist) => encodeURIComponent(`${song} ${artist}`);

// "Open in…" links. Compact = icon buttons with labels for screen readers.
export default function TrackLinks({ song, artist, deezerUrl, compact = false }) {
  const links = [
    { name: "Spotify", href: `https://open.spotify.com/search/${q(song, artist)}`, Icon: SpotifyIcon },
    { name: "Apple Music", href: `https://music.apple.com/search?term=${q(song, artist)}`, Icon: AppleMusicIcon },
    { name: "YouTube Music", href: `https://music.youtube.com/search?q=${q(song, artist)}`, Icon: YouTubeIcon },
    deezerUrl && { name: "Deezer", href: deezerUrl, Icon: DeezerIcon },
  ].filter(Boolean);
  return (
    <div className={`links ${compact ? "links-compact" : ""}`}>
      {links.map(({ name, href, Icon }) => (
        <a key={name} className="link" href={href} target="_blank" rel="noreferrer" title={`Open in ${name}`} aria-label={compact ? `Open ${song} in ${name}` : undefined}>
          <Icon />
          {!compact && <span>{name}</span>}
        </a>
      ))}
    </div>
  );
}
