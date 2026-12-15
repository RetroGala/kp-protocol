// Vercel Serverless Endpoint: Tamper-Proof Public Snapshot Sync
// POST /api/sync-snapshot — fetches verified player's stats directly from HenrikDev and writes via server_upsert_public_snapshot.

import {
  callSupabaseRest,
  callSupabaseRpc,
  computeAndBuildServerSnapshot,
  getServerLocalTodayKey,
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

    if (body.resetChallenge === true) {
      if (!existingSnap?.is_verified) {
        return res.status(403).json({
          error: 'Account must be verified to reset challenge.',
          code: 'VERIFICATION_REQUIRED',
        });
      }
      const todayKey = getServerLocalTodayKey(body.tzOffsetMinutes);
      let resetSnap;
      try {
        resetSnap = await callSupabaseRpc(token, 'reset_challenge_progress', {
          p_server_secret: serverSecret,
          p_new_start_date: todayKey,
        });
      } catch (resetErr) {
        if (String(resetErr?.message || '').toUpperCase().includes('RESET_COOLDOWN_ACTIVE')) {
          return res.status(429).json({
            error: 'Challenge can only be reset once every 30 days.',
            code: 'RESET_COOLDOWN_ACTIVE',
          });
        }
        throw resetErr;
      }

      try {
        const refreshedPayload = await computeAndBuildServerSnapshot({
          user,
          existingSnap: resetSnap,
          riotName,
          riotTag,
          region,
          dailyGoal: body.dailyGoal,
          stopLossLimit: body.stopLossLimit,
          ruleHistory: [],
          targetRankId: body.targetRankId,
          slug: '',
          isPublic: Boolean(resetSnap?.is_public),
          challengeStartDate: resetSnap?.challenge_start_date || todayKey,
          tzOffsetMinutes: body.tzOffsetMinutes,
          userHenrikKey,
        });
        const refreshed = await callSupabaseRpc(token, 'server_upsert_public_snapshot', {
          p_server_secret: serverSecret,
          p_payload: refreshedPayload,
        });
        return res.status(200).json({ ok: true, snapshot: refreshed, reset: true });
      } catch {
        return res.status(200).json({ ok: true, snapshot: resetSnap, reset: true });
      }
    }

    const payload = await computeAndBuildServerSnapshot({
      user,
      existingSnap,
      riotName,
      riotTag,
      region,
      dailyGoal: body.dailyGoal,
      stopLossLimit: body.stopLossLimit,
      ruleHistory: body.ruleHistory || [],
      targetRankId: body.targetRankId,
      slug: '',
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
