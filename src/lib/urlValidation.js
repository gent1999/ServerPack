// Save-time validation for the URL fields admins enter. The frontend
// independently re-validates at render time (Wolfpack.fm src/utils/embeds.js
// and src/utils/safeUrl.js use the same rules), so legacy rows that predate
// this validation are still rendered safely.

const MAX_URL_LENGTH = 2048;

/**
 * True for an absolute http(s) URL with no embedded credentials.
 * Rejects javascript:, data:, vbscript:, relative paths, and other schemes.
 */
export function isHttpUrl(value) {
  if (typeof value !== 'string' || value.length > MAX_URL_LENGTH) return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
}

// ---- Spotify -------------------------------------------------------------

export const SPOTIFY_EMBED_HOST = 'open.spotify.com';
export const SPOTIFY_TYPES = new Set(['track', 'album', 'playlist', 'artist', 'episode', 'show']);
const SPOTIFY_ID_RE = /^[A-Za-z0-9]{22}$/;
const SPOTIFY_LOCALE_RE = /^intl-[a-z]{2}(?:-[a-z]{2,4})?$/i;

/** Spotify IDs are exactly 22 base-62 characters. */
export function isValidSpotifyId(value) {
  return typeof value === 'string' && SPOTIFY_ID_RE.test(value);
}

/**
 * Parses a Spotify share/embed URL into { type, id }, or null if it isn't one.
 *
 * Accepted (https only, host exactly open.spotify.com, no port/credentials):
 *   https://open.spotify.com/<type>/<id>[?si=...]
 *   https://open.spotify.com/intl-<lang>/<type>/<id>
 *   https://open.spotify.com/embed/<type>/<id>[?utm_source=generator]
 *   https://open.spotify.com/user/<user>/playlist/<id>   (legacy playlists)
 * where <type> is track|album|playlist|artist|episode|show and <id> is a
 * 22-character base-62 Spotify ID.
 */
export function parseSpotifyUrl(value) {
  if (typeof value !== 'string' || value.length > MAX_URL_LENGTH) return null;
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }

  if (url.protocol !== 'https:') return null;
  if (url.hostname !== SPOTIFY_EMBED_HOST) return null; // exact match: no lookalikes/subdomains
  if (url.port || url.username || url.password) return null;

  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length && SPOTIFY_LOCALE_RE.test(segments[0])) segments.shift();
  if (segments[0] === 'embed') segments.shift();

  let type;
  let id;
  if (segments.length === 4 && segments[0] === 'user' && segments[2] === 'playlist') {
    [type, id] = ['playlist', segments[3]];
  } else if (segments.length === 2) {
    [type, id] = segments;
  } else {
    return null;
  }

  if (!SPOTIFY_TYPES.has(type) || !isValidSpotifyId(id)) return null;
  return { type, id };
}

/**
 * Validates an optional URL field. Returns { value } (trimmed string or
 * null) or { error }.
 *   kind 'http'    -- any absolute http(s) URL
 *   kind 'spotify' -- must parse with parseSpotifyUrl (embedded in an iframe)
 */
export function validateOptionalUrl(field, raw, kind = 'http') {
  if (raw === null || raw === '') return { value: null };
  if (typeof raw !== 'string') return { error: `${field} must be a string` };

  const value = raw.trim();
  if (value === '') return { value: null };

  if (kind === 'spotify') {
    return parseSpotifyUrl(value)
      ? { value }
      : { error: `${field} must be an https://open.spotify.com track, album, playlist, artist, episode or show link` };
  }

  return isHttpUrl(value) ? { value } : { error: `${field} must be a valid http(s) URL` };
}
