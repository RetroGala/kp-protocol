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
    id: '0819fbcd-4bd4-c379-5384-52803440f2b2',
    nameTr: 'V PROTOKOLÜ KARTI',
    nameEn: 'V Protocol Card',
    artUrl: 'https://media.valorant-api.com/playercards/0819fbcd-4bd4-c379-5384-52803440f2b2/smallart.png',
  },
  {
    id: '612cd02d-4294-ee2a-644c-a3ba3ddf8805',
    nameTr: 'YENİ ASKER KARTI',
    nameEn: 'New Recruit Card',
    artUrl: 'https://media.valorant-api.com/playercards/612cd02d-4294-ee2a-644c-a3ba3ddf8805/smallart.png',
  },
  {
    id: 'c89194bd-4710-b54e-8d6c-60be6274fbb2',
    nameTr: 'Kırmızı Alarm Kartı',
    nameEn: 'Code Red Card',
    artUrl: 'https://media.valorant-api.com/playercards/c89194bd-4710-b54e-8d6c-60be6274fbb2/smallart.png',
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

export function getServerLocalTodayKey(tzOffsetMinutes = -180) {
  const offsetMin = Number.isFinite(Number(tzOffsetMinutes))
    ? Math.max(-720, Math.min(840, Number(tzOffsetMinutes)))
    : -180;
  return toLocalDateKey(new Date(), offsetMin);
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

export function normalizeServerRuleHistory(rawHistory, fallbackGoal = 25, fallbackStopLoss = 30) {
  if (!Array.isArray(rawHistory) || rawHistory.length === 0) return [];
  const defGoal = Math.max(10, Math.min(200, Math.round(Number(fallbackGoal) || 25)));
  const defStop = Math.max(10, Math.min(100, Math.round(Math.abs(Number(fallbackStopLoss) || 30))));
  const byFrom = new Map();
  for (const item of rawHistory) {
    const from = String(item?.from || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) continue;
    const gNum = Number(item?.dailyGoal);
    const sNum = Number(item?.stopLossLimit);
    byFrom.set(from, {
      from,
      dailyGoal: Math.max(
        20,
        Math.min(200, Number.isFinite(gNum) && gNum > 0 ? Math.round(gNum) : defGoal)
      ),
      stopLossLimit: Math.max(
        10,
        Math.min(100, Number.isFinite(sNum) && sNum !== 0 ? Math.round(Math.abs(sNum)) : defStop)
      ),
    });
  }
  return Array.from(byFrom.values())
    .sort((a, b) => a.from.localeCompare(b.from))
    .slice(-120);
}

export function getServerRuleForDate(history, dateKey, fallbackGoal = 25, fallbackStopLoss = 30) {
  const defGoal = Math.max(10, Math.min(200, Math.round(Number(fallbackGoal) || 25)));
  const defStop = Math.max(10, Math.min(100, Math.round(Math.abs(Number(fallbackStopLoss) || 30))));
  if (!Array.isArray(history) || history.length === 0 || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) {
    return { dailyGoal: defGoal, stopLossLimit: defStop };
  }
  if (dateKey < history[0].from) {
    return { dailyGoal: history[0].dailyGoal, stopLossLimit: history[0].stopLossLimit };
  }
  let matched = history[0];
  for (const entry of history) {
    if (entry.from <= dateKey) matched = entry;
    else break;
  }
  return { dailyGoal: matched.dailyGoal, stopLossLimit: matched.stopLossLimit };
}

export async function computeAndBuildServerSnapshot({
  user,
  existingSnap = null,
  riotName,
  riotTag,
  region = 'eu',
  dailyGoal = 25,
  stopLossLimit = 30,
  ruleHistory = [],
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

  const goal = Math.max(10, Math.min(200, Math.round(Number(dailyGoal) || 25)));
  const stopLoss = Math.max(10, Math.min(100, Math.round(Math.abs(Number(stopLossLimit) || 30))));
  const normRuleHistory = normalizeServerRuleHistory(ruleHistory, goal, stopLoss);
  const tgtRank = Math.max(3, Math.min(27, Number(targetRankId) || 21));

  const nameEnc = encodeURIComponent(cleanName);
  const tagEnc = encodeURIComponent(cleanTag);
  const regEnc = encodeURIComponent(cleanRegion);

  // Required live MMR + history calls
  const [mmrResp, liveHistResp] = await Promise.all([
    fetchHenrikJson(`/valorant/v2/mmr/${regEnc}/${nameEnc}/${tagEnc}`, userHenrikKey),
    fetchHenrikJson(`/valorant/v1/mmr-history/${regEnc}/${nameEnc}/${tagEnc}`, userHenrikKey),
  ]);

  const puuid = mmrResp?.data?.puuid || existingSnap?.verified_puuid || null;

  // Best-effort archive & full match details (stored-matches gives agent/KDA/season for up to 100 games)
  const [storedRes, storedMatchesRes, liveMatchesRes] = await Promise.allSettled([
    fetchHenrikJson(`/valorant/v1/stored-mmr-history/${regEnc}/${nameEnc}/${tagEnc}?page=1&size=100`, userHenrikKey),
    puuid
      ? fetchHenrikJson(
          `/valorant/v1/by-puuid/stored-matches/${regEnc}/${encodeURIComponent(puuid)}?mode=competitive&size=100`,
          userHenrikKey
        )
      : Promise.resolve({ data: [] }),
    fetchHenrikJson(`/valorant/v3/matches/${regEnc}/${nameEnc}/${tagEnc}?mode=competitive&size=10`, userHenrikKey),
  ]);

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

  // Map agent, KDA, map & season by match_id from stored-matches + live v3/matches
  const detailsByMatchId = new Map();
  if (storedMatchesRes.status === 'fulfilled' && Array.isArray(storedMatchesRes.value?.data)) {
    for (const item of storedMatchesRes.value.data) {
      const mid = item?.meta?.id;
      if (!mid) continue;
      const stats = item?.stats || {};
      const rawAgent = stats.character ?? stats.agent;
      const agent = typeof rawAgent === 'string' ? rawAgent : rawAgent?.name || '';
      const kda =
        typeof stats.kills === 'number'
          ? `${stats.kills}/${stats.deaths ?? 0}/${stats.assists ?? 0}`
          : '';
      const map = typeof item?.meta?.map === 'string' ? item.meta.map : item?.meta?.map?.name || '';
      const season = item?.meta?.season?.short || '';
      detailsByMatchId.set(mid, { agent, kda, map, season });
    }
  }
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
      const stats = me?.stats || {};
      const kda =
        typeof stats.kills === 'number'
          ? `${stats.kills}/${stats.deaths ?? 0}/${stats.assists ?? 0}`
          : '';
      const map = typeof m?.metadata?.map === 'string' ? m.metadata.map : m?.metadata?.map?.name || '';
      const season = m?.metadata?.season_short || m?.metadata?.season?.short || '';
      const prev = detailsByMatchId.get(mid) || {};
      detailsByMatchId.set(mid, {
        agent: agent || prev.agent || '',
        kda: kda || prev.kda || '',
        map: map || prev.map || '',
        season: season || prev.season || '',
      });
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
    const kp = Number(
      raw?.last_change ?? raw?.last_mmr_change ?? raw?.mmr_change_to_last_game ?? raw?.rr_change ?? 0
    );
    const det = (mid && detailsByMatchId.get(mid)) || {};
    const map = det.map || (typeof raw?.map === 'string' ? raw.map : raw?.map?.name || '');
    const dt = parseEntryDate(raw);
    const dateKey = toLocalDateKey(dt, offsetMin);
    const result = kp > 0 ? 'win' : kp < 0 ? 'loss' : 'draw';
    const agent = det.agent || '';
    const kda = det.kda || '';
    const season = det.season || raw?.season?.short || raw?.season_id || '';
    matches.push({ matchId: mid, date: dateKey, kp, map, agent, kda, season, result });
  }

  const byDate = new Map();
  for (const m of matches) {
    if (!byDate.has(m.date)) byDate.set(m.date, []);
    byDate.get(m.date).push(m);
  }

  const todayKey = toLocalDateKey(new Date(), offsetMin);
  const todayRule = getServerRuleForDate(normRuleHistory, todayKey, goal, stopLoss);
  const todaySum = summarizeDay(byDate.get(todayKey) || [], todayRule.dailyGoal, todayRule.stopLossLimit);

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
      const dayRule = getServerRuleForDate(normRuleHistory, dk, goal, stopLoss);
      const ds = summarizeDay(list, dayRule.dailyGoal, dayRule.stopLossLimit);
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
    const dayRule = getServerRuleForDate(normRuleHistory, dk, goal, stopLoss);
    const ds = summarizeDay(list, dayRule.dailyGoal, dayRule.stopLossLimit);
    monthKp += ds.netKp;
    if (ds.goalReached) monthGoalDays += 1;
  }

  // Last 30 days heatmap
  const recentDays = [];
  for (let i = 29; i >= 0; i--) {
    const dk = addDaysToDateKey(todayKey, -i);
    const dayRule = getServerRuleForDate(normRuleHistory, dk, goal, stopLoss);
    const ds = summarizeDay(byDate.get(dk) || [], dayRule.dailyGoal, dayRule.stopLossLimit);
    recentDays.push({
      d: dk,
      kp: ds.netKp,
      status: ds.status,
      w: ds.wins,
      l: ds.losses,
    });
  }

  // Best map & best agent — aligned 1:1 with Analytics (newest season + Bayesian perfScore)
  const normSeason = (raw) => {
    const s = String(raw || '').trim().toUpperCase();
    const em = s.match(/^E(\d+)A(\d+)$/);
    if (em && Number(em[1]) >= 10) return `V${15 + Number(em[1])}A${Number(em[2])}`;
    return s;
  };
  const seasonScore = (s) => {
    const vm = s.match(/^V(\d+)A(\d+)$/);
    if (vm) return (2000 + Number(vm[1])) * 100 + Number(vm[2]);
    const em = s.match(/^E(\d+)A(\d+)$/);
    if (em) return (1000 + Number(em[1])) * 100 + Number(em[2]);
    return 0;
  };
  const seasonSet = new Set(matches.map((m) => normSeason(m.season)).filter(Boolean));
  const newestSeason = Array.from(seasonSet).sort((a, b) => seasonScore(b) - seasonScore(a))[0] || '';
  const statsPool = newestSeason
    ? matches.filter((m) => normSeason(m.season) === newestSeason)
    : matches;

  const parseKda = (raw) => {
    const mm = String(raw || '').trim().match(/^(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)$/);
    return mm ? { k: Number(mm[1]) || 0, d: Number(mm[2]) || 0, a: Number(mm[3]) || 0 } : null;
  };
  const addAcc = (acc, name, m, kda) => {
    const cur = acc.get(name) || { name, matches: 0, wins: 0, losses: 0, netKp: 0, kills: 0, deaths: 0, kdaMatches: 0 };
    cur.matches += 1;
    if (m.result === 'win') cur.wins += 1;
    else if (m.result === 'loss') cur.losses += 1;
    cur.netKp += Number(m.kp) || 0;
    if (kda) {
      cur.kills += kda.k;
      cur.deaths += kda.d;
      cur.kdaMatches += 1;
    }
    acc.set(name, cur);
  };
  const mapAcc = new Map();
  const agentAcc = new Map();
  for (const m of statsPool) {
    const kda = parseKda(m.kda);
    if (m.map && m.map !== 'Bilinmiyor' && m.map !== 'Unknown') addAcc(mapAcc, m.map, m, kda);
    if (m.agent && m.agent !== 'Bilinmiyor' && m.agent !== 'Unknown') addAcc(agentAcc, m.agent, m, kda);
  }
  const rankBest = (acc) => {
    const scored = Array.from(acc.values())
      .map((item) => {
        const winrate = item.wins + item.losses > 0 ? Math.round((item.wins / (item.wins + item.losses)) * 100) : 0;
        const avgKp = item.matches > 0 ? Math.round((item.netKp / item.matches) * 10) / 10 : 0;
        const conf = item.matches / (item.matches + 8);
        const kdRatio =
          item.kdaMatches > 0
            ? item.deaths > 0
              ? Math.round((item.kills / item.deaths) * 100) / 100
              : item.kills
            : null;
        const kdBonus = kdRatio !== null ? (kdRatio - 1.0) * 8 : 0;
        const perfScore = Math.round(conf * (avgKp + (winrate - 50) * 0.15 + kdBonus) * 100) / 100;
        return { ...item, winrate, perfScore };
      })
      .sort((a, b) => b.perfScore - a.perfScore || b.netKp - a.netKp || b.winrate - a.winrate || b.matches - a.matches);
    const pos = scored.filter((x) => x.netKp > 0);
    return (pos.length > 0 ? pos : scored)[0]?.name || '';
  };
  const bestMap = rankBest(mapAcc);
  const bestAgent = rankBest(agentAcc);

  // Challenge badges & streaks anchored strictly >= effectiveStartDate
  const effectiveStartDate =
    (existingSnap?.challenge_start_date && /^\d{4}-\d{2}-\d{2}$/.test(existingSnap.challenge_start_date)
      ? existingSnap.challenge_start_date
      : '') ||
    (/^\d{4}-\d{2}-\d{2}$/.test(String(challengeStartDate || '')) ? String(challengeStartDate) : todayKey);

  const sortedChalDates = Array.from(byDate.keys())
    .filter((dk) => dk >= effectiveStartDate && (byDate.get(dk) || []).length > 0)
    .sort();

  let running = 0;
  let bestStreak = 0;
  let totalDisciplinedDays = 0;
  let totalGoalDays = 0;
  let totalPositiveDays = 0;
  let runningNet = 0;
  let peakNetKp = 0;

  for (const dk of sortedChalDates) {
    const list = byDate.get(dk) || [];
    const dayRule = getServerRuleForDate(normRuleHistory, dk, goal, stopLoss);
    const ds = summarizeDay(list, dayRule.dailyGoal, dayRule.stopLossLimit);
    if (ds.goalReached) totalGoalDays += 1;
    if (ds.netKp > 0) totalPositiveDays += 1;

    if (ds.netKp > -dayRule.stopLossLimit) {
      totalDisciplinedDays += 1;
      running += 1;
      if (running > bestStreak) bestStreak = running;
    } else {
      running = 0;
    }

    const dayOrdered = [...list].sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));
    for (const m of dayOrdered) {
      runningNet += Number(m.kp) || 0;
      if (runningNet > peakNetKp) peakNetKp = runningNet;
    }
  }

  const currentStreak = running;

  const badges = [];
  if (totalDisciplinedDays >= 3) badges.push('streak_3');
  if (bestStreak >= 7) badges.push('iron_mental');
  if (totalGoalDays >= 13) badges.push('streak_7');
  if (totalPositiveDays >= 29) badges.push('streak_14');
  if (totalDisciplinedDays >= 67) badges.push('disc_67');
  if (totalDisciplinedDays >= 127) badges.push('disc_127');
  if (totalDisciplinedDays >= 199) badges.push('disc_199');
  if (totalDisciplinedDays >= 277) badges.push('disc_277');
  if (totalDisciplinedDays >= 359) badges.push('goal_30');

  const idSuffix = String(user.id || '0000').replace(/[^a-z0-9]/gi, '').slice(0, 4).toLowerCase() || '001';
  const defaultSlug = sanitizeSlug(`${cleanName}-${cleanTag}`, idSuffix);
  const chosenSlug = defaultSlug;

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
    total_goal_days: totalDisciplinedDays,
    best_agent: bestAgent,
    best_map: bestMap,
    recent_days: recentDays,
    badges,
    challenge_start_date: effectiveStartDate,
  };
}
