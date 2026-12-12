// Cloudflare Pages Function proxy for /api/henrik/*

export async function onRequest(context) {
  const { request, params } = context;
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Expose-Headers': 'Retry-After, x-ratelimit-reset',
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const apiKey = (request.headers.get('Authorization') || '').trim();
  if (!apiKey) {
    return new Response(JSON.stringify({ error: 'Missing Authorization API key.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const parts = Array.isArray(params.path) ? params.path.join('/') : params.path || '';
  const cleanPath = `/${parts.replace(/^\/+/, '')}`;
  if (!cleanPath.startsWith('/valorant/')) {
    return new Response(JSON.stringify({ error: 'Only /valorant/* endpoints are allowed.' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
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

  return new Response(await upstream.text(), {
    status: upstream.status,
    headers: respHeaders,
  });
}
