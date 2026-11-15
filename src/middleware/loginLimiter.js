import rateLimit from 'express-rate-limit';

export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_MAX_ATTEMPTS = 10;

/**
 * Admin login brute-force protection: 10 attempts per 15 minutes per client
 * IP (successful logins count too, as before).
 *
 * The key is express-rate-limit's default -- req.ip (IPv6 collapsed to its
 * /56 subnet). req.ip is only as trustworthy as the "trust proxy" setting:
 * behind the Wolfpack nginx proxy, src/app.js trusts exactly that proxy's
 * address (TRUST_PROXY), so req.ip is the visitor address nginx itself
 * observed -- never a value a client typed into X-Forwarded-For.
 *
 * A factory (not a module-level singleton) so tests get a fresh store.
 */
export function createLoginLimiter() {
  return rateLimit({
    windowMs: LOGIN_WINDOW_MS,
    limit: LOGIN_MAX_ATTEMPTS,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many login attempts. Please try again later.' },
  });
}
