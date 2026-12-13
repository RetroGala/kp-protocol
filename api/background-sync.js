// Background Sync Endpoint (invoked every 3 minutes by Supabase pg_cron + pg_net).
// Strictly protected by KP_SERVER_SECRET via constant-time header verification.

import crypto from 'node:crypto';
import { getSupabaseEnv, parseJsonBody } from './_shared/serverAuth.js';
import { runScheduledBackgroundSync } from './_shared/backgroundSync.js';

function isValidSecret(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided), 'utf8');
  const b = Buffer.from(String(expected), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const { serverSecret } = getSupabaseEnv();
  const providedSecret = String(req.headers?.['x-kp-server-secret'] || '').trim();
  if (!isValidSecret(providedSecret, serverSecret)) {
    return res.status(401).json({ error: 'Unauthorized', code: 'INVALID_SERVER_SECRET' });
  }

  try {
    const body = parseJsonBody(req);
    const resSync = await runScheduledBackgroundSync({
      executionId: body.executionId,
      name: body.name || 'kp_protocol_bg_sync_3m',
      scheduledAt: body.scheduledAt,
    });
    console.log('[background-sync]', JSON.stringify(resSync));
    return res.status(200).json({ ok: true, ...resSync });
  } catch (err) {
    console.error('[background-sync] failed:', err);
    return res.status(err?.status || 500).json({
      error: err?.message || 'Background sync execution failed.',
    });
  }
}
