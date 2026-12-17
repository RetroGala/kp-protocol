// Vercel Serverless Proxy for Discord Webhooks

const DISCORD_PREFIXES = [
  'https://discord.com/api/webhooks/',
  'https://discordapp.com/api/webhooks/',
];

// In-memory 5-minute deduplication to prevent duplicate alerts from multiple open tabs or origins
const RECENT_DISPATCHES = new Map();
const DEDUP_WINDOW_MS = 5 * 60 * 1000;

function buildEmbedFingerprint(cleanUrl, payload) {
  const embed = Array.isArray(payload?.embeds) ? payload.embeds[0] : null;
  if (!embed || typeof embed !== 'object') return '';
  const title = String(embed.title || '').trim();
  const fields = Array.isArray(embed.fields)
    ? embed.fields.map((f) => `${String(f?.name || '')}:${String(f?.value || '')}`).join('|')
    : '';
  if (!title && !fields) return '';
  return `${cleanUrl}::${title}::${fields}`;
}

function pruneRecentDispatches(now) {
  for (const [k, ts] of RECENT_DISPATCHES.entries()) {
    if (now - ts > DEDUP_WINDOW_MS) RECENT_DISPATCHES.delete(k);
  }
  if (RECENT_DISPATCHES.size > 300) {
    const oldest = [...RECENT_DISPATCHES.entries()].sort((a, b) => a[1] - b[1]);
    for (let i = 0; i < oldest.length - 200; i += 1) {
      RECENT_DISPATCHES.delete(oldest[i][0]);
    }
  }
}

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

  const now = Date.now();
  pruneRecentDispatches(now);
  const fingerprint = buildEmbedFingerprint(cleanUrl, payload);
  if (fingerprint) {
    const lastSent = RECENT_DISPATCHES.get(fingerprint);
    if (lastSent && now - lastSent < DEDUP_WINDOW_MS) {
      return res.status(200).json({ ok: true, deduplicated: true });
    }
    // Claim immediately so simultaneous requests from two tabs don't race
    RECENT_DISPATCHES.set(fingerprint, now);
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
      if (fingerprint) RECENT_DISPATCHES.delete(fingerprint);
      const txt = await upstream.text();
      return res.status(upstream.status).json({ error: `Discord error (${upstream.status}): ${txt.slice(0, 160)}` });
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    if (fingerprint) RECENT_DISPATCHES.delete(fingerprint);
    return res.status(502).json({ error: `Discord proxy error: ${err.message}` });
  }
}
