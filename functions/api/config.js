// Cloudflare Pages Function: GET /api/config (public Supabase & RSO client flags)

export async function onRequestGet(context) {
  const { env, request } = context;
  const supabaseUrl = String(env.SUPABASE_URL || '').trim();
  const supabasePublishableKey = String(
    env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || ''
  ).trim();
  const rsoClientId = String(env.RIOT_RSO_CLIENT_ID || '').trim();
  const rsoClientSecret = String(env.RIOT_RSO_CLIENT_SECRET || '').trim();
  const origin = new URL(request.url).origin;
  const baseUrl = String(env.APP_BASE_URL || origin).replace(/\/+$/, '');
  const rsoRedirectUri = String(
    env.RIOT_RSO_REDIRECT_URI || `${baseUrl}/api/auth/rso/callback`
  ).trim();

  return new Response(
    JSON.stringify({
      ok: true,
      supabaseUrl,
      supabasePublishableKey,
      rsoEnabled: Boolean(rsoClientId && rsoClientSecret),
      rsoRedirectUri,
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      },
    }
  );
}
