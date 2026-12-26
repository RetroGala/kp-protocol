// LocalStorage v2 multi-profile store + KPI, Streak, Tilt Guard, Target Rank Planner,
// Map/Agent analytics, and Time-of-Day / Weekday / Tag Insights engine.

import {
  DEFAULT_SETTINGS,
  MATCH_TAGS,
  RANKS,
  ROLES,
  clampDailyGoal,
  clampStopLossLimit,
  getAgentRole,
  getRuleForDate,
  normalizeRuleHistory,
} from './constants.js';
import { getDynamicAgentRoleKey } from './assets.js';
import { createDemoMatches, formatDateKey } from './demoData.js';
import { getRoleLabel, t } from './i18n.js';

const STORAGE_KEY = 'val_kp_protocol_state_v1';

function stripRsoState(state) {
  if (!state || typeof state !== 'object') return false;
  let removed = false;
  if (Object.prototype.hasOwnProperty.call(state, 'rso')) {
    delete state.rso;
    removed = true;
  }
  for (const profile of Array.isArray(state.profiles) ? state.profiles : []) {
    if (
      profile?.settings &&
      Object.prototype.hasOwnProperty.call(profile.settings, 'rsoVerified')
    ) {
      delete profile.settings.rsoVerified;
      removed = true;
    }
  }
  return removed;
}

export function getTodayKey() {
  return formatDateKey(new Date());
}

function makeProfile(id, label, { settings = {}, matches = [], isDemoMode = false } = {}) {
  const profileSettings = { ...DEFAULT_SETTINGS, ...settings };
  delete profileSettings.rsoVerified;
  profileSettings.dailyGoal = clampDailyGoal(profileSettings.dailyGoal);
  profileSettings.stopLossLimit = clampStopLossLimit(profileSettings.stopLossLimit);
  profileSettings.ruleHistory = normalizeRuleHistory(
    profileSettings.ruleHistory,
    profileSettings.dailyGoal,
    profileSettings.stopLossLimit
  );
  if (!profileSettings.challengeStartDate) {
    profileSettings.challengeStartDate = getTodayKey();
  }
  return {
    id,
    label,
    settings: profileSettings,
    matches: Array.isArray(matches) ? matches : [],
    isDemoMode: Boolean(isDemoMode),
  };
}

function detectInitialLang() {
  try {
    if (typeof window !== 'undefined') {
      if (window.__INITIAL_LANG__ === 'tr' || window.__INITIAL_LANG__ === 'en') {
        return window.__INITIAL_LANG__;
      }
      if (window.location?.pathname === '/tr' || window.location?.pathname?.startsWith('/tr/')) {
        return 'tr';
      }
    }
    const langs =
      Array.isArray(navigator?.languages) && navigator.languages.length
        ? navigator.languages
        : [navigator?.language || ''];
    return langs.some((l) => String(l || '').toLowerCase().startsWith('tr')) ? 'tr' : 'en';
  } catch {
    return 'en';
  }
}

export function loadRootState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);

      // v2 multi-profile schema
      if (parsed && parsed.version === 2 && Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
        const hadRsoState = stripRsoState(parsed);
        const hadMissingChallengeDate = parsed.profiles.some(
          (p) => !p?.settings?.challengeStartDate
        );
        const hadOutOfBoundsLimits = parsed.profiles.some(
          (p) =>
            Number(p?.settings?.dailyGoal) !== clampDailyGoal(p?.settings?.dailyGoal) ||
            Number(p?.settings?.stopLossLimit) !== clampStopLossLimit(p?.settings?.stopLossLimit)
        );
        let strippedDemo = false;
        const profiles = parsed.profiles.map((p, idx) => {
          const rawMatches = Array.isArray(p.matches) ? p.matches : [];
          const cleanMatches = rawMatches.filter((m) => m && m.source !== 'demo');
          if (p.isDemoMode || cleanMatches.length !== rawMatches.length) {
            strippedDemo = true;
          }
          return makeProfile(p.id || `prof_${idx + 1}`, p.label || `Hesap ${idx + 1}`, {
            settings: {
              ...p.settings,
              apiKey: p.settings?.apiKey || parsed.sharedApiKey || '',
            },
            matches: cleanMatches,
            isDemoMode: false,
          });
        });
        const activeId = profiles.some((p) => p.id === parsed.activeProfileId)
          ? parsed.activeProfileId
          : profiles[0].id;

        const forcedRouteLang =
          typeof window !== 'undefined' &&
          (window.__INITIAL_LANG__ === 'tr' ||
            window.location?.pathname === '/tr' ||
            window.location?.pathname?.startsWith('/tr/'))
            ? 'tr'
            : null;
        const state = {
          version: 2,
          lang: forcedRouteLang || (parsed.lang === 'tr' ? 'tr' : 'en'),
          sharedApiKey: parsed.sharedApiKey || profiles[0].settings.apiKey || '',
          activeProfileId: activeId,
          profiles,
        };
        if (hadRsoState || hadMissingChallengeDate || hadOutOfBoundsLimits || strippedDemo) {
          saveRootState(state, { skipCloudSync: true });
        }
        return state;
      }

      // Seamless v1 -> v2 migration
      if (parsed && (Array.isArray(parsed.matches) || parsed.settings)) {
        const s = { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) };
        const label =
          s.riotName && s.riotTag ? `${s.riotName}#${s.riotTag}` : 'Main Account';
        const migrated = {
          version: 2,
          lang: detectInitialLang(),
          sharedApiKey: s.apiKey || '',
          activeProfileId: 'prof_main',
          profiles: [
            makeProfile('prof_main', label, {
              settings: s,
              matches: parsed.matches || [],
              isDemoMode: Boolean(parsed.isDemoMode),
            }),
          ],
        };
        saveRootState(migrated);
        return migrated;
      }
    }
  } catch (err) {
    console.warn('LocalStorage okuma hatası:', err);
  }

  // First launch: start clean with no demo matches
  const initialLang = detectInitialLang();
  const initial = {
    version: 2,
    lang: initialLang,
    sharedApiKey: '',
    activeProfileId: 'prof_main',
    profiles: [
      makeProfile('prof_main', initialLang === 'tr' ? 'Ana Hesap' : 'Main Account', {
        settings: { ...DEFAULT_SETTINGS },
        matches: [],
        isDemoMode: false,
      }),
    ],
  };
  saveRootState(initial);
  return initial;
}

let dbSyncTimer = null;
let cloudSaveHook = null;
let cloudSyncTimer = null;

export function registerCloudSaveHook(fn) {
  cloudSaveHook = typeof fn === 'function' ? fn : null;
}

function isLocalDevHost() {
  if (typeof window === 'undefined' || !window.location.protocol.startsWith('http')) return false;
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
}

function postStateToLocalDb(root) {
  if (!isLocalDevHost()) return;
  fetch('/api/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(root),
  }).catch(() => {
    // Ignore silently on static/cloud hosts without /api/state
  });
}

export function saveRootState(root, { skipCloudSync = false } = {}) {
  stripRsoState(root);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(root));
  } catch (err) {
    console.warn('LocalStorage yazma hatası:', err);
  }

  if (isLocalDevHost()) {
    if (dbSyncTimer) clearTimeout(dbSyncTimer);
    dbSyncTimer = setTimeout(() => {
      postStateToLocalDb(root);
    }, 350);
  }

  if (!skipCloudSync && cloudSaveHook) {
    if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(() => {
      try {
        cloudSaveHook(root);
      } catch {
        // Handled by cloud hook caller
      }
    }, 800);
  }
}

function countRealMatches(root) {
  if (!root || !Array.isArray(root.profiles)) return { total: 0, hasReal: false };
  let total = 0;
  let hasReal = false;
  for (const p of root.profiles) {
    const list = Array.isArray(p.matches) ? p.matches : [];
    total += list.length;
    if (!p.isDemoMode && list.some((m) => m.source !== 'demo')) {
      hasReal = true;
    }
  }
  return { total, hasReal };
}

export async function syncStateFromLocalDb(localRoot) {
  if (!isLocalDevHost()) {
    return { adopted: false };
  }
  try {
    const res = await fetch('/api/state');
    if (!res.ok) return { adopted: false };
    const data = await res.json();
    const dbState = data?.state;
    if (stripRsoState(dbState)) postStateToLocalDb(dbState);

    const localStats = countRealMatches(localRoot);
    const dbStats = countRealMatches(dbState);

    if (
      dbState &&
      Array.isArray(dbState.profiles) &&
      dbState.profiles.length > 0 &&
      ((!localStats.hasReal && dbStats.hasReal) || dbStats.total > localStats.total)
    ) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(dbState));
      return { adopted: true, state: dbState };
    }

    if (localStats.hasReal && (!dbState || localStats.total >= dbStats.total)) {
      postStateToLocalDb(localRoot);
    }
  } catch {
    // Ignore when backend DB endpoint is not available
  }
  return { adopted: false };
}

export function getActiveProfile(root) {
  return root.profiles.find((p) => p.id === root.activeProfileId) || root.profiles[0];
}

export function createProfile(root, label, { withDemo = false } = {}) {
  const cleanLabel = (label || '').trim() || `Hesap ${root.profiles.length + 1}`;
  const id = `prof_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
  const profile = makeProfile(id, cleanLabel, {
    settings: {
      ...DEFAULT_SETTINGS,
      apiKey: root.sharedApiKey || '',
    },
    matches: withDemo ? createDemoMatches() : [],
    isDemoMode: withDemo,
  });
  root.profiles.push(profile);
  root.activeProfileId = id;
  return profile;
}

export function renameProfile(root, profileId, newLabel) {
  const prof = root.profiles.find((p) => p.id === profileId);
  if (!prof) return false;
  const clean = (newLabel || '').trim();
  if (!clean) return false;
  prof.label = clean;
  return true;
}

export function deleteProfile(root, profileId) {
  if (root.profiles.length <= 1) return false;
  const idx = root.profiles.findIndex((p) => p.id === profileId);
  if (idx === -1) return false;
  root.profiles.splice(idx, 1);
  if (root.activeProfileId === profileId) {
    root.activeProfileId = root.profiles[0].id;
  }
  return true;
}

/**
 * Applies a KP delta to currentRankId & currentKp respecting Valorant-like
 * promotion (>= 100 KP) and demotion protection (clamps at 0 KP first).
 */
export function applyKpDeltaToRank(currentRankId, currentKp, delta) {
  let rankIdx = RANKS.findIndex((r) => r.id === Number(currentRankId));
  if (rankIdx === -1) rankIdx = 16;
  let kp = Number(currentKp) || 0;
  const d = Number(delta) || 0;

  if (RANKS[rankIdx].id >= 24) {
    kp = Math.max(0, kp + d);
    return { currentRankId: RANKS[rankIdx].id, currentKp: kp };
  }

  if (d >= 0) {
    kp += d;
    while (kp >= 100 && rankIdx < RANKS.length - 1) {
      kp -= 100;
      rankIdx += 1;
      if (kp < 10) kp = 10;
      if (RANKS[rankIdx].id >= 24) break;
    }
  } else {
    if (kp === 0 && rankIdx > 0) {
      rankIdx -= 1;
      kp = Math.max(50, 100 + d);
    } else {
      kp = Math.max(0, kp + d);
    }
  }

  return { currentRankId: RANKS[rankIdx].id, currentKp: kp };
}

export function groupMatchesByDate(matches) {
  const map = new Map();
  for (const m of matches) {
    if (!map.has(m.date)) map.set(m.date, []);
    map.get(m.date).push(m);
  }
  for (const [key, list] of map.entries()) {
    list.sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    map.set(key, list);
  }
  return map;
}

export function summarizeDay(matches, dailyGoal, stopLossLimit) {
  const netKp = matches.reduce((sum, m) => sum + (Number(m.kp) || 0), 0);
  const wins = matches.filter((m) => m.result === 'win').length;
  const losses = matches.filter((m) => m.result === 'loss').length;
  const draws = matches.filter((m) => m.result === 'draw').length;
  const count = matches.length;

  let status = 'empty';
  if (count > 0) {
    if (netKp >= dailyGoal) status = 'goal';
    else if (netKp <= -Math.abs(stopLossLimit)) status = 'stoploss';
    else if (netKp < 0) status = 'negative';
    else status = 'partial';
  }

  const progressPct =
    dailyGoal > 0 ? Math.max(0, Math.min(100, Math.round((netKp / dailyGoal) * 100))) : 0;

  return {
    netKp,
    wins,
    losses,
    draws,
    count,
    status,
    progressPct,
    remainingKp: Math.max(0, dailyGoal - netKp),
    goalReached: count > 0 && netKp >= dailyGoal,
  };
}

export function computeStreaks(matches, dailyGoal = 25, stopLossLimit = 30, ruleHistory = []) {
  const byDate = groupMatchesByDate(matches);
  const ruleCtx = { dailyGoal, stopLossLimit, ruleHistory };
  const sortedDates = Array.from(byDate.keys()).sort();

  let currentStreak = 0;
  let bestStreak = 0;
  let running = 0;
  let totalDisciplinedDays = 0;
  let totalGoalDays = 0;
  let totalPositiveDays = 0;
  let totalPlayedDays = 0;

  for (const dateKey of sortedDates) {
    const list = byDate.get(dateKey) || [];
    if (list.length === 0) continue;
    totalPlayedDays += 1;
    const netKp = list.reduce((s, m) => s + (Number(m.kp) || 0), 0);
    const dayRule = getRuleForDate(ruleCtx, dateKey);

    if (netKp >= dayRule.dailyGoal) totalGoalDays += 1;
    if (netKp > 0) totalPositiveDays += 1;

    if (netKp > -dayRule.stopLossLimit) {
      totalDisciplinedDays += 1;
      running += 1;
      if (running > bestStreak) bestStreak = running;
    } else {
      running = 0;
    }
  }

  currentStreak = running;

  return {
    currentStreak,
    bestStreak,
    totalDisciplinedDays,
    totalGoalDays,
    totalPositiveDays,
    totalPlayedDays,
  };
}

export function computeTiltStatus(matches, settings) {
  const todayKey = getTodayKey();
  const todayMatches = matches
    .filter((m) => m.date === todayKey)
    .sort((a, b) => (a.time || '').localeCompare(b.time || ''));

  const todayRule = getRuleForDate(settings, todayKey);
  const goal = todayRule.dailyGoal;
  const stopLoss = todayRule.stopLossLimit;
  const summary = summarizeDay(todayMatches, goal, stopLoss);

  let consecutiveLosses = 0;
  for (let i = todayMatches.length - 1; i >= 0; i--) {
    if (todayMatches[i].result === 'loss') consecutiveLosses += 1;
    else break;
  }

  const stopLossThreshold = -stopLoss;

  if (summary.count > 0 && summary.netKp <= stopLossThreshold) {
    return {
      level: 'stop_loss',
      netKp: summary.netKp,
      consecutiveLosses,
      threshold: stopLossThreshold,
      title: t('tiltStopTitle'),
      message: t('tiltStopMsg', { net: summary.netKp, limit: stopLossThreshold }),
    };
  }

  if (consecutiveLosses >= 3) {
    return {
      level: 'loss_streak',
      netKp: summary.netKp,
      consecutiveLosses,
      threshold: stopLossThreshold,
      title: t('tiltStreakTitle', { n: consecutiveLosses }),
      message: t('tiltStreakMsg'),
    };
  }

  if (summary.goalReached) {
    return {
      level: 'goal_hit',
      netKp: summary.netKp,
      consecutiveLosses,
      threshold: stopLossThreshold,
      title: t('goalHitTitle', { goal }),
      message: t('goalHitMsg', { net: summary.netKp }),
    };
  }

  return { level: 'normal', netKp: summary.netKp, consecutiveLosses, threshold: stopLossThreshold };
}

export function getMonthMatches(matches, year, monthIndex) {
  const prefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}-`;
  return matches.filter((m) => m.date && m.date.startsWith(prefix));
}

export function computeMonthSummary(matches, year, monthIndex, settings) {
  const monthMatches = getMonthMatches(matches, year, monthIndex);
  const byDate = groupMatchesByDate(monthMatches);

  let netKp = 0;
  let wins = 0;
  let losses = 0;
  let draws = 0;
  let goalDays = 0;
  let playedDays = byDate.size;
  let stopLossDays = 0;

  for (const [dateKey, list] of byDate.entries()) {
    const dayRule = getRuleForDate(settings, dateKey);
    const s = summarizeDay(list, dayRule.dailyGoal, dayRule.stopLossLimit);
    netKp += s.netKp;
    wins += s.wins;
    losses += s.losses;
    draws += s.draws;
    if (s.goalReached) goalDays += 1;
    if (s.status === 'stoploss') stopLossDays += 1;
  }

  const total = wins + losses + draws;
  const winrate = wins + losses > 0 ? Math.round((wins / (wins + losses)) * 100) : 0;

  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const dailySeries = [];
  let cumulative = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const dateKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const list = byDate.get(dateKey) || [];
    const dayNet = list.reduce((sum, m) => sum + (Number(m.kp) || 0), 0);
    cumulative += dayNet;
    dailySeries.push({
      day: d,
      date: dateKey,
      dailyKp: dayNet,
      cumulativeKp: cumulative,
      matches: list.length,
      wins: list.filter((m) => m.result === 'win').length,
      losses: list.filter((m) => m.result === 'loss').length,
    });
  }

  return {
    netKp,
    wins,
    losses,
    draws,
    totalMatches: total,
    winrate,
    goalDays,
    playedDays,
    stopLossDays,
    dailySeries,
  };
}

export function computeRangeDailySeries(matches) {
  const valid = (matches || []).filter((m) => m && m.date);
  if (valid.length === 0) return [];

  const byDate = groupMatchesByDate(valid);
  const sortedDates = Array.from(byDate.keys()).sort();
  const firstDate = sortedDates[0];
  const lastDate = sortedDates[sortedDates.length - 1];

  const [y1, m1, d1] = firstDate.split('-').map(Number);
  const [y2, m2, d2] = lastDate.split('-').map(Number);
  const startUtc = Date.UTC(y1, m1 - 1, d1);
  const endUtc = Date.UTC(y2, m2 - 1, d2);
  const spanDays = Math.round((endUtc - startUtc) / 86400000) + 1;

  const keysToEmit = [];
  if (spanDays <= 65) {
    const cursor = new Date(y1, m1 - 1, d1);
    for (let i = 0; i < spanDays; i++) {
      keysToEmit.push(formatDateKey(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
  } else {
    keysToEmit.push(...sortedDates);
  }

  let cumulative = 0;
  return keysToEmit.map((dateKey) => {
    const list = byDate.get(dateKey) || [];
    const dayNet = list.reduce((sum, m) => sum + (Number(m.kp) || 0), 0);
    cumulative += dayNet;
    const [, mm, dd] = dateKey.split('-');
    return {
      day: `${dd}.${mm}`,
      date: dateKey,
      dailyKp: dayNet,
      cumulativeKp: cumulative,
      matches: list.length,
      wins: list.filter((m) => m.result === 'win').length,
      losses: list.filter((m) => m.result === 'loss').length,
    };
  });
}

export function computeSessionFatigueStats(matches) {
  const byDate = groupMatchesByDate(matches || []);
  const buckets = [
    { slot: 1, labelKey: 'fatigueMatch1', matches: 0, wins: 0, losses: 0, netKp: 0 },
    { slot: 2, labelKey: 'fatigueMatch2', matches: 0, wins: 0, losses: 0, netKp: 0 },
    { slot: 3, labelKey: 'fatigueMatch3', matches: 0, wins: 0, losses: 0, netKp: 0 },
    { slot: 4, labelKey: 'fatigueMatch4Plus', matches: 0, wins: 0, losses: 0, netKp: 0 },
  ];

  for (const list of byDate.values()) {
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      const b = buckets[Math.min(i, 3)];
      b.matches += 1;
      if (m.result === 'win') b.wins += 1;
      else if (m.result === 'loss') b.losses += 1;
      b.netKp += Number(m.kp) || 0;
    }
  }

  for (const b of buckets) {
    const decided = b.wins + b.losses;
    b.winrate = decided > 0 ? Math.round((b.wins / decided) * 100) : null;
    b.avgKp = b.matches > 0 ? Math.round((b.netKp / b.matches) * 10) / 10 : 0;
  }

  const totalMatches = buckets.reduce((s, b) => s + b.matches, 0);
  let takeaway = t('fatigueNeedMore');
  let takeawayType = 'neutral';

  if (totalMatches >= 4) {
    const fourth = buckets[3];
    if (fourth.matches >= 2 && fourth.avgKp < -2 && (buckets[0].avgKp > 0 || buckets[1].avgKp > 0)) {
      takeawayType = 'warn';
      takeaway = t('fatigueDropWarn', {
        avg: fourth.avgKp,
        wr: fourth.winrate ?? 0,
        n: fourth.matches,
      });
    } else {
      const eligible = buckets.filter((b) => b.matches >= 2);
      const candidates = eligible.length ? eligible : buckets.filter((b) => b.matches > 0);
      candidates.sort((a, b) => b.avgKp - a.avgKp || b.matches - a.matches);
      if (candidates.length > 0 && candidates[0].avgKp > 0) {
        const best = candidates[0];
        takeawayType = 'good';
        takeaway = t('fatigueBestSlot', {
          slot: t(best.labelKey),
          wr: best.winrate ?? 0,
          avg: best.avgKp > 0 ? `+${best.avgKp}` : `${best.avgKp}`,
        });
      } else {
        takeawayType = 'neutral';
        takeaway = t('fatigueBalanced');
      }
    }
  }

  return { buckets, totalMatches, takeaway, takeawayType };
}

export function computeMapAndAgentStats(matches) {
  const mapAcc = new Map();
  const agentAcc = new Map();
  const roleAcc = new Map();
  let unknownMapCount = 0;
  let unknownAgentCount = 0;

  const parseKdaParts = (rawKda) => {
    const m = String(rawKda || '').trim().match(/^(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)$/);
    if (!m) return null;
    return {
      k: Number(m[1]) || 0,
      d: Number(m[2]) || 0,
      a: Number(m[3]) || 0,
    };
  };

  for (const m of matches) {
    const kp = Number(m.kp) || 0;
    const isWin = m.result === 'win';
    const isLoss = m.result === 'loss';
    const kda = parseKdaParts(m.kda);

    const rawMap = String(m.map || '').trim();
    const mapName = !rawMap || rawMap === 'Bilinmiyor' || rawMap === 'Unknown' ? 'Bilinmiyor' : rawMap;
    if (mapName === 'Bilinmiyor') unknownMapCount += 1;
    if (!mapAcc.has(mapName)) {
      mapAcc.set(mapName, {
        name: mapName,
        matches: 0,
        wins: 0,
        losses: 0,
        netKp: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        kdaMatches: 0,
      });
    }
    const ms = mapAcc.get(mapName);
    ms.matches += 1;
    if (isWin) ms.wins += 1;
    if (isLoss) ms.losses += 1;
    ms.netKp += kp;
    if (kda) {
      ms.kills += kda.k;
      ms.deaths += kda.d;
      ms.assists += kda.a;
      ms.kdaMatches += 1;
    }

    const rawAgent = String(m.agent || '').trim();
    const agentName =
      !rawAgent || rawAgent === 'Bilinmiyor' || rawAgent === 'Unknown' ? 'Bilinmiyor' : rawAgent;
    if (agentName === 'Bilinmiyor') unknownAgentCount += 1;
    const dynRoleKey = getDynamicAgentRoleKey(agentName);
    const roleInfo = getAgentRole(agentName) || (dynRoleKey ? ROLES[dynRoleKey] : null);
    if (!agentAcc.has(agentName)) {
      agentAcc.set(agentName, {
        name: agentName,
        roleKey: roleInfo ? roleInfo.key : null,
        roleLabel: roleInfo
          ? getRoleLabel(roleInfo)
          : agentName === 'Bilinmiyor'
          ? t('detailMissingWord')
          : t('otherWord'),
        roleColor: roleInfo ? roleInfo.color : '#8B9BB4',
        matches: 0,
        wins: 0,
        losses: 0,
        netKp: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        kdaMatches: 0,
      });
    }
    const as = agentAcc.get(agentName);
    as.matches += 1;
    if (isWin) as.wins += 1;
    if (isLoss) as.losses += 1;
    as.netKp += kp;
    if (kda) {
      as.kills += kda.k;
      as.deaths += kda.d;
      as.assists += kda.a;
      as.kdaMatches += 1;
    }

    if (roleInfo) {
      const roleKey = roleInfo.key;
      if (!roleAcc.has(roleKey)) {
        roleAcc.set(roleKey, {
          roleKey,
          label: getRoleLabel(roleInfo),
          color: roleInfo.color,
          matches: 0,
          wins: 0,
          losses: 0,
          netKp: 0,
        });
      }
      const rs = roleAcc.get(roleKey);
      rs.matches += 1;
      if (isWin) rs.wins += 1;
      if (isLoss) rs.losses += 1;
      rs.netKp += kp;
    }
  }

  const finalize = (arr) =>
    arr
      .map((item) => {
        const km = Number(item.kdaMatches) || 0;
        const avgK = km > 0 ? Math.round((item.kills / km) * 10) / 10 : null;
        const avgD = km > 0 ? Math.round((item.deaths / km) * 10) / 10 : null;
        const avgA = km > 0 ? Math.round((item.assists / km) * 10) / 10 : null;
        const kdaText = km > 0 ? `${avgK}/${avgD}/${avgA}` : '';
        const kdRatio =
          km > 0
            ? item.deaths > 0
              ? Math.round((item.kills / item.deaths) * 100) / 100
              : item.kills
            : null;
        const kdaRatio =
          km > 0
            ? item.deaths > 0
              ? Math.round(((item.kills + item.assists) / item.deaths) * 100) / 100
              : Math.round((item.kills + item.assists) * 100) / 100
            : null;
        const winrate =
          item.wins + item.losses > 0
            ? Math.round((item.wins / (item.wins + item.losses)) * 100)
            : 0;
        const avgKp = item.matches > 0 ? Math.round((item.netKp / item.matches) * 10) / 10 : 0;
        const conf = item.matches / (item.matches + 8);
        const kdBonus = kdRatio !== null ? (kdRatio - 1.0) * 8 : 0;
        const perfScore = Math.round(conf * (avgKp + (winrate - 50) * 0.15 + kdBonus) * 100) / 100;
        return {
          ...item,
          winrate,
          avgKp,
          kdaText,
          kdRatio,
          kdaRatio,
          perfScore,
        };
      })
      .sort(
        (a, b) =>
          b.perfScore - a.perfScore ||
          b.netKp - a.netKp ||
          b.winrate - a.winrate ||
          b.matches - a.matches
      );

  const maps = finalize(Array.from(mapAcc.values()));
  const agents = finalize(Array.from(agentAcc.values()));
  const roles = finalize(Array.from(roleAcc.values()));

  const knownMaps = maps.filter((m) => m.name !== 'Bilinmiyor');
  const knownAgents = agents.filter((a) => a.name !== 'Bilinmiyor');
  const unknownCount = matches.filter(
    (m) => !m.agent || m.agent === 'Bilinmiyor' || !m.map || m.map === 'Bilinmiyor'
  ).length;

  const pickBest = (list) => {
    const pos = list.filter((x) => x.netKp > 0);
    const base = pos.length > 0 ? pos : list;
    return base.length ? base[0] : null;
  };

  const bestMap = pickBest(knownMaps);
  const bestAgent = pickBest(knownAgents);

  let worstMap = null;
  if (knownMaps.length > 1) {
    const others = knownMaps.filter((x) => x.name !== bestMap?.name);
    const neg = others.filter((x) => x.netKp < 0);
    const base = neg.length > 0 ? neg : others;
    if (base.length > 0) {
      worstMap = [...base].sort(
        (a, b) => a.perfScore - b.perfScore || a.netKp - b.netKp || b.matches - a.matches
      )[0];
    }
  }

  const mainCandidatesPos = knownAgents.filter((a) => a.matches >= 5 && a.netKp >= 0);
  const mainCandidatesAll = knownAgents.filter((a) => a.matches >= 5);
  const mainPool = mainCandidatesPos.length > 0 ? mainCandidatesPos : mainCandidatesAll;
  const mainAgent =
    mainPool.length > 0
      ? [...mainPool].sort((a, b) => b.matches - a.matches || b.netKp - a.netKp)[0]
      : null;

  return {
    maps,
    agents,
    roles,
    knownMaps,
    knownAgents,
    unknownMapCount,
    unknownAgentCount,
    bestMap,
    worstMap,
    bestAgent,
    mainAgent,
    unknownCount,
  };
}

export function computeTargetRankPlan(settings, matches) {
  const curId = Number(settings.currentRankId) || 19;
  const rawTargetId = Number(settings.targetRankId) || 21;
  const targetId = Math.max(curId, rawTargetId);
  const curKp = Math.max(0, Number(settings.currentKp) || 0);
  const dailyGoal = clampDailyGoal(settings.dailyGoal);

  const currentRank = RANKS.find((r) => r.id === curId) || RANKS[16];
  const targetRank = RANKS.find((r) => r.id === rawTargetId) || RANKS[18];

  const reached = curId >= rawTargetId;
  const rankSteps = Math.max(0, rawTargetId - curId);
  const kpNeeded = reached ? 0 : Math.max(0, rankSteps * 100 - Math.min(99, curKp));

  const totalSpan = Math.max(100, rankSteps * 100);
  const progressPct = reached
    ? 100
    : Math.max(0, Math.min(99, Math.round(((totalSpan - kpNeeded) / totalSpan) * 100)));

  const daysAtDailyGoal = kpNeeded > 0 ? Math.ceil(kpNeeded / dailyGoal) : 0;

  // Compute actual average daily KP over active days in the last 30 days
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - 30);
  const cutoffKey = formatDateKey(cutoffDate);
  const recentMatches = (matches || []).filter((m) => m.date >= cutoffKey);
  const byDay = groupMatchesByDate(recentMatches);
  let actualAvgDailyKp = null;
  let daysAtActualPace = null;

  if (byDay.size > 0) {
    const totalRecentKp = recentMatches.reduce((s, m) => s + (Number(m.kp) || 0), 0);
    actualAvgDailyKp = Math.round((totalRecentKp / byDay.size) * 10) / 10;
    if (actualAvgDailyKp > 0 && kpNeeded > 0) {
      daysAtActualPace = Math.ceil(kpNeeded / actualAvgDailyKp);
    }
  }

  return {
    currentRank,
    targetRank,
    curKp,
    reached,
    kpNeeded,
    progressPct,
    daysAtDailyGoal,
    actualAvgDailyKp,
    daysAtActualPace,
    activeDaysLast30: byDay.size,
  };
}

export function computeTimeAndTagInsights(matches) {
  const slots = [
    { id: 'morning',   labelKey: 'slotMorning',   min: 6,  max: 11, matches: 0, wins: 0, losses: 0, netKp: 0 },
    { id: 'afternoon', labelKey: 'slotAfternoon', min: 12, max: 17, matches: 0, wins: 0, losses: 0, netKp: 0 },
    { id: 'evening',   labelKey: 'slotEvening',   min: 18, max: 23, matches: 0, wins: 0, losses: 0, netKp: 0 },
    { id: 'night',     labelKey: 'slotNight',     min: 0,  max: 5,  matches: 0, wins: 0, losses: 0, netKp: 0 },
  ];

  // Weekday: 0 = Monday .. 6 = Sunday
  const weekdays = Array.from({ length: 7 }, (_, i) => ({
    dayIndex: i,
    matches: 0,
    wins: 0,
    losses: 0,
    netKp: 0,
  }));

  const tagMap = new Map();
  for (const tagMeta of MATCH_TAGS) {
    tagMap.set(tagMeta.id, {
      id: tagMeta.id,
      group: tagMeta.group,
      color: tagMeta.color,
      matches: 0,
      wins: 0,
      losses: 0,
      netKp: 0,
    });
  }

  for (const m of matches || []) {
    const kp = Number(m.kp) || 0;
    const isWin = m.result === 'win';
    const isLoss = m.result === 'loss';

    // Time of day
    if (m.time && m.time.includes(':')) {
      const hour = Number(m.time.split(':')[0]);
      if (!Number.isNaN(hour)) {
        const slot = slots.find((s) => hour >= s.min && hour <= s.max);
        if (slot) {
          slot.matches += 1;
          if (isWin) slot.wins += 1;
          if (isLoss) slot.losses += 1;
          slot.netKp += kp;
        }
      }
    }

    // Weekday
    if (m.date && m.date.includes('-')) {
      const [y, mo, d] = m.date.split('-').map(Number);
      const dt = new Date(y, mo - 1, d);
      const monIdx = (dt.getDay() + 6) % 7;
      const wd = weekdays[monIdx];
      if (wd) {
        wd.matches += 1;
        if (isWin) wd.wins += 1;
        if (isLoss) wd.losses += 1;
        wd.netKp += kp;
      }
    }

    // Tags
    if (Array.isArray(m.tags)) {
      for (const tagId of m.tags) {
        const tm = tagMap.get(tagId);
        if (tm) {
          tm.matches += 1;
          if (isWin) tm.wins += 1;
          if (isLoss) tm.losses += 1;
          tm.netKp += kp;
        }
      }
    }
  }

  const withRates = (item) => ({
    ...item,
    winrate: item.wins + item.losses > 0 ? Math.round((item.wins / (item.wins + item.losses)) * 100) : 0,
    avgKp: item.matches > 0 ? Math.round((item.netKp / item.matches) * 10) / 10 : 0,
  });

  const timeSlots = slots.map(withRates);
  const weekdayStats = weekdays.map(withRates);
  const tagStats = Array.from(tagMap.values())
    .filter((x) => x.matches > 0)
    .map(withRates)
    .sort((a, b) => b.netKp - a.netKp || b.winrate - a.winrate);

  // Build smart coaching insights
  const insights = [];
  const activeSlots = timeSlots.filter((s) => s.matches > 0);
  if (activeSlots.length > 0) {
    const bestSlot = [...activeSlots].sort((a, b) => b.netKp - a.netKp || b.winrate - a.winrate)[0];
    if (bestSlot.netKp > 0) {
      insights.push({
        type: 'positive',
        text: t('insightBestTime', {
          slot: t(bestSlot.labelKey),
          wr: bestSlot.winrate,
          kp: bestSlot.netKp > 0 ? `+${bestSlot.netKp}` : bestSlot.netKp,
        }),
      });
    }

    const nightSlot = timeSlots.find((s) => s.id === 'night');
    if (nightSlot && nightSlot.matches > 0 && nightSlot.netKp < 0) {
      insights.push({
        type: 'warn',
        text: t('insightNightWarn', { kp: nightSlot.netKp, wr: nightSlot.winrate }),
      });
    } else {
      const worstSlot = [...activeSlots].sort((a, b) => a.netKp - b.netKp)[0];
      if (worstSlot && worstSlot.id !== bestSlot.id && worstSlot.netKp < 0) {
        insights.push({
          type: 'warn',
          text: t('insightWorstTime', {
            slot: t(worstSlot.labelKey),
            wr: worstSlot.winrate,
            kp: worstSlot.netKp,
          }),
        });
      }
    }
  }

  // Solo vs Duo/Stack comparison
  const soloTag = tagStats.find((x) => x.id === 'solo');
  const duoTag = tagStats.find((x) => x.id === 'duo');
  const stackTag = tagStats.find((x) => x.id === 'stack');
  const teamMatches = (duoTag?.matches || 0) + (stackTag?.matches || 0);
  const teamKp = (duoTag?.netKp || 0) + (stackTag?.netKp || 0);
  if (soloTag && teamMatches > 0) {
    const teamAvg = Math.round((teamKp / teamMatches) * 10) / 10;
    const fmt = (v) => (v > 0 ? `+${v}` : `${v}`);
    if (teamAvg >= soloTag.avgKp) {
      insights.push({
        type: 'positive',
        text: t('insightDuoBetter', { teamAvg: fmt(teamAvg), soloAvg: fmt(soloTag.avgKp) }),
      });
    } else {
      insights.push({
        type: 'info',
        text: t('insightSoloBetter', { soloAvg: fmt(soloTag.avgKp), teamAvg: fmt(teamAvg) }),
      });
    }
  }

  // Mood tags insight
  const moodTags = tagStats.filter((x) => x.group === 'mood');
  if (moodTags.length > 0) {
    const worstMood = [...moodTags].sort((a, b) => a.netKp - b.netKp)[0];
    const bestMood = [...moodTags].sort((a, b) => b.netKp - a.netKp)[0];
    if (worstMood && worstMood.netKp < 0) {
      insights.push({
        type: 'warn',
        text: t('insightMoodWarn', { tag: t(`tag_${worstMood.id}`), kp: worstMood.netKp }),
      });
    } else if (bestMood && bestMood.netKp > 0) {
      insights.push({
        type: 'positive',
        text: t('insightMoodBest', {
          tag: t(`tag_${bestMood.id}`),
          wr: bestMood.winrate,
          kp: `+${bestMood.netKp}`,
        }),
      });
    }
  }

  if (insights.length === 0) {
    insights.push({ type: 'info', text: t('insightFallback') });
  }

  return {
    timeSlots,
    weekdayStats,
    tagStats,
    insights: insights.slice(0, 4),
  };
}

export function normalizeSeasonCode(val) {
  const s = String(val || '').trim().toUpperCase();
  if (!s) return '';
  const em = s.match(/^E(\d+)A(\d+)$/);
  if (em && Number(em[1]) >= 10) {
    return `V${15 + Number(em[1])}A${Number(em[2])}`;
  }
  return s;
}

export function getMatchSeason(match) {
  if (match?.season) return normalizeSeasonCode(match.season);
  if (match?.date && /^\d{4}-\d{2}-\d{2}$/.test(match.date)) {
    const [y, m] = match.date.split('-').map(Number);
    const yr2 = String(y).slice(-2);
    const act = Math.max(1, Math.min(6, Math.ceil(m / 2)));
    return `V${yr2}A${act}`;
  }
  return '';
}

export function seasonSortKey(seasonStr) {
  const s = normalizeSeasonCode(seasonStr);
  const vm = s.match(/^V(\d+)A(\d+)$/);
  if (vm) return (2000 + Number(vm[1])) * 100 + Number(vm[2]);
  const em = s.match(/^E(\d+)A(\d+)$/);
  if (em) return (1000 + Number(em[1])) * 100 + Number(em[2]);
  return 0;
}

export function getAvailableSeasons(matches, { maxSeasons = 2 } = {}) {
  const set = new Set();
  for (const m of matches || []) {
    const s = getMatchSeason(m);
    if (s) set.add(s);
  }
  const sorted = Array.from(set).sort(
    (a, b) => seasonSortKey(b) - seasonSortKey(a) || b.localeCompare(a)
  );
  return maxSeasons > 0 ? sorted.slice(0, maxSeasons) : sorted;
}

export function filterMatchesToRecentSeasons(matches, maxSeasons = 2) {
  const recentSeasons = getAvailableSeasons(matches, { maxSeasons });
  if (recentSeasons.length === 0) {
    return { recentSeasons, filteredMatches: matches || [] };
  }
  const allowed = new Set(recentSeasons);
  return {
    recentSeasons,
    filteredMatches: (matches || []).filter((m) => allowed.has(getMatchSeason(m))),
  };
}

export function sanitizePublicSlug(raw, fallbackSuffix = 'kp') {
  const trMap = {
    ğ: 'g',
    Ğ: 'g',
    ü: 'u',
    Ü: 'u',
    ş: 's',
    Ş: 's',
    ı: 'i',
    İ: 'i',
    ö: 'o',
    Ö: 'o',
    ç: 'c',
    Ç: 'c',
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

export function getDefaultPublicSlug(profile, user) {
  const s = profile?.settings || {};
  const idSuffix =
    String(user?.id || '0000')
      .replace(/[^a-z0-9]/gi, '')
      .slice(0, 4)
      .toLowerCase() || '001';
  if (s.riotName && s.riotTag) {
    return sanitizePublicSlug(`${s.riotName}-${s.riotTag}`, idSuffix);
  }
  const base =
    s.riotName ||
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    (user?.email ? user.email.split('@')[0] : '') ||
    (profile?.label && profile.label !== 'Ana Hesap' && profile.label !== 'Main Account'
      ? profile.label
      : '') ||
    'agent';
  return sanitizePublicSlug(base, idSuffix);
}

export function computeChallengeBadges(matches, settings, { includeDemo = false } = {}) {
  const startDate = settings?.challengeStartDate || getTodayKey();
  const list = (includeDemo
    ? matches || []
    : (matches || []).filter((m) => m && m.source !== 'demo')
  ).filter((m) => m?.date && m.date >= startDate);

  const dailyGoal = clampDailyGoal(settings?.dailyGoal);
  const stopLossLimit = clampStopLossLimit(settings?.stopLossLimit);
  const streaks = computeStreaks(list, dailyGoal, stopLossLimit, settings?.ruleHistory);

  // Track peak cumulative net KP climb since challenge start date
  const ordered = [...list].sort(
    (a, b) =>
      String(a.date || '').localeCompare(String(b.date || '')) ||
      String(a.time || '').localeCompare(String(b.time || ''))
  );
  let runningNet = 0;
  let peakNetKp = 0;
  for (const m of ordered) {
    runningNet += Number(m.kp) || 0;
    if (runningNet > peakNetKp) peakNetKp = runningNet;
  }
  const badgeDefs = [
    {
      id: 'streak_3',
      unlocked: streaks.totalDisciplinedDays >= 3,
      progress: Math.min(3, streaks.totalDisciplinedDays),
      target: 3,
    },
    {
      id: 'iron_mental',
      unlocked: streaks.bestStreak >= 7,
      progress: Math.min(7, streaks.bestStreak),
      target: 7,
    },
    {
      id: 'streak_7',
      unlocked: streaks.totalGoalDays >= 13,
      progress: Math.min(13, streaks.totalGoalDays),
      target: 13,
    },
    {
      id: 'streak_14',
      unlocked: streaks.totalPositiveDays >= 29,
      progress: Math.min(29, streaks.totalPositiveDays),
      target: 29,
    },
    {
      id: 'disc_67',
      unlocked: streaks.totalDisciplinedDays >= 67,
      progress: Math.min(67, streaks.totalDisciplinedDays),
      target: 67,
    },
    {
      id: 'disc_127',
      unlocked: streaks.totalDisciplinedDays >= 127,
      progress: Math.min(127, streaks.totalDisciplinedDays),
      target: 127,
    },
    {
      id: 'disc_199',
      unlocked: streaks.totalDisciplinedDays >= 199,
      progress: Math.min(199, streaks.totalDisciplinedDays),
      target: 199,
    },
    {
      id: 'disc_277',
      unlocked: streaks.totalDisciplinedDays >= 277,
      progress: Math.min(277, streaks.totalDisciplinedDays),
      target: 277,
    },
    {
      id: 'goal_30',
      unlocked: streaks.totalDisciplinedDays >= 359,
      progress: Math.min(359, streaks.totalDisciplinedDays),
      target: 359,
    },
  ];

  const roadmapNodes = [3, 29, 67, 127, 199, 277, 359];
  const nextMilestone = roadmapNodes.find((n) => streaks.totalDisciplinedDays < n) || null;
  const unlockedCount = badgeDefs.filter((b) => b.unlocked).length;

  return {
    challengeStartDate: startDate,
    totalDisciplinedDays: streaks.totalDisciplinedDays,
    totalGoalDays: streaks.totalGoalDays,
    totalPositiveDays: streaks.totalPositiveDays,
    challenge30Pct: Math.min(100, Math.round((streaks.totalDisciplinedDays / 359) * 100)),
    currentStreak: streaks.currentStreak,
    bestStreak: streaks.bestStreak,
    nextMilestone,
    unlockedCount,
    badges: badgeDefs,
  };
}

export function buildPublicSnapshotPayload(profile, user, { slug = '', isPublic = false } = {}) {
  const s = profile?.settings || {};
  const realMatches = (profile?.matches || []).filter((m) => m && m.source !== 'demo');
  const dailyGoal = clampDailyGoal(s.dailyGoal);
  const stopLossLimit = clampStopLossLimit(s.stopLossLimit);
  const byDate = groupMatchesByDate(realMatches);

  const now = new Date();
  const todayKey = formatDateKey(now);
  const todayRule = getRuleForDate(s, todayKey);
  const todaySum = summarizeDay(byDate.get(todayKey) || [], todayRule.dailyGoal, todayRule.stopLossLimit);

  // Current Mon-Sun week summary
  const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayOffset = (mon.getDay() + 6) % 7;
  mon.setDate(mon.getDate() - dayOffset);

  let weekKp = 0;
  let weekWins = 0;
  let weekLosses = 0;
  let weekGoalDays = 0;
  for (let i = 0; i < 7; i++) {
    const cur = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i);
    const dk = formatDateKey(cur);
    const list = byDate.get(dk) || [];
    if (list.length > 0) {
      const dayRule = getRuleForDate(s, dk);
      const ds = summarizeDay(list, dayRule.dailyGoal, dayRule.stopLossLimit);
      weekKp += ds.netKp;
      weekWins += ds.wins;
      weekLosses += ds.losses;
      if (ds.goalReached) weekGoalDays += 1;
    }
  }

  const monthSum = computeMonthSummary(realMatches, now.getFullYear(), now.getMonth(), {
    dailyGoal,
    stopLossLimit,
    ruleHistory: s.ruleHistory,
  });
  const challenge = computeChallengeBadges(realMatches, {
    dailyGoal,
    stopLossLimit,
    ruleHistory: s.ruleHistory,
    challengeStartDate: s.challengeStartDate,
  });
  const { recentSeasons, filteredMatches: recentSeasonMatches } = filterMatchesToRecentSeasons(realMatches, 2);
  const newestSeason = recentSeasons[0] || '';
  const statsPool = newestSeason
    ? recentSeasonMatches.filter((m) => getMatchSeason(m) === newestSeason)
    : recentSeasonMatches;
  const mapAgent = computeMapAndAgentStats(statsPool);

  const recentDays = [];
  for (let i = 29; i >= 0; i--) {
    const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const dk = formatDateKey(dt);
    const list = byDate.get(dk) || [];
    const dayRule = getRuleForDate(s, dk);
    const ds = summarizeDay(list, dayRule.dailyGoal, dayRule.stopLossLimit);
    recentDays.push({
      d: dk,
      kp: ds.netKp,
      status: ds.status,
      w: ds.wins,
      l: ds.losses,
    });
  }

  const displayNameRaw =
    (s.riotName && s.riotTag && `${s.riotName}#${s.riotTag}`) ||
    (profile?.label && profile.label !== 'Ana Hesap' && profile.label !== 'Main Account'
      ? profile.label
      : '') ||
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    (user?.email ? user.email.split('@')[0] : '') ||
    profile?.label ||
    'RR Agent';

  const finalSlug = slug
    ? sanitizePublicSlug(slug, String(user?.id || '001').slice(0, 4))
    : getDefaultPublicSlug(profile, user);

  return {
    user_id: user.id,
    slug: finalSlug,
    display_name: String(displayNameRaw).trim().slice(0, 48) || 'RR Agent',
    is_public: Boolean(isPublic),
    current_rank_id: Number(s.currentRankId) || 19,
    current_kp: Math.max(0, Number(s.currentKp) || 0),
    target_rank_id: Number(s.targetRankId) || 21,
    daily_goal: dailyGoal,
    today_kp: todaySum.netKp,
    today_goal_hit: todaySum.goalReached,
    week_kp: weekKp,
    week_wins: weekWins,
    week_losses: weekLosses,
    week_goal_days: weekGoalDays,
    month_kp: monthSum.netKp,
    month_goal_days: monthSum.goalDays,
    month_played_days: monthSum.playedDays,
    current_streak: challenge.currentStreak,
    best_streak: challenge.bestStreak,
    total_goal_days: challenge.totalDisciplinedDays,
    best_agent: mapAgent.bestAgent?.name || '',
    best_map: mapAgent.bestMap?.name || '',
    recent_days: recentDays,
    badges: challenge.badges.filter((b) => b.unlocked).map((b) => b.id),
  };
}
