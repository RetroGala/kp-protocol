// Server-side background sync worker (triggered every 15 minutes by Vercel Schedules).
// Syncs logged-in users who configured their own HenrikDev API key, persists new matches to Supabase,
// updates verified public snapshots, and dispatches Discord Webhook alerts while offline.

import {
  computeAndBuildServerSnapshot,
  getServerLocalTodayKey,
  getServerRuleForDate,
  getSupabaseEnv,
  normalizeServerRuleHistory,
  splitRiotId,
} from './serverAuth.js';
import { decryptUserSecret } from './secretCrypto.js';

const DISCORD_PREFIXES = [
  'https://discord.com/api/webhooks/',
  'https://discordapp.com/api/webhooks/',
];

const RANK_LABELS = {
  3:  { tr: 'Demir 1',      en: 'Iron 1' },
  4:  { tr: 'Demir 2',      en: 'Iron 2' },
  5:  { tr: 'Demir 3',      en: 'Iron 3' },
  6:  { tr: 'Bronz 1',      en: 'Bronze 1' },
  7:  { tr: 'Bronz 2',      en: 'Bronze 2' },
  8:  { tr: 'Bronz 3',      en: 'Bronze 3' },
  9:  { tr: 'Gümüş 1',      en: 'Silver 1' },
  10: { tr: 'Gümüş 2',      en: 'Silver 2' },
  11: { tr: 'Gümüş 3',      en: 'Silver 3' },
  12: { tr: 'Altın 1',      en: 'Gold 1' },
  13: { tr: 'Altın 2',      en: 'Gold 2' },
  14: { tr: 'Altın 3',      en: 'Gold 3' },
  15: { tr: 'Platin 1',     en: 'Platinum 1' },
  16: { tr: 'Platin 2',     en: 'Platinum 2' },
  17: { tr: 'Platin 3',     en: 'Platinum 3' },
  18: { tr: 'Elmas 1',      en: 'Diamond 1' },
  19: { tr: 'Elmas 2',      en: 'Diamond 2' },
  20: { tr: 'Elmas 3',      en: 'Diamond 3' },
  21: { tr: 'Yücelik 1',    en: 'Ascendant 1' },
  22: { tr: 'Yücelik 2',    en: 'Ascendant 2' },
  23: { tr: 'Yücelik 3',    en: 'Ascendant 3' },
  24: { tr: 'Ölümsüzlük 1', en: 'Immortal 1' },
  25: { tr: 'Ölümsüzlük 2', en: 'Immortal 2' },
  26: { tr: 'Ölümsüzlük 3', en: 'Immortal 3' },
  27: { tr: 'Radyant',      en: 'Radiant' },
};

function formatRank(rankId, lang) {
  const row = RANK_LABELS[Number(rankId)] || RANK_LABELS[19];
  return lang === 'en' ? row.en : row.tr;
}

function clampTzOffset(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(-720, Math.min(840, n)) : -180;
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

function getLocalDateAndTime(entry, offsetMin) {
  const dt = parseEntryDate(entry);
  const shifted = new Date(dt.getTime() - offsetMin * 60_000);
  const iso = shifted.toISOString();
  return {
    dateKey: iso.slice(0, 10),
    timeStr: iso.slice(11, 16),
  };
}

function normalizeSeasonShort(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return '';
  const em = s.match(/^E(\d+)A(\d+)$/);
  if (em && Number(em[1]) >= 10) {
    return `V${15 + Number(em[1])}A${Number(em[2])}`;
  }
  return s;
}

async function callServerRpc(rpcName, params = {}) {
  const { url, publishableKey, serverSecret } = getSupabaseEnv();
  if (!url || !publishableKey || !serverSecret) {
    throw new Error('Supabase server environment variables are missing.');
  }

  const resp = await fetch(`${url}/rest/v1/rpc/${rpcName}`, {
    method: 'POST',
    headers: {
      apikey: publishableKey,
      Authorization: `Bearer ${publishableKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      p_server_secret: serverSecret,
      ...params,
    }),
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
    throw err;
  }
  return json;
}

async function fetchHenrikPersonalOnly(path, personalKey) {
  const cleanKey = String(personalKey || '').trim();
  if (!cleanKey) {
    throw Object.assign(new Error('Personal HenrikDev API key required.'), { status: 400 });
  }

  const resp = await fetch(`https://api.henrikdev.xyz${path}`, {
    headers: {
      Authorization: cleanKey,
      'User-Agent': 'ValKPTracker-BgSync/1.0',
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
    const apiMsg = json?.errors?.[0]?.message || json?.error || `HenrikDev HTTP ${resp.status}`;
    const err = new Error(apiMsg);
    err.status = resp.status;
    throw err;
  }
  return json;
}

function extractMatchDetailsMap(matchesPayload, puuid, riotName, riotTag) {
  const detailsByMatchId = new Map();
  const list = Array.isArray(matchesPayload?.data) ? matchesPayload.data : [];
  const lcName = String(riotName || '').toLowerCase();
  const lcTag = String(riotTag || '').toLowerCase();

  for (const m of list) {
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

    let score = '';
    const myTeam = String(me?.team_id || me?.team || '').toLowerCase();
    if (myTeam && m?.teams) {
      if (Array.isArray(m.teams)) {
        const mine = m.teams.find((t) => String(t?.team_id || '').toLowerCase() === myTeam);
        const opp = m.teams.find((t) => t && String(t.team_id || '').toLowerCase() !== myTeam);
        if (mine && opp) {
          const rw = mine.rounds?.won ?? mine.rounds_won ?? 0;
          const rl = opp.rounds?.won ?? opp.rounds_won ?? 0;
          score = `${rw}-${rl}`;
        }
      } else {
        const mine = m.teams[myTeam];
        const opp = m.teams[myTeam === 'red' ? 'blue' : 'red'];
        if (mine && opp) {
          score = `${mine.rounds_won ?? 0}-${opp.rounds_won ?? 0}`;
        }
      }
    }

    const map = typeof m?.metadata?.map === 'string' ? m.metadata.map : m?.metadata?.map?.name || '';
    const season = normalizeSeasonShort(
      m?.metadata?.season_short || m?.metadata?.season?.short || ''
    );
    detailsByMatchId.set(mid, { agent, map, score, kda, season });
  }

  return detailsByMatchId;
}

function isValidDiscordWebhook(url) {
  const clean = String(url || '').trim();
  return DISCORD_PREFIXES.some((p) => clean.startsWith(p));
}

async function postDiscordEmbed(webhookUrl, embed) {
  const resp = await fetch(webhookUrl.trim(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'ValKPTracker-BgSync/1.0',
    },
    body: JSON.stringify({
      username: 'PROTOCOL // RR',
      embeds: [embed],
    }),
  });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => '');
    throw new Error(`Discord HTTP ${resp.status}: ${txt.slice(0, 140)}`);
  }
}

function formatSignedKp(n) {
  return n > 0 ? `+${n}` : `${n}`;
}

function formatLatestMatchField(match, lang) {
  const unit = lang === 'en' ? 'RR' : 'KP';
  if (!match) return lang === 'en' ? 'Competitive Match' : 'Dereceli Maç';
  const parts = [formatSignedKp(match.kp) + ` ${unit}`];
  if (match.map) parts.push(match.map);
  if (match.agent) parts.push(match.agent);
  if (match.score) parts.push(match.score);
  if (match.kda) parts.push(`KDA ${match.kda}`);
  return parts.join(' • ');
}

function buildBackgroundDiscordEmbed({
  kind, // 'goal' | 'stoploss' | 'match'
  lang,
  player,
  todayKey,
  dailyGoal,
  stopLossLimit,
  todayNetKp,
  todayWins,
  todayLosses,
  todayCount,
  currentRankId,
  currentKp,
  rankUpFromId,
  latestMatch,
}) {
  const isEn = lang === 'en';
  const unit = isEn ? 'RR' : 'KP';
  const rankText = `${formatRank(currentRankId, lang)} (${currentKp} ${unit})`;
  const rankUpText =
    rankUpFromId && currentRankId > rankUpFromId
      ? `${formatRank(rankUpFromId, lang)} → **${formatRank(currentRankId, lang)}**`
      : '';

  const fields = [
    { name: isEn ? 'Player' : 'Oyuncu', value: player, inline: true },
    { name: 'Rank', value: rankText, inline: true },
    {
      name: isEn ? 'Today Net RR' : 'Bugün Net KP',
      value: `${formatSignedKp(todayNetKp)} / +${dailyGoal} ${unit}`,
      inline: true,
    },
    {
      name: isEn ? 'Matches Today' : 'Bugünkü Maçlar',
      value: isEn
        ? `${todayCount} Matches (${todayWins}W - ${todayLosses}L)`
        : `${todayCount} Maç (${todayWins}G - ${todayLosses}M)`,
      inline: true,
    },
  ];

  if (latestMatch) {
    fields.push({
      name: isEn ? 'Latest Match' : 'Son Maç',
      value: formatLatestMatchField(latestMatch, lang),
      inline: false,
    });
  }
  if (rankUpText) {
    fields.push({
      name: isEn ? 'Rank Up!' : 'Rank Atladın!',
      value: `🎉 ${rankUpText}`,
      inline: false,
    });
  }

  let title = '';
  let color = 0xffb800;
  let description = '';

  if (kind === 'goal') {
    title = isEn
      ? `✅ Daily +${dailyGoal} RR Goal Reached!`
      : `✅ Günlük +${dailyGoal} KP Hedefi Tamamlandı!`;
    color = 0x00e5a0;
    description = isEn
      ? `You hit your daily target (${todayKey}) while away from the dashboard. Protect your gain and log off on top!`
      : `Hedefine ulaştın (${todayKey}). Masadan kârla kalkıp serini koruma zamanı!`;
  } else if (kind === 'stoploss') {
    title = isEn
      ? `🛑 Tilt Guard Triggered (-${stopLossLimit} RR Stop-Loss)`
      : `🛑 Mental Koruması Tetiklendi (-${stopLossLimit} KP Stop-Loss)`;
    color = 0xff4655;
    description = isEn
      ? `Today's net dropped to ${formatSignedKp(todayNetKp)} RR. Take a break before queueing again.`
      : `Bugünkü net KP ${formatSignedKp(todayNetKp)} seviyesine indi. Yeni maça girmeden mola vermen önerilir.`;
  } else {
    const mKp = latestMatch?.kp ?? 0;
    const isWin = mKp >= 0;
    const rem = Math.max(0, dailyGoal - todayNetKp);
    title = isEn
      ? `${isWin ? '🟢' : '🔴'} Match Logged (${formatSignedKp(mKp)} RR)`
      : `${isWin ? '🟢' : '🔴'} Yeni Maç İşlendi (${formatSignedKp(mKp)} KP)`;
    color = isWin ? 0x00e5a0 : 0xff4655;
    description =
      rem > 0
        ? isEn
          ? `${rem} RR remaining to reach today's +${dailyGoal} RR goal.`
          : `Günlük +${dailyGoal} KP hedefine **${rem} KP** kaldı.`
        : isEn
          ? `Daily +${dailyGoal} RR goal already secured today.`
          : `Günlük +${dailyGoal} KP hedefin bugün için güvende.`;
  }

  return {
    title,
    description,
    color,
    fields,
    footer: {
      text: isEn
        ? 'PROTOCOL // RR • Background Cloud Auto-Check'
        : 'PROTOCOL // RR • Bulut Arka Plan Otomatik Kontrol',
    },
    timestamp: new Date().toISOString(),
  };
}

async function processSingleAccount(acc) {
  const userId = acc.user_id;
  const accountId = acc.account_id;
  const lang = acc.lang === 'tr' ? 'tr' : 'en';
  let personalKey = '';
  try {
    personalKey = decryptUserSecret(String(acc.api_key || '').trim(), userId, 'apiKey');
  } catch {
    personalKey = '';
  }
  const settings = acc.settings && typeof acc.settings === 'object' ? acc.settings : {};
  const offsetMin = clampTzOffset(acc.tz_offset_minutes);
  const todayKey = getServerLocalTodayKey(offsetMin);

  let riotName = String(acc.riot_name || '').trim();
  let riotTag = String(acc.riot_tag || '').trim().replace(/^#/, '');
  let region = String(acc.region || 'eu').trim().toLowerCase() || 'eu';

  if (acc.is_verified && acc.verified_riot_id) {
    const parsed = splitRiotId(acc.verified_riot_id);
    if (parsed.riotName && parsed.riotTag) {
      riotName = parsed.riotName;
      riotTag = parsed.riotTag;
      region = acc.verified_region || region;
    }
  }

  if (!riotName || !riotTag || !personalKey) {
    return { synced: 0, notified: 0 };
  }

  const nameEnc = encodeURIComponent(riotName);
  const tagEnc = encodeURIComponent(riotTag);
  const regEnc = encodeURIComponent(region);

  try {
    const [mmrResp, liveHistResp] = await Promise.all([
      fetchHenrikPersonalOnly(`/valorant/v2/mmr/${regEnc}/${nameEnc}/${tagEnc}`, personalKey),
      fetchHenrikPersonalOnly(`/valorant/v1/mmr-history/${regEnc}/${nameEnc}/${tagEnc}`, personalKey),
    ]);

    const puuid = mmrResp?.data?.puuid || acc.riot_puuid || '';
    const currentData = mmrResp?.data?.current_data || mmrResp?.data || {};
    const newRankId = Number(currentData.currenttier) || Number(settings.currentRankId) || 19;
    const newKp =
      typeof currentData.ranking_in_tier === 'number'
        ? Math.round(currentData.ranking_in_tier)
        : Number(settings.currentKp) || 0;
    const oldRankId = Number(settings.currentRankId) || newRankId;

    const liveHist = Array.isArray(liveHistResp?.data) ? liveHistResp.data : [];
    const existingIds = new Set(Array.isArray(acc.existing_match_ids) ? acc.existing_match_ids : []);
    const newMatchIds = liveHist
      .map((raw) => raw?.match_id || raw?.matches_id || null)
      .filter((mid) => Boolean(mid && !existingIds.has(mid)));
    const hasNewMatch = newMatchIds.length > 0;

    const recentPersisted = Array.isArray(acc.recent_matches) ? acc.recent_matches : [];
    const incompleteRecent = recentPersisted.filter(
      (m) =>
        m?.match_id &&
        (!m.agent || m.agent === 'Bilinmiyor' || m.agent === 'Unknown' || !m.score || !m.kda)
    );

    // Fetch v4/v3 match details whenever a brand-new match appeared OR recent persisted matches still lack details
    let recentMatchesResp = null;
    if (hasNewMatch || incompleteRecent.length > 0) {
      if (puuid) {
        recentMatchesResp = await fetchHenrikPersonalOnly(
          `/valorant/v4/by-puuid/matches/${regEnc}/pc/${encodeURIComponent(puuid)}?mode=competitive&size=10`,
          personalKey
        ).catch(() => null);
      }
      if (!Array.isArray(recentMatchesResp?.data) || recentMatchesResp.data.length === 0) {
        recentMatchesResp = await fetchHenrikPersonalOnly(
          `/valorant/v3/matches/${regEnc}/${nameEnc}/${tagEnc}?mode=competitive&size=10`,
          personalKey
        ).catch(() => null);
      }
    }

    const detailsMap = extractMatchDetailsMap(recentMatchesResp, puuid, riotName, riotTag);

    // Up to 2 direct v2/match lookups for newly indexed or previously incomplete matches still missing agent
    const directCandidates = [];
    for (const mid of [...newMatchIds, ...incompleteRecent.map((m) => m.match_id)]) {
      if (!mid || directCandidates.includes(mid)) continue;
      const d = detailsMap.get(mid);
      if (!d || !d.agent) directCandidates.push(mid);
      if (directCandidates.length >= 2) break;
    }
    for (const mid of directCandidates) {
      const singleResp = await fetchHenrikPersonalOnly(
        `/valorant/v2/match/${encodeURIComponent(mid)}`,
        personalKey
      ).catch(() => null);
      if (singleResp?.data) {
        const singleMap = extractMatchDetailsMap({ data: [singleResp.data] }, puuid, riotName, riotTag);
        for (const [k, v] of singleMap.entries()) {
          if (!detailsMap.has(k) || !detailsMap.get(k)?.agent) {
            detailsMap.set(k, v);
          }
        }
      }
    }

    const newMatches = [];
    for (const raw of liveHist) {
      const mid = raw?.match_id || raw?.matches_id || null;
      if (!mid || existingIds.has(mid)) continue;
      existingIds.add(mid);

      const kp = Number(raw?.last_change ?? raw?.mmr_change_to_last_game ?? raw?.rr_change ?? 0);
      const { dateKey, timeStr } = getLocalDateAndTime(raw, offsetMin);
      const det = detailsMap.get(mid) || {};
      const map = det.map || (typeof raw?.map === 'string' ? raw.map : raw?.map?.name) || '';
      const season = det.season || normalizeSeasonShort(raw?.season_short || raw?.season?.short || '');
      const result = kp > 0 ? 'win' : kp < 0 ? 'loss' : 'draw';
      const rankName = raw?.currenttier_patched || raw?.currenttierpatched || '';

      newMatches.push({
        id: `henrik_${mid}`,
        match_id: mid,
        date_key: dateKey,
        time_str: timeStr,
        kp,
        result,
        map,
        agent: det.agent || '',
        score: det.score || '',
        kda: det.kda || '',
        season,
        note: rankName ? `Rank: ${rankName}` : '',
        source: 'api',
        detail_not_found: false,
      });
    }

    const detailPatches = [];
    for (const rm of incompleteRecent) {
      const det = detailsMap.get(rm.match_id);
      if (!det) continue;
      const missingAgent = !rm.agent || rm.agent === 'Bilinmiyor' || rm.agent === 'Unknown';
      const missingMap = !rm.map || rm.map === 'Bilinmiyor' || rm.map === 'Unknown';
      const needsPatch =
        (missingAgent && det.agent) ||
        (missingMap && det.map) ||
        (!rm.score && det.score) ||
        (!rm.kda && det.kda);
      if (needsPatch) {
        detailPatches.push({
          id: rm.id || `henrik_${rm.match_id}`,
          match_id: rm.match_id,
          map: det.map || '',
          agent: det.agent || '',
          score: det.score || '',
          kda: det.kda || '',
          season: det.season || '',
          detail_not_found: false,
        });
      }
    }
    const matchesToUpsert = [...newMatches, ...detailPatches];

    const latestMatchId = liveHist[0]?.match_id || liveHist[0]?.matches_id || null;

    // Combine recent persisted matches + new matches for today's net KP calculation
    const recent = Array.isArray(acc.recent_matches) ? acc.recent_matches : [];
    const newMidSet = new Set(newMatches.map((m) => m.match_id));
    const combinedToday = [
      ...newMatches.filter((m) => m.date_key === todayKey),
      ...recent.filter((m) => m.date_key === todayKey && (!m.match_id || !newMidSet.has(m.match_id))),
    ];
    const todayNetKp = combinedToday.reduce((s, m) => s + (Number(m.kp) || 0), 0);
    const todayWins = combinedToday.filter((m) => m.result === 'win').length;
    const todayLosses = combinedToday.filter((m) => m.result === 'loss').length;
    const todayCount = combinedToday.length;

    const dailyGoal = Math.max(20, Math.min(200, Math.round(Number(settings.dailyGoal) || 25)));
    const stopLossLimit = Math.max(10, Math.min(100, Math.round(Math.abs(Number(settings.stopLossLimit) || 30))));
    const ruleHistory = normalizeServerRuleHistory(settings.ruleHistory, dailyGoal, stopLossLimit);
    const todayRule = getServerRuleForDate(ruleHistory, todayKey, dailyGoal, stopLossLimit);
    const todayDailyGoal = todayRule.dailyGoal;
    const todayStopLossLimit = todayRule.stopLossLimit;
    const newTodayMatches = newMatches.filter((m) => m.date_key === todayKey);

    const settingsPatch = {
      lastSyncAt: new Date().toISOString(),
    };
    if (puuid) settingsPatch.puuid = puuid;
    if (settings.autoUpdateRank !== false) {
      settingsPatch.currentRankId = newRankId;
      settingsPatch.currentKp = newKp;
    }

    const hadPriorBaseline =
      (Array.isArray(acc.existing_match_ids) && acc.existing_match_ids.length > 0) ||
      Boolean(acc.last_bg_match_id);

    let webhookUrl = '';
    try {
      webhookUrl = decryptUserSecret(
        String(settings.discordWebhookUrl || '').trim(),
        userId,
        'discordWebhookUrl'
      );
    } catch {
      webhookUrl = '';
    }
    const allowGoalNotify = Boolean(settings.discordAutoSendOnGoal);
    const allowMatchNotify = Boolean(settings.discordAutoSendOnMatch);

    const lastGoalDate = acc.last_discord_goal_date || settings.lastDiscordGoalDate || '';
    const lastStopLossDate = acc.last_discord_stoploss_date || settings.lastDiscordStopLossDate || '';
    const lastMatchId = String(settings.lastDiscordMatchId || '');
    const latestTodayMatchId = String(newTodayMatches[0]?.match_id || '');

    let sentGoalDate = '';
    let sentStopLossDate = '';
    let notified = 0;

    if (hadPriorBaseline && newTodayMatches.length > 0 && isValidDiscordWebhook(webhookUrl)) {
      let kindToSend = '';
      if (allowGoalNotify && todayNetKp >= todayDailyGoal && lastGoalDate !== todayKey) {
        kindToSend = 'goal';
        sentGoalDate = todayKey;
        settingsPatch.lastDiscordGoalDate = todayKey;
      } else if (
        allowGoalNotify &&
        todayNetKp <= -todayStopLossLimit &&
        lastStopLossDate !== todayKey
      ) {
        kindToSend = 'stoploss';
        sentStopLossDate = todayKey;
        settingsPatch.lastDiscordStopLossDate = todayKey;
      } else if (allowMatchNotify && (!latestTodayMatchId || lastMatchId !== latestTodayMatchId)) {
        kindToSend = 'match';
      }

      if (kindToSend) {
        if (latestTodayMatchId) {
          settingsPatch.lastDiscordMatchId = latestTodayMatchId;
        }
        const embed = buildBackgroundDiscordEmbed({
          kind: kindToSend,
          lang,
          player: `${riotName}#${riotTag}`,
          todayKey,
          dailyGoal: todayDailyGoal,
          stopLossLimit: todayStopLossLimit,
          todayNetKp,
          todayWins,
          todayLosses,
          todayCount,
          currentRankId: newRankId,
          currentKp: newKp,
          rankUpFromId: newRankId > oldRankId ? oldRankId : 0,
          latestMatch: newTodayMatches[0] || null,
        });
        try {
          await postDiscordEmbed(webhookUrl, embed);
          notified = 1;
        } catch (discErr) {
          console.warn(`Background Discord failed for ${riotName}#${riotTag}:`, discErr.message);
          sentGoalDate = '';
          sentStopLossDate = '';
          delete settingsPatch.lastDiscordGoalDate;
          delete settingsPatch.lastDiscordStopLossDate;
          delete settingsPatch.lastDiscordMatchId;
        }
      }
    }

    let snapshotPayload = null;
    if (acc.is_verified && newMatches.length > 0) {
      try {
        snapshotPayload = await computeAndBuildServerSnapshot({
          user: { id: userId },
          existingSnap: {
            is_verified: true,
            is_public: Boolean(acc.is_public),
            verified_puuid: puuid || null,
            verified_riot_id: `${riotName}#${riotTag}`,
            verified_region: region,
            challenge_start_date: acc.challenge_start_date || todayKey,
            current_rank_id: newRankId,
            current_kp: newKp,
          },
          riotName,
          riotTag,
          region,
          dailyGoal,
          stopLossLimit,
          ruleHistory,
          targetRankId: Number(settings.targetRankId) || 21,
          slug: '',
          isPublic: Boolean(acc.is_public),
          challengeStartDate: acc.challenge_start_date || todayKey,
          tzOffsetMinutes: offsetMin,
          userHenrikKey: personalKey,
        });
      } catch (snapErr) {
        console.warn(`Background snapshot rebuild skipped for ${riotName}#${riotTag}:`, snapErr.message);
      }
    }

    const applyRes = await callServerRpc('bg_apply_account_sync', {
      p_user_id: userId,
      p_account_id: accountId,
      p_new_matches: matchesToUpsert,
      p_settings_patch: settingsPatch,
      p_riot_puuid: puuid || null,
      p_latest_match_id: latestMatchId,
      p_status: 'ok',
      p_error: '',
      p_discord_goal_date: sentGoalDate || null,
      p_discord_stoploss_date: sentStopLossDate || null,
      p_snapshot_payload: snapshotPayload,
    });

    // Auto-refresh Monthly Discipline League score if this verified user is already entered this month
    if (acc.is_verified && puuid && newMatches.length > 0) {
      try {
        const nowUtc = new Date();
        const seasonKey = `${nowUtc.getUTCFullYear()}-${String(nowUtc.getUTCMonth() + 1).padStart(2, '0')}`;
        const hasEntry = await callServerRpc('bg_has_league_entry', {
          p_season_key: seasonKey,
          p_user_id: userId,
        });
        if (hasEntry) {
          const monthPrefix = `${seasonKey}-`;
          const byDay = new Map();
          let matchesPlayed = 0;
          let monthNetKp = 0;
          for (const row of liveHist) {
            const epoch = Number(row?.date_raw || 0);
            if (!epoch) continue;
            const shifted = new Date(epoch * 1000 - offsetMin * 60_000);
            const dk = `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
            if (!dk.startsWith(monthPrefix)) continue;
            const kp = Number(row?.mmr_change_to_last_game ?? 0);
            if (!Number.isFinite(kp)) continue;
            matchesPlayed += 1;
            monthNetKp += kp;
            if (!byDay.has(dk)) byDay.set(dk, []);
            byDay.get(dk).push({ epoch, kp });
          }
          const sortedDays = [...byDay.keys()].sort();
          let goalDays = 0;
          let stopLossSavedDays = 0;
          let curStreak = 0;
          let bestStreak = 0;
          for (const dk of sortedDays) {
            const dm = byDay.get(dk).sort((a, b) => a.epoch - b.epoch);
            const dayNet = dm.reduce((s, m) => s + m.kp, 0);
            let disciplined = false;
            if (dayNet >= dailyGoal) {
              goalDays += 1;
              disciplined = true;
            } else if (dayNet < 0) {
              let run = 0;
              let violated = false;
              for (let i = 0; i < dm.length; i += 1) {
                if (i > 0 && run <= -stopLossLimit) {
                  violated = true;
                  break;
                }
                run += dm[i].kp;
              }
              if (!violated) {
                stopLossSavedDays += 1;
                disciplined = true;
              }
            }
            if (disciplined) {
              curStreak += 1;
              if (curStreak > bestStreak) bestStreak = curStreak;
            } else {
              curStreak = 0;
            }
          }
          const disciplinePoints =
            goalDays * 15 + stopLossSavedDays * 10 + sortedDays.length * 3 + Math.min(50, bestStreak * 5);

          await callServerRpc('server_upsert_league_entry', {
            p_payload: {
              season_key: seasonKey,
              user_id: userId,
              riot_id: `${riotName}#${riotTag}`,
              riot_puuid: puuid,
              slug: acc.is_public ? snapshotPayload?.slug || '' : '',
              current_rank_id: newRankId,
              current_kp: newKp,
              discipline_points: disciplinePoints,
              goal_days: goalDays,
              stop_loss_saved_days: stopLossSavedDays,
              active_days: sortedDays.length,
              matches_played: matchesPlayed,
              month_net_kp: monthNetKp,
              best_streak: bestStreak,
            },
          });
        }
      } catch (leagueErr) {
        console.warn(`Background league refresh skipped for ${riotName}#${riotTag}:`, leagueErr?.message || leagueErr);
      }
    }

    return {
      synced: Number(applyRes?.inserted_count) || 0,
      notified,
    };
  } catch (err) {
    const status = err?.status === 429 ? 'rate_limited' : 'error';
    await callServerRpc('bg_apply_account_sync', {
      p_user_id: userId,
      p_account_id: accountId,
      p_new_matches: [],
      p_settings_patch: {},
      p_riot_puuid: null,
      p_latest_match_id: null,
      p_status: status,
      p_error: String(err?.message || 'Background sync failed').slice(0, 380),
      p_discord_goal_date: null,
      p_discord_stoploss_date: null,
      p_snapshot_payload: null,
    }).catch(() => {});
    throw err;
  }
}

export async function runScheduledBackgroundSync(metadata = {}) {
  const startedAt = Date.now();
  const scheduledAt =
    metadata?.scheduledAt instanceof Date
      ? metadata.scheduledAt
      : metadata?.scheduledAt
        ? new Date(metadata.scheduledAt)
        : new Date();

  // Skip stale backlog runs older than 10 minutes
  if (!Number.isNaN(scheduledAt.getTime()) && startedAt - scheduledAt.getTime() > 10 * 60_000) {
    console.warn(`Skipping stale schedule run ${metadata?.executionId || ''} (${scheduledAt.toISOString()})`);
    return { skipped: true, reason: 'stale' };
  }

  const executionId = String(metadata?.executionId || `adhoc_${startedAt}`);
  const scheduleName = String(metadata?.name || 'kp_protocol_bg_sync_3m');

  const claimed = await callServerRpc('bg_claim_schedule_execution', {
    p_execution_id: executionId,
    p_schedule_name: scheduleName,
    p_scheduled_at: scheduledAt.toISOString(),
  });

  if (!claimed) {
    return { skipped: true, reason: 'duplicate' };
  }

  let processed = 0;
  let syncedMatches = 0;
  let notifications = 0;
  let finalStatus = 'ok';
  const errors = [];

  try {
    const dueAccounts = await callServerRpc('bg_list_due_accounts', { p_limit: 25 });
    const list = Array.isArray(dueAccounts) ? dueAccounts : [];

    const concurrency = 3;
    let cursor = 0;

    const worker = async () => {
      while (cursor < list.length && Date.now() - startedAt < 240_000) {
        const idx = cursor++;
        const acc = list[idx];
        if (!acc) continue;
        processed += 1;
        try {
          const res = await processSingleAccount(acc);
          syncedMatches += res.synced;
          notifications += res.notified;
        } catch (accErr) {
          errors.push(`${acc.riot_name}#${acc.riot_tag}: ${accErr?.message || 'error'}`);
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, list.length)) }, worker));

    if (errors.length > 0 && errors.length === processed) {
      finalStatus = 'error';
    } else if (errors.length > 0) {
      finalStatus = 'partial';
    }
  } catch (err) {
    finalStatus = 'error';
    errors.push(err?.message || 'Fatal schedule error');
    throw err;
  } finally {
    await callServerRpc('bg_finish_schedule_execution', {
      p_execution_id: executionId,
      p_processed: processed,
      p_synced_matches: syncedMatches,
      p_notifications: notifications,
      p_status: finalStatus,
      p_error: errors.slice(0, 5).join(' | '),
    }).catch((e) => console.error('bg_finish_schedule_execution failed:', e));
  }

  return {
    processed,
    syncedMatches,
    notifications,
    status: finalStatus,
  };
}
