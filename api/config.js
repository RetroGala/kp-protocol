// Vercel Serverless Endpoint: Public Supabase & RSO client configuration (never leaks secrets)

export default function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const supabaseUrl = (process.env.SUPABASE_URL || '').trim();
  const supabasePublishableKey = (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();
  const rsoClientId = (process.env.RIOT_RSO_CLIENT_ID || '').trim();
  const rsoClientSecret = (process.env.RIOT_RSO_CLIENT_SECRET || '').trim();
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  const baseUrl = (process.env.APP_BASE_URL || (host ? `${proto}://${host}` : '')).replace(/\/+$/, '');
  const rsoRedirectUri = (
    process.env.RIOT_RSO_REDIRECT_URI ||
    (baseUrl ? `${baseUrl}/api/auth/rso/callback` : '/api/auth/rso/callback')
  ).trim();

  return res.status(200).json({
    ok: true,
    supabaseUrl,
    supabasePublishableKey,
    rsoEnabled: Boolean(rsoClientId && rsoClientSecret),
    rsoRedirectUri,
  });
}
