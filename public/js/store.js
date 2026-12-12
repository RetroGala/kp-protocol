// LocalStorage v2 multi-profile store + KPI, Streak, Tilt Guard, Target Rank Planner,
// Map/Agent analytics, and Time-of-Day / Weekday / Tag Insights engine.

import { DEFAULT_SETTINGS, MATCH_TAGS, RANKS, getAgentRole } from './constants.js';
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
  return {
    id,
    label,
    settings: profileSettings,
    matches: Array.isArray(matches) ? matches : [],
    isDemoMode: Boolean(isDemoMode),
  };
}

export function loadRootState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);

      // v2 multi-profile schema
      if (parsed && parsed.version === 2 && Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
        const hadRsoState = stripRsoState(parsed);
        const profiles = parsed.profiles.map((p, idx) =>
          makeProfile(p.id || `prof_${idx + 1}`, p.label || `Hesap ${idx + 1}`, {
            settings: {
              ...p.settings,
              apiKey: p.settings?.apiKey || parsed.sharedApiKey || '',
            },
            matches: p.matches,
            isDemoMode: p.isDemoMode,
          })
        );
        const activeId = profiles.some((p) => p.id === parsed.activeProfileId)
          ? parsed.activeProfileId
          : profiles[0].id;

        const state = {
          version: 2,
          lang: parsed.lang === 'en' ? 'en' : 'tr',
          sharedApiKey: parsed.sharedApiKey || profiles[0].settings.apiKey || '',
          activeProfileId: activeId,
          profiles,
        };
        if (hadRsoState) saveRootState(state, { skipCloudSync: true });
        return state;
      }

      // Seamless v1 -> v2 migration
      if (parsed && (Array.isArray(parsed.matches) || parsed.settings)) {
        const s = { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) };
        const label =
          s.riotName && s.riotTag ? `${s.riotName}#${s.riotTag}` : 'Ana Hesap';
        const migrated = {
          version: 2,
          lang: 'tr',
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

  // First launch: load rich demo data
  const initial = {
    version: 2,
    lang: 'tr',
    sharedApiKey: '',
    activeProfileId: 'prof_main',
    profiles: [
      makeProfile('prof_main', 'Ana Hesap', {
        settings: { ...DEFAULT_SETTINGS },
        matches: createDemoMatches(),
        isDemoMode: true,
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

function postStateToLocalDb(root) {
  if (typeof window === 'undefined' || !window.location.protocol.startsWith('http')) return;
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

  if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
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
  if (typeof window === 'undefined' || !window.location.protocol.startsWith('http')) {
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

export function computeStreaks(matches, dailyGoal) {
  const byDate = groupMatchesByDate(matches);
  const goalDates = new Set();

  for (const [dateKey, list] of byDate.entries()) {
    const netKp = list.reduce((s, m) => s + (Number(m.kp) || 0), 0);
    if (netKp >= dailyGoal) {
      goalDates.add(dateKey);
    }
  }

  const today = new Date();
  const todayKey = formatDateKey(today);
  const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!goalDates.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
  }

  let currentStreak = 0;
  while (goalDates.has(formatDateKey(cursor))) {
    currentStreak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  const sortedDates = Array.from(goalDates).sort();
  let bestStreak = 0;
  let running = 0;
  let prevTime = null;
  const ONE_DAY_MS = 86400000;

  for (const dStr of sortedDates) {
    const [y, m, d] = dStr.split('-').map(Number);
    const tMs = Date.UTC(y, m - 1, d);
    if (prevTime !== null && tMs - prevTime === ONE_DAY_MS) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > bestStreak) bestStreak = running;
    prevTime = tMs;
  }

  return { currentStreak, bestStreak, totalGoalDays: goalDates.size };
}

export function computeTiltStatus(matches, settings) {
  const todayKey = getTodayKey();
  const todayMatches = matches
    .filter((m) => m.date === todayKey)
    .sort((a, b) => (a.time || '').localeCompare(b.time || ''));

  const summary = summarizeDay(todayMatches, settings.dailyGoal, settings.stopLossLimit);

  let consecutiveLosses = 0;
  for (let i = todayMatches.length - 1; i >= 0; i--) {
    if (todayMatches[i].result === 'loss') consecutiveLosses += 1;
    else break;
  }

  const stopLossThreshold = -Math.abs(Number(settings.stopLossLimit) || 30);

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
      title: t('goalHitTitle', { goal: settings.dailyGoal }),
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

  for (const [, list] of byDate.entries()) {
    const s = summarizeDay(list, settings.dailyGoal, settings.stopLossLimit);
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

export function computeMapAndAgentStats(matches) {
  const mapAcc = new Map();
  const agentAcc = new Map();
  const roleAcc = new Map();

  for (const m of matches) {
    const kp = Number(m.kp) || 0;
    const isWin = m.result === 'win';
    const isLoss = m.result === 'loss';

    const mapName = m.map || 'Bilinmiyor';
    if (!mapAcc.has(mapName)) {
      mapAcc.set(mapName, { name: mapName, matches: 0, wins: 0, losses: 0, netKp: 0 });
    }
    const ms = mapAcc.get(mapName);
    ms.matches += 1;
    if (isWin) ms.wins += 1;
    if (isLoss) ms.losses += 1;
    ms.netKp += kp;

    const agentName = m.agent || 'Bilinmiyor';
    const roleInfo = getAgentRole(agentName);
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
      });
    }
    const as = agentAcc.get(agentName);
    as.matches += 1;
    if (isWin) as.wins += 1;
    if (isLoss) as.losses += 1;
    as.netKp += kp;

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
      .map((item) => ({
        ...item,
        winrate: item.wins + item.losses > 0 ? Math.round((item.wins / (item.wins + item.losses)) * 100) : 0,
        avgKp: item.matches > 0 ? Math.round((item.netKp / item.matches) * 10) / 10 : 0,
      }))
      .sort((a, b) => b.netKp - a.netKp || b.winrate - a.winrate);

  const maps = finalize(Array.from(mapAcc.values()));
  const agents = finalize(Array.from(agentAcc.values()));
  const roles = finalize(Array.from(roleAcc.values()));

  const knownMaps = maps.filter((m) => m.name !== 'Bilinmiyor');
  const knownAgents = agents.filter((a) => a.name !== 'Bilinmiyor');
  const unknownCount = matches.filter(
    (m) => !m.agent || m.agent === 'Bilinmiyor' || !m.map || m.map === 'Bilinmiyor'
  ).length;

  return {
    maps,
    agents,
    roles,
    bestMap: knownMaps.length ? knownMaps[0] : null,
    worstMap: knownMaps.length > 1 ? knownMaps[knownMaps.length - 1] : null,
    bestAgent: knownAgents.length ? knownAgents[0] : null,
    unknownCount,
  };
}

export function computeTargetRankPlan(settings, matches) {
  const curId = Number(settings.currentRankId) || 19;
  const targetId = Math.max(curId, Number(settings.targetRankId) || 21);
  const curKp = Math.max(0, Number(settings.currentKp) || 0);
  const dailyGoal = Math.max(1, Number(settings.dailyGoal) || 25);

  const currentRank = RANKS.find((r) => r.id === curId) || RANKS[16];
  const targetRank = RANKS.find((r) => r.id === targetId) || RANKS[18];

  const reached = curId > targetId || (curId === targetId && curKp >= 0 && Number(settings.targetRankId) <= curId);
  const rankSteps = Math.max(0, targetId - curId);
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

export function getMatchSeason(match) {
  if (match?.season) return String(match.season).trim().toUpperCase();
  if (match?.date && /^\d{4}-\d{2}-\d{2}$/.test(match.date)) {
    const [y, m] = match.date.split('-').map(Number);
    const yr2 = String(y).slice(-2);
    const act = Math.max(1, Math.min(6, Math.ceil(m / 2)));
    return `V${yr2}A${act}`;
  }
  return '';
}

export function getAvailableSeasons(matches) {
  const set = new Set();
  for (const m of matches || []) {
    const s = getMatchSeason(m);
    if (s) set.add(s);
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}
