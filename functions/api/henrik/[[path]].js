// Cloudflare Pages Function proxy for /api/henrik/*
// Supports BYOK (user's Authorization header) and optional shared server HENRIK_API_KEY fallback.

const ALLOWED_SHARED_PATH_RE =
  /^\/valorant\/(v1\/account|v2\/mmr|v1\/mmr-history|v1\/stored-mmr-history|v2\/stored-mmr-history|v1\/stored-matches|v3\/matches|v2\/match|v4\/match)\//;
const IMMUTABLE_MATCH_RE = /^\/valorant\/v[24]\/match\//;
const ARCHIVE_PATH_RE = /^\/valorant\/v[12]\/stored-/;

export async function onRequest(context) {
  const { request, params, env } = context;
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Expose-Headers': 'Retry-After, x-ratelimit-reset',
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const userKey = (request.headers.get('Authorization') || '').trim();
  const serverKey = String(env?.HENRIK_API_KEY || '').trim();
  const usingSharedKey = !userKey;
  const apiKey = userKey || serverKey;

  if (!apiKey) {
    return new Response(
      JSON.stringify({
        error: 'HenrikDev API key required.',
        code: 'SERVER_KEY_NOT_CONFIGURED',
      }),
      {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }

  const parts = Array.isArray(params.path) ? params.path.join('/') : params.path || '';
  const cleanPath = `/${parts.replace(/^\/+/, '')}`;
  if (!cleanPath.startsWith('/valorant/')) {
    return new Response(JSON.stringify({ error: 'Only /valorant/* endpoints are allowed.' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (usingSharedKey && !ALLOWED_SHARED_PATH_RE.test(cleanPath)) {
    return new Response(
      JSON.stringify({ error: 'Endpoint not permitted with shared server key.' }),
      {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }

  const reqUrl = new URL(request.url);
  const target = `https://api.henrikdev.xyz${cleanPath}${reqUrl.search}`;

  const upstream = await fetch(target, {
    headers: {
      Authorization: apiKey,
      'User-Agent': 'ValKPTracker/1.0',
      Accept: 'application/json',
    },
  });

  const respHeaders = new Headers(corsHeaders);
  respHeaders.set('Content-Type', 'application/json; charset=utf-8');
  for (const h of ['retry-after', 'x-ratelimit-reset']) {
    const v = upstream.headers.get(h);
    if (v) respHeaders.set(h, v);
  }
  if (usingSharedKey && upstream.status === 200) {
    respHeaders.set(
      'Cache-Control',
      IMMUTABLE_MATCH_RE.test(cleanPath)
        ? 'public, s-maxage=3600, stale-while-revalidate=600'
        : ARCHIVE_PATH_RE.test(cleanPath)
        ? 'public, s-maxage=300, stale-while-revalidate=600'
        : 'public, s-maxage=60, stale-while-revalidate=60'
    );
  }

  return new Response(await upstream.text(), {
    status: upstream.status,
    headers: respHeaders,
  });
}
