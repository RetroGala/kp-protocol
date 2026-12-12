// Vercel Serverless Proxy for HenrikDev Valorant API

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Expose-Headers', 'Retry-After, x-ratelimit-reset');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const apiKey = (req.headers.authorization || '').trim();
  if (!apiKey) {
    return res.status(400).json({ error: 'Missing Authorization API key.' });
  }

  const rawPath = Array.isArray(req.query.path) ? req.query.path.join('/') : req.query.path || '';
  const cleanPath = `/${rawPath.replace(/^\/+/, '')}`;
  if (!cleanPath.startsWith('/valorant/')) {
    return res.status(403).json({ error: 'Only /valorant/* endpoints are allowed.' });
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
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(upstream.status).send(text);
  } catch (err) {
    return res.status(502).json({ error: `HenrikDev proxy error: ${err.message}` });
  }
}
