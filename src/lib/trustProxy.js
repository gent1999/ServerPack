import net from 'node:net';

// Named ranges understood by Express/proxy-addr.
const NAMED_RANGES = new Set(['loopback', 'linklocal', 'uniquelocal']);

/**
 * Parses TRUST_PROXY into a value for Express's "trust proxy" setting.
 *
 * Only explicit proxy addresses are accepted: a comma-separated list of IPs,
 * CIDR ranges, or the named ranges above. Values that would trust arbitrary
 * hops -- `true`, hop counts like `1`, `*`, or a /0 range -- are rejected,
 * because they let any client forge X-Forwarded-For and pick its own req.ip
 * (and with it, its own rate-limit bucket).
 *
 * Unset/empty returns null, meaning "leave Express's default" (trust no
 * proxy; req.ip is the TCP peer). That keeps behavior identical wherever
 * TRUST_PROXY isn't configured (e.g. the current Vercel deployment).
 *
 * @param {string | undefined | null} raw
 * @returns {string[] | null}
 */
export function parseTrustProxy(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;

  const entries = String(raw)
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  for (const entry of entries) {
    if (NAMED_RANGES.has(entry)) continue;

    const parts = entry.split('/');
    const [address, bits] = parts;
    const version = net.isIP(address);

    if (parts.length > 2 || version === 0) {
      throw new Error(
        `Invalid TRUST_PROXY entry "${entry}": expected an IP address, a CIDR range, or one of ` +
          `${[...NAMED_RANGES].join('/')}. Unrestricted values (true, hop counts, *) are not allowed.`
      );
    }

    if (bits !== undefined) {
      const max = version === 4 ? 32 : 128;
      if (!/^\d+$/.test(bits) || Number(bits) > max) {
        throw new Error(`Invalid TRUST_PROXY entry "${entry}": prefix length must be 1-${max}.`);
      }
      if (Number(bits) === 0) {
        throw new Error(`Invalid TRUST_PROXY entry "${entry}": a /0 range would trust every address.`);
      }
    }
  }

  return entries.length ? entries : null;
}

/**
 * Applies TRUST_PROXY to an Express app. Throws (so the server refuses to
 * start) on an invalid value rather than silently trusting nothing or
 * everything.
 */
export function applyTrustProxy(app, raw = process.env.TRUST_PROXY) {
  const trusted = parseTrustProxy(raw);
  if (trusted) app.set('trust proxy', trusted);
  return trusted;
}
