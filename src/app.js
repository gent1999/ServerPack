import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import authRoutes from './routes/authRoutes.js';
import { adminArticleRoutes, publicArticleRoutes } from './routes/articleRoutes.js';
import { adminArtistRoutes, publicArtistRoutes } from './routes/artistRoutes.js';
import { adminRadioTrackRoutes, publicRadioTrackRoutes } from './routes/radioTrackRoutes.js';
import { applyTrustProxy } from './lib/trustProxy.js';
import { parseAllowedOrigins } from './lib/allowedOrigins.js';

const app = express();

// Trust X-Forwarded-For ONLY from the known reverse proxy (TRUST_PROXY: an
// explicit IP/CIDR list, e.g. the Wolfpack nginx container's fixed address),
// so req.ip -- and the per-IP login rate limit -- reflect the real visitor.
// Unset = Express default (no proxy trusted). Invalid values abort startup.
applyTrustProxy(app);

// FRONTEND_URL: one origin or a comma-separated list (see lib/allowedOrigins.js).
const allowedOrigins = ['http://localhost:5173', ...parseAllowedOrigins(process.env.FRONTEND_URL)];

app.use(helmet());
app.use(
  cors({
    origin(origin, callback) {
      // Allow same-origin/non-browser requests (no Origin header) and any
      // configured frontend origin; reject everything else.
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      callback(new Error('Not allowed by CORS'));
    },
  })
);
// inflate: false -- no Wolfpack client sends compressed request bodies, so
// Content-Encoding'd bodies are rejected (415) before any decompression
// stream exists. Defense in depth for GHSA-27r3-jxmh-p828 (body-parser
// < 2.4.0 left a finished decoder piped with no error listener, letting a
// crafted compressed body crash the process); body-parser is also >= 2.4.0.
app.use(express.json({ limit: '1mb', inflate: false }));

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.use('/api/auth', authRoutes);
app.use('/api/admin/articles', adminArticleRoutes);
app.use('/api/articles', publicArticleRoutes);
app.use('/api/admin/artists', adminArtistRoutes);
app.use('/api/artists', publicArtistRoutes);
app.use('/api/admin/radio-tracks', adminRadioTrackRoutes);
app.use('/api/radio-tracks', publicRadioTrackRoutes);

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Centralized error handler -- must be declared last, with 4 args, for
// Express to recognize it as an error middleware.
app.use((err, req, res, next) => {
  if (err.message === 'Not allowed by CORS') {
    return res.status(403).json({ error: 'Not allowed by CORS' });
  }

  console.error(err);
  const isProd = process.env.NODE_ENV === 'production';
  res.status(err.status || 500).json({ error: isProd ? 'Internal server error' : err.message });
});

export default app;
