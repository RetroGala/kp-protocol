// Supabase Cloud Auth + PostgreSQL Sync + Riot Sign-On (RSO) helper module.
// Uses pinned @supabase/supabase-js ESM build and gracefully degrades when offline/unconfigured.

import { DEFAULT_SETTINGS } from './constants.js';

const SUPABASE_ESM_URL = 'https://esm.sh/@supabase/supabase-js@2.49.4';

// Public client-side Supabase fallback config (safe for browser/GitHub Pages; protected by Postgres RLS)
const FALLBACK_PUBLIC_CONFIG = {
  supabaseUrl: 'https://ozllarcaqxiuipoemdkt.supabase.co',
  supabasePublishableKey: 'sb_publishable_1gHl-KYUTprNmi0LQJEmWQ__YV0x2wf',
  rsoEnabled: false,
  rsoRedirectUri: '',
  hasBackendApi: false,
};

let supabase = null;
let cloudConfig = {
  configured: false,
  rsoEnabled: false,
  hasBackendApi: false,
  supabaseUrl: '',
  rsoRedirectUri: '',
};
let currentSession = null;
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
    rsoEnabled: Boolean(cfg.rsoEnabled),
    hasBackendApi,
    supabaseUrl: String(cfg.supabaseUrl || ''),
    rsoRedirectUri: String(cfg.rsoRedirectUri || ''),
  };

  if (!cloudConfig.configured) {
    return {
      ...cloudConfig,
      user: null,
      session: null,
    };
  }

  try {
    const mod = await import(SUPABASE_ESM_URL);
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

export async function signInWithPassword(email, password) {
  if (!supabase) throw new Error('Supabase istemcisi yapılandırılmamış.');
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  currentSession = data.session || null;
  return data;
}

export async function signUpWithPassword(email, password) {
  if (!supabase) throw new Error('Supabase istemcisi yapılandırılmamış.');
  const redirectUrl = `${window.location.origin}${window.location.pathname}`;
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: redirectUrl,
    },
  });
  if (error) throw error;
  currentSession = data.session || null;
  const alreadyRegistered = Boolean(
    data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0
  );
  return {
    user: data.user || null,
    session: data.session || null,
    alreadyRegistered,
    needsEmailConfirm: Boolean(data.user && !data.session && !alreadyRegistered),
  };
}

export async function signInWithMagicLink(email) {
  if (!supabase) throw new Error('Supabase istemcisi yapılandırılmamış.');
  const redirectUrl = `${window.location.origin}${window.location.pathname}`;
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: redirectUrl,
    },
  });
  if (error) throw error;
  return { ok: true };
}

export async function updateCloudPassword(newPassword) {
  if (!supabase) throw new Error('Supabase istemcisi yapılandırılmamış.');
  const { data, error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
  return data;
}

export async function sendPasswordResetEmail(email) {
  if (!supabase) throw new Error('Supabase istemcisi yapılandırılmamış.');
  const redirectUrl = `${window.location.origin}${window.location.pathname}`;
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectUrl });
  if (error) throw error;
  return { ok: true };
}

export async function signOutCloud() {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
  currentSession = null;
  syncStatus = { state: 'idle', lastSyncAt: null, error: null };
  emitSyncStatus();
}

export async function pullCloudState(userId) {
  if (!supabase || !userId) return { hasCloudData: false, state: null };

  const [profRes, accRes, matchRes] = await Promise.all([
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
    supabase
      .from('matches')
      .select('*')
      .eq('user_id', userId)
      .order('date_key', { ascending: false }),
  ]);

  if (profRes.error) throw profRes.error;
  if (accRes.error) throw accRes.error;
  if (matchRes.error) throw matchRes.error;

  const accounts = accRes.data || [];
  const allMatches = matchRes.data || [];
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

  const profiles = accounts.map((acc) => {
    const mergedSettings = {
      ...DEFAULT_SETTINGS,
      ...(acc.settings && typeof acc.settings === 'object' ? acc.settings : {}),
      riotName: acc.riot_name || acc.settings?.riotName || '',
      riotTag: acc.riot_tag || acc.settings?.riotTag || '',
      region: acc.region || acc.settings?.region || 'eu',
      puuid: acc.riot_puuid || acc.settings?.puuid || null,
      rsoVerified: Boolean(acc.rso_verified || acc.settings?.rsoVerified),
      apiKey: acc.settings?.apiKey || userProf?.shared_api_key || '',
    };
    return {
      id: acc.id,
      label: acc.label || 'Hesap',
      isDemoMode: Boolean(acc.is_demo_mode),
      settings: mergedSettings,
      matches: matchesByAccount.get(acc.id) || [],
    };
  });

  const activeId = profiles.some((p) => p.id === userProf?.active_account_id)
    ? userProf.active_account_id
    : profiles[0].id;

  const rso = userProf?.rso_puuid
    ? {
        puuid: userProf.rso_puuid,
        gameName: userProf.rso_game_name || '',
        tagLine: userProf.rso_tag_line || '',
        connectedAt: userProf.rso_connected_at || null,
      }
    : null;

  syncStatus = {
    state: 'synced',
    lastSyncAt: new Date().toISOString(),
    error: null,
  };
  emitSyncStatus();

  return {
    hasCloudData: true,
    state: {
      version: 2,
      lang: userProf?.lang === 'en' ? 'en' : 'tr',
      sharedApiKey: userProf?.shared_api_key || profiles[0]?.settings?.apiKey || '',
      activeProfileId: activeId,
      rso,
      profiles,
    },
  };
}

export async function pushCloudState(userId, rootState) {
  if (!supabase || !userId || !rootState || !Array.isArray(rootState.profiles)) {
    return { ok: false, skipped: true };
  }

  syncStatus = { ...syncStatus, state: 'syncing', error: null };
  emitSyncStatus();

  try {
    const profilePayload = {
      user_id: userId,
      lang: rootState.lang === 'en' ? 'en' : 'tr',
      active_account_id: rootState.activeProfileId || rootState.profiles[0]?.id || null,
      shared_api_key: rootState.sharedApiKey || '',
      rso_puuid: rootState.rso?.puuid || null,
      rso_game_name: rootState.rso?.gameName || null,
      rso_tag_line: rootState.rso?.tagLine || null,
      rso_connected_at: rootState.rso?.connectedAt || null,
    };

    const { error: profErr } = await supabase
      .from('user_profiles')
      .upsert(profilePayload, { onConflict: 'user_id' });
    if (profErr) throw profErr;

    const currentAccountIds = rootState.profiles.map((p) => p.id);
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

    const accountRows = rootState.profiles.map((p) => ({
      user_id: userId,
      id: p.id,
      label: p.label || 'Hesap',
      is_demo_mode: Boolean(p.isDemoMode),
      riot_puuid: p.settings?.puuid || null,
      riot_name: p.settings?.riotName || '',
      riot_tag: p.settings?.riotTag || '',
      region: p.settings?.region || 'eu',
      rso_verified: Boolean(p.settings?.rsoVerified),
      settings: p.settings || {},
    }));

    if (accountRows.length > 0) {
      const { error: accUpsertErr } = await supabase
        .from('valorant_accounts')
        .upsert(accountRows, { onConflict: 'user_id,id' });
      if (accUpsertErr) throw accUpsertErr;
    }

    // Sync matches per account (delete removed rows, then upsert in batches of 200)
    for (const p of rootState.profiles) {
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

      const { data: existingMatches, error: listMatchErr } = await supabase
        .from('matches')
        .select('id')
        .eq('user_id', userId)
        .eq('account_id', p.id);
      if (listMatchErr) throw listMatchErr;

      const staleMatchIds = (existingMatches || [])
        .map((r) => r.id)
        .filter((id) => !seenIds.has(id));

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

    syncStatus = {
      state: 'synced',
      lastSyncAt: new Date().toISOString(),
      error: null,
    };
    emitSyncStatus();
    return { ok: true };
  } catch (err) {
    syncStatus = {
      state: 'error',
      lastSyncAt: syncStatus.lastSyncAt,
      error: err?.message || 'Bulut senkronizasyon hatası',
    };
    emitSyncStatus();
    throw err;
  }
}

/**
 * Parses Riot Sign-On redirect hash ONLY when `rso_status=` is explicitly present,
 * leaving Supabase Auth magic-link hash fragments (`#access_token=...`) untouched.
 */
export function parseRsoHashCallback() {
  if (typeof window === 'undefined') return null;
  const rawHash = window.location.hash || '';
  if (!rawHash.includes('rso_status=')) return null;

  const params = new URLSearchParams(rawHash.replace(/^#/, ''));
  const status = params.get('rso_status');
  const result = {
    status,
    puuid: params.get('puuid') || '',
    gameName: params.get('gameName') || '',
    tagLine: params.get('tagLine') || '',
    reason: params.get('rso_reason') || '',
  };

  window.history.replaceState(
    null,
    '',
    window.location.pathname + window.location.search
  );
  return result;
}

export function linkRsoToState(rootState, { puuid, gameName, tagLine }) {
  if (!rootState || !puuid) return;
  const connectedAt = new Date().toISOString();
  rootState.rso = { puuid, gameName, tagLine, connectedAt };

  const prof =
    rootState.profiles.find((p) => p.id === rootState.activeProfileId) ||
    rootState.profiles[0];
  if (prof) {
    prof.settings.puuid = puuid;
    if (gameName) prof.settings.riotName = gameName;
    if (tagLine) prof.settings.riotTag = tagLine;
    prof.settings.rsoVerified = true;
    if (
      gameName &&
      tagLine &&
      (!prof.label || prof.label === 'Ana Hesap' || prof.label === 'Main Account')
    ) {
      prof.label = `${gameName}#${tagLine}`;
    }
  }
}
