// Cloudflare Pages Function: GET /api/auth/rso/login

function randomStateToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function onRequestGet(context) {
  const { env, request } = context;
  const url = new URL(request.url);
  const wantJson = url.searchParams.get('format') === 'json';

  const clientId = String(env.RIOT_RSO_CLIENT_ID || '').trim();
  const clientSecret = String(env.RIOT_RSO_CLIENT_SECRET || '').trim();

  if (!clientId || !clientSecret) {
    if (wantJson) {
      return new Response(
        JSON.stringify({
          configured: false,
          message:
            'Riot Sign-On (RSO) için Riot Developer Portal onaylı RIOT_RSO_CLIENT_ID ve RIOT_RSO_CLIENT_SECRET ortam değişkenleri gereklidir.',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
      );
    }
    return Response.redirect(`${url.origin}/#rso_status=unconfigured`, 302);
  }

  const baseUrl = String(env.APP_BASE_URL || url.origin).replace(/\/+$/, '');
  const redirectUri = String(
    env.RIOT_RSO_REDIRECT_URI || `${baseUrl}/api/auth/rso/callback`
  ).trim();
  const state = randomStateToken();

  const authParams = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid offline_access',
    state,
  });

  const headers = new Headers();
  headers.set('Location', `https://auth.riotgames.com/authorize?${authParams.toString()}`);
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  headers.set(
    'Set-Cookie',
    `rso_oauth_state=${encodeURIComponent(state)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600${secure}`
  );

  return new Response(null, { status: 302, headers });
}
