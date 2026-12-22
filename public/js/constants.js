// Valorant constants, TR/EN localizations, ranks, maps, agents, and match tags.

export const RANKS = [
  { id: 3,  name: 'Demir 1',      nameEn: 'Iron 1',      tier: 'iron',      color: '#7D828A' },
  { id: 4,  name: 'Demir 2',      nameEn: 'Iron 2',      tier: 'iron',      color: '#7D828A' },
  { id: 5,  name: 'Demir 3',      nameEn: 'Iron 3',      tier: 'iron',      color: '#7D828A' },
  { id: 6,  name: 'Bronz 1',      nameEn: 'Bronze 1',    tier: 'bronze',    color: '#B5835A' },
  { id: 7,  name: 'Bronz 2',      nameEn: 'Bronze 2',    tier: 'bronze',    color: '#B5835A' },
  { id: 8,  name: 'Bronz 3',      nameEn: 'Bronze 3',    tier: 'bronze',    color: '#B5835A' },
  { id: 9,  name: 'Gümüş 1',      nameEn: 'Silver 1',    tier: 'silver',    color: '#C5CED8' },
  { id: 10, name: 'Gümüş 2',      nameEn: 'Silver 2',    tier: 'silver',    color: '#C5CED8' },
  { id: 11, name: 'Gümüş 3',      nameEn: 'Silver 3',    tier: 'silver',    color: '#C5CED8' },
  { id: 12, name: 'Altın 1',      nameEn: 'Gold 1',      tier: 'gold',      color: '#EAB308' },
  { id: 13, name: 'Altın 2',      nameEn: 'Gold 2',      tier: 'gold',      color: '#EAB308' },
  { id: 14, name: 'Altın 3',      nameEn: 'Gold 3',      tier: 'gold',      color: '#EAB308' },
  { id: 15, name: 'Platin 1',     nameEn: 'Platinum 1',  tier: 'platinum',  color: '#38BDF8' },
  { id: 16, name: 'Platin 2',     nameEn: 'Platinum 2',  tier: 'platinum',  color: '#38BDF8' },
  { id: 17, name: 'Platin 3',     nameEn: 'Platinum 3',  tier: 'platinum',  color: '#38BDF8' },
  { id: 18, name: 'Elmas 1',      nameEn: 'Diamond 1',   tier: 'diamond',   color: '#C084FC' },
  { id: 19, name: 'Elmas 2',      nameEn: 'Diamond 2',   tier: 'diamond',   color: '#C084FC' },
  { id: 20, name: 'Elmas 3',      nameEn: 'Diamond 3',   tier: 'diamond',   color: '#C084FC' },
  { id: 21, name: 'Yücelik 1',    nameEn: 'Ascendant 1', tier: 'ascendant', color: '#10B981' },
  { id: 22, name: 'Yücelik 2',    nameEn: 'Ascendant 2', tier: 'ascendant', color: '#10B981' },
  { id: 23, name: 'Yücelik 3',    nameEn: 'Ascendant 3', tier: 'ascendant', color: '#10B981' },
  { id: 24, name: 'Ölümsüzlük 1', nameEn: 'Immortal 1',  tier: 'immortal',  color: '#F43F5E' },
  { id: 25, name: 'Ölümsüzlük 2', nameEn: 'Immortal 2',  tier: 'immortal',  color: '#F43F5E' },
  { id: 26, name: 'Ölümsüzlük 3', nameEn: 'Immortal 3',  tier: 'immortal',  color: '#F43F5E' },
  { id: 27, name: 'Radyant',      nameEn: 'Radiant',     tier: 'radiant',   color: '#FDE047' },
];

export const MAPS = [
  'Ascent',
  'Bind',
  'Haven',
  'Split',
  'Lotus',
  'Sunset',
  'Icebox',
  'Pearl',
  'Fracture',
  'Breeze',
  'Abyss',
  'Corrode',
];

export const ROLES = {
  duelist:    { key: 'duelist',    label: 'Düellocu',       labelEn: 'Duelist',    color: '#FF4655' },
  initiator:  { key: 'initiator',  label: 'Öncü',           labelEn: 'Initiator',  color: '#38BDF8' },
  controller: { key: 'controller', label: 'Kontrol Uzmanı', labelEn: 'Controller', color: '#A855F7' },
  sentinel:   { key: 'sentinel',   label: 'Gözcü',          labelEn: 'Sentinel',   color: '#10B981' },
};

export const AGENTS = [
  { name: 'Jett',     role: 'duelist' },
  { name: 'Reyna',    role: 'duelist' },
  { name: 'Raze',     role: 'duelist' },
  { name: 'Phoenix',  role: 'duelist' },
  { name: 'Yoru',     role: 'duelist' },
  { name: 'Neon',     role: 'duelist' },
  { name: 'Iso',      role: 'duelist' },
  { name: 'Waylay',   role: 'duelist' },
  { name: 'Hush',     role: 'duelist' },

  { name: 'Sova',     role: 'initiator' },
  { name: 'Breach',   role: 'initiator' },
  { name: 'Skye',     role: 'initiator' },
  { name: 'KAY/O',    role: 'initiator' },
  { name: 'Fade',     role: 'initiator' },
  { name: 'Gekko',    role: 'initiator' },
  { name: 'Tejo',     role: 'initiator' },

  { name: 'Omen',     role: 'controller' },
  { name: 'Brimstone',role: 'controller' },
  { name: 'Viper',    role: 'controller' },
  { name: 'Astra',    role: 'controller' },
  { name: 'Harbor',   role: 'controller' },
  { name: 'Clove',    role: 'controller' },
  { name: 'Miks',     role: 'controller' },

  { name: 'Sage',     role: 'sentinel' },
  { name: 'Cypher',   role: 'sentinel' },
  { name: 'Killjoy',  role: 'sentinel' },
  { name: 'Chamber',  role: 'sentinel' },
  { name: 'Deadlock', role: 'sentinel' },
  { name: 'Vyse',     role: 'sentinel' },
  { name: 'Veto',     role: 'sentinel' },
];

export const MATCH_TAGS = [
  { id: 'solo',    group: 'queue', color: '#38BDF8' },
  { id: 'duo',     group: 'queue', color: '#00E5A0' },
  { id: 'stack',   group: 'queue', color: '#A855F7' },
  { id: 'hot_aim', group: 'mood',  color: '#FFB800' },
  { id: 'focused', group: 'mood',  color: '#10B981' },
  { id: 'tired',   group: 'mood',  color: '#98A8BD' },
  { id: 'tilted',  group: 'mood',  color: '#FF4655' },
];

export const REGIONS = [
  { id: 'eu',    label: 'Avrupa / Türkiye (EU)', labelEn: 'Europe / Turkey (EU)' },
  { id: 'na',    label: 'Kuzey Amerika (NA)',    labelEn: 'North America (NA)' },
  { id: 'ap',    label: 'Asya-Pasifik (AP)',     labelEn: 'Asia-Pacific (AP)' },
  { id: 'kr',    label: 'Kore (KR)',             labelEn: 'Korea (KR)' },
  { id: 'latam', label: 'Latin Amerika (LATAM)', labelEn: 'Latin America (LATAM)' },
  { id: 'br',    label: 'Brezilya (BR)',         labelEn: 'Brazil (BR)' },
];

export const MONTHS_TR = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];

export const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const DAYS_SHORT_TR = ['PZT', 'SAL', 'ÇAR', 'PER', 'CUM', 'CMT', 'PAZ'];
export const DAYS_SHORT_EN = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

export const DAYS_FULL_TR = [
  'Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi',
];

export const DAYS_FULL_EN = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
];

export const PROTOCOL_LIMITS = {
  DAILY_GOAL_MIN: 10,
  DAILY_GOAL_MAX: 200,
  STOP_LOSS_MIN: 10,
  STOP_LOSS_MAX: 100,
};

export const DEFAULT_SETTINGS = {
  dailyGoal: 25,
  stopLossLimit: 30,
  currentRankId: 19, // Elmas 2 / Diamond 2
  currentKp: 64,
  targetRankId: 21, // Yücelik 1 / Ascendant 1
  riotName: '',
  riotTag: '',
  region: 'eu',
  platform: 'pc',
  apiKey: '',
  puuid: null,
  autoUpdateRank: true,
  autoSyncMinutes: 2,
  notificationsEnabled: false,
  discordWebhookUrl: '',
  discordAutoSendOnGoal: false,
  discordAutoSendOnMatch: false,
  lastSyncAt: null,
  lastNotifiedGoalDate: null,
  lastNotifiedStopLossDate: null,
  lastDiscordGoalDate: null,
  lastDiscordStopLossDate: null,
  lastDiscordMatchId: null,
  challengeStartDate: null,
  ruleHistory: [],
};

export function clampDailyGoal(value, fallback = DEFAULT_SETTINGS.dailyGoal) {
  const num = Number(value);
  const base = Number.isFinite(num) && num > 0 ? Math.round(num) : fallback;
  return Math.max(
    PROTOCOL_LIMITS.DAILY_GOAL_MIN,
    Math.min(PROTOCOL_LIMITS.DAILY_GOAL_MAX, base)
  );
}

export function clampStopLossLimit(value, fallback = DEFAULT_SETTINGS.stopLossLimit) {
  const num = Number(value);
  const base = Number.isFinite(num) && num !== 0 ? Math.round(Math.abs(num)) : fallback;
  return Math.max(
    PROTOCOL_LIMITS.STOP_LOSS_MIN,
    Math.min(PROTOCOL_LIMITS.STOP_LOSS_MAX, base)
  );
}

export function getNextDateKey(dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return String(dateKey || '');
  const [y, m, d] = String(dateKey).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

export function normalizeRuleHistory(
  rawHistory,
  fallbackDailyGoal = DEFAULT_SETTINGS.dailyGoal,
  fallbackStopLossLimit = DEFAULT_SETTINGS.stopLossLimit
) {
  if (!Array.isArray(rawHistory) || rawHistory.length === 0) return [];
  const defGoal = clampDailyGoal(fallbackDailyGoal);
  const defStop = clampStopLossLimit(fallbackStopLossLimit);
  const byFrom = new Map();
  for (const item of rawHistory) {
    const from = String(item?.from || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) continue;
    byFrom.set(from, {
      from,
      dailyGoal: clampDailyGoal(item?.dailyGoal, defGoal),
      stopLossLimit: clampStopLossLimit(item?.stopLossLimit, defStop),
    });
  }
  const sorted = Array.from(byFrom.values()).sort((a, b) => a.from.localeCompare(b.from));
  return sorted.slice(-120);
}

export function getRuleForDate(
  settingsOrObj,
  dateKey,
  fallbackDailyGoal = DEFAULT_SETTINGS.dailyGoal,
  fallbackStopLossLimit = DEFAULT_SETTINGS.stopLossLimit
) {
  const defaultGoal = clampDailyGoal(settingsOrObj?.dailyGoal, fallbackDailyGoal);
  const defaultStop = clampStopLossLimit(settingsOrObj?.stopLossLimit, fallbackStopLossLimit);
  const history = normalizeRuleHistory(settingsOrObj?.ruleHistory, defaultGoal, defaultStop);
  if (history.length === 0 || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) {
    return { dailyGoal: defaultGoal, stopLossLimit: defaultStop };
  }
  if (dateKey < history[0].from) {
    return {
      dailyGoal: history[0].dailyGoal,
      stopLossLimit: history[0].stopLossLimit,
    };
  }
  let matched = history[0];
  for (const entry of history) {
    if (entry.from <= dateKey) matched = entry;
    else break;
  }
  return {
    dailyGoal: matched.dailyGoal,
    stopLossLimit: matched.stopLossLimit,
  };
}

export function recordRuleChange(
  settings,
  { nextDailyGoal, nextStopLossLimit, todayKey, todayMatches = [] }
) {
  const newGoal = clampDailyGoal(nextDailyGoal);
  const newStop = clampStopLossLimit(nextStopLossLimit);
  const activeToday = getRuleForDate(settings, todayKey);
  const prevGoal = activeToday.dailyGoal;
  const prevStop = activeToday.stopLossLimit;
  const currentDefaultGoal = clampDailyGoal(settings?.dailyGoal);
  const currentDefaultStop = clampStopLossLimit(settings?.stopLossLimit);
  let history = normalizeRuleHistory(
    settings?.ruleHistory,
    currentDefaultGoal,
    currentDefaultStop
  );

  if (
    currentDefaultGoal === newGoal &&
    currentDefaultStop === newStop &&
    history.length > 0
  ) {
    return { ruleHistory: history, deferredToTomorrow: false, effectiveFrom: todayKey };
  }

  if (history.length === 0) {
    history = [{ from: '1970-01-01', dailyGoal: prevGoal, stopLossLimit: prevStop }];
  }

  const todayCount = Array.isArray(todayMatches) ? todayMatches.length : 0;
  const todayNetKp =
    todayCount > 0 ? todayMatches.reduce((s, m) => s + (Number(m?.kp) || 0), 0) : 0;

  const wouldBreakToday = todayCount > 0 && todayNetKp <= -newStop;
  const wouldUnbreakToday =
    todayCount > 0 && todayNetKp <= -prevStop && newStop > prevStop;

  const deferredToTomorrow = wouldBreakToday || wouldUnbreakToday;
  const effectiveFrom = deferredToTomorrow ? getNextDateKey(todayKey) : todayKey;

  const filtered = history.filter(
    (entry) => entry.from < effectiveFrom
  );
  filtered.push({
    from: effectiveFrom,
    dailyGoal: newGoal,
    stopLossLimit: newStop,
  });

  const normalized = normalizeRuleHistory(filtered, newGoal, newStop);
  return {
    ruleHistory: normalized,
    deferredToTomorrow,
    effectiveFrom,
  };
}

export function getRankById(id) {
  return RANKS.find((r) => r.id === Number(id)) || RANKS[16];
}

export function getAgentRole(agentName) {
  if (!agentName) return null;
  const target = String(agentName).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!target) return null;
  const found = AGENTS.find((a) => a.name.toLowerCase().replace(/[^a-z0-9]/g, '') === target);
  return found ? ROLES[found.role] : null;
}

export function getTagMeta(tagId) {
  return MATCH_TAGS.find((t) => t.id === tagId) || null;
}
