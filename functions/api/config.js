// Cloudflare Pages Function: GET /api/config (public Supabase client config)

export async function onRequestGet(context) {
  const { env } = context;
  const supabaseUrl = String(env.SUPABASE_URL || '').trim();
  const supabasePublishableKey = String(
    env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || ''
  ).trim();

  const hasServerHenrikKey = Boolean(String(env.HENRIK_API_KEY || '').trim());

  return new Response(
    JSON.stringify({
      ok: true,
      supabaseUrl,
      supabasePublishableKey,
      hasServerHenrikKey,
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
