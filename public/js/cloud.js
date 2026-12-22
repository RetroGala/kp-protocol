// Supabase Cloud Auth + PostgreSQL Sync helper module.
// Uses pinned @supabase/supabase-js ESM build and gracefully degrades when offline/unconfigured.

import {
  DEFAULT_SETTINGS,
  clampDailyGoal,
  clampStopLossLimit,
  normalizeRuleHistory,
} from './constants.js';
import { getLang } from './i18n.js';

const trEn = (tr, en) => (getLang() === 'tr' ? tr : en);
const notConfiguredErr = () =>
  new Error(trEn('Supabase istemcisi yapılandırılmamış.', 'Supabase client is not configured.'));

function getLocalTodayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const SUPABASE_ESM_URLS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm',
  'https://esm.sh/@supabase/supabase-js@2.49.4?target=es2022',
];

// Public client-side Supabase fallback config (safe for browser/GitHub Pages; protected by Postgres RLS)
const FALLBACK_PUBLIC_CONFIG = {
  supabaseUrl: 'https://ozllarcaqxiuipoemdkt.supabase.co',
  supabasePublishableKey: 'sb_publishable_1gHl-KYUTprNmi0LQJEmWQ__YV0x2wf',
  hasBackendApi: false,
};

let supabase = null;
let cloudConfig = {
  configured: false,
  hasBackendApi: false,
  hasServerHenrikKey: false,
  supabaseUrl: '',
};
let currentSession = null;
let lastSyncedSnapshot = null;
const ENC_SECRET_PREFIX = 'enc:v1:';
const secretCipherCache = new Map();

function isEncryptedSecretStr(val) {
  return typeof val === 'string' && val.startsWith(ENC_SECRET_PREFIX);
}

async function callCryptoSecrets(action, items) {
  if (!Array.isArray(items) || items.length === 0) return [];
  let token = getAccessToken();
  if (!token && supabase) {
    const { data } = await supabase.auth.getSession();
    currentSession = data?.session || null;
    token = currentSession?.access_token || '';
  }
  if (!token) {
    throw new Error(trEn('Oturum bulunamadı.', 'No active session token.'));
  }

  const resp = await fetch('/api/crypto-secrets', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action, items }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !Array.isArray(data?.values)) {
    throw new Error(data?.error || `Crypto API error (${resp.status})`);
  }
  return data.values;
}

let syncStatus = {
  state: 'idle', // 'idle' | 'syncing' | 'synced' | 'error'
  lastSyncAt: null,
  error: null,
};

const syncListeners = new Set();

function emitSyncStatus() {
  for (const cb of syncListeners) {
    try {
      cb({ ...syncStatus });
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function getCloudConfig() {
  return { ...cloudConfig };
}

export function getCloudUser() {
  return currentSession?.user || null;
}

export function getAccessToken() {
  return currentSession?.access_token || '';
}

export function getCloudSyncStatus() {
  return { ...syncStatus };
}

export function subscribeSyncStatus(cb) {
  syncListeners.add(cb);
  return () => syncListeners.delete(cb);
}

async function fetchPublicConfig() {
  if (typeof window === 'undefined' || !window.location.protocol.startsWith('http')) {
    return null;
  }
  try {
    const res = await fetch('/api/config', { cache: 'no-store' });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function initCloud() {
  const backendCfg = await fetchPublicConfig();
  const hasBackendApi = Boolean(backendCfg && typeof backendCfg === 'object');
  const cfg = hasBackendApi ? backendCfg : FALLBACK_PUBLIC_CONFIG;

  cloudConfig = {
    configured: Boolean(cfg.supabaseUrl && cfg.supabasePublishableKey),
    hasBackendApi,
    hasServerHenrikKey: Boolean(cfg.hasServerHenrikKey),
    supabaseUrl: String(cfg.supabaseUrl || ''),
  };

  if (!cloudConfig.configured) {
    return {
      ...cloudConfig,
      user: null,
      session: null,
    };
  }

  try {
    let mod = null;
    for (const url of SUPABASE_ESM_URLS) {
      try {
        const candidate = await import(url);
        if (typeof candidate?.createClient === 'function') {
          mod = candidate;
          break;
        }
      } catch {
        // Try next ESM CDN fallback
      }
    }
    if (!mod) throw new Error('Supabase SDK ESM load failed');
    supabase = mod.createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
    const { data } = await supabase.auth.getSession();
    currentSession = data?.session || null;
  } catch (err) {
    console.warn('Supabase SDK yüklenemedi:', err);
    cloudConfig.configured = false;
    supabase = null;
  }

  return {
    ...cloudConfig,
    user: currentSession?.user || null,
    session: currentSession,
  };
}

export function subscribeAuthState(callback) {
  if (!supabase) return () => {};
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    currentSession = session || null;
    callback(event, session, session?.user || null);
  });
  return () => data?.subscription?.unsubscribe();
}

export async function signInWithOAuthProvider(provider) {
  if (!supabase) throw notConfiguredErr();
  const redirectUrl = `${window.location.origin}${window.location.pathname}`;
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: redirectUrl,
    },
  });
  if (error) throw error;
  return data;
}

export async function linkOAuthIdentity(provider) {
  if (!supabase) throw notConfiguredErr();
  const redirectUrl = `${window.location.origin}${window.location.pathname}`;
  const { data, error } = await supabase.auth.linkIdentity({
    provider,
    options: {
      redirectTo: redirectUrl,
    },
  });
  if (error) throw error;
  return data;
}

export async function unlinkOAuthIdentity(identity) {
  if (!supabase) throw notConfiguredErr();
  const { error } = await supabase.auth.unlinkIdentity(identity);
  if (error) throw error;
  const { data } = await supabase.auth.getUser();
  if (data?.user && currentSession) {
    currentSession = { ...currentSession, user: data.user };
  }
  return data?.user || null;
}

export async function refreshCloudUser() {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  if (data?.user && currentSession) {
    currentSession = { ...currentSession, user: data.user };
  }
  return data?.user || null;
}

export async function signOutCloud() {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
  currentSession = null;
  lastSyncedSnapshot = null;
  secretCipherCache.clear();
  syncStatus = { state: 'idle', lastSyncAt: null, error: null };
  emitSyncStatus();
}

export async function deleteCloudAccount() {
  if (!supabase) throw notConfiguredErr();
  const { error } = await supabase.rpc('delete_own_account');
  if (error) throw error;
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
  currentSession = null;
  lastSyncedSnapshot = null;
  secretCipherCache.clear();
  syncStatus = { state: 'idle', lastSyncAt: null, error: null };
  emitSyncStatus();
  return true;
}

function buildProfilePayload(userId, rootState, { encryptedSharedApiKey } = {}) {
  return {
    user_id: userId,
    lang: rootState.lang === 'tr' ? 'tr' : 'en',
    active_account_id: rootState.activeProfileId || rootState.profiles[0]?.id || null,
    shared_api_key:
      encryptedSharedApiKey !== undefined ? encryptedSharedApiKey : rootState.sharedApiKey || '',
  };
}

function buildAccountRow(userId, p, { encryptedApiKey, encryptedWebhookUrl } = {}) {
  const rawSettings = p.settings && typeof p.settings === 'object' ? p.settings : {};
  const settingsCopy = { ...rawSettings };
  if (encryptedApiKey !== undefined) {
    settingsCopy.apiKey = encryptedApiKey;
  }
  if (encryptedWebhookUrl !== undefined) {
    settingsCopy.discordWebhookUrl = encryptedWebhookUrl;
  }
  return {
    user_id: userId,
    id: p.id,
    label: p.label || 'Main Account',
    is_demo_mode: Boolean(p.isDemoMode),
    riot_puuid: p.settings?.puuid || null,
    riot_name: p.settings?.riotName || '',
    riot_tag: p.settings?.riotTag || '',
    region: p.settings?.region || 'eu',
    tz_offset_minutes: new Date().getTimezoneOffset(),
    settings: settingsCopy,
  };
}

async function prepareEncryptedPayloads(userId, rootState) {
  if (!cloudConfig.hasBackendApi) {
    return {
      profilePayload: buildProfilePayload(userId, rootState),
      accountRows: rootState.profiles.map((p) => buildAccountRow(userId, p)),
    };
  }

  const pendingItems = [];
  const pendingMap = new Map();
  const queueEncryption = (field, rawVal) => {
    const clean = String(rawVal || '').trim();
    if (!clean || isEncryptedSecretStr(clean)) return;
    const cacheKey = `${userId}:${field}:${clean}`;
    if (secretCipherCache.has(cacheKey) || pendingMap.has(cacheKey)) return;
    pendingMap.set(cacheKey, pendingItems.length);
    pendingItems.push({ field, value: clean, cacheKey });
  };

  queueEncryption('apiKey', rootState.sharedApiKey);
  for (const p of rootState.profiles) {
    queueEncryption('apiKey', p.settings?.apiKey);
    queueEncryption('discordWebhookUrl', p.settings?.discordWebhookUrl);
  }

  if (pendingItems.length > 0) {
    const encryptedValues = await callCryptoSecrets(
      'encrypt',
      pendingItems.map(({ field, value }) => ({ field, value }))
    );
    pendingItems.forEach((item, idx) => {
      const cipher = encryptedValues[idx];
      if (!isEncryptedSecretStr(cipher)) {
        throw new Error(trEn('Hassas ayarlar şifrelenemedi.', 'Failed to encrypt sensitive settings.'));
      }
      secretCipherCache.set(item.cacheKey, cipher);
    });
  }

  const resolveEncrypted = (field, rawVal) => {
    const clean = String(rawVal || '').trim();
    if (!clean) return '';
    if (isEncryptedSecretStr(clean)) return clean;
    const cipher = secretCipherCache.get(`${userId}:${field}:${clean}`);
    if (!isEncryptedSecretStr(cipher)) {
      throw new Error(trEn('Hassas ayarlar şifrelenemedi.', 'Failed to encrypt sensitive settings.'));
    }
    return cipher;
  };

  const profilePayload = buildProfilePayload(userId, rootState, {
    encryptedSharedApiKey: resolveEncrypted('apiKey', rootState.sharedApiKey),
  });
  const accountRows = rootState.profiles.map((p) =>
    buildAccountRow(userId, p, {
      encryptedApiKey: resolveEncrypted('apiKey', p.settings?.apiKey),
      encryptedWebhookUrl: resolveEncrypted('discordWebhookUrl', p.settings?.discordWebhookUrl),
    })
  );

  return { profilePayload, accountRows };
}

function buildAccountMatchRows(userId, p) {
  const seenIds = new Set();
  const seenMatchIds = new Set();
  const matchRows = [];

  for (const m of Array.isArray(p.matches) ? p.matches : []) {
    if (!m?.id || seenIds.has(m.id)) continue;
    const cleanMatchId = m.matchId ? String(m.matchId) : null;
    if (cleanMatchId) {
      if (seenMatchIds.has(cleanMatchId)) continue;
      seenMatchIds.add(cleanMatchId);
    }
    seenIds.add(m.id);
    matchRows.push({
      user_id: userId,
      account_id: p.id,
      id: String(m.id),
      match_id: cleanMatchId,
      date_key: String(m.date || ''),
      time_str: String(m.time || ''),
      kp: Number(m.kp) || 0,
      result: m.result === 'loss' ? 'loss' : m.result === 'draw' ? 'draw' : 'win',
      map: String(m.map || ''),
      agent: String(m.agent || ''),
      score: String(m.score || ''),
      kda: String(m.kda || ''),
      tags: Array.isArray(m.tags) ? m.tags : [],
      season: String(m.season || ''),
      note: String(m.note || ''),
      source: String(m.source || 'manual'),
      detail_not_found: Boolean(m.detailUnavailable || m.detailNotFound),
    });
  }
  return { seenIds, matchRows };
}

function snapshotFromPayloads(userId, profilePayload, accountRows, matchRowsByAccount) {
  const accounts = new Map();
  for (const acc of accountRows) {
    accounts.set(acc.id, JSON.stringify(acc));
  }
  const matches = new Map();
  for (const [accId, rows] of matchRowsByAccount.entries()) {
    const mMap = new Map();
    for (const row of rows) {
      mMap.set(row.id, JSON.stringify(row));
    }
    matches.set(accId, mMap);
  }
  return {
    userId,
    profileJson: JSON.stringify(profilePayload),
    accounts,
    matches,
  };
}

async function fetchAllUserMatches(userId) {
  const pageSize = 1000;
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from('matches')
      .select('*')
      .eq('user_id', userId)
      .order('date_key', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    const chunk = data || [];
    rows.push(...chunk);
    if (chunk.length < pageSize) break;
  }
  return rows;
}

async function fetchAllAccountMatchIds(userId, accountId) {
  const pageSize = 1000;
  const ids = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from('matches')
      .select('id')
      .eq('user_id', userId)
      .eq('account_id', accountId)
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    const chunk = data || [];
    for (const r of chunk) ids.push(r.id);
    if (chunk.length < pageSize) break;
  }
  return ids;
}

export async function pullCloudState(userId) {
  if (!supabase || !userId) return { hasCloudData: false, state: null };

  const [profRes, accRes, allMatches] = await Promise.all([
    supabase
      .from('user_profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle(),
    supabase
      .from('valorant_accounts')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true }),
    fetchAllUserMatches(userId),
  ]);

  if (profRes.error) throw profRes.error;
  if (accRes.error) throw accRes.error;

  const accounts = accRes.data || [];
  const userProf = profRes.data || null;

  if (accounts.length === 0) {
    return { hasCloudData: false, state: null };
  }

  const matchesByAccount = new Map();
  for (const row of allMatches) {
    const list = matchesByAccount.get(row.account_id) || [];
    list.push({
      id: row.id,
      date: row.date_key,
      time: row.time_str || '',
      kp: Number(row.kp) || 0,
      result: row.result || 'win',
      map: row.map || '',
      agent: row.agent || '',
      score: row.score || '',
      kda: row.kda || '',
      tags: Array.isArray(row.tags) ? row.tags : [],
      season: row.season || '',
      note: row.note || '',
      source: row.source || 'manual',
      matchId: row.match_id || null,
      detailUnavailable: Boolean(row.detail_not_found),
    });
    matchesByAccount.set(row.account_id, list);
  }

  const encPending = [];
  const encKeyMap = new Map();
  let needsSecretEncryptionBackfill = false;

  const registerFetchedSecret = (field, rawVal) => {
    const clean = String(rawVal || '').trim();
    if (!clean) return;
    if (isEncryptedSecretStr(clean)) {
      const k = `${field}:${clean}`;
      if (cloudConfig.hasBackendApi && !encKeyMap.has(k)) {
        encKeyMap.set(k, encPending.length);
        encPending.push({ field, value: clean, key: k });
      }
    } else if (cloudConfig.hasBackendApi) {
      needsSecretEncryptionBackfill = true;
    }
  };

  registerFetchedSecret('apiKey', userProf?.shared_api_key);
  for (const acc of accounts) {
    registerFetchedSecret('apiKey', acc.settings?.apiKey);
    registerFetchedSecret('discordWebhookUrl', acc.settings?.discordWebhookUrl);
  }

  const decryptedMap = new Map();
  if (cloudConfig.hasBackendApi && encPending.length > 0) {
    try {
      const plainValues = await callCryptoSecrets(
        'decrypt',
        encPending.map(({ field, value }) => ({ field, value }))
      );
      encPending.forEach((item, idx) => {
        const plain = String(plainValues[idx] || '').trim();
        decryptedMap.set(item.key, plain);
        if (plain) {
          secretCipherCache.set(`${userId}:${item.field}:${plain}`, item.value);
        }
      });
    } catch (err) {
      console.warn('Secret decryption failed during cloud pull:', err);
    }
  }

  const resolveFetchedSecret = (field, rawVal) => {
    const clean = String(rawVal || '').trim();
    if (!clean) return '';
    if (!isEncryptedSecretStr(clean)) return clean;
    if (!cloudConfig.hasBackendApi) return '';
    return decryptedMap.get(`${field}:${clean}`) ?? '';
  };

  const resolvedSharedApiKey = resolveFetchedSecret('apiKey', userProf?.shared_api_key);

  let needsChallengeDateBackfill = false;
  const rawAccountSecrets = new Map();
  const profiles = accounts.map((acc) => {
    const accountSettings = {
      ...DEFAULT_SETTINGS,
      ...(acc.settings && typeof acc.settings === 'object' ? acc.settings : {}),
    };
    delete accountSettings.rsoVerified;
    if (!accountSettings.challengeStartDate) {
      accountSettings.challengeStartDate = getLocalTodayKey();
      needsChallengeDateBackfill = true;
    }
    const serverGoalDate = acc.last_discord_goal_date || '';
    const clientGoalDate = accountSettings.lastDiscordGoalDate || '';
    const latestGoalDate =
      serverGoalDate >= clientGoalDate ? serverGoalDate || null : clientGoalDate || null;

    const serverStopDate = acc.last_discord_stoploss_date || '';
    const clientStopDate = accountSettings.lastDiscordStopLossDate || '';
    const latestStopDate =
      serverStopDate >= clientStopDate ? serverStopDate || null : clientStopDate || null;

    const normGoal = clampDailyGoal(accountSettings.dailyGoal);
    const normStopLoss = clampStopLossLimit(accountSettings.stopLossLimit);
    const rawAccApiKey = String(acc.settings?.apiKey || '').trim();
    const rawAccWebhook = String(acc.settings?.discordWebhookUrl || '').trim();
    rawAccountSecrets.set(acc.id, {
      apiKey: rawAccApiKey,
      discordWebhookUrl: rawAccWebhook,
    });

    const decryptedAccApiKey = resolveFetchedSecret('apiKey', rawAccApiKey);
    const decryptedWebhook = resolveFetchedSecret('discordWebhookUrl', rawAccWebhook);

    const mergedSettings = {
      ...accountSettings,
      dailyGoal: normGoal,
      stopLossLimit: normStopLoss,
      ruleHistory: normalizeRuleHistory(accountSettings.ruleHistory, normGoal, normStopLoss),
      riotName: acc.riot_name || acc.settings?.riotName || '',
      riotTag: acc.riot_tag || acc.settings?.riotTag || '',
      region: acc.region || acc.settings?.region || 'eu',
      puuid: acc.riot_puuid || acc.settings?.puuid || null,
      apiKey: decryptedAccApiKey || resolvedSharedApiKey || '',
      discordWebhookUrl: decryptedWebhook,
      lastDiscordGoalDate: latestGoalDate,
      lastDiscordStopLossDate: latestStopDate,
    };
    return {
      id: acc.id,
      label: acc.label || 'Main Account',
      isDemoMode: Boolean(acc.is_demo_mode),
      settings: mergedSettings,
      matches: matchesByAccount.get(acc.id) || [],
      bgSyncMeta: {
        lastBgSyncAt: acc.last_bg_sync_at || null,
        lastBgSyncStatus: acc.last_bg_sync_status || '',
        lastBgSyncError: acc.last_bg_sync_error || '',
      },
    };
  });

  const activeId = profiles.some((p) => p.id === userProf?.active_account_id)
    ? userProf.active_account_id
    : profiles[0].id;

  const reconstructed = {
    version: 2,
    lang: userProf?.lang === 'tr' ? 'tr' : 'en',
    sharedApiKey: resolvedSharedApiKey || profiles[0]?.settings?.apiKey || '',
    activeProfileId: activeId,
    profiles,
  };

  const snapProfilePayload = buildProfilePayload(userId, reconstructed, {
    encryptedSharedApiKey: String(userProf?.shared_api_key || ''),
  });
  const snapAccountRows = profiles.map((p) => {
    const rawSec = rawAccountSecrets.get(p.id) || {};
    return buildAccountRow(userId, p, {
      encryptedApiKey: rawSec.apiKey,
      encryptedWebhookUrl: rawSec.discordWebhookUrl,
    });
  });
  const snapMatchesByAccount = new Map();
  for (const p of profiles) {
    snapMatchesByAccount.set(p.id, buildAccountMatchRows(userId, p).matchRows);
  }
  lastSyncedSnapshot = snapshotFromPayloads(
    userId,
    snapProfilePayload,
    snapAccountRows,
    snapMatchesByAccount
  );

  syncStatus = {
    state: 'synced',
    lastSyncAt: new Date().toISOString(),
    error: null,
  };
  emitSyncStatus();

  return {
    hasCloudData: true,
    needsChallengeDateBackfill,
    needsSecretEncryptionBackfill,
    state: reconstructed,
  };
}

export async function pushCloudState(userId, rootState, { forceFull = false } = {}) {
  if (!supabase || !userId || !rootState || !Array.isArray(rootState.profiles)) {
    return { ok: false, skipped: true };
  }

  syncStatus = { ...syncStatus, state: 'syncing', error: null };
  emitSyncStatus();

  try {
    const { profilePayload, accountRows } = await prepareEncryptedPayloads(userId, rootState);
    const matchRowsByAccount = new Map();
    const seenIdsByAccount = new Map();
    for (const p of rootState.profiles) {
      const { seenIds, matchRows } = buildAccountMatchRows(userId, p);
      matchRowsByAccount.set(p.id, matchRows);
      seenIdsByAccount.set(p.id, seenIds);
    }

    const useDelta =
      !forceFull &&
      lastSyncedSnapshot &&
      lastSyncedSnapshot.userId === userId;

    if (useDelta) {
      let wroteAnything = false;
      const profileJson = JSON.stringify(profilePayload);
      if (profileJson !== lastSyncedSnapshot.profileJson) {
        const { error: profErr } = await supabase
          .from('user_profiles')
          .upsert(profilePayload, { onConflict: 'user_id' });
        if (profErr) throw profErr;
        wroteAnything = true;
      }

      const currentAccountIds = new Set(accountRows.map((a) => a.id));
      const removedAccountIds = [];
      for (const prevId of lastSyncedSnapshot.accounts.keys()) {
        if (!currentAccountIds.has(prevId)) removedAccountIds.push(prevId);
      }
      if (removedAccountIds.length > 0) {
        const { error: delAccErr } = await supabase
          .from('valorant_accounts')
          .delete()
          .eq('user_id', userId)
          .in('id', removedAccountIds);
        if (delAccErr) throw delAccErr;
        wroteAnything = true;
      }

      const dirtyAccounts = accountRows.filter(
        (acc) => JSON.stringify(acc) !== lastSyncedSnapshot.accounts.get(acc.id)
      );
      if (dirtyAccounts.length > 0) {
        const { error: accUpsertErr } = await supabase
          .from('valorant_accounts')
          .upsert(dirtyAccounts, { onConflict: 'user_id,id' });
        if (accUpsertErr) throw accUpsertErr;
        wroteAnything = true;
      }

      for (const p of rootState.profiles) {
        const prevMap = lastSyncedSnapshot.matches.get(p.id) || new Map();
        const seenIds = seenIdsByAccount.get(p.id);
        const matchRows = matchRowsByAccount.get(p.id);

        const deletedMatchIds = [];
        for (const prevId of prevMap.keys()) {
          if (!seenIds.has(prevId)) deletedMatchIds.push(prevId);
        }
        for (let i = 0; i < deletedMatchIds.length; i += 200) {
          const chunk = deletedMatchIds.slice(i, i + 200);
          const { error: delMatchErr } = await supabase
            .from('matches')
            .delete()
            .eq('user_id', userId)
            .eq('account_id', p.id)
            .in('id', chunk);
          if (delMatchErr) throw delMatchErr;
          wroteAnything = true;
        }

        const dirtyMatches = matchRows.filter(
          (row) => JSON.stringify(row) !== prevMap.get(row.id)
        );
        for (let i = 0; i < dirtyMatches.length; i += 200) {
          const chunk = dirtyMatches.slice(i, i + 200);
          const { error: upsertMatchErr } = await supabase
            .from('matches')
            .upsert(chunk, { onConflict: 'user_id,account_id,id' });
          if (upsertMatchErr) throw upsertMatchErr;
          wroteAnything = true;
        }
      }

      lastSyncedSnapshot = snapshotFromPayloads(
        userId,
        profilePayload,
        accountRows,
        matchRowsByAccount
      );
      syncStatus = {
        state: 'synced',
        lastSyncAt: new Date().toISOString(),
        error: null,
      };
      emitSyncStatus();
      return { ok: true, noop: !wroteAnything, delta: true };
    }

    // Full reconciliation mode
    const { error: profErr } = await supabase
      .from('user_profiles')
      .upsert(profilePayload, { onConflict: 'user_id' });
    if (profErr) throw profErr;

    const currentAccountIds = accountRows.map((p) => p.id);
    const { data: existingAccs, error: listAccErr } = await supabase
      .from('valorant_accounts')
      .select('id')
      .eq('user_id', userId);
    if (listAccErr) throw listAccErr;

    const staleAccountIds = (existingAccs || [])
      .map((r) => r.id)
      .filter((id) => !currentAccountIds.includes(id));

    if (staleAccountIds.length > 0) {
      const { error: delAccErr } = await supabase
        .from('valorant_accounts')
        .delete()
        .eq('user_id', userId)
        .in('id', staleAccountIds);
      if (delAccErr) throw delAccErr;
    }

    if (accountRows.length > 0) {
      const { error: accUpsertErr } = await supabase
        .from('valorant_accounts')
        .upsert(accountRows, { onConflict: 'user_id,id' });
      if (accUpsertErr) throw accUpsertErr;
    }

    for (const p of rootState.profiles) {
      const seenIds = seenIdsByAccount.get(p.id);
      const matchRows = matchRowsByAccount.get(p.id);
      const existingMatchIds = await fetchAllAccountMatchIds(userId, p.id);

      const staleMatchIds = existingMatchIds.filter((id) => !seenIds.has(id));
      for (let i = 0; i < staleMatchIds.length; i += 200) {
        const chunk = staleMatchIds.slice(i, i + 200);
        const { error: delMatchErr } = await supabase
          .from('matches')
          .delete()
          .eq('user_id', userId)
          .eq('account_id', p.id)
          .in('id', chunk);
        if (delMatchErr) throw delMatchErr;
      }

      for (let i = 0; i < matchRows.length; i += 200) {
        const chunk = matchRows.slice(i, i + 200);
        const { error: upsertMatchErr } = await supabase
          .from('matches')
          .upsert(chunk, { onConflict: 'user_id,account_id,id' });
        if (upsertMatchErr) throw upsertMatchErr;
      }
    }

    lastSyncedSnapshot = snapshotFromPayloads(
      userId,
      profilePayload,
      accountRows,
      matchRowsByAccount
    );

    syncStatus = {
      state: 'synced',
      lastSyncAt: new Date().toISOString(),
      error: null,
    };
    emitSyncStatus();
    return { ok: true, delta: false };
  } catch (err) {
    syncStatus = {
      state: 'error',
      lastSyncAt: syncStatus.lastSyncAt,
      error: err?.message || trEn('Bulut senkronizasyon hatası', 'Cloud sync error'),
    };
    emitSyncStatus();
    throw err;
  }
}

// ==================== PUBLIC SNAPSHOTS & SQUADS ====================

export async function fetchMySnapshot(userId) {
  if (!supabase || !userId) return null;
  const { data, error } = await supabase
    .from('public_snapshots')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

export async function upsertPublicSnapshot(payload) {
  if (!supabase || !payload?.user_id) return null;
  const { data, error } = await supabase
    .from('public_snapshots')
    .upsert(payload, { onConflict: 'user_id' })
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

export async function fetchPublicSnapshotBySlug(slug) {
  if (!supabase || !slug) return null;
  const clean = String(slug).trim().toLowerCase();
  const { data, error } = await supabase
    .from('public_snapshots')
    .select('*')
    .eq('slug', clean)
    .eq('is_public', true)
    .eq('is_verified', true)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

export async function searchPublicSnapshots(query = '', { limit = 10 } = {}) {
  if (!supabase) return [];
  const raw = String(query || '').trim();
  const selectCols =
    'user_id, slug, display_name, is_verified, verified_riot_id, current_rank_id, current_kp, week_kp, current_streak, today_goal_hit, month_played_days, week_goal_days, best_agent, updated_at';

  if (!raw) {
    const { data, error } = await supabase
      .from('public_snapshots')
      .select(selectCols)
      .eq('is_public', true)
      .eq('is_verified', true)
      .order('month_played_days', { ascending: false })
      .order('week_kp', { ascending: false })
      .order('updated_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return data || [];
  }

  const safeName = raw.replace(/[,()%*\\]/g, '').trim();
  if (!safeName) return [];
  const safeSlug = safeName
    .toLowerCase()
    .replace(/[#\s]+/g, '-')
    .replace(/[^a-z0-9_-]/g, '');

  const orParts = [`display_name.ilike.%${safeName}%`];
  if (safeSlug) {
    orParts.push(`slug.ilike.%${safeSlug}%`);
    const underscoreSlug = safeSlug.replace(/-/g, '_');
    if (underscoreSlug && underscoreSlug !== safeSlug) {
      orParts.push(`slug.ilike.%${underscoreSlug}%`);
    }
  }

  const { data, error } = await supabase
    .from('public_snapshots')
    .select(selectCols)
    .eq('is_public', true)
    .eq('is_verified', true)
    .or(orParts.join(','))
    .order('month_played_days', { ascending: false })
    .order('week_kp', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

async function resolveBearerToken() {
  if (currentSession?.access_token) return currentSession.access_token;
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    if (data?.session?.access_token) {
      currentSession = data.session;
      return data.session.access_token;
    }
  }
  return '';
}

async function postVerifiedEndpoint(endpoint, body = {}, userApiKey = '') {
  const token = await resolveBearerToken();
  if (!token) {
    throw Object.assign(
      new Error(trEn('Bulut oturumu bulunamadı. Önce giriş yap.', 'Cloud session not found. Please sign in first.')),
      {
      code: 'NOT_AUTHENTICATED',
      status: 401,
    });
  }
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
  if (userApiKey && String(userApiKey).trim()) {
    headers['X-Henrik-Key'] = String(userApiKey).trim();
  }
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...body,
      tzOffsetMinutes: new Date().getTimezoneOffset(),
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
    const err = new Error(json?.error || `HTTP ${resp.status}`);
    err.code = json?.code || '';
    err.status = resp.status;
    err.retryAfter = json?.retryAfter || null;
    throw err;
  }
  return json;
}

export async function syncServerSnapshot({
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
  userApiKey = '',
}) {
  const clampedGoal = clampDailyGoal(dailyGoal);
  const clampedStop = clampStopLossLimit(stopLossLimit);
  const res = await postVerifiedEndpoint(
    '/api/sync-snapshot',
    {
      riotName,
      riotTag,
      region,
      dailyGoal: clampedGoal,
      stopLossLimit: clampedStop,
      ruleHistory: normalizeRuleHistory(ruleHistory, clampedGoal, clampedStop),
      targetRankId,
      slug,
      isPublic,
      challengeStartDate,
    },
    userApiKey
  );
  return res?.snapshot || null;
}

export async function fetchPendingVerification() {
  const res = await postVerifiedEndpoint('/api/verify-riot', { action: 'status' });
  return res?.challenge || null;
}

export async function startRiotVerification({
  riotName,
  riotTag,
  region = 'eu',
  excludeCardId = '',
  userApiKey = '',
}) {
  const res = await postVerifiedEndpoint(
    '/api/verify-riot',
    { action: 'start', riotName, riotTag, region, excludeCardId },
    userApiKey
  );
  return res?.challenge || null;
}

export async function checkRiotVerification({
  dailyGoal = 25,
  stopLossLimit = 30,
  ruleHistory = [],
  targetRankId = 21,
  slug = '',
  challengeStartDate = '',
  resetChallenge = false,
  userApiKey = '',
} = {}) {
  const clampedGoal = clampDailyGoal(dailyGoal);
  const clampedStop = clampStopLossLimit(stopLossLimit);
  return postVerifiedEndpoint(
    '/api/verify-riot',
    {
      action: 'check',
      dailyGoal: clampedGoal,
      stopLossLimit: clampedStop,
      ruleHistory: normalizeRuleHistory(ruleHistory, clampedGoal, clampedStop),
      targetRankId,
      slug,
      challengeStartDate,
      resetChallenge: Boolean(resetChallenge),
    },
    userApiKey
  );
}

export async function resetVerifiedChallenge({
  riotName = '',
  riotTag = '',
  region = 'eu',
  dailyGoal = 25,
  stopLossLimit = 30,
  targetRankId = 21,
  isPublic = false,
  userApiKey = '',
} = {}) {
  const clampedGoal = clampDailyGoal(dailyGoal);
  const clampedStop = clampStopLossLimit(stopLossLimit);
  const res = await postVerifiedEndpoint(
    '/api/sync-snapshot',
    {
      resetChallenge: true,
      riotName,
      riotTag,
      region,
      dailyGoal: clampedGoal,
      stopLossLimit: clampedStop,
      ruleHistory: [],
      targetRankId,
      isPublic: Boolean(isPublic),
    },
    userApiKey
  );
  return res?.snapshot || null;
}

export async function updatePublicProfilePrefs({ isPublic, slug = '' } = {}) {
  if (!supabase) throw notConfiguredErr();
  const { data, error } = await supabase.rpc('update_public_profile_prefs', {
    p_slug: String(slug || '').trim().toLowerCase(),
    p_is_public: Boolean(isPublic),
  });
  if (error) throw error;
  return data;
}

export async function revokeRiotVerification() {
  if (!supabase) return false;
  const { error } = await supabase.rpc('revoke_riot_verification');
  if (error) throw error;
  return true;
}

export async function fetchMySquadsWithMembers(userId) {
  if (!supabase || !userId) return [];

  const { data: myRows, error: myErr } = await supabase
    .from('squad_members')
    .select('squad_id, role, joined_at, squads(id, name, invite_code, created_by, created_at)')
    .eq('user_id', userId)
    .order('joined_at', { ascending: true });
  if (myErr) throw myErr;

  const squadIds = (myRows || []).map((r) => r.squad_id).filter(Boolean);
  if (squadIds.length === 0) return [];

  const { data: allMembers, error: memErr } = await supabase
    .from('squad_members')
    .select('squad_id, user_id, role, joined_at')
    .in('squad_id', squadIds);
  if (memErr) throw memErr;

  const userIds = Array.from(new Set((allMembers || []).map((m) => m.user_id).filter(Boolean)));
  let snapByUser = new Map();
  if (userIds.length > 0) {
    const { data: snaps, error: snapErr } = await supabase
      .from('public_snapshots')
      .select('*')
      .in('user_id', userIds);
    if (snapErr) throw snapErr;
    snapByUser = new Map((snaps || []).map((s) => [s.user_id, s]));
  }

  return (myRows || [])
    .filter((r) => r.squads)
    .map((r) => {
      const members = (allMembers || [])
        .filter((m) => m.squad_id === r.squad_id)
        .map((m) => ({
          user_id: m.user_id,
          role: m.role,
          joined_at: m.joined_at,
          snapshot: snapByUser.get(m.user_id) || null,
        }));
      return {
        id: r.squads.id,
        name: r.squads.name,
        invite_code: r.squads.invite_code,
        created_by: r.squads.created_by,
        created_at: r.squads.created_at,
        myRole: r.role,
        members,
      };
    });
}

export async function createSquad(name) {
  if (!supabase) throw notConfiguredErr();
  const { data, error } = await supabase.rpc('create_squad', { p_name: String(name || '').trim() });
  if (error) throw error;
  return Array.isArray(data) ? data[0] : data;
}

export async function joinSquadByCode(code) {
  if (!supabase) throw notConfiguredErr();
  const { data, error } = await supabase.rpc('join_squad_by_code', {
    p_code: String(code || '').trim().toUpperCase(),
  });
  if (error) throw error;
  return Array.isArray(data) ? data[0] : data;
}

export async function leaveSquad(squadId) {
  if (!supabase) throw notConfiguredErr();
  const { data, error } = await supabase.rpc('leave_squad', { p_squad_id: squadId });
  if (error) throw error;
  return Boolean(data);
}

// ==================== MONTHLY DISCIPLINE LEAGUE ====================
export async function fetchMonthlyLeague() {
  const token = await resolveBearerToken().catch(() => '');
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const resp = await fetch('/api/league', { method: 'GET', headers });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw Object.assign(new Error(data?.error || `HTTP ${resp.status}`), {
      status: resp.status,
      code: data?.code || '',
    });
  }
  return data;
}

export async function joinOrRefreshMonthlyLeague({ dailyGoal = 25, stopLossLimit = 30, apiKey = '' } = {}) {
  const token = await resolveBearerToken();
  if (!token) {
    throw Object.assign(
      new Error(trEn('Bulut oturumu bulunamadı. Önce giriş yap.', 'Cloud session not found. Please sign in first.')),
      { code: 'AUTH_REQUIRED' }
    );
  }
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
  if (apiKey && String(apiKey).trim()) {
    headers['X-Henrik-Key'] = String(apiKey).trim();
  }
  const resp = await fetch('/api/league', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      dailyGoal,
      stopLossLimit,
      tzOffsetMinutes: new Date().getTimezoneOffset(),
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw Object.assign(new Error(data?.error || `HTTP ${resp.status}`), {
      status: resp.status,
      code: data?.code || '',
    });
  }
  return data;
}
