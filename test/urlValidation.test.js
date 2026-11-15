import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isHttpUrl, isValidSpotifyId, parseSpotifyUrl, validateOptionalUrl } from '../src/lib/urlValidation.js';

const ID = '4uLU6hMCjMI75M1A2tKUQC';

test('legitimate Spotify links are accepted', () => {
  const cases = {
    [`https://open.spotify.com/track/${ID}`]: { type: 'track', id: ID },
    [`https://open.spotify.com/track/${ID}?si=abc123def456`]: { type: 'track', id: ID },
    [`https://open.spotify.com/album/${ID}/`]: { type: 'album', id: ID },
    [`https://open.spotify.com/playlist/5BU7iuKWstCxQQ5C45Zg8Y?si=c91a08c8045f4ecc`]: { type: 'playlist', id: '5BU7iuKWstCxQQ5C45Zg8Y' },
    [`https://open.spotify.com/embed/playlist/5BU7iuKWstCxQQ5C45Zg8Y?utm_source=generator`]: { type: 'playlist', id: '5BU7iuKWstCxQQ5C45Zg8Y' },
    [`https://open.spotify.com/intl-de/artist/${ID}`]: { type: 'artist', id: ID },
    [`https://open.spotify.com/intl-pt-BR/episode/${ID}`]: { type: 'episode', id: ID },
    [`https://open.spotify.com/user/someone/playlist/${ID}`]: { type: 'playlist', id: ID },
    [`  https://OPEN.SPOTIFY.COM/show/${ID}  `]: { type: 'show', id: ID },
  };
  for (const [url, expected] of Object.entries(cases)) assert.deepEqual(parseSpotifyUrl(url), expected, url);
});

test('non-HTTPS, lookalike, malformed and script Spotify URLs are rejected', () => {
  const bad = [
    `http://open.spotify.com/track/${ID}`,
    `javascript:alert(1)//open.spotify.com/embed/track/${ID}`,
    `javascript:alert(document.cookie)//embed/`,
    `https://open.spotify.com.evil.example/track/${ID}`,
    `https://evil-spotify.com/track/${ID}`,
    `https://spotify.com.evil.example/embed/track/${ID}`,
    `https://notopen.spotify.com/track/${ID}`,
    `https://spotify.com/track/${ID}`,
    `https://open.spotify.com@evil.example/track/${ID}`,
    `https://user:pass@open.spotify.com/track/${ID}`,
    `https://open.spotify.com:8443/track/${ID}`,
    `https://open.spotify.com/track/short`,
    `https://open.spotify.com/track/${ID}x`,
    `https://open.spotify.com/track/${ID}/extra`,
    `https://open.spotify.com/podcast/${ID}`,
    `https://open.spotify.com/`,
    `spotify:track:${ID}`,
    `//open.spotify.com/track/${ID}`,
    `data:text/html,<script>alert(1)</script>`,
    'not a url',
    '',
    null,
    42,
  ];
  for (const url of bad) assert.equal(parseSpotifyUrl(url), null, String(url));
});

test('Spotify IDs', () => {
  assert.equal(isValidSpotifyId(ID), true);
  for (const v of ['', 'abc', `${ID}?x`, '../../../x', `${ID.slice(0, 21)}-`, null]) assert.equal(isValidSpotifyId(v), false, String(v));
});

test('generic link fields accept only absolute http(s) URLs', () => {
  for (const ok of ['https://example.com/a.jpg', 'http://example.com/x', 'https://genius.com/artists/X']) assert.equal(isHttpUrl(ok), true, ok);
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:image/png;base64,AAAA', 'vbscript:x', '/relative/path', 'example.com', 'https://u:p@example.com/', `https://example.com/${'a'.repeat(2050)}`]) {
    assert.equal(isHttpUrl(bad), false, bad.slice(0, 40));
  }
});

test('validateOptionalUrl: empty clears, errors are field-specific', () => {
  assert.deepEqual(validateOptionalUrl('imageUrl', ''), { value: null });
  assert.deepEqual(validateOptionalUrl('imageUrl', null), { value: null });
  assert.deepEqual(validateOptionalUrl('imageUrl', '  https://x.example/a.png '), { value: 'https://x.example/a.png' });
  assert.match(validateOptionalUrl('imageUrl', 'javascript:alert(1)').error, /imageUrl/);
  assert.match(validateOptionalUrl('spotifyUrl', 'https://evil.example/embed/x', 'spotify').error, /spotifyUrl/);
  assert.deepEqual(validateOptionalUrl('spotifyUrl', `https://open.spotify.com/track/${ID}`, 'spotify'), { value: `https://open.spotify.com/track/${ID}` });
});
