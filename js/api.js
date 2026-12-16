// HenrikDev Unofficial Valorant API integration (local Python CORS proxy + direct fallback).
// Fetches current Rank/KP, live MMR history, paginated Stored MMR History + Stored Matches archive,
// and performs paced per-match lookup (v2/match & v4/match) with 404 tracking & 429 retry-after hints.

import { formatDateKey } from './demoData.js';
import { getLang } from './i18n.js';

const trEn = (tr, en) => (getLang() === 'tr' ? tr : en);

const DIRECT_BASE = 'https://api.henrikdev.xyz';
const PROXY_BASE = '/api/henrik';

class HenrikHttpError extends Error {
  constructor(status, message, retryAfter = null) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function parseRetryAfterSeconds(res) {
  const raw = res.headers.get('retry-after') || res.headers.get('x-ratelimit-reset');
  if (!raw) return 60;
  const num = Number(raw);
  if (Number.isNaN(num) || num <= 0) return 60;
  // If header is a Unix epoch timestamp in seconds, convert to delta seconds
  const seconds = num > 1e9 ? Math.ceil(num - Date.now() / 1000) : Math.ceil(num);
  return Math.max(10, Math.min(70, seconds));
}

async function henrikFetch(path, apiKey, { allowServerKey = false } = {}) {
  const cleanKey = (apiKey || '').trim();
  const headers = {
    Accept: 'application/json',
  };
  if (cleanKey) {
    headers.Authorization = cleanKey;
  }

  // Try local/Vercel proxy first when served via http(s)://
  const canUseProxy = window.location.protocol.startsWith('http');
  if (canUseProxy) {
    try {
      const res = await fetch(`${PROXY_BASE}${path}`, { headers });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      // Only fall back to direct fetch if the static host doesn't have /api/henrik (non-JSON 404)
      if (!(res.status === 404 && !contentType.includes('application/json'))) {
        return await parseHenrikResponse(res);
      }
    } catch (err) {
      if (err instanceof HenrikHttpError) throw err;
      // Network failure on local proxy — fall through to direct fetch when user key is present
    }
  }

  if (!cleanKey) {
    throw new HenrikHttpError(
      400,
      allowServerKey
        ? trEn(
            'Sunucu paylaşımlı HenrikDev API anahtarı henüz tanımlı değil. Ayarlar bölümünden kendi anahtarını ekleyebilirsin.',
            'Server shared HenrikDev API key is not configured yet. Add your own free key in Settings.'
          )
        : trEn(
            'HenrikDev API anahtarı eksik. Ayarlar bölümünden ücretsiz API anahtarını ekle.',
            'HenrikDev API key is missing. Add your free API key in Settings.'
          )
    );
  }

  const res = await fetch(`${DIRECT_BASE}${path}`, { headers });
  return await parseHenrikResponse(res);
}

async function parseHenrikResponse(res) {
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  if (res.status === 400 && json?.code === 'SERVER_KEY_NOT_CONFIGURED') {
    throw new HenrikHttpError(
      400,
      trEn(
        'HenrikDev API anahtarı eksik. Ayarlar bölümünden ücretsiz API anahtarını ekle.',
        'HenrikDev API key is missing. Add your free API key in Settings.'
      )
    );
  }

  if (res.status === 401 || res.status === 403) {
    throw new HenrikHttpError(
      res.status,
      trEn(
        'HenrikDev API anahtarı geçersiz veya yetkisiz (401/403). Ayarlardan kontrol et.',
        'HenrikDev API key is invalid or unauthorized (401/403). Check it in Settings.'
      )
    );
  }
  if (res.status === 404) {
    throw new HenrikHttpError(
      404,
      trEn(
        'Kayıt bulunamadı (404). Riot ID, Etiket (#Tag) ve Bölge bilgisini kontrol et.',
        'Account not found (404). Check your Riot ID, #TAG, and Region.'
      )
    );
  }
  if (res.status === 429) {
    const retryAfter = parseRetryAfterSeconds(res);
    throw new HenrikHttpError(
      429,
      trEn(
        `API istek limiti doldu (429). ~${retryAfter} sn sonra devam edilebilir.`,
        `API rate limit reached (429). Retry in ~${retryAfter}s.`
      ),
      retryAfter
    );
  }
  if (!res.ok) {
    const apiMsg = json?.errors?.[0]?.message || json?.error || `HTTP ${res.status}`;
    throw new HenrikHttpError(res.status, trEn(`API hatası: ${apiMsg}`, `API error: ${apiMsg}`));
  }

  return json;
}

export function parseDateValue(item) {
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

function seasonSortKey(seasonStr) {
  const s = normalizeSeasonShort(seasonStr);
  const vm = s.match(/^V(\d+)A(\d+)$/);
  if (vm) return (2000 + Number(vm[1])) * 100 + Number(vm[2]);
  const em = s.match(/^E(\d+)A(\d+)$/);
  if (em) return (1000 + Number(em[1])) * 100 + Number(em[2]);
  return 0;
}

function getEntrySeason(entry) {
  if (entry?.season) return normalizeSeasonShort(entry.season);
  const dt = entry?.dt;
  if (dt instanceof Date && !Number.isNaN(dt.getTime())) {
    const yr2 = String(dt.getFullYear()).slice(-2);
    const act = Math.max(1, Math.min(6, Math.ceil((dt.getMonth() + 1) / 2)));
    return `V${yr2}A${act}`;
  }
  return '';
}

function normalizeSeasonShort(val) {
  const s = String(val || '').trim().toUpperCase();
  if (!s) return '';
  const em = s.match(/^E(\d+)A(\d+)$/);
  if (em && Number(em[1]) >= 10) {
    return `V${15 + Number(em[1])}A${Number(em[2])}`;
  }
  return s;
}

export function isRecentDateKey(dateKey, maxAgeDays = 2) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return false;
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = (today.getTime() - dt.getTime()) / 86_400_000;
  return diffDays >= -1 && diffDays <= maxAgeDays;
}

export function extractMmrEntry(item) {
  const matchId = item?.match_id || item?.matches_id || null;
  const kp = Number(
    item?.last_change ?? item?.mmr_change_to_last_game ?? item?.rr_change ?? 0
  );
  const map = typeof item?.map === 'string' ? item.map : item?.map?.name || '';
  const rankName = item?.tier?.name || item?.currenttierpatched || '';
  const season = normalizeSeasonShort(item?.season?.short || item?.season_short || '');
  const dt = parseDateValue(item);

  return { matchId, kp, map, rankName, season, dt };
}

function readTeamScore(teams, myTeam) {
  if (!teams || !myTeam) return '';
  const target = myTeam.toLowerCase();

  // v4 teams array: [{ team_id: "Blue", rounds: { won, lost } | rounds_won, rounds_lost }]
  if (Array.isArray(teams)) {
    const mine = teams.find((t) => (t?.team_id || '').toLowerCase() === target);
    const opp = teams.find((t) => t && (t.team_id || '').toLowerCase() !== target);
    if (!mine) return '';
    const won =
      typeof mine.rounds_won === 'number'
        ? mine.rounds_won
        : typeof mine.rounds?.won === 'number'
        ? mine.rounds.won
        : null;
    const lost =
      typeof mine.rounds_lost === 'number'
        ? mine.rounds_lost
        : typeof mine.rounds?.lost === 'number'
        ? mine.rounds.lost
        : typeof opp?.rounds_won === 'number'
        ? opp.rounds_won
        : typeof opp?.rounds?.won === 'number'
        ? opp.rounds.won
        : null;
    return won !== null && lost !== null ? `${won}-${lost}` : '';
  }

  // v1 stored-matches / v2/v3 teams object: { red: ..., blue: ... }
  if (target === 'red' || target === 'blue') {
    const oppKey = target === 'red' ? 'blue' : 'red';
    const mine = teams[target];
    const opp = teams[oppKey];

    if (typeof mine === 'number' && typeof opp === 'number') {
      return `${mine}-${opp}`;
    }
    if (mine && typeof mine.rounds_won === 'number') {
      const oppRounds =
        typeof mine.rounds_lost === 'number'
          ? mine.rounds_lost
          : typeof opp?.rounds_won === 'number'
          ? opp.rounds_won
          : null;
      if (oppRounds !== null) return `${mine.rounds_won}-${oppRounds}`;
    }
  }
  return '';
}

export function extractStoredMatchDetails(match, riotName, riotTag, puuid = null) {
  if (!match) return null;

  // 1. Stored-matches v1 schema: match.meta + match.stats + match.teams
  if (match?.meta?.id && match?.stats) {
    const mid = match.meta.id;
    const stats = match.stats;
    const myTeam = (stats.team || '').toLowerCase();
    const score = readTeamScore(match.teams, myTeam);
    const kda =
      typeof stats.kills === 'number'
        ? `${stats.kills}/${stats.deaths ?? 0}/${stats.assists ?? 0}`
        : '';

    const agent =
      (typeof stats.character === 'string'
        ? stats.character
        : stats.character?.name) ||
      (typeof stats.agent === 'string'
        ? stats.agent
        : stats.agent?.name) ||
      '';

    const map =
      typeof match.meta.map === 'string'
        ? match.meta.map
        : match.meta.map?.name || '';
    const season = normalizeSeasonShort(match.meta.season?.short || '');

    return { matchId: mid, agent, score, kda, map, season };
  }

  // 2. Live v2 / v3 / v4 match schema: match.metadata + match.players + match.teams
  const mid = match?.metadata?.match_id || match?.metadata?.matchid;
  if (!mid) return null;

  const cleanName = (riotName || '').trim().toLowerCase();
  const cleanTag = (riotTag || '').trim().replace(/^#/, '').toLowerCase();
  const players = Array.isArray(match?.players)
    ? match.players
    : match?.players?.all_players || [];

  const me = players.find(
    (p) =>
      (puuid && p?.puuid === puuid) ||
      (p?.name?.toLowerCase() === cleanName && p?.tag?.toLowerCase() === cleanTag)
  );
  if (!me) return null;

  const myTeam = (me.team_id || me.team || '').toLowerCase();
  const score = readTeamScore(match.teams, myTeam);
  const stats = me.stats || {};
  const kda =
    typeof stats.kills === 'number'
      ? `${stats.kills}/${stats.deaths ?? 0}/${stats.assists ?? 0}`
      : '';

  const agent =
    me.character ||
    (typeof me.agent === 'string' ? me.agent : me.agent?.name) ||
    '';

  const map =
    typeof match.metadata.map === 'string'
      ? match.metadata.map
      : match.metadata.map?.name || '';
  const season = normalizeSeasonShort(
    match.metadata.season?.short || match.metadata.season_short || ''
  );

  return {
    matchId: mid,
    agent,
    score,
    kda,
    map,
    season,
  };
}

function mergeDetails(targetMap, parsed) {
  if (!parsed?.matchId) return;
  const prev = targetMap.get(parsed.matchId);
  if (!prev) {
    targetMap.set(parsed.matchId, parsed);
    return;
  }
  targetMap.set(parsed.matchId, {
    matchId: parsed.matchId,
    agent: prev.agent || parsed.agent || '',
    map: prev.map || parsed.map || '',
    score: prev.score || parsed.score || '',
    kda: prev.kda || parsed.kda || '',
    season: prev.season || parsed.season || '',
  });
}

async function fetchSingleMatchDetails({ matchId, region, riotName, riotTag, puuid, apiKey, allowServerKey = false }) {
  const idEnc = encodeURIComponent(matchId);
  const regEnc = encodeURIComponent(region || 'eu');

  let v2NotFound = false;
  let v2TransientError = false;

  // Primary: v2/match/{matchid}
  try {
    const resp = await henrikFetch(`/valorant/v2/match/${idEnc}`, apiKey, { allowServerKey });
    const parsed = extractStoredMatchDetails(resp?.data, riotName, riotTag, puuid);
    if (parsed && (parsed.agent || parsed.map || parsed.score || parsed.kda)) {
      return { status: 'found', details: parsed };
    }
    v2NotFound = true;
  } catch (err) {
    if (err instanceof HenrikHttpError && err.status === 429) throw err;
    if (err instanceof HenrikHttpError && (err.status === 404 || err.status === 400)) {
      v2NotFound = true;
    } else {
      v2TransientError = true;
    }
  }

  // Fallback: v4/match/{region}/{matchid}
  try {
    const resp = await henrikFetch(`/valorant/v4/match/${regEnc}/${idEnc}`, apiKey, { allowServerKey });
    const parsed = extractStoredMatchDetails(resp?.data, riotName, riotTag, puuid);
    if (parsed && (parsed.agent || parsed.map || parsed.score || parsed.kda)) {
      return { status: 'found', details: parsed };
    }
    return { status: v2TransientError && !v2NotFound ? 'error' : 'not_found' };
  } catch (err) {
    if (err instanceof HenrikHttpError && err.status === 429) throw err;
    if (err instanceof HenrikHttpError && (err.status === 404 || err.status === 400)) {
      return { status: v2TransientError ? 'error' : 'not_found' };
    }
    return { status: 'error' };
  }
}

export async function enrichMissingMatchesById({
  matchIds,
  region,
  riotName,
  riotTag,
  puuid = null,
  apiKey = '',
  allowServerKey = false,
  maxLookups = 12,
  delayMs = 350,
  onProgress,
}) {
  if (!apiKey && !allowServerKey) {
    throw new Error(
      trEn(
        'HenrikDev API anahtarı eksik. Ayarlar bölümünden ücretsiz API anahtarını ekle.',
        'HenrikDev API key is missing. Add your free API key in Settings.'
      )
    );
  }

  const uniqueIds = Array.from(new Set((matchIds || []).filter(Boolean)));
  const targetIds = uniqueIds.slice(0, maxLookups);
  const detailsByMatchId = new Map();
  const unavailableIds = new Set();

  if (targetIds.length === 0) {
    return {
      detailsByMatchId,
      unavailableIds,
      fetchedCount: 0,
      remainingCount: 0,
      rateLimited: false,
      retryAfterSeconds: 0,
      puuid,
    };
  }

  let resolvedPuuid = puuid;
  if (!resolvedPuuid && riotName && riotTag) {
    try {
      const nameEnc = encodeURIComponent(riotName.trim());
      const tagEnc = encodeURIComponent(riotTag.trim().replace(/^#/, ''));
      const regEnc = encodeURIComponent(region || 'eu');
      const mmrResp = await henrikFetch(`/valorant/v2/mmr/${regEnc}/${nameEnc}/${tagEnc}`, apiKey, { allowServerKey });
      resolvedPuuid = mmrResp?.data?.puuid || null;
    } catch {
      // Fall back to name+tag matching
    }
  }

  let fetchedCount = 0;
  let rateLimited = false;
  let retryAfterSeconds = 0;

  onProgress?.(
    trEn(
      `Eksik detaylar tamamlanıyor (0/${targetIds.length})...`,
      `Fetching match details (0/${targetIds.length})...`
    )
  );

  for (let i = 0; i < targetIds.length; i++) {
    const matchId = targetIds[i];
    try {
      const res = await fetchSingleMatchDetails({
        matchId,
        region,
        riotName,
        riotTag,
        puuid: resolvedPuuid,
        apiKey,
        allowServerKey,
      });

      if (res.status === 'found' && res.details) {
        mergeDetails(detailsByMatchId, res.details);
        fetchedCount += 1;
      } else if (res.status === 'not_found') {
        unavailableIds.add(matchId);
      }
    } catch (err) {
      if (err instanceof HenrikHttpError && err.status === 429) {
        rateLimited = true;
        retryAfterSeconds = err.retryAfter || 60;
        break;
      }
      console.warn(`Maç detayı atlandı (${matchId}):`, err.message);
    }

    onProgress?.(
      trEn(
        `Eksik detaylar tamamlanıyor (${i + 1}/${targetIds.length})...`,
        `Fetching match details (${i + 1}/${targetIds.length})...`
      )
    );

    if (i < targetIds.length - 1 && delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  const resolvedCount = detailsByMatchId.size + unavailableIds.size;
  const remainingCount = Math.max(0, uniqueIds.length - resolvedCount);

  return {
    detailsByMatchId,
    unavailableIds,
    fetchedCount,
    remainingCount,
    rateLimited,
    retryAfterSeconds,
    puuid: resolvedPuuid,
  };
}

async function fetchPaginated(buildPath, apiKey, { maxPages = 4, pageSize = 100, allowServerKey = false, shouldStop = null } = {}) {
  const all = [];
  for (let page = 1; page <= maxPages; page++) {
    try {
      const resp = await henrikFetch(buildPath(page, pageSize), apiKey, { allowServerKey });
      const chunk = Array.isArray(resp?.data) ? resp.data : [];
      if (chunk.length === 0) break;
      all.push(...chunk);
      if (chunk.length < pageSize) break;
      if (typeof shouldStop === 'function' && shouldStop(chunk, all)) break;
    } catch (err) {
      if (page === 1) throw err;
      console.warn(`Sayfa ${page} atlandı:`, err.message);
      break;
    }
  }
  return all;
}

export async function syncFromHenrikApi({
  riotName,
  riotTag,
  region,
  platform = 'pc',
  apiKey = '',
  allowServerKey = false,
  existingKnownMatchIds = [],
  incremental = false,
  existingMissingMatchIds = [],
  unavailableMatchIds = [],
  maxLookups = 10,
  onProgress,
}) {
  if (!riotName || !riotTag) {
    throw new Error(
      trEn(
        'Senkronizasyon için Ayarlar bölümünden Riot ID ve Etiket (#Tag) girmelisin.',
        'Enter your Riot ID and #TAG in Settings before syncing.'
      )
    );
  }
  if (!apiKey && !allowServerKey) {
    throw new Error(
      trEn(
        'HenrikDev API anahtarı eksik. Ayarlar bölümünden ücretsiz API anahtarını ekle.',
        'HenrikDev API key is missing. Add your free API key in Settings.'
      )
    );
  }

  const usingSharedKey = !(apiKey || '').trim() && allowServerKey;
  const knownSet = new Set((existingKnownMatchIds || []).filter(Boolean));
  const isIncremental = usingSharedKey && incremental && knownSet.size > 0;
  const archiveMaxPages = usingSharedKey ? 1 : 10;
  const effectiveMaxLookups = usingSharedKey ? 0 : maxLookups;

  const nameEnc = encodeURIComponent(riotName.trim());
  const tagEnc = encodeURIComponent(riotTag.trim().replace(/^#/, ''));
  let resolvedRegion = String(region || '').trim().toLowerCase();
  let accountPuuid = null;
  const platEnc = encodeURIComponent(platform || 'pc');

  // Auto-detect region via /valorant/v1/account/{name}/{tag} when region is unset or 'auto'
  if (!resolvedRegion || resolvedRegion === 'auto') {
    onProgress?.(trEn('Hesap ve bölge bulunuyor...', 'Finding account & region...'));
    const accResp = await henrikFetch(`/valorant/v1/account/${nameEnc}/${tagEnc}`, apiKey, {
      allowServerKey,
    });
    const detected = String(accResp?.data?.region || '').trim().toLowerCase();
    resolvedRegion = detected || 'eu';
    accountPuuid = accResp?.data?.puuid || null;
  }

  let regEnc = encodeURIComponent(resolvedRegion);

  // 1. Fetch current MMR + live MMR History (~20 newest games) in parallel (2 requests)
  onProgress?.(
    trEn('Mevcut rank ve son maçlar çekiliyor...', 'Fetching current rank & recent matches...')
  );
  let mmrResp;
  let historyResp;
  try {
    [mmrResp, historyResp] = await Promise.all([
      henrikFetch(`/valorant/v2/mmr/${regEnc}/${nameEnc}/${tagEnc}`, apiKey, { allowServerKey }),
      henrikFetch(`/valorant/v1/mmr-history/${regEnc}/${nameEnc}/${tagEnc}`, apiKey, { allowServerKey }),
    ]);
  } catch (err) {
    // If region was manually set to the wrong shard (404), auto-detect once via v1/account
    if (err?.status === 404 && !accountPuuid) {
      const accResp = await henrikFetch(`/valorant/v1/account/${nameEnc}/${tagEnc}`, apiKey, {
        allowServerKey,
      });
      const detected = String(accResp?.data?.region || '').trim().toLowerCase();
      if (detected && detected !== resolvedRegion) {
        resolvedRegion = detected;
        regEnc = encodeURIComponent(resolvedRegion);
        accountPuuid = accResp?.data?.puuid || null;
        [mmrResp, historyResp] = await Promise.all([
          henrikFetch(`/valorant/v2/mmr/${regEnc}/${nameEnc}/${tagEnc}`, apiKey, { allowServerKey }),
          henrikFetch(`/valorant/v1/mmr-history/${regEnc}/${nameEnc}/${tagEnc}`, apiKey, { allowServerKey }),
        ]);
      } else {
        throw err;
      }
    } else {
      throw err;
    }
  }

  const puuid = mmrResp?.data?.puuid || accountPuuid || null;
  const liveHistoryList = Array.isArray(historyResp?.data) ? historyResp.data : [];
  const hasNewLiveMatches = liveHistoryList.some((item) => {
    const mid = item?.match_id || item?.matches_id;
    return !mid || !knownSet.has(mid);
  });

  // 2. Fetch Stored MMR History archive (strictly stop once more than MAX_SYNC_SEASONS appear)
  const MAX_SYNC_SEASONS = 2;
  const stopAfterRecentSeasons = (_chunk, all) => {
    const seen = new Set();
    for (const raw of all) {
      const s = normalizeSeasonShort(extractMmrEntry(raw).season);
      if (s) seen.add(s);
      if (seen.size > MAX_SYNC_SEASONS) return true;
    }
    return false;
  };

  let storedHistoryList = [];
  if (!isIncremental) {
    onProgress?.(trEn('Son 2 sezon arşivi taranıyor...', 'Scanning last 2 seasons archive...'));
    try {
      storedHistoryList = await fetchPaginated(
        (page, size) =>
          `/valorant/v2/stored-mmr-history/${regEnc}/${platEnc}/${nameEnc}/${tagEnc}?page=${page}&size=${size}`,
        apiKey,
        { maxPages: archiveMaxPages, pageSize: 100, allowServerKey, shouldStop: stopAfterRecentSeasons }
      );
    } catch (err) {
      console.warn('v2 stored-mmr-history atlandı, v1 deneniyor:', err.message);
    }

    if (storedHistoryList.length === 0) {
      try {
        storedHistoryList = await fetchPaginated(
          (page, size) =>
            `/valorant/v1/stored-mmr-history/${regEnc}/${nameEnc}/${tagEnc}?page=${page}&size=${size}`,
          apiKey,
          { maxPages: archiveMaxPages, pageSize: 100, allowServerKey, shouldStop: stopAfterRecentSeasons }
        );
      } catch (err) {
        console.warn('v1 stored-mmr-history atlandı:', err.message);
      }
    }
  }

  // Filter live + stored history strictly to the newest 2 seasons BEFORE fetching stored match details
  const combinedRaw = [];
  const byMatchId = new Map();
  for (const rawItem of [...liveHistoryList, ...storedHistoryList]) {
    const extracted = extractMmrEntry(rawItem);
    if (extracted.matchId) {
      const prev = byMatchId.get(extracted.matchId);
      if (prev) {
        if (!prev.season && extracted.season) prev.season = extracted.season;
        if (!prev.map && extracted.map) prev.map = extracted.map;
        if (!prev.rankName && extracted.rankName) prev.rankName = extracted.rankName;
        continue;
      }
      byMatchId.set(extracted.matchId, extracted);
    }
    combinedRaw.push(extracted);
  }
  for (const entry of combinedRaw) {
    entry.season = getEntrySeason(entry);
  }
  const sortedSeasons = Array.from(
    new Set(combinedRaw.map((e) => e.season).filter(Boolean))
  ).sort((a, b) => seasonSortKey(b) - seasonSortKey(a) || b.localeCompare(a));
  const allowedSeasons = new Set(sortedSeasons.slice(0, MAX_SYNC_SEASONS));
  const minAllowedSeasonKey =
    sortedSeasons.slice(0, MAX_SYNC_SEASONS).length > 0
      ? seasonSortKey(sortedSeasons.slice(0, MAX_SYNC_SEASONS)[sortedSeasons.slice(0, MAX_SYNC_SEASONS).length - 1])
      : 0;
  const mergedRaw =
    allowedSeasons.size > 0
      ? combinedRaw.filter((e) => allowedSeasons.has(e.season))
      : combinedRaw;
  const targetMatchIds = new Set(mergedRaw.map((e) => e.matchId).filter(Boolean));

  const stopStoredMatchesIfPastWindow = (chunk) => {
    if (minAllowedSeasonKey > 0) {
      for (const m of chunk) {
        const s = normalizeSeasonShort(m?.meta?.season?.short || m?.metadata?.season?.short || '');
        const sk = seasonSortKey(s);
        if (sk > 0 && sk < minAllowedSeasonKey) return true;
      }
    }
    return false;
  };

  // 3. Best-effort enrichment (Agent, Score, KDA) from Stored Matches (PUUID-first) + live v4/v3 Matches
  const puuidEnc = puuid ? encodeURIComponent(puuid) : '';
  const detailsByMatchId = new Map();
  if (!isIncremental) {
    onProgress?.(
      trEn('Ajan, skor ve KDA detayları eşleştiriliyor...', 'Matching agents, scores & KDA...')
    );
    let storedMatches = [];
    if (puuidEnc) {
      try {
        storedMatches = await fetchPaginated(
          (page, size) =>
            `/valorant/v1/by-puuid/stored-matches/${regEnc}/${puuidEnc}?mode=competitive&page=${page}&size=${size}`,
          apiKey,
          { maxPages: archiveMaxPages, pageSize: 100, allowServerKey, shouldStop: stopStoredMatchesIfPastWindow }
        );
      } catch (err) {
        console.warn('v1/by-puuid/stored-matches atlandı, isim/tag deneniyor:', err.message);
      }
    }
    if (storedMatches.length === 0) {
      try {
        storedMatches = await fetchPaginated(
          (page, size) =>
            `/valorant/v1/stored-matches/${regEnc}/${nameEnc}/${tagEnc}?mode=competitive&page=${page}&size=${size}`,
          apiKey,
          { maxPages: archiveMaxPages, pageSize: 100, allowServerKey, shouldStop: stopStoredMatchesIfPastWindow }
        );
      } catch (err) {
        console.warn('Stored matches detay zenginleştirme atlandı:', err.message);
      }
    }
    for (const match of storedMatches) {
      const det = extractStoredMatchDetails(match, riotName, riotTag, puuid);
      if (det && (targetMatchIds.size === 0 || targetMatchIds.has(det.matchId))) {
        mergeDetails(detailsByMatchId, det);
      }
    }
  }

  if (!isIncremental || hasNewLiveMatches) {
    let liveList = [];
    if (puuidEnc) {
      try {
        const v4Resp = await henrikFetch(
          `/valorant/v4/by-puuid/matches/${regEnc}/${platEnc}/${puuidEnc}?mode=competitive&size=10`,
          apiKey,
          { allowServerKey }
        );
        if (Array.isArray(v4Resp?.data)) liveList = v4Resp.data;
      } catch (err) {
        console.warn('v4/by-puuid/matches atlandı, v3 deneniyor:', err.message);
      }
    }
    if (liveList.length === 0) {
      try {
        const matchResp = await henrikFetch(
          `/valorant/v3/matches/${regEnc}/${nameEnc}/${tagEnc}?mode=competitive&size=10`,
          apiKey,
          { allowServerKey }
        );
        if (Array.isArray(matchResp?.data)) liveList = matchResp.data;
      } catch (err) {
        console.warn('Canlı maç detay zenginleştirme atlandı:', err.message);
      }
    }
    for (const match of liveList) {
      mergeDetails(detailsByMatchId, extractStoredMatchDetails(match, riotName, riotTag, puuid));
    }
  }

  // Extract current rank & KP
  const currentData = mmrResp?.data?.current_data || mmrResp?.data || {};
  const currentRankId = Number(currentData.currenttier) || null;
  const currentKp =
    typeof currentData.ranking_in_tier === 'number' ? currentData.ranking_in_tier : null;

  // 5. Paced direct per-match lookup for matches missing details (BYOK only to conserve shared quota)
  const skipSet = new Set(unavailableMatchIds || []);
  const missingIds = [];
  for (const entry of mergedRaw) {
    if (!entry.matchId || skipSet.has(entry.matchId)) continue;
    const det = detailsByMatchId.get(entry.matchId);
    if (!det || !det.agent) missingIds.push(entry.matchId);
  }
  for (const id of existingMissingMatchIds || []) {
    if (!id || skipSet.has(id)) continue;
    const det = detailsByMatchId.get(id);
    if (!det || !det.agent) missingIds.push(id);
  }

  let enrichedByIdCount = 0;
  let remainingMissingCount = 0;
  let rateLimited = false;
  let retryAfterSeconds = 0;
  const unavailableIds = new Set();

  if (missingIds.length > 0 && effectiveMaxLookups > 0) {
    const directRes = await enrichMissingMatchesById({
      matchIds: missingIds,
      region,
      riotName,
      riotTag,
      puuid,
      apiKey,
      allowServerKey,
      maxLookups: effectiveMaxLookups,
      delayMs: 350,
      onProgress,
    });
    for (const [, det] of directRes.detailsByMatchId.entries()) {
      mergeDetails(detailsByMatchId, det);
    }
    for (const uid of directRes.unavailableIds) {
      unavailableIds.add(uid);
    }
    enrichedByIdCount = directRes.fetchedCount;
    remainingMissingCount = directRes.remainingCount;
    rateLimited = directRes.rateLimited;
    retryAfterSeconds = directRes.retryAfterSeconds;
  }

  const syncedMatches = mergedRaw.map((entry) => {
    const dateKey = formatDateKey(entry.dt);
    const timeStr = `${String(entry.dt.getHours()).padStart(2, '0')}:${String(
      entry.dt.getMinutes()
    ).padStart(2, '0')}`;
    const kpChange = Number(entry.kp) || 0;
    const result = kpChange > 0 ? 'win' : kpChange < 0 ? 'loss' : 'draw';
    const extra = entry.matchId ? detailsByMatchId.get(entry.matchId) || {} : {};
    const isUnavailable = Boolean(
      entry.matchId &&
        unavailableIds.has(entry.matchId) &&
        !isRecentDateKey(dateKey, 2)
    );

    return {
      id: `henrik_${entry.matchId || `${dateKey}_${timeStr}_${kpChange}`}`,
      matchId: entry.matchId,
      date: dateKey,
      time: timeStr,
      kp: kpChange,
      result,
      map: extra.map || entry.map || 'Bilinmiyor',
      agent: extra.agent || 'Bilinmiyor',
      score: extra.score || '',
      kda: extra.kda || '',
      season: extra.season || entry.season || '',
      note: entry.rankName ? `Rank: ${entry.rankName}` : '',
      source: 'api',
      detailUnavailable: isUnavailable,
    };
  });

  return {
    puuid,
    region: resolvedRegion,
    currentRankId,
    currentKp,
    matches: syncedMatches,
    totalFetched: syncedMatches.length,
    enrichedByIdCount,
    remainingMissingCount,
    rateLimited,
    retryAfterSeconds,
    unavailableIds,
    extraDetailsByMatchId: detailsByMatchId,
    syncMode: usingSharedKey ? (isIncremental ? 'shared_incremental' : 'shared_light') : 'full',
    syncedAt: new Date().toISOString(),
  };
}

export async function sendDiscordWebhook({ webhookUrl, embed }) {
  const cleanUrl = (webhookUrl || '').trim();
  if (
    !cleanUrl.startsWith('https://discord.com/api/webhooks/') &&
    !cleanUrl.startsWith('https://discordapp.com/api/webhooks/')
  ) {
    throw new Error(
      trEn('Geçerli bir Discord Webhook URL\'si girilmelidir.', 'Enter a valid Discord Webhook URL.')
    );
  }

  const payload = {
    username: 'PROTOCOL // RR',
    embeds: [embed],
  };

  // Use backend proxy when served over http(s):// to avoid browser CORS blocks
  if (window.location.protocol.startsWith('http')) {
    try {
      const res = await fetch('/api/discord-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ webhookUrl: cleanUrl, payload }),
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!((res.status === 404 || res.status === 405) && !ct.includes('application/json'))) {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            data.error ||
              trEn(`Discord Webhook hatası (${res.status})`, `Discord Webhook error (${res.status})`)
          );
        }
        return data;
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Discord Webhook')) {
        throw err;
      }
      // Static host without /api/discord-webhook — fall through to direct fetch
    }
  }

  const res = await fetch(cleanUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(
      trEn(`Discord Webhook hatası (${res.status})`, `Discord Webhook error (${res.status})`)
    );
  }
  return { ok: true };
}

export async function sendDiscordImage({ webhookUrl, blob, filename, content = '' }) {
  const cleanUrl = (webhookUrl || '').trim();
  if (
    !cleanUrl.startsWith('https://discord.com/api/webhooks/') &&
    !cleanUrl.startsWith('https://discordapp.com/api/webhooks/')
  ) {
    throw new Error(
      trEn('Geçerli bir Discord Webhook URL\'si girilmelidir.', 'Enter a valid Discord Webhook URL.')
    );
  }

  const form = new FormData();
  form.append(
    'payload_json',
    JSON.stringify({
      username: 'PROTOCOL // RR',
      content,
      attachments: [{ id: 0, filename }],
    })
  );
  form.append('files[0]', blob, filename);

  // Prefer the backend proxy (avoids browser CORS blocks); fall back to a direct upload
  if (window.location.protocol.startsWith('http')) {
    try {
      const dataBase64 = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',')[1] || '');
        r.onerror = () => reject(new Error('read'));
        r.readAsDataURL(blob);
      });
      const pres = await fetch('/api/discord-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ webhookUrl: cleanUrl, filename, content, dataBase64 }),
      });
      const ct = (pres.headers.get('content-type') || '').toLowerCase();
      if (!((pres.status === 404 || pres.status === 405) && !ct.includes('application/json'))) {
        if (pres.ok) return;
        const data = await pres.json().catch(() => ({}));
        throw new Error(
          data.error ||
            trEn(`Discord Webhook hatası (${pres.status})`, `Discord Webhook error (${pres.status})`)
        );
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Discord Webhook')) throw err;
      // No proxy on this host — fall through to direct upload
    }
  }

  let res;
  try {
    res = await fetch(cleanUrl, { method: 'POST', body: form });
  } catch (err) {
    throw new Error(
      trEn(
        'Discord\'a bağlanılamadı (ağ veya tarayıcı CORS engeli).',
        'Could not connect to Discord (network or browser CORS block).'
      )
    );
  }
  if (!res.ok) {
    throw new Error(
      trEn(`Discord Webhook hatası (${res.status})`, `Discord Webhook error (${res.status})`)
    );
  }
}

/**
 * Validates a personal HenrikDev API key locally (format/prefix/whitespace)
 * and against a lightweight authenticated HenrikDev endpoint (/valorant/v1/status).
 */
export async function validateHenrikApiKey(rawKey, { region = 'eu' } = {}) {
  const trimmed = String(rawKey || '').trim();
  if (!trimmed) {
    return { ok: false, code: 'EMPTY', trimmed: '' };
  }
  if (/\s/.test(trimmed)) {
    return { ok: false, code: 'WHITESPACE', trimmed };
  }
  if (!/^HDEV-[A-Za-z0-9-]{20,}$/.test(trimmed)) {
    return { ok: false, code: 'FORMAT', trimmed };
  }

  const safeRegion = encodeURIComponent((region || 'eu').trim() || 'eu');
  try {
    await henrikFetch(`/valorant/v1/status/${safeRegion}`, trimmed, {
      allowServerKey: false,
    });
    return { ok: true, code: 'VALID', trimmed };
  } catch (err) {
    if (err instanceof HenrikHttpError) {
      if (err.status === 401 || err.status === 403) {
        return { ok: false, code: 'UNAUTHORIZED', trimmed };
      }
      if (err.status === 429) {
        return { ok: true, code: 'RATE_LIMITED', trimmed };
      }
    }
    return { ok: false, code: 'NETWORK', trimmed, message: err?.message || '' };
  }
}

export function formatApiValidationMessage(result, isTr = true) {
  const code = result?.code || 'NETWORK';
  if (code === 'VALID') {
    return isTr
      ? 'Bağlandı! Verilerin artık 2 dakikada bir otomatik senkronize edilecek.'
      : 'Connected! Your matches will now sync automatically every 2 minutes.';
  }
  if (code === 'RATE_LIMITED') {
    return isTr
      ? 'Bağlandı! Anahtar doğrulandı (şu an kısa limit beklemesinde), verilerin 2 dakikada bir otomatik senkronize edilecek.'
      : 'Connected! Key verified (briefly rate-limited), auto-sync every 2 minutes is active.';
  }
  if (code === 'EMPTY') {
    return isTr
      ? 'Lütfen HenrikDev panelinden kopyaladığın HDEV- anahtarını yapıştır.'
      : 'Please paste the HDEV- key you copied from the HenrikDev dashboard.';
  }
  if (code === 'WHITESPACE' || code === 'FORMAT') {
    return isTr
      ? 'Anahtar geçersiz görünüyor — başında HDEV- olduğundan, tamamını kopyaladığından ve boşluk kalmadığından emin ol.'
      : 'Key looks invalid — make sure it starts with HDEV-, was copied completely, and has no spaces.';
  }
  if (code === 'UNAUTHORIZED') {
    return isTr
      ? "Anahtar HenrikDev tarafından reddedildi (401/403). Başında HDEV- olduğundan, boşluk kalmadığından ve panelde 'Basic' anahtarının aktif olduğundan emin ol."
      : "HenrikDev rejected this key (401/403). Verify it starts with HDEV-, has no spaces, and your Basic key is active.";
  }
  return isTr
    ? 'HenrikDev sunucusuna şu an ulaşılamadı. İnternetini kontrol edip tekrar dene.'
    : 'Could not reach HenrikDev right now. Check your connection and try again.';
}
