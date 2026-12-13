// Vercel Serverless Endpoint: Player Card Ownership Verification for Riot Accounts
// POST /api/verify-riot { action: 'status' | 'start' | 'check', riotName?, riotTag?, region?, dailyGoal?, stopLossLimit?, targetRankId?, tzOffsetMinutes? }

import {
  STARTER_PLAYER_CARDS,
  callSupabaseRest,
  callSupabaseRpc,
  computeAndBuildServerSnapshot,
  fetchHenrikJson,
  findStarterCardById,
  getSupabaseEnv,
  parseJsonBody,
  sanitizeSlug,
  verifySupabaseUser,
} from './_shared/serverAuth.js';

function mapVerifyError(err) {
  const msg = String(err?.message || '').toUpperCase();
  if (msg.includes('PUUID_ALREADY_CLAIMED')) {
    return { status: 409, code: 'PUUID_ALREADY_CLAIMED', error: err.message };
  }
  if (msg.includes('FORBIDDEN_SERVER_CALL')) {
    return { status: 500, code: 'SERVER_CONFIG_ERROR', error: 'Server verification secret mismatch.' };
  }
  if (err?.status === 404) {
    return { status: 404, code: 'ACCOUNT_NOT_FOUND', error: err.message };
  }
  if (err?.status === 429) {
    return { status: 429, code: 'RATE_LIMITED', retryAfter: err?.retryAfter || 60, error: err.message };
  }
  return { status: err?.status || 500, code: err?.code || 'VERIFY_ERROR', error: err?.message || 'Verification failed.' };
}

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
    const action = String(body.action || 'status').trim().toLowerCase();
    const userHenrikKey = String(req.headers['x-henrik-key'] || '').trim();

    if (action === 'status') {
      const rows = await callSupabaseRest(
        token,
        `riot_verification_challenges?user_id=eq.${encodeURIComponent(user.id)}&select=*`
      );
      const row = Array.isArray(rows) ? rows[0] : null;
      if (!row || new Date(row.expires_at).getTime() <= Date.now()) {
        return res.status(200).json({ ok: true, challenge: null });
      }
      return res.status(200).json({
        ok: true,
        challenge: {
          ...row,
          requiredCard: findStarterCardById(row.required_card_id),
        },
      });
    }

    if (action === 'start') {
      const riotName = String(body.riotName || '').trim();
      const riotTag = String(body.riotTag || '').trim().replace(/^#/, '');
      const region = String(body.region || 'eu').trim().toLowerCase() || 'eu';

      if (!riotName || !riotTag) {
        return res.status(400).json({ error: 'Riot ID and #TAG are required.', code: 'MISSING_RIOT_ID' });
      }

      const acctResp = await fetchHenrikJson(
        `/valorant/v1/account/${encodeURIComponent(riotName)}/${encodeURIComponent(riotTag)}`,
        userHenrikKey
      );
      const acct = acctResp?.data;
      const puuid = String(acct?.puuid || '').trim();
      if (!puuid) {
        return res.status(404).json({ error: 'Riot account PUUID not found.', code: 'ACCOUNT_NOT_FOUND' });
      }

      const currentCardId = String(acct?.card?.id || acct?.card || '').trim().toLowerCase();
      const pool = STARTER_PLAYER_CARDS.filter((c) => c.id.toLowerCase() !== currentCardId);
      const chosenCard = (pool.length ? pool : STARTER_PLAYER_CARDS)[
        Math.floor(Math.random() * (pool.length ? pool.length : STARTER_PLAYER_CARDS.length))
      ];

      const canonicalName = String(acct?.name || riotName).trim();
      const canonicalTag = String(acct?.tag || riotTag).trim();
      const canonicalRegion = String(acct?.region || region).trim().toLowerCase() || region;

      const challengeRow = await callSupabaseRpc(token, 'issue_riot_verification_challenge', {
        p_server_secret: serverSecret,
        p_puuid: puuid,
        p_riot_name: canonicalName,
        p_riot_tag: canonicalTag,
        p_region: canonicalRegion,
        p_required_card_id: chosenCard.id,
      });

      return res.status(200).json({
        ok: true,
        challenge: {
          ...challengeRow,
          requiredCard: chosenCard,
        },
      });
    }

    if (action === 'check') {
      const rows = await callSupabaseRest(
        token,
        `riot_verification_challenges?user_id=eq.${encodeURIComponent(user.id)}&select=*`
      );
      const challenge = Array.isArray(rows) ? rows[0] : null;
      if (!challenge || new Date(challenge.expires_at).getTime() <= Date.now()) {
        return res.status(400).json({
          error: 'Verification challenge expired or missing.',
          code: 'CHALLENGE_EXPIRED',
        });
      }

      const baseAcctPath = `/valorant/v1/account/${encodeURIComponent(challenge.riot_name)}/${encodeURIComponent(challenge.riot_tag)}`;
      let acctResp;
      try {
        acctResp = await fetchHenrikJson(`${baseAcctPath}?force=true`, userHenrikKey);
      } catch (forceErr) {
        if (forceErr?.status === 429) {
          acctResp = await fetchHenrikJson(baseAcctPath, userHenrikKey);
        } else {
          throw forceErr;
        }
      }
      const acct = acctResp?.data;
      const livePuuid = String(acct?.puuid || '').trim();
      const liveCardId = String(acct?.card?.id || acct?.card || '').trim().toLowerCase();
      const requiredCard = findStarterCardById(challenge.required_card_id);

      if (!livePuuid || livePuuid !== challenge.puuid || liveCardId !== challenge.required_card_id.toLowerCase()) {
        return res.status(200).json({
          ok: true,
          verified: false,
          currentCardId: liveCardId || null,
          requiredCard,
        });
      }

      const canonicalName = String(acct?.name || challenge.riot_name).trim();
      const canonicalTag = String(acct?.tag || challenge.riot_tag).trim();
      const canonicalRegion = String(acct?.region || challenge.region || 'eu').trim().toLowerCase();
      const idSuffix = String(user.id || '0000').replace(/[^a-z0-9]/gi, '').slice(0, 4).toLowerCase() || '001';
      const defaultSlug = sanitizeSlug(`${canonicalName}-${canonicalTag}`, idSuffix);

      const verifiedSnap = await callSupabaseRpc(token, 'complete_riot_verification', {
        p_server_secret: serverSecret,
        p_puuid: livePuuid,
        p_riot_name: canonicalName,
        p_riot_tag: canonicalTag,
        p_region: canonicalRegion,
        p_slug: body.slug ? sanitizeSlug(body.slug, idSuffix) : defaultSlug,
      });

      // Immediately populate server-computed leaderboard stats on verification
      try {
        const snapPayload = await computeAndBuildServerSnapshot({
          user,
          existingSnap: verifiedSnap,
          riotName: canonicalName,
          riotTag: canonicalTag,
          region: canonicalRegion,
          dailyGoal: body.dailyGoal,
          stopLossLimit: body.stopLossLimit,
          targetRankId: body.targetRankId,
          slug: verifiedSnap?.slug || defaultSlug,
          isPublic: Boolean(verifiedSnap?.is_public),
          challengeStartDate: verifiedSnap?.challenge_start_date || body.challengeStartDate || '',
          tzOffsetMinutes: body.tzOffsetMinutes,
          userHenrikKey,
        });

        const enrichedSnap = await callSupabaseRpc(token, 'server_upsert_public_snapshot', {
          p_server_secret: serverSecret,
          p_payload: snapPayload,
        });

        return res.status(200).json({
          ok: true,
          verified: true,
          snapshot: enrichedSnap,
        });
      } catch (syncErr) {
        return res.status(200).json({
          ok: true,
          verified: true,
          snapshot: verifiedSnap,
          syncWarning: syncErr?.message || 'Stats will sync shortly.',
        });
      }
    }

    return res.status(400).json({ error: `Unsupported action: ${action}` });
  } catch (err) {
    const mapped = mapVerifyError(err);
    const bodyOut = { error: mapped.error, code: mapped.code };
    if (mapped.retryAfter) bodyOut.retryAfter = mapped.retryAfter;
    return res.status(mapped.status).json(bodyOut);
  }
}
