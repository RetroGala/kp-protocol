// Vercel Serverless Endpoint: Tamper-Proof Public Snapshot Sync
// POST /api/sync-snapshot — fetches verified player's stats directly from HenrikDev and writes via server_upsert_public_snapshot.

import {
  callSupabaseRest,
  callSupabaseRpc,
  computeAndBuildServerSnapshot,
  getSupabaseEnv,
  parseJsonBody,
  splitRiotId,
  verifySupabaseUser,
} from './_shared/serverAuth.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Henrik-Key');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

  try {
    const { user, token } = await verifySupabaseUser(req);
    const { serverSecret } = getSupabaseEnv();
    if (!serverSecret) {
      return res.status(500).json({ error: 'KP_SERVER_SECRET is not configured.', code: 'SERVER_CONFIG_ERROR' });
    }

    const body = parseJsonBody(req);
    const userHenrikKey = String(req.headers['x-henrik-key'] || '').trim();

    const rows = await callSupabaseRest(
      token,
      `public_snapshots?user_id=eq.${encodeURIComponent(user.id)}&select=*`
    );
    const existingSnap = Array.isArray(rows) ? rows[0] : null;

    let riotName = String(body.riotName || '').trim();
    let riotTag = String(body.riotTag || '').trim().replace(/^#/, '');
    let region = String(body.region || 'eu').trim().toLowerCase() || 'eu';

    // When verified, lock Riot identity strictly to the server-verified account (cannot impersonate someone else!)
    if (existingSnap?.is_verified && existingSnap?.verified_riot_id) {
      const parsed = splitRiotId(existingSnap.verified_riot_id);
      if (parsed.riotName && parsed.riotTag) {
        riotName = parsed.riotName;
        riotTag = parsed.riotTag;
        region = existingSnap.verified_region || region;
      }
    }

    if (!riotName || !riotTag) {
      return res.status(400).json({
        error: 'Riot ID and #TAG are required before syncing snapshot.',
        code: 'MISSING_RIOT_ID',
      });
    }

    const payload = await computeAndBuildServerSnapshot({
      user,
      existingSnap,
      riotName,
      riotTag,
      region,
      dailyGoal: body.dailyGoal,
      stopLossLimit: body.stopLossLimit,
      targetRankId: body.targetRankId,
      slug: body.slug,
      isPublic: existingSnap?.is_verified ? Boolean(body.isPublic ?? existingSnap.is_public) : false,
      challengeStartDate: body.challengeStartDate || '',
      tzOffsetMinutes: body.tzOffsetMinutes,
      userHenrikKey,
    });

    const saved = await callSupabaseRpc(token, 'server_upsert_public_snapshot', {
      p_server_secret: serverSecret,
      p_payload: payload,
    });

    return res.status(200).json({ ok: true, snapshot: saved });
  } catch (err) {
    const status = err?.status || 500;
    return res.status(status).json({
      error: err?.message || 'Snapshot sync failed.',
      code: err?.code || 'SNAPSHOT_SYNC_ERROR',
    });
  }
}
