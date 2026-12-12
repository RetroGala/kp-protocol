// Vercel Serverless Proxy for Discord Webhooks

const DISCORD_PREFIXES = [
  'https://discord.com/api/webhooks/',
  'https://discordapp.com/api/webhooks/',
];

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const { webhookUrl, payload } = req.body || {};
  const cleanUrl = String(webhookUrl || '').trim();
  if (!DISCORD_PREFIXES.some((p) => cleanUrl.startsWith(p)) || !payload || typeof payload !== 'object') {
    return res.status(400).json({ error: 'Invalid Discord Webhook URL or payload.' });
  }

  try {
    const upstream = await fetch(cleanUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'ValKPTracker/1.0',
      },
      body: JSON.stringify(payload),
    });
    if (!upstream.ok) {
      const txt = await upstream.text();
      return res.status(upstream.status).json({ error: `Discord error (${upstream.status}): ${txt.slice(0, 160)}` });
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(502).json({ error: `Discord proxy error: ${err.message}` });
  }
}
