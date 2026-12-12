// Cloudflare Pages Function: POST /api/discord-image (uploads a PNG to a Discord webhook)

const DISCORD_PREFIXES = [
  'https://discord.com/api/webhooks/',
  'https://discordapp.com/api/webhooks/',
];
const MAX_BASE64_LEN = 8 * 1024 * 1024;

export async function onRequest({ request }) {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json',
  };
  const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: cors });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return json(405, { error: 'Method Not Allowed' });

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return json(400, { error: 'Invalid JSON body.' });

  const url = String(body.webhookUrl || '').trim();
  const b64 = typeof body.dataBase64 === 'string' ? body.dataBase64 : '';
  if (!DISCORD_PREFIXES.some((p) => url.startsWith(p)) || !b64) {
    return json(400, { error: 'Invalid Discord Webhook URL or image.' });
  }
  if (b64.length > MAX_BASE64_LEN) {
    return json(413, { error: 'Image payload too large.' });
  }

  let bytes;
  try {
    bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    if (!bytes.length || bytes.length > 6 * 1024 * 1024) {
      return json(bytes.length ? 413 : 400, { error: 'Invalid or oversized image.' });
    }
  } catch {
    return json(400, { error: 'Invalid base64 image data.' });
  }

  const filename = String(body.filename || 'kp-card.png').replace(/[^\w.-]/g, '_');
  const form = new FormData();
  form.append(
    'payload_json',
    JSON.stringify({ username: 'KP // PROTOCOL', content: String(body.content || ''), attachments: [{ id: 0, filename }] })
  );
  form.append('files[0]', new Blob([bytes], { type: 'image/png' }), filename);

  try {
    const upstream = await fetch(url, { method: 'POST', body: form });
    if (!upstream.ok) {
      const txt = await upstream.text();
      return json(upstream.status, { error: `Discord error (${upstream.status}): ${txt.slice(0, 160)}` });
    }
    return json(200, { ok: true });
  } catch (err) {
    return json(502, { error: `Discord upstream error: ${err?.message || 'network failure'}` });
  }
}
