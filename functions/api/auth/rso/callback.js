// Cloudflare Pages Function: GET /api/auth/rso/callback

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

export async function onRequestGet(context) {
  const { env, request } = context;
  const url = new URL(request.url);
  const errParam = url.searchParams.get('error');
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const cookies = parseCookies(request.headers.get('Cookie') || '');

  const clientId = String(env.RIOT_RSO_CLIENT_ID || '').trim();
  const clientSecret = String(env.RIOT_RSO_CLIENT_SECRET || '').trim();
  const accountRegion = String(env.RIOT_RSO_ACCOUNT_REGION || 'europe').trim();
  const baseUrl = String(env.APP_BASE_URL || url.origin).replace(/\/+$/, '');
  const redirectUri = String(
    env.RIOT_RSO_REDIRECT_URI || `${baseUrl}/api/auth/rso/callback`
  ).trim();

  const makeRedirect = (location) =>
    new Response(null, {
      status: 302,
      headers: {
        Location: location,
        'Set-Cookie': 'rso_oauth_state=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0',
      },
    });

  if (errParam) {
    return makeRedirect(`${url.origin}/#rso_status=error&rso_reason=${encodeURIComponent(errParam)}`);
  }
  if (!code || !state || !cookies.rso_oauth_state || state !== cookies.rso_oauth_state) {
    return makeRedirect(`${url.origin}/#rso_status=error&rso_reason=invalid_state`);
  }
  if (!clientId || !clientSecret) {
    return makeRedirect(`${url.origin}/#rso_status=unconfigured`);
  }

  try {
    const basicAuth = btoa(`${clientId}:${clientSecret}`);
    const tokenRes = await fetch('https://auth.riotgames.com/token', {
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
      return makeRedirect(`${url.origin}/#rso_status=error&rso_reason=${encodeURIComponent(msg)}`);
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
      return makeRedirect(`${url.origin}/#rso_status=error&rso_reason=account_lookup_failed`);
    }

    const hash = new URLSearchParams({
      rso_status: 'linked',
      puuid: account.puuid,
      gameName: account.gameName || '',
      tagLine: account.tagLine || '',
    }).toString();

    return makeRedirect(`${url.origin}/#${hash}`);
  } catch (err) {
    return makeRedirect(
      `${url.origin}/#rso_status=error&rso_reason=${encodeURIComponent(err.message || 'rso_exception')}`
    );
  }
}
