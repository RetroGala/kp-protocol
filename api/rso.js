// Vercel Serverless Endpoint for Riot Sign-On (RSO) OAuth2 (?action=login | ?action=callback)

import crypto from 'crypto';

const RIOT_AUTH_URL = 'https://auth.riotgames.com/authorize';
const RIOT_TOKEN_URL = 'https://auth.riotgames.com/token';

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

function getRedirectUri(req) {
  if (process.env.RIOT_RSO_REDIRECT_URI) {
    return process.env.RIOT_RSO_REDIRECT_URI.trim();
  }
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
  const base = (process.env.APP_BASE_URL || `${proto}://${host}`).replace(/\/+$/, '');
  return `${base}/api/auth/rso/callback`;
}

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const action = String(req.query.action || url.searchParams.get('action') || 'login');
  const clientId = (process.env.RIOT_RSO_CLIENT_ID || '').trim();
  const clientSecret = (process.env.RIOT_RSO_CLIENT_SECRET || '').trim();
  const accountRegion = (process.env.RIOT_RSO_ACCOUNT_REGION || 'europe').trim();
  const redirectUri = getRedirectUri(req);

  if (action === 'login') {
    const wantJson = url.searchParams.get('format') === 'json';
    if (!clientId || !clientSecret) {
      if (wantJson) {
        return res.status(200).json({
          configured: false,
          message:
            'Riot Sign-On (RSO) için Riot Developer Portal onaylı RIOT_RSO_CLIENT_ID ve RIOT_RSO_CLIENT_SECRET ortam değişkenleri gereklidir.',
        });
      }
      res.writeHead(302, { Location: '/#rso_status=unconfigured' });
      return res.end();
    }

    const state = crypto.randomBytes(24).toString('base64url');
    const authParams = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid offline_access',
      state,
    });
    const secureFlag = (req.headers['x-forwarded-proto'] || '').includes('https') ? '; Secure' : '';
    res.setHeader(
      'Set-Cookie',
      `rso_oauth_state=${encodeURIComponent(state)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600${secureFlag}`
    );
    res.writeHead(302, { Location: `${RIOT_AUTH_URL}?${authParams.toString()}` });
    return res.end();
  }

  if (action === 'callback') {
    const errParam = url.searchParams.get('error');
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const cookies = parseCookies(req.headers.cookie);

    const clearCookie = 'rso_oauth_state=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0';
    res.setHeader('Set-Cookie', clearCookie);

    if (errParam) {
      res.writeHead(302, { Location: `/#rso_status=error&rso_reason=${encodeURIComponent(errParam)}` });
      return res.end();
    }
    if (!code || !state || !cookies.rso_oauth_state || state !== cookies.rso_oauth_state) {
      res.writeHead(302, { Location: '/#rso_status=error&rso_reason=invalid_state' });
      return res.end();
    }
    if (!clientId || !clientSecret) {
      res.writeHead(302, { Location: '/#rso_status=unconfigured' });
      return res.end();
    }

    try {
      const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
      const tokenRes = await fetch(RIOT_TOKEN_URL, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
        }).toString(),
      });
      const tokenJson = await tokenRes.json().catch(() => null);
      if (!tokenRes.ok || !tokenJson?.access_token) {
        const msg = tokenJson?.error_description || tokenJson?.error || `token_http_${tokenRes.status}`;
        res.writeHead(302, { Location: `/#rso_status=error&rso_reason=${encodeURIComponent(msg)}` });
        return res.end();
      }

      const regions = Array.from(new Set([accountRegion, 'europe', 'americas']));
      let account = null;
      for (const reg of regions) {
        const accRes = await fetch(
          `https://${reg}.api.riotgames.com/riot/account/v1/accounts/me`,
          { headers: { Authorization: `Bearer ${tokenJson.access_token}` } }
        );
        if (accRes.ok) {
          account = await accRes.json().catch(() => null);
          if (account?.puuid) break;
        }
      }

      if (!account?.puuid) {
        res.writeHead(302, { Location: '/#rso_status=error&rso_reason=account_lookup_failed' });
        return res.end();
      }

      const hash = new URLSearchParams({
        rso_status: 'linked',
        puuid: account.puuid,
        gameName: account.gameName || '',
        tagLine: account.tagLine || '',
      }).toString();
      res.writeHead(302, { Location: `/#${hash}` });
      return res.end();
    } catch (err) {
      res.writeHead(302, {
        Location: `/#rso_status=error&rso_reason=${encodeURIComponent(err.message || 'rso_exception')}`,
      });
      return res.end();
    }
  }

  return res.status(400).json({ error: 'Unknown RSO action.' });
}
