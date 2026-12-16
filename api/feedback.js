// Vercel Serverless Function: POST /api/feedback
// Delivers user feedback from the PROTOCOL // RR site to the owner's private Discord webhook
// stored in process.env.FEEDBACK_DISCORD_WEBHOOK_URL (never exposed to the client).

const lastSubmitByIp = new Map();
const COOLDOWN_MS = 20_000;

function getClientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket?.remoteAddress || 'unknown';
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const webhookUrl = String(process.env.FEEDBACK_DISCORD_WEBHOOK_URL || '').trim();
  if (!webhookUrl) {
    return res.status(503).json({ error: 'Feedback webhook is not configured.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: 'Invalid JSON body.' });
    }
  }
  body = body || {};

  // Silent honeypot check against bots
  if (String(body.website || '').trim()) {
    return res.status(200).json({ ok: true });
  }

  const ip = getClientIp(req);
  const now = Date.now();
  const prev = lastSubmitByIp.get(ip) || 0;
  if (now - prev < COOLDOWN_MS) {
    const waitSec = Math.ceil((COOLDOWN_MS - (now - prev)) / 1000);
    return res.status(429).json({
      error: `Please wait ${waitSec}s before sending another message.`,
      retryAfter: waitSec,
    });
  }

  const message = String(body.message || '').trim();
  if (message.length < 5) {
    return res.status(400).json({ error: 'Message is too short (min 5 characters).' });
  }
  if (message.length > 1000) {
    return res.status(400).json({ error: 'Message is too long (max 1000 characters).' });
  }

  const rawCat = String(body.category || 'idea').toLowerCase();
  const category = rawCat === 'bug' || rawCat === 'other' ? rawCat : 'idea';
  const contact = String(body.contact || '').trim().slice(0, 80);
  const lang = String(body.lang || 'en').toUpperCase().slice(0, 4);
  const view = String(body.view || 'calendar').trim().slice(0, 24);
  const origin = String(req.headers.origin || req.headers.host || 'protocolrr.com').slice(0, 80);

  const catMeta = {
    bug: { title: '🐛 Hata Bildirimi (Bug)', color: 0xff4655 },
    idea: { title: '💡 Öneri / İstek (Idea)', color: 0x00e5a0 },
    other: { title: '💬 Geri Bildirim (Feedback)', color: 0x38bdf8 },
  }[category];

  const fields = [
    { name: 'Dil / Sayfa', value: `${lang} • ${view}`, inline: true },
    { name: 'Kaynak', value: origin, inline: true },
  ];
  if (contact) {
    fields.unshift({ name: 'İletişim / Riot ID', value: contact, inline: true });
  }

  const payload = {
    username: 'PROTOCOL // RR',
    embeds: [
      {
        title: catMeta.title,
        description: message,
        color: catMeta.color,
        fields,
        footer: { text: 'PROTOCOL // RR • Site Feedback' },
        timestamp: new Date().toISOString(),
      },
    ],
  };

  try {
    const resp = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return res.status(502).json({
        error: `Discord webhook returned HTTP ${resp.status}`,
        detail: errText.slice(0, 120),
      });
    }

    lastSubmitByIp.set(ip, now);
    if (lastSubmitByIp.size > 500) {
      for (const [k, ts] of lastSubmitByIp.entries()) {
        if (now - ts > COOLDOWN_MS * 3) lastSubmitByIp.delete(k);
      }
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(502).json({ error: err?.message || 'Failed to deliver feedback.' });
  }
}
