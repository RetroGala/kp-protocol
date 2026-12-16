// Vercel Serverless Proxy: POST /api/discord-image (uploads a PNG to a Discord webhook)

const DISCORD_PREFIXES = [
  'https://discord.com/api/webhooks/',
  'https://discordapp.com/api/webhooks/',
];
const MAX_BASE64_LEN = 8 * 1024 * 1024;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

  let body = {};
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  } catch {
    return res.status(400).json({ error: 'Invalid JSON body.' });
  }

  const url = String(body.webhookUrl || '').trim();
  const b64 = typeof body.dataBase64 === 'string' ? body.dataBase64 : '';
  if (!DISCORD_PREFIXES.some((p) => url.startsWith(p)) || !b64) {
    return res.status(400).json({ error: 'Invalid Discord Webhook URL or image.' });
  }
  if (b64.length > MAX_BASE64_LEN) {
    return res.status(413).json({ error: 'Image payload too large.' });
  }

  let imgBuf;
  try {
    imgBuf = Buffer.from(b64, 'base64');
    if (!imgBuf.length || imgBuf.length > 6 * 1024 * 1024) {
      return res.status(imgBuf.length ? 413 : 400).json({ error: 'Invalid or oversized image.' });
    }
  } catch {
    return res.status(400).json({ error: 'Invalid base64 image data.' });
  }

  const filename = String(body.filename || 'kp-card.png').replace(/[^\w.-]/g, '_');
  const form = new FormData();
  form.append(
    'payload_json',
    JSON.stringify({ username: 'PROTOCOL // RR', content: String(body.content || ''), attachments: [{ id: 0, filename }] })
  );
  form.append('files[0]', new Blob([imgBuf], { type: 'image/png' }), filename);

  try {
    const upstream = await fetch(url, { method: 'POST', body: form });
    if (!upstream.ok) {
      const txt = await upstream.text();
      return res.status(upstream.status).json({ error: `Discord error (${upstream.status}): ${txt.slice(0, 160)}` });
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(502).json({ error: `Discord upstream error: ${err?.message || 'network failure'}` });
  }
}
