// Vercel Serverless Endpoint: Public Supabase client configuration (never leaks secrets)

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

  const hasServerHenrikKey = Boolean((process.env.HENRIK_API_KEY || '').trim());

  return res.status(200).json({
    ok: true,
    supabaseUrl,
    supabasePublishableKey,
    hasServerHenrikKey,
  });
}
