// Vercel Serverless Proxy for HenrikDev Valorant API
// Supports BYOK (user's Authorization header) and optional shared server HENRIK_API_KEY fallback
// with endpoint allowlisting, per-IP sliding-window throttling, and Edge CDN cache headers.

const ALLOWED_SHARED_PATH_RE =
  /^\/valorant\/(v1\/account|v2\/mmr|v1\/mmr-history|v1\/stored-mmr-history|v2\/stored-mmr-history|v1\/by-puuid\/stored-mmr-history|v2\/by-puuid\/stored-mmr-history|v1\/stored-matches|v1\/by-puuid\/stored-matches|v3\/matches|v4\/matches|v4\/by-puuid\/matches|v2\/match|v4\/match)\//;
const IMMUTABLE_MATCH_RE = /^\/valorant\/v[24]\/match\//;
const ARCHIVE_PATH_RE = /^\/valorant\/v[12]\/(?:by-puuid\/)?stored-/;

const SHARED_RATE_WINDOW_MS = 60_000;
const SHARED_RATE_MAX_REQ = 45;
const ipBuckets = new Map();

function consumeSharedIpQuota(ip) {
  const now = Date.now();
  const key = ip || 'unknown';
  let bucket = ipBuckets.get(key);
  if (!bucket) {
    bucket = [];
    ipBuckets.set(key, bucket);
  }
  while (bucket.length > 0 && now - bucket[0] >= SHARED_RATE_WINDOW_MS) {
    bucket.shift();
  }
  if (bucket.length >= SHARED_RATE_MAX_REQ) {
    const oldest = bucket[0] || now;
    const retryAfter = Math.max(5, Math.ceil((SHARED_RATE_WINDOW_MS - (now - oldest)) / 1000));
    return { allowed: false, retryAfter };
  }
  bucket.push(now);
  if (ipBuckets.size > 1500) {
    const oldestKey = ipBuckets.keys().next().value;
    if (oldestKey) ipBuckets.delete(oldestKey);
  }
  return { allowed: true, retryAfter: 0 };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Expose-Headers', 'Retry-After, x-ratelimit-reset');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const userKey = (req.headers.authorization || '').trim();
  const serverKey = (process.env.HENRIK_API_KEY || '').trim();
  const usingSharedKey = !userKey;
  const apiKey = userKey || serverKey;

  if (!apiKey) {
    return res.status(400).json({
      error: 'HenrikDev API key required.',
      code: 'SERVER_KEY_NOT_CONFIGURED',
    });
  }

  const rawPath = Array.isArray(req.query.path) ? req.query.path.join('/') : req.query.path || '';
  const cleanPath = `/${rawPath.replace(/^\/+/, '')}`;
  if (!cleanPath.startsWith('/valorant/')) {
    return res.status(403).json({ error: 'Only /valorant/* endpoints are allowed.' });
  }

  if (usingSharedKey && !ALLOWED_SHARED_PATH_RE.test(cleanPath)) {
    return res.status(403).json({ error: 'Endpoint not permitted with shared server key.' });
  }

  if (usingSharedKey) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const clientIp = fwd || req.socket?.remoteAddress || 'unknown';
    const quota = consumeSharedIpQuota(clientIp);
    if (!quota.allowed) {
      res.setHeader('Retry-After', String(quota.retryAfter));
      return res.status(429).json({
        error: 'Shared server rate limit reached. Wait a moment or add your own HenrikDev API key.',
        code: 'SHARED_RATE_LIMITED',
      });
    }
  }

  // Rebuild query string excluding internal `path` rewrite param
  const url = new URL(req.url, 'http://localhost');
  url.searchParams.delete('path');
  const qs = url.searchParams.toString();
  const target = `https://api.henrikdev.xyz${cleanPath}${qs ? `?${qs}` : ''}`;

  try {
    const upstream = await fetch(target, {
      headers: {
        Authorization: apiKey,
        'User-Agent': 'ValKPTracker/1.0',
        Accept: 'application/json',
      },
    });
    const text = await upstream.text();
    for (const h of ['retry-after', 'x-ratelimit-reset']) {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    }
    if (usingSharedKey && upstream.status === 200) {
      if (IMMUTABLE_MATCH_RE.test(cleanPath)) {
        res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=600');
      } else if (ARCHIVE_PATH_RE.test(cleanPath)) {
        res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
      } else {
        res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=60');
      }
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(upstream.status).send(text);
  } catch (err) {
    return res.status(502).json({ error: `HenrikDev proxy error: ${err.message}` });
  }
}
