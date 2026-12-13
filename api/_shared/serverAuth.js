// Shared server-side helpers for Vercel API endpoints:
// - Supabase JWT authentication & Postgres RPC callers
// - HenrikDev API fetching with BYOK or shared HENRIK_API_KEY
// - Tamper-proof server-side calculation of public leaderboard snapshots

export const STARTER_PLAYER_CARDS = [
  {
    id: '9fb348bc-41a0-91ad-8a3e-818035c4e561',
    nameTr: 'VALORANT Kartı',
    nameEn: 'VALORANT Card',
    artUrl: 'https://media.valorant-api.com/playercards/9fb348bc-41a0-91ad-8a3e-818035c4e561/smallart.png',
  },
  {
    id: '9740ddf5-0f1e-46c3-be8c-01b319680278',
    nameTr: 'VALORANT Brimstone Kartı',
    nameEn: 'VALORANT Brimstone Card',
    artUrl: 'https://media.valorant-api.com/playercards/9740ddf5-0f1e-46c3-be8c-01b319680278/smallart.png',
  },
  {
    id: 'ab5a453a-f726-4e04-b277-f30d56a8b152',
    nameTr: 'VALORANT Jett Kartı',
    nameEn: 'VALORANT Jett Card',
    artUrl: 'https://media.valorant-api.com/playercards/ab5a453a-f726-4e04-b277-f30d56a8b152/smallart.png',
  },
  {
    id: 'ba3f6dea-9040-4014-b44e-2a856e030f8f',
    nameTr: 'VALORANT Phoenix Kartı',
    nameEn: 'VALORANT Phoenix Card',
    artUrl: 'https://media.valorant-api.com/playercards/ba3f6dea-9040-4014-b44e-2a856e030f8f/smallart.png',
  },
  {
    id: '910ace70-4d3b-3c53-2c55-5f9fa179caa8',
    nameTr: 'VALORANT Sage Kartı',
    nameEn: 'VALORANT Sage Card',
    artUrl: 'https://media.valorant-api.com/playercards/910ace70-4d3b-3c53-2c55-5f9fa179caa8/smallart.png',
  },
  {
    id: 'b03e3577-4f31-ae08-b9b7-4eb587fd13c3',
    nameTr: 'VALORANT Sova Kartı',
    nameEn: 'VALORANT Sova Card',
    artUrl: 'https://media.valorant-api.com/playercards/b03e3577-4f31-ae08-b9b7-4eb587fd13c3/smallart.png',
  },
];

export function findStarterCardById(cardId) {
  const clean = String(cardId || '').trim().toLowerCase();
  return STARTER_PLAYER_CARDS.find((c) => c.id.toLowerCase() === clean) || null;
}

export function getSupabaseEnv() {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const publishableKey = (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();
  const serverSecret = (process.env.KP_SERVER_SECRET || '').trim();
  return { url, publishableKey, serverSecret };
}

export function parseJsonBody(req) {
  if (!req?.body) return {};
  if (typeof req.body === 'object') return req.body;
  try {
    return JSON.parse(String(req.body));
  } catch {
    return {};
  }
}

export async function verifySupabaseUser(req) {
  const { url, publishableKey } = getSupabaseEnv();
  if (!url || !publishableKey) {
    throw Object.assign(new Error('Supabase environment variables missing.'), { status: 500 });
  }

  const authHeader = String(req.headers?.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    throw Object.assign(new Error('Authentication required.'), { status: 401 });
  }

  const resp = await fetch(`${url}/auth/v1/user`, {
    headers: {
      apikey: publishableKey,
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });

  if (!resp.ok) {
    throw Object.assign(new Error('Invalid or expired session token.'), { status: 401 });
  }

  const user = await resp.json();
  if (!user?.id) {
    throw Object.assign(new Error('Invalid user session.'), { status: 401 });
  }
  return { user, token };
}

export async function callSupabaseRpc(token, rpcName, params = {}) {
  const { url, publishableKey } = getSupabaseEnv();
  const resp = await fetch(`${url}/rest/v1/rpc/${rpcName}`, {
    method: 'POST',
    headers: {
      apikey: publishableKey,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(params),
  });

  const text = await resp.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  if (!resp.ok) {
    const msg = json?.message || json?.error || json?.hint || `RPC ${rpcName} failed (${resp.status})`;
    const err = new Error(msg);
    err.status = resp.status;
    err.code = json?.code || '';
    throw err;
  }
  return json;
}

export async function callSupabaseRest(token, path) {
  const { url, publishableKey } = getSupabaseEnv();
  const resp = await fetch(`${url}/rest/v1/${path.replace(/^\/+/, '')}`, {
    headers: {
      apikey: publishableKey,
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });
  const text = await resp.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!resp.ok) {
    const msg = json?.message || json?.error || `REST query failed (${resp.status})`;
    throw Object.assign(new Error(msg), { status: resp.status });
  }
  return json;
}

function parseRetryAfterSec(resp) {
  const raw = resp.headers?.get('retry-after') || resp.headers?.get('x-ratelimit-reset');
  if (!raw) return 60;
  const num = Number(raw);
  if (Number.isNaN(num) || num <= 0) return 60;
  const seconds = num > 1e9 ? Math.ceil(num - Date.now() / 1000) : Math.ceil(num);
  return Math.max(10, Math.min(70, seconds));
}

export async function fetchHenrikJson(path, userHenrikKey = '') {
  const userKey = String(userHenrikKey || '').trim();
  const serverKey = (process.env.HENRIK_API_KEY || '').trim();
  const cleanKey = userKey || serverKey;
  if (!cleanKey) {
    throw Object.assign(new Error('HenrikDev API key not configured.'), { status: 400 });
  }

  const doRequest = async (keyToUse) => {
    const resp = await fetch(`https://api.henrikdev.xyz${path}`, {
      headers: {
        Authorization: keyToUse,
        'User-Agent': 'ValKPTracker/1.0',
        Accept: 'application/json',
      },
    });
    const text = await resp.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { resp, json };
  };

  let { resp, json } = await doRequest(cleanKey);

  // If user's personal key hits 429 and we have a distinct shared server key, try one fallback
  if (resp.status === 429 && userKey && serverKey && serverKey !== userKey) {
    const fallback = await doRequest(serverKey);
    if (fallback.resp.status !== 429) {
      resp = fallback.resp;
      json = fallback.json;
    }
  }

  if (!resp.ok) {
    const apiMsg = json?.errors?.[0]?.message || json?.error || `HenrikDev HTTP ${resp.status}`;
    const err = new Error(apiMsg);
    err.status = resp.status;
    if (resp.status === 429) {
      err.retryAfter = parseRetryAfterSec(resp);
    }
    throw err;
  }
  return json;
}

export function sanitizeSlug(raw, fallbackSuffix = 'kp') {
  const trMap = {
    ğ: 'g', Ğ: 'g', ü: 'u', Ü: 'u', ş: 's', Ş: 's',
    ı: 'i', İ: 'i', ö: 'o', Ö: 'o', ç: 'c', Ç: 'c',
  };
  const ascii = String(raw || '').replace(/[ğĞüÜşŞıİöÖçÇ]/g, (ch) => trMap[ch] || ch);
  let clean = ascii
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, 29);
  if (!clean || !/^[a-z0-9]/.test(clean)) {
    clean = `u-${clean}`.replace(/^[_-]+/, '');
  }
  if (clean.length < 3) {
    clean = `${clean}-${fallbackSuffix}`.slice(0, 29);
  }
  if (!/^[a-z0-9][a-z0-9_-]{2,29}$/.test(clean)) {
    clean = `agent-${String(fallbackSuffix).replace(/[^a-z0-9]/g, '0') || '001'}`.slice(0, 29);
  }
  return clean;
}

export function splitRiotId(riotId) {
  const s = String(riotId || '').trim();
  const idx = s.lastIndexOf('#');
  if (idx <= 0) return { riotName: '', riotTag: '' };
  return {
    riotName: s.slice(0, idx).trim(),
    riotTag: s.slice(idx + 1).trim(),
  };
}

function parseEntryDate(item) {
  if (item?.date_raw) {
    const num = Number(item.date_raw);
    if (!Number.isNaN(num) && num > 0) {
      const ms = num > 1e12 ? num : num * 1000;
      const dt = new Date(ms);
      if (!Number.isNaN(dt.getTime())) return dt;
    }
  }
  if (item?.date) {
    const dt = new Date(item.date);
    if (!Number.isNaN(dt.getTime())) return dt;
  }
  return new Date();
}

function toLocalDateKey(dt, tzOffsetMinutes) {
  const ms = dt.getTime() - tzOffsetMinutes * 60_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function addDaysToDateKey(dateKey, deltaDays) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function summarizeDay(list, dailyGoal, stopLossLimit) {
  const netKp = list.reduce((s, m) => s + (Number(m.kp) || 0), 0);
  const wins = list.filter((m) => m.result === 'win').length;
  const losses = list.filter((m) => m.result === 'loss').length;
  const count = list.length;
  let status = 'empty';
  if (count > 0) {
    if (netKp >= dailyGoal) status = 'goal';
    else if (netKp <= -Math.abs(stopLossLimit)) status = 'stoploss';
    else if (netKp < 0) status = 'negative';
    else status = 'partial';
  }
  return {
    netKp,
    wins,
    losses,
    count,
    status,
    goalReached: count > 0 && netKp >= dailyGoal,
  };
}

export async function computeAndBuildServerSnapshot({
  user,
  existingSnap = null,
  riotName,
  riotTag,
  region = 'eu',
  dailyGoal = 25,
  stopLossLimit = 30,
  targetRankId = 21,
  slug = '',
  isPublic = false,
  challengeStartDate = '',
  tzOffsetMinutes = -180,
  userHenrikKey = '',
}) {
  const cleanName = String(riotName || '').trim();
  const cleanTag = String(riotTag || '').trim().replace(/^#/, '');
  const cleanRegion = String(region || 'eu').trim().toLowerCase() || 'eu';
  const offsetMin = Number.isFinite(Number(tzOffsetMinutes))
    ? Math.max(-720, Math.min(840, Number(tzOffsetMinutes)))
    : -180;

  const goal = Math.max(5, Math.min(200, Number(dailyGoal) || 25));
  const stopLoss = Math.max(10, Math.min(200, Math.abs(Number(stopLossLimit) || 30)));
  const tgtRank = Math.max(3, Math.min(27, Number(targetRankId) || 21));

  const nameEnc = encodeURIComponent(cleanName);
  const tagEnc = encodeURIComponent(cleanTag);
  const regEnc = encodeURIComponent(cleanRegion);

  // Required live MMR + history calls
  const [mmrResp, liveHistResp] = await Promise.all([
    fetchHenrikJson(`/valorant/v2/mmr/${regEnc}/${nameEnc}/${tagEnc}`, userHenrikKey),
    fetchHenrikJson(`/valorant/v1/mmr-history/${regEnc}/${nameEnc}/${tagEnc}`, userHenrikKey),
  ]);

  // Best-effort archive & recent match details
  const [storedRes, liveMatchesRes] = await Promise.allSettled([
    fetchHenrikJson(`/valorant/v1/stored-mmr-history/${regEnc}/${nameEnc}/${tagEnc}?page=1&size=100`, userHenrikKey),
    fetchHenrikJson(`/valorant/v3/matches/${regEnc}/${nameEnc}/${tagEnc}?mode=competitive&size=10`, userHenrikKey),
  ]);

  const puuid = mmrResp?.data?.puuid || existingSnap?.verified_puuid || null;
  const currentData = mmrResp?.data?.current_data || mmrResp?.data || {};
  const currentRankId = Number(currentData.currenttier) || existingSnap?.current_rank_id || 19;
  const currentKp =
    typeof currentData.ranking_in_tier === 'number'
      ? currentData.ranking_in_tier
      : existingSnap?.current_kp || 0;

  const liveHist = Array.isArray(liveHistResp?.data) ? liveHistResp.data : [];
  const storedHist =
    storedRes.status === 'fulfilled' && Array.isArray(storedRes.value?.data)
      ? storedRes.value.data
      : [];

  // Map recent agents by match_id from v3/matches
  const agentByMatchId = new Map();
  if (liveMatchesRes.status === 'fulfilled' && Array.isArray(liveMatchesRes.value?.data)) {
    const lcName = cleanName.toLowerCase();
    const lcTag = cleanTag.toLowerCase();
    for (const m of liveMatchesRes.value.data) {
      const mid = m?.metadata?.matchid || m?.metadata?.match_id;
      if (!mid) continue;
      const players = Array.isArray(m?.players) ? m.players : m?.players?.all_players || [];
      const me = players.find(
        (p) =>
          (puuid && p?.puuid === puuid) ||
          (p?.name?.toLowerCase() === lcName && p?.tag?.toLowerCase() === lcTag)
      );
      const agent = me?.character || (typeof me?.agent === 'string' ? me.agent : me?.agent?.name) || '';
      if (agent) agentByMatchId.set(mid, agent);
    }
  }

  const seenIds = new Set();
  const matches = [];
  for (const raw of [...liveHist, ...storedHist]) {
    const mid = raw?.match_id || raw?.matches_id || null;
    if (mid) {
      if (seenIds.has(mid)) continue;
      seenIds.add(mid);
    }
    const kp = Number(raw?.last_change ?? raw?.mmr_change_to_last_game ?? raw?.rr_change ?? 0);
    const map = typeof raw?.map === 'string' ? raw.map : raw?.map?.name || '';
    const dt = parseEntryDate(raw);
    const dateKey = toLocalDateKey(dt, offsetMin);
    const result = kp > 0 ? 'win' : kp < 0 ? 'loss' : 'draw';
    const agent = (mid && agentByMatchId.get(mid)) || '';
    matches.push({ matchId: mid, date: dateKey, kp, map, agent, result });
  }

  const byDate = new Map();
  for (const m of matches) {
    if (!byDate.has(m.date)) byDate.set(m.date, []);
    byDate.get(m.date).push(m);
  }

  const todayKey = toLocalDateKey(new Date(), offsetMin);
  const todaySum = summarizeDay(byDate.get(todayKey) || [], goal, stopLoss);

  // Mon-Sun week
  const [ty, tm, td] = todayKey.split('-').map(Number);
  const todayUtc = new Date(Date.UTC(ty, tm - 1, td));
  const mondayOffset = (todayUtc.getUTCDay() + 6) % 7;
  const mondayKey = addDaysToDateKey(todayKey, -mondayOffset);

  let weekKp = 0;
  let weekWins = 0;
  let weekLosses = 0;
  let weekGoalDays = 0;
  for (let i = 0; i < 7; i++) {
    const dk = addDaysToDateKey(mondayKey, i);
    const list = byDate.get(dk) || [];
    if (list.length > 0) {
      const ds = summarizeDay(list, goal, stopLoss);
      weekKp += ds.netKp;
      weekWins += ds.wins;
      weekLosses += ds.losses;
      if (ds.goalReached) weekGoalDays += 1;
    }
  }

  // Current calendar month
  const monthPrefix = todayKey.slice(0, 7);
  let monthKp = 0;
  let monthGoalDays = 0;
  let monthPlayedDays = 0;
  for (const [dk, list] of byDate.entries()) {
    if (!dk.startsWith(monthPrefix)) continue;
    monthPlayedDays += 1;
    const ds = summarizeDay(list, goal, stopLoss);
    monthKp += ds.netKp;
    if (ds.goalReached) monthGoalDays += 1;
  }

  // Last 30 days heatmap
  const recentDays = [];
  for (let i = 29; i >= 0; i--) {
    const dk = addDaysToDateKey(todayKey, -i);
    const ds = summarizeDay(byDate.get(dk) || [], goal, stopLoss);
    recentDays.push({
      d: dk,
      kp: ds.netKp,
      status: ds.status,
      w: ds.wins,
      l: ds.losses,
    });
  }

  // Best map & best agent
  const mapAcc = new Map();
  const agentAcc = new Map();
  for (const m of matches) {
    if (m.map && m.map !== 'Bilinmiyor') {
      const cur = mapAcc.get(m.map) || { name: m.map, netKp: 0, n: 0 };
      cur.netKp += m.kp;
      cur.n += 1;
      mapAcc.set(m.map, cur);
    }
    if (m.agent && m.agent !== 'Bilinmiyor') {
      const cur = agentAcc.get(m.agent) || { name: m.agent, netKp: 0, n: 0 };
      cur.netKp += m.kp;
      cur.n += 1;
      agentAcc.set(m.agent, cur);
    }
  }
  const bestMap = Array.from(mapAcc.values()).sort((a, b) => b.netKp - a.netKp || b.n - a.n)[0]?.name || '';
  const bestAgent = Array.from(agentAcc.values()).sort((a, b) => b.netKp - a.netKp || b.n - a.n)[0]?.name || '';

  // Challenge badges & streaks anchored strictly >= effectiveStartDate
  const effectiveStartDate =
    (existingSnap?.challenge_start_date && /^\d{4}-\d{2}-\d{2}$/.test(existingSnap.challenge_start_date)
      ? existingSnap.challenge_start_date
      : '') ||
    (/^\d{4}-\d{2}-\d{2}$/.test(String(challengeStartDate || '')) ? String(challengeStartDate) : todayKey);

  const goalDates = new Set();
  let chalMonthPlayed = 0;
  let chalMonthStopLoss = 0;
  const chalMonthNetMap = new Map();

  for (const [dk, list] of byDate.entries()) {
    if (dk < effectiveStartDate) continue;
    const ds = summarizeDay(list, goal, stopLoss);
    if (ds.goalReached) goalDates.add(dk);
    if (dk.startsWith(monthPrefix)) {
      chalMonthPlayed += 1;
      if (ds.status === 'stoploss') chalMonthStopLoss += 1;
    }
    const ym = dk.slice(0, 7);
    chalMonthNetMap.set(ym, (chalMonthNetMap.get(ym) || 0) + ds.netKp);
  }

  let currentStreak = 0;
  let cursor = goalDates.has(todayKey) ? todayKey : addDaysToDateKey(todayKey, -1);
  while (goalDates.has(cursor)) {
    currentStreak += 1;
    cursor = addDaysToDateKey(cursor, -1);
  }

  const sortedGoalDates = Array.from(goalDates).sort();
  let bestStreak = 0;
  let running = 0;
  let prevMs = null;
  for (const dk of sortedGoalDates) {
    const [y, m, d] = dk.split('-').map(Number);
    const ms = Date.UTC(y, m - 1, d);
    running = prevMs !== null && ms - prevMs === 86400000 ? running + 1 : 1;
    if (running > bestStreak) bestStreak = running;
    prevMs = ms;
  }

  let bestChalMonthNet = 0;
  for (const v of chalMonthNetMap.values()) {
    if (v > bestChalMonthNet) bestChalMonthNet = v;
  }

  const badges = [];
  if (bestStreak >= 3) badges.push('streak_3');
  if (bestStreak >= 7) badges.push('streak_7');
  if (bestStreak >= 14) badges.push('streak_14');
  if (goalDates.size >= 30) badges.push('goal_30');
  if (chalMonthPlayed >= 7 && chalMonthStopLoss === 0) badges.push('iron_mental');
  if (bestChalMonthNet >= 200) badges.push('climber_200');

  const idSuffix = String(user.id || '0000').replace(/[^a-z0-9]/gi, '').slice(0, 4).toLowerCase() || '001';
  const defaultSlug = sanitizeSlug(`${cleanName}-${cleanTag}`, idSuffix);
  const chosenSlug = existingSnap?.slug || sanitizeSlug(slug || defaultSlug, idSuffix);

  return {
    slug: chosenSlug,
    display_name: `${cleanName}#${cleanTag}`.slice(0, 48),
    is_public: Boolean(existingSnap?.is_verified ? isPublic : false),
    current_rank_id: currentRankId,
    current_kp: Math.max(0, Math.round(currentKp)),
    target_rank_id: tgtRank,
    daily_goal: goal,
    today_kp: todaySum.netKp,
    today_goal_hit: todaySum.goalReached,
    week_kp: weekKp,
    week_wins: weekWins,
    week_losses: weekLosses,
    week_goal_days: weekGoalDays,
    month_kp: monthKp,
    month_goal_days: monthGoalDays,
    month_played_days: monthPlayedDays,
    current_streak: currentStreak,
    best_streak: bestStreak,
    total_goal_days: goalDates.size,
    best_agent: bestAgent,
    best_map: bestMap,
    recent_days: recentDays,
    badges,
    challenge_start_date: effectiveStartDate,
  };
}
