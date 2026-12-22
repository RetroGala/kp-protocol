// Vercel Serverless Endpoint: Monthly Discipline League (Aylık Disiplin Ligi)
// GET  /api/league  — Returns current month's season config, leaderboard (top 50), and caller's verified/entry status.
// POST /api/league  — Verifies player card ownership (public_snapshots.is_verified), fetches this month's competitive
//                     matches from HenrikDev, computes tamper-proof Discipline Points on server, and upserts entry.

import {
  callSupabaseRest,
  callSupabaseRpc,
  fetchHenrikJson,
  getSupabaseEnv,
  parseJsonBody,
  splitRiotId,
  verifySupabaseUser,
} from './_shared/serverAuth.js';

function getCurrentSeasonKey() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function getSeasonEndIso(seasonKey) {
  const [yStr, mStr] = String(seasonKey || '').split('-');
  const y = Number(yStr) || new Date().getUTCFullYear();
  const m = Number(mStr) || (new Date().getUTCMonth() + 1);
  // First millisecond of next month UTC
  return new Date(Date.UTC(y, m, 1, 0, 0, 0, 0)).toISOString();
}

function toLocalDateKeyFromEpochSec(epochSec, tzOffsetMinutes = -180) {
  const offset = Number.isFinite(Number(tzOffsetMinutes)) ? Number(tzOffsetMinutes) : -180;
  const shiftedMs = Number(epochSec) * 1000 - offset * 60_000;
  const d = new Date(shiftedMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function fetchPublicRest(path) {
  const { url, publishableKey } = getSupabaseEnv();
  if (!url || !publishableKey) throw new Error('Supabase env not configured.');
  const resp = await fetch(`${url}/rest/v1/${path}`, {
    method: 'GET',
    headers: {
      apikey: publishableKey,
      Authorization: `Bearer ${publishableKey}`,
    },
  });
  const text = await resp.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!resp.ok) {
    throw new Error(data?.message || `Supabase REST error (${resp.status})`);
  }
  return data;
}

function computeMonthlyDisciplineScore({ historyRows, seasonKey, dailyGoal, stopLossLimit, tzOffsetMinutes }) {
  const goal = Math.max(10, Math.min(200, Math.round(Number(dailyGoal) || 25)));
  const stopLoss = Math.max(10, Math.min(100, Math.round(Math.abs(Number(stopLossLimit) || 30))));

  const monthPrefix = `${seasonKey}-`;
  const byDay = new Map();
  let matchesPlayed = 0;
  let monthNetKp = 0;

  for (const row of Array.isArray(historyRows) ? historyRows : []) {
    const epoch = Number(row?.date_raw || 0);
    if (!epoch) continue;
    const dateKey = toLocalDateKeyFromEpochSec(epoch, tzOffsetMinutes);
    if (!dateKey.startsWith(monthPrefix)) continue;

    const kp = Number(row?.mmr_change_to_last_game ?? 0);
    if (!Number.isFinite(kp)) continue;

    matchesPlayed += 1;
    monthNetKp += kp;
    if (!byDay.has(dateKey)) byDay.set(dateKey, []);
    byDay.get(dateKey).push({ epoch, kp });
  }

  const sortedDays = [...byDay.keys()].sort();
  let goalDays = 0;
  let stopLossSavedDays = 0;
  let activeDays = sortedDays.length;
  let currentStreak = 0;
  let bestStreak = 0;

  for (const dk of sortedDays) {
    const dayMatches = byDay.get(dk).sort((a, b) => a.epoch - b.epoch);
    const dayNet = dayMatches.reduce((acc, m) => acc + m.kp, 0);

    let disciplinedDay = false;
    if (dayNet >= goal) {
      goalDays += 1;
      disciplinedDay = true;
    } else if (dayNet < 0) {
      // Check if player respected Stop-Loss (never queued another match after already hitting -stopLoss)
      let running = 0;
      let violated = false;
      for (let i = 0; i < dayMatches.length; i += 1) {
        if (i > 0 && running <= -stopLoss) {
          violated = true;
          break;
        }
        running += dayMatches[i].kp;
      }
      if (!violated) {
        stopLossSavedDays += 1;
        disciplinedDay = true;
      }
    }

    if (disciplinedDay) {
      currentStreak += 1;
      if (currentStreak > bestStreak) bestStreak = currentStreak;
    } else {
      currentStreak = 0;
    }
  }

  const streakBonus = Math.min(50, bestStreak * 5);
  const disciplinePoints = goalDays * 15 + stopLossSavedDays * 10 + activeDays * 3 + streakBonus;

  return {
    disciplinePoints,
    goalDays,
    stopLossSavedDays,
    activeDays,
    matchesPlayed,
    monthNetKp,
    bestStreak,
  };
}

async function loadBoardPayload(seasonKey, optionalAuth = null) {
  const [seasons, entries, pastSeasons] = await Promise.all([
    fetchPublicRest(`league_seasons?season_key=eq.${encodeURIComponent(seasonKey)}&select=*`),
    fetchPublicRest(
      `league_entries?season_key=eq.${encodeURIComponent(seasonKey)}&select=user_id,riot_id,slug,current_rank_id,current_kp,discipline_points,goal_days,stop_loss_saved_days,active_days,matches_played,month_net_kp,best_streak,qualified,joined_at,updated_at&order=qualified.desc,discipline_points.desc,goal_days.desc,matches_played.desc,joined_at.asc&limit=50`
    ),
    fetchPublicRest(
      `league_seasons?winner_riot_id=neq.&select=season_key,prize_summary_tr,prize_summary_en,winner_riot_id,winner_note_tr,winner_note_en&order=season_key.desc&limit=3`
    ).catch(() => []),
  ]);

  const seasonRow = Array.isArray(seasons) && seasons[0]
    ? seasons[0]
    : {
        season_key: seasonKey,
        title_tr: 'Aylık Disiplin Ligi',
        title_en: 'Monthly Discipline League',
        prize_summary_tr: 'VP Ödülü — Yakında Açıklanacak',
        prize_summary_en: 'VP Prize — Announced Soon',
        winner_slots: 3,
        min_matches: 10,
        sponsor_name: '',
        status: 'active',
      };

  const rawEntries = Array.isArray(entries) ? entries : [];
  let currentRank = 0;
  const board = rawEntries.map((e, idx) => {
    const prev = idx > 0 ? rawEntries[idx - 1] : null;
    const isTie =
      prev &&
      Boolean(prev.qualified) === Boolean(e.qualified) &&
      Number(prev.discipline_points) === Number(e.discipline_points);
    if (!isTie) currentRank = idx + 1;
    return {
      rank: currentRank,
      ...e,
    };
  });

  let me = null;
  if (optionalAuth?.user?.id) {
    const uid = optionalAuth.user.id;
    let isVerified = false;
    let verifiedRiotId = '';
    try {
      const snaps = await callSupabaseRest(
        optionalAuth.token,
        `public_snapshots?user_id=eq.${encodeURIComponent(uid)}&select=is_verified,verified_riot_id,verified_region`
      );
      if (Array.isArray(snaps) && snaps[0]) {
        isVerified = Boolean(snaps[0].is_verified);
        verifiedRiotId = snaps[0].verified_riot_id || '';
      }
    } catch {
      // ignore snapshot lookup errors
    }

    const myEntry = board.find((b) => b.user_id === uid) || null;
    const cutoffSlot = Math.max(1, Number(seasonRow.winner_slots) || 3);
    const cutoffEntry = board.length >= cutoffSlot ? board[cutoffSlot - 1] : null;
    const pointsToTop =
      myEntry && cutoffEntry && myEntry.rank > cutoffSlot
        ? Math.max(1, cutoffEntry.discipline_points - myEntry.discipline_points + 1)
        : 0;

    me = {
      userId: uid,
      isVerified,
      verifiedRiotId,
      joined: Boolean(myEntry),
      entry: myEntry,
      pointsToTop,
    };
  }

  return {
    season: {
      ...seasonRow,
      ends_at: getSeasonEndIso(seasonKey),
    },
    entries: board,
    totalParticipants: board.length,
    pastWinners: Array.isArray(pastSeasons) ? pastSeasons : [],
    me,
  };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Henrik-Key');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') return res.status(204).end();

  const seasonKey = getCurrentSeasonKey();

  if (req.method === 'GET') {
    try {
      let optionalAuth = null;
      if (String(req.headers.authorization || '').startsWith('Bearer ')) {
        try {
          optionalAuth = await verifySupabaseUser(req);
        } catch {
          optionalAuth = null;
        }
      }
      const data = await loadBoardPayload(seasonKey, optionalAuth);
      return res.status(200).json({ ok: true, ...data });
    } catch (err) {
      return res.status(err?.status || 500).json({
        error: err?.message || 'Failed to load league data.',
        code: err?.code || 'LEAGUE_LOAD_FAILED',
      });
    }
  }

  if (req.method === 'POST') {
    try {
      const auth = await verifySupabaseUser(req);
      const { serverSecret } = getSupabaseEnv();
      if (!serverSecret) {
        return res.status(500).json({ error: 'Server secret not configured.', code: 'SERVER_CONFIG_ERROR' });
      }

      const body = parseJsonBody(req);
      const userHenrikKey = String(req.headers['x-henrik-key'] || '').trim();

      // Strictly require server-verified player card ownership
      const snaps = await callSupabaseRest(
        auth.token,
        `public_snapshots?user_id=eq.${encodeURIComponent(auth.user.id)}&select=*`
      );
      const snap = Array.isArray(snaps) ? snaps[0] : null;
      if (!snap?.is_verified || !snap?.verified_puuid || !snap?.verified_riot_id) {
        return res.status(403).json({
          error: 'Player card verification is required to join the Monthly Discipline League.',
          code: 'VERIFICATION_REQUIRED',
        });
      }

      const region = String(snap.verified_region || 'eu').trim().toLowerCase() || 'eu';
      const puuid = String(snap.verified_puuid).trim();
      const riotId = String(snap.verified_riot_id).trim();
      const { riotName, riotTag } = splitRiotId(riotId);

      // Fetch this month's competitive MMR history & current rank directly from HenrikDev
      const [histRes, mmrRes] = await Promise.all([
        fetchHenrikJson(
          `/valorant/v1/by-puuid/mmr-history/${encodeURIComponent(region)}/${encodeURIComponent(puuid)}`,
          userHenrikKey
        ),
        fetchHenrikJson(
          `/valorant/v2/by-puuid/mmr/${encodeURIComponent(region)}/${encodeURIComponent(puuid)}`,
          userHenrikKey
        ).catch(() => null),
      ]);

      const historyRows = Array.isArray(histRes?.data) ? histRes.data : [];
      const curRankId = Number(mmrRes?.data?.current_data?.currenttier ?? snap.current_rank_id ?? 0) || 0;
      const curKp = Number(mmrRes?.data?.current_data?.ranking_in_tier ?? snap.current_kp ?? 0) || 0;

      const score = computeMonthlyDisciplineScore({
        historyRows,
        seasonKey,
        dailyGoal: body.dailyGoal ?? snap.daily_goal ?? 25,
        stopLossLimit: body.stopLossLimit ?? 30,
        tzOffsetMinutes: body.tzOffsetMinutes ?? -180,
      });

      const payload = {
        season_key: seasonKey,
        user_id: auth.user.id,
        riot_id: riotName && riotTag ? `${riotName}#${riotTag}` : riotId,
        riot_puuid: puuid,
        slug: snap.is_public && snap.slug ? snap.slug : '',
        current_rank_id: curRankId,
        current_kp: curKp,
        discipline_points: score.disciplinePoints,
        goal_days: score.goalDays,
        stop_loss_saved_days: score.stopLossSavedDays,
        active_days: score.activeDays,
        matches_played: score.matchesPlayed,
        month_net_kp: score.monthNetKp,
        best_streak: score.bestStreak,
      };

      try {
        await callSupabaseRpc(auth.token, 'server_upsert_league_entry', {
          p_server_secret: serverSecret,
          p_payload: payload,
        });
      } catch (rpcErr) {
        const msg = String(rpcErr?.message || '');
        if (msg.includes('league_entries_season_key_riot_puuid_key') || msg.toLowerCase().includes('duplicate key')) {
          return res.status(409).json({
            error: 'This Riot account is already registered in this month\'s league under another login.',
            code: 'RIOT_ACCOUNT_ALREADY_ENTERED',
          });
        }
        throw rpcErr;
      }

      const fresh = await loadBoardPayload(seasonKey, auth);
      return res.status(200).json({ ok: true, joined: true, ...fresh });
    } catch (err) {
      return res.status(err?.status || 500).json({
        error: err?.message || 'Failed to join/update league.',
        code: err?.code || 'LEAGUE_JOIN_FAILED',
      });
    }
  }

  return res.status(405).json({ error: 'Method Not Allowed' });
}
