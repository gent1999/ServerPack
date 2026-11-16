/**
 * Parses FRONTEND_URL into the CORS allowlist.
 *
 * FRONTEND_URL may hold ONE origin or a comma-separated list of exact origins,
 * e.g. "http://localhost:8080,http://127.0.0.1:8080" -- the same local site is
 * reachable under both names, and browsers send the name in the address bar as
 * the Origin of every POST (including same-origin ones), so each must be listed.
 *
 * Every entry must be a bare http(s) origin (scheme://host[:port], no path,
 * query, trailing slash or wildcard); anything else aborts startup rather than
 * silently widening or breaking CORS.
 */
export function parseAllowedOrigins(value) {
  if (value === undefined || value === null || String(value).trim() === '') return [];
  return String(value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      let url;
      try {
        url = new URL(entry);
      } catch {
        throw new Error(`FRONTEND_URL: "${entry}" is not a valid origin`);
      }
      // Hostname, IPv4 or bracketed IPv6 only (the URL parser would accept "*").
      const hostOk = /^[a-z0-9.-]+$/i.test(url.hostname) || /^\[[0-9a-f:.]+\]$/i.test(url.hostname);
      if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.origin !== entry || !hostOk) {
        throw new Error(`FRONTEND_URL: "${entry}" must be an exact origin like https://example.com (no path, trailing slash or wildcard)`);
      }
      return url.origin;
    });
}
