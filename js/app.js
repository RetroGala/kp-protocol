// Main application controller — multi-profile orchestration, i18n, match tags,
// HenrikDev sync & backfill countdown, background auto-sync, notifications, Discord webhook, and PNG export.

import {
  AGENTS,
  DEFAULT_SETTINGS,
  MAPS,
  MATCH_TAGS,
  RANKS,
  REGIONS,
  ROLES,
  getRankById,
} from './constants.js';
import { createDemoMatches } from './demoData.js';
import { loadValorantAssets } from './assets.js';
import {
  enrichMissingMatchesById,
  sendDiscordImage,
  sendDiscordWebhook,
  syncFromHenrikApi,
} from './api.js';
import {
  applyStaticTranslations,
  getLang,
  getRankLabel,
  getRoleLabel,
  getTagLabel,
  setLang,
  t,
} from './i18n.js';
import { renderWeeklySummary } from './weekly.js';
import { buildShareCard, downloadShareBlob } from './shareCard.js';
import {
  createSquad,
  fetchMySnapshot,
  fetchMySquadsWithMembers,
  fetchPublicSnapshotBySlug,
  getCloudConfig,
  getCloudSyncStatus,
  getCloudUser,
  initCloud,
  joinSquadByCode,
  leaveSquad,
  pullCloudState,
  pushCloudState,
  searchPublicSnapshots,
  sendPasswordResetEmail,
  signInWithMagicLink,
  signInWithOAuthProvider,
  signInWithPassword,
  signOutCloud,
  signUpWithPassword,
  subscribeAuthState,
  subscribeSyncStatus,
  updateCloudPassword,
  upsertPublicSnapshot,
} from './cloud.js';
import {
  applyKpDeltaToRank,
  buildPublicSnapshotPayload,
  computeTiltStatus,
  createProfile,
  deleteProfile,
  getActiveProfile,
  getDefaultPublicSlug,
  getTodayKey,
  loadRootState,
  registerCloudSaveHook,
  renameProfile,
  sanitizePublicSlug,
  saveRootState,
  summarizeDay,
  syncStateFromLocalDb,
} from './store.js';
import {
  renderPublicProfileView,
  renderSquadView,
} from './squad.js';
import {
  hydrateStaticIcons,
  renderAnalytics,
  renderCalendar,
  renderDayDetail,
  renderKpiStrip,
  renderProfileMenu,
  renderStatusBanner,
  renderTargetRankPlanner,
} from './ui.js';

const now = new Date();

let rootState = loadRootState();
setLang(rootState.lang || 'tr');

let currentView = 'calendar';
let viewYear = now.getFullYear();
let viewMonth = now.getMonth();
let selectedDate = getTodayKey();
let chartMode = 'cumulative';
let analyticsScope = 'month';
let selectedSeason = 'all';
let dismissedBannerLevel = null;
let selectedMatchResult = 'win';
let selectedMatchTags = new Set();

let autoResumeTimer = null;
let autoResumeState = null;
let backgroundSyncTimer = null;
let authMode = 'signin';
let lastSyncedUserId = null;
let analyticsSubTab = 'overview';
let welcomeDismissed = false;
let myPublicSnapshot = null;
let mySquads = [];
let activeSquadId = null;
let squadSortBy = 'week_kp';
let squadLoading = false;
let activePublicProfileSlug = null;
let publicViewState = { loading: false, snapshot: null, error: '' };
let publicSearchQuery = '';
let publicSearchResults = [];
let publicSearchLoading = false;
let publicSearchHasRun = false;

function activeProfile() {
  return getActiveProfile(rootState);
}

// ==================== CLOUD AUTH UI ====================
function formatAuthError(err, isTr) {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  if (code.includes('over_email_send_rate_limit') || msg.includes('rate limit')) {
    return isTr
      ? 'E-posta gönderim limiti (Supabase ücretsiz planda saatte 2 e-posta) doldu. Şifrenle "Giriş Yap" sekmesinden hemen girebilir veya biraz bekleyebilirsin.'
      : 'Email rate limit exceeded (Supabase free built-in SMTP allows 2 emails/hour). Sign in with your password or wait before retrying.';
  }
  if (code.includes('invalid_credentials') || msg.includes('invalid login credentials')) {
    return isTr
      ? 'E-posta veya şifre hatalı. Daha önce kayıt olduysan mevcut şifrenle dene.'
      : 'Invalid email or password. Please check your credentials.';
  }
  if (msg.includes('email not confirmed')) {
    return isTr
      ? 'E-posta adresin henüz doğrulanmamış. Gelen kutunu ve Spam klasörünü kontrol et.'
      : 'Your email is not confirmed yet. Check your inbox and Spam folder.';
  }
  if (msg.includes('provider is not enabled') || msg.includes('unsupported provider')) {
    return isTr
      ? 'Bu giriş sağlayıcısı (Discord / Google) Supabase Authentication → Providers panelinde henüz aktif edilmemiş.'
      : 'This OAuth provider (Discord / Google) is not enabled in Supabase Authentication → Providers yet.';
  }
  return err?.message || (isTr ? 'Giriş başarısız.' : 'Authentication failed.');
}

function setAuthInlineMsg(msg = '', type = 'info') {
  const el = document.getElementById('authInlineMsg');
  if (!el) return;
  if (!msg) {
    el.hidden = true;
    el.textContent = '';
    el.className = 'auth-inline-msg';
    return;
  }
  el.hidden = false;
  el.textContent = msg;
  el.className = `auth-inline-msg ${type === 'error' ? 'is-error' : type === 'success' ? 'is-success' : ''}`;
}

function setAuthMode(mode) {
  authMode = mode === 'signup' ? 'signup' : 'signin';
  document.querySelectorAll('.auth-tab[data-auth-mode]').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.authMode === authMode);
  });
  const submitBtn = document.getElementById('btnAuthSubmit');
  const pwdInput = document.getElementById('authPasswordInput');
  if (submitBtn) {
    submitBtn.dataset.i18n = authMode === 'signup' ? 'btnSignUp' : 'btnSignIn';
    submitBtn.textContent = t(submitBtn.dataset.i18n);
  }
  if (pwdInput) {
    pwdInput.autocomplete = authMode === 'signup' ? 'new-password' : 'current-password';
  }
  setAuthInlineMsg('');
}

function renderCloudStatusUi() {
  const cfg = getCloudConfig();
  const user = getCloudUser();
  const sync = getCloudSyncStatus();
  const isTr = getLang() === 'tr';

  const dot = document.getElementById('cloudStatusDot');
  const labelEl = document.getElementById('cloudPillLabel');
  if (dot) {
    dot.className = 'cloud-status-dot';
    if (user) {
      if (sync.state === 'syncing') dot.classList.add('is-syncing');
      else if (sync.state === 'error') dot.classList.add('is-error');
      else dot.classList.add('is-synced');
    }
  }
  if (labelEl) {
    if (user) {
      const displayName =
        user.user_metadata?.full_name ||
        user.user_metadata?.name ||
        (user.email || '').split('@')[0];
      labelEl.textContent = displayName ? String(displayName).slice(0, 14) : t('cloudSyncedLabel');
    } else {
      labelEl.textContent = t('btnCloudSignIn');
    }
  }

  const signedOutView = document.getElementById('authSignedOutView');
  const signedInView = document.getElementById('authSignedInView');
  if (signedOutView && signedInView) {
    signedOutView.hidden = Boolean(user);
    signedInView.hidden = !user;
  }

  if (user) {
    const emailEl = document.getElementById('cloudUserEmail');
    if (emailEl) {
      emailEl.textContent =
        user.email ||
        user.user_metadata?.full_name ||
        user.user_metadata?.name ||
        user.id;
    }

    const pillEl = document.getElementById('cloudSyncPill');
    if (pillEl) {
      pillEl.className = `cloud-badge ${sync.state === 'error' ? 'cloud-badge-pending' : 'cloud-badge-live'}`;
      pillEl.textContent =
        sync.state === 'syncing'
          ? isTr ? 'SENKRONİZE EDİLİYOR...' : 'SYNCING...'
          : sync.state === 'error'
          ? isTr ? 'HATA' : 'ERROR'
          : isTr ? 'POSTGRES BAĞLI' : 'POSTGRES SYNCED';
    }

    const statsEl = document.getElementById('cloudAccountStats');
    if (statsEl) {
      const totalMatches = rootState.profiles.reduce((sum, p) => sum + (p.matches?.length || 0), 0);
      statsEl.innerHTML = `
        <span class="cloud-stat-chip">${t('cloudStatsProfiles', { n: rootState.profiles.length })}</span>
        <span class="cloud-stat-chip">${t('cloudStatsMatches', { n: totalMatches })}</span>
      `;
    }
  }

  const settingsCloudText = document.getElementById('settingsCloudStatusText');
  if (settingsCloudText) {
    settingsCloudText.textContent = user ? `Supabase: ${user.email || 'Active'}` : t('settingsCloudOff');
  }
}

function openAuthModal() {
  setAuthInlineMsg('');
  renderCloudStatusUi();
  document.getElementById('authModal').hidden = false;
}

async function reconcileCloudOnSignIn(user, { showNotification = true } = {}) {
  if (!user?.id || lastSyncedUserId === user.id) return;
  lastSyncedUserId = user.id;
  const isTr = getLang() === 'tr';

  try {
    const res = await pullCloudState(user.id);
    if (res.hasCloudData && res.state) {
      rootState = res.state;
      setLang(rootState.lang || 'tr');
      saveRootState(rootState, { skipCloudSync: true });
      populateSelects();
      renderAll();
      setupBackgroundSyncTimer();
      if (showNotification) {
        showToast(
          isTr
            ? 'Supabase bulut verilerin senkronize edildi.'
            : 'Synced your profile and matches from Supabase Cloud.',
          'success'
        );
      }
    } else {
      await pushCloudState(user.id, rootState);
      if (showNotification) {
        showToast(
          isTr
            ? 'Yerel verilerin Supabase bulutuna kaydedildi!'
            : 'Uploaded your local data to Supabase Cloud!',
          'success'
        );
      }
    }
    await syncPublicSnapshotInBackground({ ensureCreated: true });
    await checkPendingSquadJoin();
    if (currentView === 'squad') {
      await loadSquadAndSnapshotData();
    }
  } catch (err) {
    console.warn('Supabase reconcile hatası:', err);
    if (showNotification) {
      showToast(err?.message || 'Supabase senkronizasyon hatası.', 'error');
    }
  } finally {
    renderCloudStatusUi();
  }
}

// ==================== TOASTS ====================
function showToast(message, type = 'info', { actionLabel = null, onAction = null } = {}) {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.style.display = 'flex';
  toast.style.alignItems = 'center';
  toast.style.justifyContent = 'space-between';
  toast.style.gap = '10px';

  const msgSpan = document.createElement('span');
  msgSpan.textContent = message;
  toast.appendChild(msgSpan);

  if (actionLabel && typeof onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-xs btn-secondary';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => {
      onAction();
      toast.remove();
    });
    toast.appendChild(btn);
  }

  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, actionLabel ? 5500 : 4000);
}

// ==================== SQUAD & PUBLIC PROFILE CONTROLLERS ====================
function switchView(nextView) {
  const valid = nextView === 'analytics' || nextView === 'squad' ? nextView : 'calendar';
  currentView = valid;
  document.querySelectorAll('.nav-tab').forEach((tEl) => {
    const active = tEl.dataset.view === currentView;
    tEl.classList.toggle('active', active);
    tEl.setAttribute('aria-selected', String(active));
  });
  renderAll();
  if (currentView === 'squad') {
    if (getCloudUser()) {
      loadSquadAndSnapshotData();
    }
    if (!publicSearchHasRun) {
      runPublicProfileSearch('');
    }
  }
}

async function runPublicProfileSearch(query = '') {
  publicSearchQuery = String(query || '').trim();
  publicSearchLoading = true;
  if (currentView === 'squad') renderAll();
  try {
    publicSearchResults = await searchPublicSnapshots(publicSearchQuery, { limit: 10 });
  } catch (err) {
    console.warn('Profil arama hatası:', err?.message || err);
    publicSearchResults = [];
  } finally {
    publicSearchLoading = false;
    publicSearchHasRun = true;
    if (currentView === 'squad') renderAll();
  }
}

async function copyTextWithToast(text, successMsg) {
  const isTr = getLang() === 'tr';
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast(successMsg || (isTr ? 'Panoya kopyalandı!' : 'Copied to clipboard!'), 'success');
  } catch {
    showToast(isTr ? 'Kopyalanamadı, manuel kopyala.' : 'Could not copy automatically.', 'warn');
  }
}

async function syncPublicSnapshotInBackground({ ensureCreated = false } = {}) {
  const user = getCloudUser();
  if (!user?.id) return null;
  const profile = activeProfile();
  const idSuffix =
    String(user.id || '')
      .replace(/[^a-z0-9]/gi, '')
      .slice(0, 4)
      .toLowerCase() || '001';
  const preferredSlug = getDefaultPublicSlug(profile, user);

  try {
    if (!myPublicSnapshot) {
      myPublicSnapshot = await fetchMySnapshot(user.id);
    }
    if (!myPublicSnapshot && !ensureCreated) return null;

    let chosenSlug = myPublicSnapshot?.slug || preferredSlug;
    // Upgrade legacy auto-generated *_<idSuffix> slug cleanly to Riot ID slug when Riot ID is set
    if (
      myPublicSnapshot?.slug &&
      myPublicSnapshot.slug.endsWith(`_${idSuffix}`) &&
      profile?.settings?.riotName &&
      profile?.settings?.riotTag
    ) {
      chosenSlug = preferredSlug;
    }

    const payload = buildPublicSnapshotPayload(profile, user, {
      slug: chosenSlug,
      isPublic: Boolean(myPublicSnapshot?.is_public),
    });

    try {
      const saved = await upsertPublicSnapshot(payload);
      myPublicSnapshot = saved;
      return saved;
    } catch (upErr) {
      const errMsg = String(upErr?.message || upErr?.code || '').toLowerCase();
      if (errMsg.includes('duplicate') || errMsg.includes('unique') || errMsg.includes('23505')) {
        const fallbackPayload = {
          ...payload,
          slug: sanitizePublicSlug(`${preferredSlug}-${idSuffix}`, idSuffix),
        };
        const retried = await upsertPublicSnapshot(fallbackPayload);
        myPublicSnapshot = retried;
        return retried;
      }
      throw upErr;
    }
  } catch (err) {
    console.warn('Snapshot güncelleme atlandı:', err?.message || err);
    return null;
  }
}

async function loadSquadAndSnapshotData({ refreshSnapshot = true } = {}) {
  const user = getCloudUser();
  if (!user?.id) return;
  squadLoading = true;
  if (currentView === 'squad') renderAll();

  try {
    const [snap, squads] = await Promise.all([
      fetchMySnapshot(user.id),
      fetchMySquadsWithMembers(user.id),
    ]);
    myPublicSnapshot = snap;
    if (refreshSnapshot) {
      const fresh = await syncPublicSnapshotInBackground({ ensureCreated: true });
      if (fresh) myPublicSnapshot = fresh;
      mySquads = await fetchMySquadsWithMembers(user.id);
    } else {
      mySquads = squads;
    }
    if (!mySquads.some((s) => s.id === activeSquadId)) {
      activeSquadId = mySquads[0]?.id || null;
    }
  } catch (err) {
    console.warn('Ekip verileri alınamadı:', err?.message || err);
  } finally {
    squadLoading = false;
    if (currentView === 'squad') renderAll();
  }
}

async function openPublicProfileSlug(slug, { pushHistory = true } = {}) {
  const clean = sanitizePublicSlug(slug);
  activePublicProfileSlug = clean;
  publicViewState = { loading: true, snapshot: null, error: '' };
  if (pushHistory && typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
    const url = new URL(window.location.href);
    url.searchParams.set('u', clean);
    url.searchParams.delete('join');
    window.history.replaceState({}, '', `${url.pathname}${url.search}`);
  }
  renderAll();
  try {
    const snap = await fetchPublicSnapshotBySlug(clean);
    if (!snap) {
      publicViewState = {
        loading: false,
        snapshot: null,
        error: t('pubViewNotFoundSub'),
      };
    } else {
      publicViewState = { loading: false, snapshot: snap, error: '' };
    }
  } catch (err) {
    publicViewState = {
      loading: false,
      snapshot: null,
      error: err?.message || t('pubViewNotFoundSub'),
    };
  }
  renderAll();
}

function exitPublicProfileView() {
  activePublicProfileSlug = null;
  publicViewState = { loading: false, snapshot: null, error: '' };
  if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
    const url = new URL(window.location.href);
    url.searchParams.delete('u');
    const qs = url.searchParams.toString();
    window.history.replaceState({}, '', `${url.pathname}${qs ? `?${qs}` : ''}`);
  }
  renderAll();
}

function formatSquadRpcError(err) {
  const msg = String(err?.message || '').toUpperCase();
  const isTr = getLang() === 'tr';
  if (msg.includes('INVALID_INVITE_CODE')) {
    return isTr ? 'Geçersiz davet kodu. Kodu kontrol edip tekrar dene.' : 'Invalid invite code.';
  }
  if (msg.includes('SQUAD_FULL')) {
    return isTr ? 'Bu ekip maksimum üye limitine (25 kişi) ulaşmış.' : 'This squad is full (25 members max).';
  }
  if (msg.includes('SQUAD_LIMIT_REACHED')) {
    return isTr ? 'Aynı anda en fazla 5 ekipte yer alabilirsin.' : 'You can be in at most 5 squads at once.';
  }
  if (msg.includes('INVALID_SQUAD_NAME')) {
    return isTr ? 'Ekip adı 2 ile 40 karakter arasında olmalıdır.' : 'Squad name must be 2 to 40 characters.';
  }
  return err?.message || (isTr ? 'Ekip işlemi başarısız oldu.' : 'Squad action failed.');
}

async function checkPendingSquadJoin() {
  let code = '';
  try {
    code = sessionStorage.getItem('kp_pending_join_code') || '';
  } catch {
    return;
  }
  if (!code) return;
  const user = getCloudUser();
  if (!user) return;
  try {
    sessionStorage.removeItem('kp_pending_join_code');
    await syncPublicSnapshotInBackground({ ensureCreated: true });
    const joined = await joinSquadByCode(code);
    if (joined?.id) activeSquadId = joined.id;
    currentView = 'squad';
    document.querySelectorAll('.nav-tab').forEach((tEl) => {
      const active = tEl.dataset.view === 'squad';
      tEl.classList.toggle('active', active);
      tEl.setAttribute('aria-selected', String(active));
    });
    await loadSquadAndSnapshotData();
    const isTr = getLang() === 'tr';
    showToast(
      isTr ? `"${joined?.name || code}" ekibine katıldın!` : `Joined squad "${joined?.name || code}"!`,
      'success'
    );
  } catch (err) {
    showToast(formatSquadRpcError(err), 'error');
  }
}

// ==================== RENDER ALL ====================
function renderWelcomeHero(profile) {
  const welcomeHero = document.getElementById('welcomeHero');
  if (!welcomeHero) return;
  const shouldShow =
    !activePublicProfileSlug &&
    !welcomeDismissed &&
    (profile.isDemoMode || (profile.matches.length === 0 && !profile.settings.riotName));
  welcomeHero.hidden = !shouldShow;
  if (shouldShow) {
    const goalInput = document.getElementById('quickDailyGoal');
    if (goalInput && document.activeElement !== goalInput) {
      goalInput.value = profile.settings.dailyGoal || 25;
    }
  }
}

function renderAll() {
  const profile = activeProfile();

  const langLabel = document.getElementById('langToggleLabel');
  if (langLabel) langLabel.textContent = getLang().toUpperCase();
  applyStaticTranslations();
  renderCloudStatusUi();

  const autoDot = document.getElementById('autoSyncDot');
  if (autoDot) autoDot.hidden = !(Number(profile.settings.autoSyncMinutes) > 0);

  renderProfileMenu(rootState);

  const calSection = document.getElementById('viewCalendar');
  const anaSection = document.getElementById('viewAnalytics');
  const squadSection = document.getElementById('viewSquad');
  const pubSection = document.getElementById('publicProfileView');
  const kpiSection = document.getElementById('kpiStrip');
  const targetStrip = document.getElementById('targetRankPanel');

  if (activePublicProfileSlug) {
    renderWelcomeHero(profile);
    document.getElementById('statusBanner').hidden = true;
    kpiSection.hidden = true;
    if (targetStrip) targetStrip.hidden = true;
    calSection.hidden = true;
    anaSection.hidden = true;
    if (squadSection) squadSection.hidden = true;
    if (pubSection) {
      pubSection.hidden = false;
      renderPublicProfileView({
        container: pubSection,
        snapshot: publicViewState.snapshot,
        loading: publicViewState.loading,
        error: publicViewState.error,
      });
    }
    return;
  }

  if (pubSection) pubSection.hidden = true;
  kpiSection.hidden = false;

  renderWelcomeHero(profile);
  renderStatusBanner(profile, dismissedBannerLevel);
  renderKpiStrip(profile, viewYear, viewMonth);

  if (targetStrip) {
    const showTargetStrip = currentView === 'calendar' || currentView === 'analytics';
    targetStrip.hidden = !showTargetStrip;
    if (showTargetStrip) renderTargetRankPlanner(profile);
  }

  calSection.hidden = currentView !== 'calendar';
  anaSection.hidden = currentView !== 'analytics';
  if (squadSection) squadSection.hidden = currentView !== 'squad';

  if (currentView === 'calendar') {
    renderCalendar(profile, viewYear, viewMonth, selectedDate);
    renderDayDetail(profile, selectedDate, { autoResumeState });
  } else if (currentView === 'analytics') {
    renderWeeklySummary(profile);
    renderAnalytics(profile, viewYear, viewMonth, {
      chartMode,
      scope: analyticsScope,
      selectedSeason,
      autoResumeState,
    });
  } else if (currentView === 'squad' && squadSection) {
    renderSquadView({
      container: squadSection,
      profile,
      user: getCloudUser(),
      mySnapshot: myPublicSnapshot,
      squads: mySquads,
      activeSquadId,
      sortBy: squadSortBy,
      loading: squadLoading,
      searchQuery: publicSearchQuery,
      searchResults: publicSearchResults,
      searchLoading: publicSearchLoading,
      searchHasRun: publicSearchHasRun,
    });
  }
}

function persistAndRender() {
  saveRootState(rootState);
  renderAll();
}

// ==================== POPULATE FORM SELECTS ====================
function populateSelects() {
  const mapSelect = document.getElementById('matchMapSelect');
  mapSelect.innerHTML = MAPS.map((m) => `<option value="${m}">${m}</option>`).join('');

  const agentSelect = document.getElementById('matchAgentSelect');
  const roleOrder = ['duelist', 'initiator', 'controller', 'sentinel'];
  agentSelect.innerHTML = roleOrder
    .map((rk) => {
      const groupAgents = AGENTS.filter((a) => a.role === rk);
      return `<optgroup label="${getRoleLabel(rk)}">${groupAgents
        .map((a) => `<option value="${a.name}">${a.name}</option>`)
        .join('')}</optgroup>`;
    })
    .join('');

  const rankOptionsHtml = RANKS.map(
    (r) => `<option value="${r.id}">${getRankLabel(r)}</option>`
  ).join('');
  document.getElementById('setRankSelect').innerHTML = rankOptionsHtml;
  document.getElementById('setTargetRankSelect').innerHTML = rankOptionsHtml;
  const newProfRank = document.getElementById('newProfRank');
  if (newProfRank) newProfRank.innerHTML = rankOptionsHtml;

  const regionSelect = document.getElementById('setRegion');
  const quickRegionSelect = document.getElementById('quickRegion');
  const isEn = getLang() === 'en';
  const regionHtml = REGIONS.map(
    (r) => `<option value="${r.id}">${isEn ? r.labelEn : r.label}</option>`
  ).join('');
  regionSelect.innerHTML = regionHtml;
  if (quickRegionSelect) quickRegionSelect.innerHTML = regionHtml;
}

function renderTagChipsPicker() {
  const container = document.getElementById('matchTagChips');
  if (!container) return;
  container.innerHTML = MATCH_TAGS.map((tg) => {
    const active = selectedMatchTags.has(tg.id);
    return `<button type="button" class="tag-chip ${active ? 'active' : ''}" data-tag-id="${tg.id}" style="--tag-color:${tg.color};">${getTagLabel(tg.id)}</button>`;
  }).join('');
}

// ==================== MATCH MODAL ====================
function renderKpPresets(result) {
  const presetsEl = document.getElementById('kpPresets');
  const values =
    result === 'win'
      ? [15, 18, 21, 25, 30]
      : result === 'loss'
      ? [-12, -15, -18, -22, -25]
      : [0, 1, 2, 3, -1];

  presetsEl.innerHTML = values
    .map(
      (v) =>
        `<button type="button" class="kp-chip ${v > 0 ? 'pos' : v < 0 ? 'neg' : ''}" data-kp-preset="${v}">${v > 0 ? `+${v}` : v}</button>`
    )
    .join('');
}

function setResultToggle(result, adjustInputSign = true) {
  selectedMatchResult = result;
  document.querySelectorAll('#resultToggle .res-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.result === result);
  });

  renderKpPresets(result);

  if (adjustInputSign) {
    const kpInput = document.getElementById('matchKpInput');
    const cur = Math.abs(Number(kpInput.value) || 18);
    if (result === 'win') kpInput.value = cur || 21;
    else if (result === 'loss') kpInput.value = -(cur || 16);
    else kpInput.value = 0;
  }
}

function openMatchModal({ date = selectedDate, editMatch = null } = {}) {
  const profile = activeProfile();
  const modal = document.getElementById('matchModal');
  const titleEl = document.getElementById('matchModalTitle');
  const submitBtn = document.getElementById('matchSubmitBtn');
  const editIdInput = document.getElementById('matchEditId');
  const kpInput = document.getElementById('matchKpInput');
  const mapSelect = document.getElementById('matchMapSelect');
  const agentSelect = document.getElementById('matchAgentSelect');
  const dateInput = document.getElementById('matchDateInput');
  const timeInput = document.getElementById('matchTimeInput');
  const scoreInput = document.getElementById('matchScoreInput');
  const kdaInput = document.getElementById('matchKdaInput');
  const noteInput = document.getElementById('matchNoteInput');
  const autoRankWrap = document.getElementById('autoRankCheckboxWrap');
  const autoRankCheck = document.getElementById('matchUpdateRank');
  const lockedBanner = document.getElementById('apiMatchLockedBanner');
  const manualFieldsWrap = document.getElementById('manualMatchFields');

  const todayKey = getTodayKey();
  dateInput.max = todayKey;

  const isApiEdit = Boolean(editMatch && editMatch.source === 'api');
  if (lockedBanner) {
    lockedBanner.hidden = !isApiEdit;
    if (isApiEdit) {
      const kpTxt = editMatch.kp > 0 ? `+${editMatch.kp}` : `${editMatch.kp}`;
      const metaSummary = `${editMatch.map || '—'} • ${editMatch.agent || '—'} • ${kpTxt} KP`;
      lockedBanner.textContent = `${t('apiMatchLockedBanner')} (${metaSummary})`;
    }
  }
  if (manualFieldsWrap) manualFieldsWrap.hidden = isApiEdit;
  kpInput.required = !isApiEdit;
  dateInput.required = !isApiEdit;
  timeInput.required = !isApiEdit;

  if (editMatch) {
    titleEl.textContent = isApiEdit ? t('apiTagNoteTitle') : t('matchModalEdit');
    submitBtn.textContent = t('btnSaveEdit');
    editIdInput.value = editMatch.id;
    setResultToggle(editMatch.result || 'win', false);
    kpInput.value = editMatch.kp;
    mapSelect.value = MAPS.includes(editMatch.map) ? editMatch.map : MAPS[0];
    agentSelect.value = AGENTS.some((a) => a.name === editMatch.agent) ? editMatch.agent : AGENTS[0].name;
    dateInput.value = editMatch.date;
    timeInput.value = editMatch.time || '20:00';
    scoreInput.value = editMatch.score || '';
    kdaInput.value = editMatch.kda || '';
    noteInput.value = editMatch.note || '';
    selectedMatchTags = new Set(Array.isArray(editMatch.tags) ? editMatch.tags : []);
    autoRankWrap.style.display = 'none';
    autoRankCheck.checked = false;
  } else {
    titleEl.textContent = t('matchModalAdd');
    submitBtn.textContent = t('btnSaveMatch');
    editIdInput.value = '';
    setResultToggle('win', false);
    kpInput.value = 21;
    const d = new Date();
    dateInput.value = date && date <= todayKey ? date : todayKey;
    timeInput.value = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    scoreInput.value = '';
    kdaInput.value = '';
    noteInput.value = '';
    selectedMatchTags = new Set();
    autoRankWrap.style.display = 'flex';
    autoRankCheck.checked = Boolean(profile.settings.autoUpdateRank);
  }

  renderTagChipsPicker();
  modal.hidden = false;
  if (isApiEdit) noteInput.focus();
  else kpInput.focus();
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.hidden = true;
}

function closeProfilePopover() {
  const popover = document.getElementById('profilePopover');
  const btn = document.getElementById('profileMenuBtn');
  if (popover) popover.hidden = true;
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function closeSeasonPopover() {
  const popover = document.getElementById('seasonPopover');
  const btn = document.getElementById('seasonMenuBtn');
  if (popover) popover.hidden = true;
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function openNewProfileModal() {
  closeProfilePopover();
  const profile = activeProfile();
  const nameInput = document.getElementById('newProfName');
  nameInput.value = '';
  nameInput.placeholder = t('profileNamePlaceholder');
  document.getElementById('newProfRank').value = profile.settings.currentRankId || 19;
  document.getElementById('newProfGoal').value = profile.settings.dailyGoal || 25;
  document.getElementById('newProfRiotName').value = '';
  document.getElementById('newProfRiotTag').value = '';
  document.getElementById('profileModal').hidden = false;
  nameInput.focus();
}

function handleDeleteProfileById(profileId) {
  if (rootState.profiles.length <= 1) {
    showToast('En az bir hesap profili kalmalıdır.', 'warn');
    return;
  }
  const idx = rootState.profiles.findIndex((p) => p.id === profileId);
  if (idx === -1) return;

  const removed = rootState.profiles[idx];
  const prevActiveId = rootState.activeProfileId;

  if (deleteProfile(rootState, profileId)) {
    cancelAutoResume();
    dismissedBannerLevel = null;
    persistAndRender();
    setupBackgroundSyncTimer();

    // Keep Settings active-profile input synced if Settings modal is open
    if (!document.getElementById('settingsModal').hidden) {
      openSettingsModal();
    }

    showToast(`"${removed.label}" profili silindi.`, 'info', {
      actionLabel: 'Geri Al',
      onAction: () => {
        rootState.profiles.splice(idx, 0, removed);
        rootState.activeProfileId = prevActiveId;
        persistAndRender();
        if (!document.getElementById('settingsModal').hidden) {
          openSettingsModal();
        }
        setupBackgroundSyncTimer();
      },
    });
  }
}

// ==================== SETTINGS MODAL ====================
function openSettingsModal() {
  const profile = activeProfile();
  const s = profile.settings;
  document.getElementById('setDailyGoal').value = s.dailyGoal;
  document.getElementById('setStopLoss').value = s.stopLossLimit;
  document.getElementById('setRankSelect').value = s.currentRankId;
  document.getElementById('setCurrentKp').value = s.currentKp;
  document.getElementById('setTargetRankSelect').value = s.targetRankId || 21;
  document.getElementById('setProfileName').value = profile.label || '';

  document.getElementById('setRiotName').value = s.riotName || '';
  document.getElementById('setRiotTag').value = s.riotTag || '';
  document.getElementById('setRegion').value = s.region || 'eu';
  document.getElementById('setApiKey').value = s.apiKey || rootState.sharedApiKey || '';

  document.getElementById('setAutoSync').value = String(s.autoSyncMinutes || 0);
  document.getElementById('setNotifications').checked = Boolean(s.notificationsEnabled);
  document.getElementById('setDiscordWebhook').value = s.discordWebhookUrl || '';
  document.getElementById('setDiscordAutoGoal').checked = Boolean(s.discordAutoSendOnGoal);

  const hasServerKey = getCloudConfig().hasServerHenrikKey;
  const serverBadge = document.getElementById('henrikServerStatusBadge');
  if (serverBadge) {
    serverBadge.hidden = false;
    serverBadge.textContent = hasServerKey ? t('henrikServerReadyBadge') : t('henrikServerWaitingBadge');
    serverBadge.className = `henrik-status-badge ${hasServerKey ? 'is-ready' : 'is-byok'}`;
  }
  const byokDetails = document.getElementById('byokApiDetails');
  if (byokDetails) {
    const userKey = s.apiKey || rootState.sharedApiKey || '';
    byokDetails.open = !hasServerKey || Boolean(userKey);
  }

  document.getElementById('settingsModal').hidden = false;
  renderCloudStatusUi();
}

// ==================== NOTIFICATIONS & DISCORD ====================
function buildDiscordEmbed(profile) {
  const todayKey = getTodayKey();
  const todayMatches = profile.matches.filter((m) => m.date === todayKey);
  const sum = summarizeDay(todayMatches, profile.settings.dailyGoal, profile.settings.stopLossLimit);
  const rank = getRankById(profile.settings.currentRankId);
  const player =
    profile.settings.riotName && profile.settings.riotTag
      ? `${profile.settings.riotName}#${profile.settings.riotTag}`
      : profile.label;

  const netStr = sum.netKp > 0 ? `+${sum.netKp}` : `${sum.netKp}`;
  const goalReached = sum.goalReached;

  return {
    title: goalReached
      ? `✅ Günlük +${profile.settings.dailyGoal} KP Hedefi Tamamlandı!`
      : `📊 Günlük Valorant KP Özeti (${todayKey})`,
    color: goalReached ? 0x00e5a0 : sum.netKp < 0 ? 0xff4655 : 0xffb800,
    fields: [
      { name: 'Oyuncu', value: player, inline: true },
      { name: 'Rank', value: `${getRankLabel(rank)} (${profile.settings.currentKp} KP)`, inline: true },
      { name: 'Bugün Net KP', value: `${netStr} / +${profile.settings.dailyGoal} KP`, inline: true },
      { name: 'Maçlar', value: `${sum.count} Maç (${sum.wins}G - ${sum.losses}M)`, inline: true },
    ],
    footer: { text: 'KP // PROTOCOL • Valorant Rank Tracker' },
    timestamp: new Date().toISOString(),
  };
}

async function checkMilestonesAndNotify(profile) {
  const todayKey = getTodayKey();
  const todayMatches = profile.matches.filter((m) => m.date === todayKey);
  if (todayMatches.length === 0) return;

  const sum = summarizeDay(todayMatches, profile.settings.dailyGoal, profile.settings.stopLossLimit);
  const tilt = computeTiltStatus(profile.matches, profile.settings);

  // Browser Desktop Notification
  if (
    profile.settings.notificationsEnabled &&
    typeof Notification !== 'undefined' &&
    Notification.permission === 'granted'
  ) {
    if (sum.goalReached && profile.settings.lastNotifiedGoalDate !== todayKey) {
      profile.settings.lastNotifiedGoalDate = todayKey;
      new Notification(`KP // PROTOCOL — +${profile.settings.dailyGoal} KP Hedefi Tamam!`, {
        body: `Bugün net +${sum.netKp} KP ile hedefine ulaştın.`,
      });
      saveRootState(rootState);
    } else if (
      tilt.level === 'stop_loss' &&
      profile.settings.lastNotifiedStopLossDate !== todayKey
    ) {
      profile.settings.lastNotifiedStopLossDate = todayKey;
      new Notification('KP // PROTOCOL — Tilt Koruması (Stop-Loss)', {
        body: `Bugün ${sum.netKp} KP seviyesine indin. Mola vermen önerilir.`,
      });
      saveRootState(rootState);
    }
  }

  // Auto-send Discord Webhook when daily goal is reached (once per day)
  if (
    sum.goalReached &&
    profile.settings.discordAutoSendOnGoal &&
    profile.settings.discordWebhookUrl &&
    profile.settings.lastDiscordGoalDate !== todayKey
  ) {
    profile.settings.lastDiscordGoalDate = todayKey;
    saveRootState(rootState);
    try {
      await sendDiscordWebhook({
        webhookUrl: profile.settings.discordWebhookUrl,
        embed: buildDiscordEmbed(profile),
      });
      showToast('Günlük hedef tamamlandı — Discord özet raporu gönderildi!', 'success');
    } catch (err) {
      console.warn('Otomatik Discord gönderimi başarısız:', err.message);
    }
  }
}

// ==================== API MATCH ENRICHMENT & AUTO-RESUME ====================
function isApiMatchIncomplete(m) {
  return Boolean(
    m?.matchId &&
      !m.detailUnavailable &&
      (!m.agent ||
        m.agent === 'Bilinmiyor' ||
        !m.map ||
        m.map === 'Bilinmiyor' ||
        !m.score ||
        !m.kda)
  );
}

function cancelAutoResume() {
  if (autoResumeTimer) {
    clearInterval(autoResumeTimer);
    autoResumeTimer = null;
  }
  autoResumeState = null;
}

function updateCountdownDom() {
  if (!autoResumeState) return;
  const { secondsLeft, remainingCount, reason } = autoResumeState;
  const dayLabel = document.querySelector('[data-countdown-label]');
  if (dayLabel) {
    dayLabel.textContent = `${secondsLeft}s...`;
  }
  const bannerText = document.querySelector('[data-countdown-banner-text]');
  if (bannerText) {
    const reasonNote =
      reason === 'rate_limit' ? t('autoReasonLimit') : t('autoReasonCooldown');
    bannerText.innerHTML = t('autoText', {
      reason: reasonNote,
      sec: secondsLeft,
      n: remainingCount,
    });
  }
}

function scheduleAutoResume(seconds, remainingCount, reason = 'rate_limit') {
  cancelAutoResume();
  if (remainingCount <= 0) return;

  autoResumeState = {
    secondsLeft: Math.max(5, Math.round(seconds || 60)),
    remainingCount,
    reason,
  };
  renderAll();

  autoResumeTimer = setInterval(() => {
    if (!autoResumeState) {
      cancelAutoResume();
      return;
    }
    autoResumeState.secondsLeft -= 1;
    if (autoResumeState.secondsLeft <= 0) {
      cancelAutoResume();
      renderAll();
      handleEnrichMissing(null, { isAuto: true });
      return;
    }
    updateCountdownDom();
  }, 1000);
}

function applyDetailsToMatch(existing, det) {
  if (!existing || !det) return false;
  let updated = false;
  if ((!existing.agent || existing.agent === 'Bilinmiyor') && det.agent && det.agent !== 'Bilinmiyor') {
    existing.agent = det.agent;
    updated = true;
  }
  if ((!existing.map || existing.map === 'Bilinmiyor') && det.map && det.map !== 'Bilinmiyor') {
    existing.map = det.map;
    updated = true;
  }
  if (!existing.score && det.score) {
    existing.score = det.score;
    updated = true;
  }
  if (!existing.kda && det.kda) {
    existing.kda = det.kda;
    updated = true;
  }
  if (!existing.season && det.season) {
    existing.season = det.season;
    updated = true;
  }
  if (updated) existing.detailUnavailable = false;
  return updated;
}

// ==================== HENRIKDEV SYNC ====================
async function handleApiSync({ silent = false } = {}) {
  if (!silent) cancelAutoResume();
  const profile = activeProfile();
  const btn = document.getElementById('btnSync');
  const labelEl = btn.querySelector('.btn-label');
  const { riotName, riotTag, region, platform } = profile.settings;
  const apiKey = profile.settings.apiKey || rootState.sharedApiKey;
  const canUseServerKey = getCloudConfig().hasServerHenrikKey;

  if (!riotName || !riotTag || (!apiKey && !canUseServerKey)) {
    if (!silent) {
      openSettingsModal();
      showToast(
        canUseServerKey
          ? 'Otomatik senkronizasyon için önce Riot ID ve #TAG bilgini gir.'
          : 'Otomatik senkronizasyon için önce Riot ID ve HenrikDev API anahtarını gir.',
        'warn'
      );
    }
    return;
  }

  btn.disabled = true;
  btn.classList.add('btn-syncing');

  try {
    const existingKnownMatchIds = profile.matches
      .filter((m) => m.source === 'api' && m.matchId)
      .map((m) => m.matchId);
    const existingMissingMatchIds = profile.matches
      .filter(isApiMatchIncomplete)
      .map((m) => m.matchId);
    const unavailableMatchIds = profile.matches
      .filter((m) => m.matchId && m.detailUnavailable)
      .map((m) => m.matchId);
    const usingSharedQuota = !apiKey && canUseServerKey;

    const result = await syncFromHenrikApi({
      riotName,
      riotTag,
      region,
      platform: platform || 'pc',
      apiKey,
      allowServerKey: canUseServerKey,
      existingKnownMatchIds,
      incremental: usingSharedQuota && existingKnownMatchIds.length > 0,
      existingMissingMatchIds,
      unavailableMatchIds,
      maxLookups: usingSharedQuota ? 0 : silent ? 4 : 10,
      onProgress: (msg) => {
        if (!silent && labelEl) labelEl.textContent = msg;
      },
    });

    if (result.puuid) profile.settings.puuid = result.puuid;
    if (result.currentRankId) profile.settings.currentRankId = result.currentRankId;
    if (typeof result.currentKp === 'number') profile.settings.currentKp = result.currentKp;
    profile.settings.lastSyncAt = result.syncedAt;

    if (profile.isDemoMode) {
      profile.matches = profile.matches.filter((m) => m.source !== 'demo');
      profile.isDemoMode = false;
    }

    const existingByKey = new Map();
    for (const m of profile.matches) {
      existingByKey.set(m.matchId || m.id, m);
    }

    let addedCount = 0;
    let enrichedCount = 0;

    for (const m of result.matches) {
      const key = m.matchId || m.id;
      const existing = existingByKey.get(key);
      if (!existing) {
        profile.matches.push(m);
        existingByKey.set(key, m);
        addedCount += 1;
      } else if (existing.source === 'api') {
        if (applyDetailsToMatch(existing, m)) enrichedCount += 1;
        if (m.detailUnavailable) existing.detailUnavailable = true;
      }
    }

    for (const m of profile.matches) {
      if (!m.matchId) continue;
      if (result.extraDetailsByMatchId?.has(m.matchId)) {
        if (applyDetailsToMatch(m, result.extraDetailsByMatchId.get(m.matchId))) {
          enrichedCount += 1;
        }
      }
      if (result.unavailableIds?.has(m.matchId)) {
        m.detailUnavailable = true;
      }
    }

    dismissedBannerLevel = null;
    persistAndRender();
    await checkMilestonesAndNotify(profile);

    const stillMissing = profile.matches.filter(isApiMatchIncomplete).length;
    if (!silent) {
      const parts = [];
      if (addedCount > 0) parts.push(`${addedCount} yeni maç eklendi`);
      if (enrichedCount > 0) parts.push(`${enrichedCount} maç detayı tamamlandı`);
      let summaryMsg =
        parts.length > 0
          ? `Senkronize edildi! ${parts.join(', ')} (Arşivden toplam ${result.totalFetched} maç tarandı).`
          : `Güncel! Mevcut rank/KP yenilendi (Arşivde ${result.totalFetched} maç kontrol edildi).`;

      if (stillMissing > 0 && result.rateLimited) {
        const waitSec = result.retryAfterSeconds || 60;
        summaryMsg += ` API limiti nedeniyle ${waitSec} sn sonra kalan ${stillMissing} maç otomatik tamamlanacak.`;
        scheduleAutoResume(waitSec, stillMissing, 'rate_limit');
      }

      showToast(summaryMsg, result.rateLimited ? 'warn' : 'success');
    } else if (addedCount > 0) {
      showToast(`Arka plan senkronizasyonu: ${addedCount} yeni maç eklendi.`, 'success');
    }
  } catch (err) {
    if (!silent) showToast(err.message || 'API senkronizasyonu başarısız oldu.', 'error');
  } finally {
    btn.disabled = false;
    btn.classList.remove('btn-syncing');
    if (labelEl) labelEl.textContent = t('btnSync');
  }
}

async function handleEnrichMissing(triggerBtn, { isAuto = false } = {}) {
  cancelAutoResume();
  const profile = activeProfile();
  const { riotName, riotTag, region, puuid } = profile.settings;
  const apiKey = profile.settings.apiKey || rootState.sharedApiKey;
  const canUseServerKey = getCloudConfig().hasServerHenrikKey;

  if (!riotName || !riotTag || (!apiKey && !canUseServerKey)) {
    if (!isAuto) {
      openSettingsModal();
      showToast(
        canUseServerKey
          ? 'Eksik detayları çekmek için önce Riot ID ve #TAG bilgini gir.'
          : 'Eksik detayları çekmek için önce Riot ID ve HenrikDev API anahtarını gir.',
        'warn'
      );
    }
    return;
  }

  const missingMatches = profile.matches.filter(isApiMatchIncomplete);
  if (missingMatches.length === 0) {
    if (!isAuto) showToast('Tüm API maçlarının detayları zaten dolu!', 'success');
    return;
  }

  const origHtml = triggerBtn ? triggerBtn.innerHTML : '';
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.classList.add('btn-syncing');
  }

  try {
    const res = await enrichMissingMatchesById({
      matchIds: missingMatches.map((m) => m.matchId),
      region,
      riotName,
      riotTag,
      puuid: puuid || null,
      apiKey,
      allowServerKey: canUseServerKey,
      maxLookups: !apiKey && canUseServerKey ? 3 : 12,
      delayMs: 350,
      onProgress: (msg) => {
        if (triggerBtn) triggerBtn.textContent = msg;
      },
    });

    if (res.puuid) profile.settings.puuid = res.puuid;

    let updatedCount = 0;
    let unavailableCount = 0;
    for (const m of profile.matches) {
      if (!m.matchId) continue;
      if (res.detailsByMatchId.has(m.matchId)) {
        if (applyDetailsToMatch(m, res.detailsByMatchId.get(m.matchId))) {
          updatedCount += 1;
        }
      } else if (res.unavailableIds.has(m.matchId) && !m.detailUnavailable) {
        m.detailUnavailable = true;
        unavailableCount += 1;
      }
    }

    persistAndRender();

    const stillMissing = profile.matches.filter(isApiMatchIncomplete).length;
    if (stillMissing > 0) {
      const waitSec = res.rateLimited ? res.retryAfterSeconds || 60 : 20;
      const reason = res.rateLimited ? 'rate_limit' : 'batch_cooldown';
      const prefix = updatedCount > 0 ? `${updatedCount} maç tamamlandı. ` : '';
      const limitMsg = res.rateLimited
        ? `API limiti (429) doldu; ${waitSec} sn sonra kalan ${stillMissing} maç otomatik devam edecek.`
        : `Güvenli hız için ${waitSec} sn sonra kalan ${stillMissing} maç otomatik tamamlanacak.`;
      showToast(`${prefix}${limitMsg}`, res.rateLimited ? 'warn' : 'info');
      scheduleAutoResume(waitSec, stillMissing, reason);
    } else if (updatedCount > 0) {
      showToast(`${updatedCount} maçın eksik detayları tamamlandı!`, 'success');
    } else if (unavailableCount > 0) {
      showToast(
        `${unavailableCount} eski maç HenrikDev arşivinde bulunamadı (404); tekrar sorulmamak üzere işaretlendi.`,
        'info'
      );
    } else if (res.rateLimited) {
      scheduleAutoResume(res.retryAfterSeconds || 60, missingMatches.length, 'rate_limit');
      showToast('HenrikDev API istek limiti doldu (429). Geri sayım bittiğinde otomatik devam edecek.', 'warn');
    }
  } catch (err) {
    showToast(err.message || 'Eksik detaylar çekilirken hata oluştu.', 'error');
  } finally {
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.classList.remove('btn-syncing');
      triggerBtn.innerHTML = origHtml;
    }
  }
}

function setupBackgroundSyncTimer() {
  if (backgroundSyncTimer) {
    clearInterval(backgroundSyncTimer);
    backgroundSyncTimer = null;
  }
  const profile = activeProfile();
  const mins = Number(profile.settings.autoSyncMinutes) || 0;
  if (mins > 0) {
    backgroundSyncTimer = setInterval(() => {
      if (!document.hidden) {
        handleApiSync({ silent: true });
      }
    }, mins * 60 * 1000);
  }
  const autoDot = document.getElementById('autoSyncDot');
  if (autoDot) autoDot.hidden = !(mins > 0);
}

// ==================== MONTH NAVIGATION ====================
function shiftMonth(delta) {
  viewMonth += delta;
  if (viewMonth < 0) {
    viewMonth = 11;
    viewYear -= 1;
  } else if (viewMonth > 11) {
    viewMonth = 0;
    viewYear += 1;
  }
  renderAll();
}

// ==================== EVENT WIRING ====================
function bindEvents() {
  // View tabs
  document.querySelectorAll('.nav-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      switchView(tab.dataset.view);
    });
  });

  // Welcome Hero: Instant Quick-Start Onboarding
  document.getElementById('btnDismissWelcome')?.addEventListener('click', () => {
    welcomeDismissed = true;
    renderWelcomeHero(activeProfile());
  });

  document.getElementById('btnQuickCloudAuth')?.addEventListener('click', () => {
    openAuthModal();
  });

  document.getElementById('quickConnectForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const isTr = getLang() === 'tr';
    let rName = document.getElementById('quickRiotName').value.trim();
    let rTag = document.getElementById('quickRiotTag').value.trim().replace(/^#/, '');
    if (rName.includes('#') && !rTag) {
      const idx = rName.lastIndexOf('#');
      rTag = rName.slice(idx + 1).trim();
      rName = rName.slice(0, idx).trim();
    }
    if (!rName || !rTag) {
      showToast(
        isTr
          ? 'Riot ID ve #TAG bilgini gir (ör. Oyuncu ve TR1).'
          : 'Enter both your Riot ID and #TAG (e.g. Player and EUW).',
        'warn'
      );
      return;
    }

    const profile = activeProfile();
    profile.matches = profile.matches.filter((m) => m.source !== 'demo');
    profile.isDemoMode = false;
    profile.settings.riotName = rName;
    profile.settings.riotTag = rTag;
    profile.settings.region = document.getElementById('quickRegion')?.value || 'eu';
    profile.settings.dailyGoal = Math.max(
      5,
      Number(document.getElementById('quickDailyGoal')?.value) || 25
    );
    profile.settings.puuid = null;
    if (!profile.label || profile.label === 'Ana Hesap') {
      profile.label = `${rName}#${rTag}`;
    }

    welcomeDismissed = true;
    dismissedBannerLevel = null;
    persistAndRender();

    const apiKey = profile.settings.apiKey || rootState.sharedApiKey;
    const canUseServerKey = getCloudConfig().hasServerHenrikKey;
    if (apiKey || canUseServerKey) {
      await handleApiSync({ silent: false });
    } else {
      openSettingsModal();
      const detailsEl = document.getElementById('byokApiDetails');
      if (detailsEl) detailsEl.open = true;
      document.getElementById('setApiKey')?.focus();
      showToast(
        isTr
          ? `${rName}#${rTag} kaydedildi! Maçları otomatik çekmek için ücretsiz HenrikDev API anahtarını ekle ya da kapatıp manuel maç gir.`
          : `${rName}#${rTag} saved! Add your free HenrikDev API key to auto-sync, or close and add matches manually.`,
        'info'
      );
    }
  });

  // Language Toggle (TR <-> EN)
  document.getElementById('btnLangToggle').addEventListener('click', () => {
    const next = getLang() === 'tr' ? 'en' : 'tr';
    rootState.lang = next;
    setLang(next);
    populateSelects();
    persistAndRender();
  });

  // Profile Pill Popover & Menu Actions
  document.getElementById('profileMenuBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    closeSeasonPopover();
    const popover = document.getElementById('profilePopover');
    const btn = document.getElementById('profileMenuBtn');
    const nextHidden = !popover.hidden;
    popover.hidden = nextHidden;
    btn.setAttribute('aria-expanded', String(!nextHidden));
  });

  // Season Pill Popover & Selection
  document.getElementById('seasonMenuBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    closeProfilePopover();
    const popover = document.getElementById('seasonPopover');
    const btn = document.getElementById('seasonMenuBtn');
    const nextHidden = !popover.hidden;
    popover.hidden = nextHidden;
    btn.setAttribute('aria-expanded', String(!nextHidden));
  });

  document.getElementById('seasonPopover').addEventListener('click', (e) => {
    const row = e.target.closest('[data-select-season]');
    if (!row) return;
    selectedSeason = row.dataset.selectSeason || 'all';
    closeSeasonPopover();
    renderAll();
  });

  document.addEventListener('click', (e) => {
    const profWrap = document.getElementById('profileMenuWrap');
    if (profWrap && !profWrap.contains(e.target)) {
      closeProfilePopover();
    }
    const seasonWrap = document.getElementById('seasonMenuWrap');
    if (seasonWrap && !seasonWrap.contains(e.target)) {
      closeSeasonPopover();
    }
  });

  const handleProfileListInteraction = (e) => {
    const delBtn = e.target.closest('[data-delete-profile-id]');
    if (delBtn) {
      e.stopPropagation();
      handleDeleteProfileById(delBtn.dataset.deleteProfileId);
      return;
    }

    const addBtn = e.target.closest('[data-open-new-profile]');
    if (addBtn) {
      openNewProfileModal();
      return;
    }

    const row = e.target.closest('[data-select-profile-id]');
    if (row) {
      const nextId = row.dataset.selectProfileId;
      if (nextId !== rootState.activeProfileId) {
        cancelAutoResume();
        rootState.activeProfileId = nextId;
        dismissedBannerLevel = null;
        persistAndRender();
        setupBackgroundSyncTimer();
        if (!document.getElementById('settingsModal').hidden) {
          openSettingsModal();
        }
      }
      closeProfilePopover();
    }
  };

  document.getElementById('profilePopover').addEventListener('click', handleProfileListInteraction);
  document.getElementById('settingsProfileList').addEventListener('click', handleProfileListInteraction);

  // New Profile Modal presets & submit
  document.getElementById('newProfPresets').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-prof-preset]');
    if (!chip) return;
    const input = document.getElementById('newProfName');
    input.value = chip.dataset.profPreset;
    input.focus();
  });

  document.getElementById('profileForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const label = document.getElementById('newProfName').value.trim();
    if (!label) return;

    cancelAutoResume();
    const prof = createProfile(rootState, label, { withDemo: false });
    prof.settings.currentRankId = Number(document.getElementById('newProfRank').value) || 19;
    prof.settings.currentKp = 0;
    prof.settings.dailyGoal = Math.max(5, Number(document.getElementById('newProfGoal').value) || 25);
    prof.settings.riotName = document.getElementById('newProfRiotName').value.trim();
    prof.settings.riotTag = document.getElementById('newProfRiotTag').value.trim().replace(/^#/, '');

    dismissedBannerLevel = null;
    closeModal('profileModal');
    persistAndRender();
    setupBackgroundSyncTimer();
    if (!document.getElementById('settingsModal').hidden) {
      openSettingsModal();
    }
    showToast(`"${label}" profili oluşturuldu.`, 'success');
  });

  // Topbar buttons
  document.getElementById('btnAddMatch')?.addEventListener('click', () => {
    openMatchModal({ date: selectedDate });
  });
  document.getElementById('btnSettings').addEventListener('click', openSettingsModal);
  document.getElementById('btnSync').addEventListener('click', () => handleApiSync({ silent: false }));

  // Share PNG Card: preview first, then download or send to Discord
  let shareCardData = null;
  let sharePreviewUrl = null;

  document.getElementById('btnShareCard').addEventListener('click', async () => {
    try {
      shareCardData = await buildShareCard({
        profile: activeProfile(),
        viewYear,
        viewMonth,
        scope: analyticsScope,
        selectedSeason,
      });
      if (sharePreviewUrl) URL.revokeObjectURL(sharePreviewUrl);
      sharePreviewUrl = URL.createObjectURL(shareCardData.blob);
      document.getElementById('sharePreviewImg').src = sharePreviewUrl;
      document.getElementById('shareModal').hidden = false;
    } catch (err) {
      showToast(err.message || 'KP Performans Kartı oluşturulamadı.', 'error');
    }
  });

  document.getElementById('btnShareDownload').addEventListener('click', () => {
    if (!shareCardData) return;
    downloadShareBlob(shareCardData);
    showToast(t('shareGenerated'), 'success');
  });

  document.getElementById('btnShareDiscord').addEventListener('click', async () => {
    if (!shareCardData) return;
    const webhookUrl = (activeProfile().settings.discordWebhookUrl || '').trim();
    if (!webhookUrl) {
      showToast(t('shareNoWebhook'), 'warn');
      return;
    }
    const btn = document.getElementById('btnShareDiscord');
    const label = btn.querySelector('[data-i18n]');
    const prevText = label.textContent;
    btn.disabled = true;
    label.textContent = t('shareSending');
    try {
      await sendDiscordImage({
        webhookUrl,
        blob: shareCardData.blob,
        filename: shareCardData.filename,
      });
      showToast(t('shareDiscordSent'), 'success');
    } catch (err) {
      showToast(err.message || 'Discord gönderimi başarısız.', 'error');
    } finally {
      btn.disabled = false;
      label.textContent = prevText;
    }
  });

  document.getElementById('btnShareCopy').addEventListener('click', async () => {
    if (!shareCardData) return;
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('unsupported');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': shareCardData.blob })]);
      showToast(t('shareCopied'), 'success');
    } catch (err) {
      showToast(t('shareCopyFail'), 'warn');
    }
  });

  const nativeShareBtn = document.getElementById('btnShareNative');
  const canNativeShare = (() => {
    try {
      return Boolean(
        navigator.share &&
          navigator.canShare &&
          navigator.canShare({ files: [new File([new Blob()], 'a.png', { type: 'image/png' })] })
      );
    } catch (e) {
      return false;
    }
  })();
  if (canNativeShare) nativeShareBtn.hidden = false;
  nativeShareBtn.addEventListener('click', async () => {
    if (!shareCardData) return;
    try {
      const file = new File([shareCardData.blob], shareCardData.filename, { type: 'image/png' });
      await navigator.share({ files: [file], title: 'KP // PROTOCOL' });
    } catch (err) {
      if (err?.name !== 'AbortError') showToast(err.message || 'Paylaşım başarısız.', 'error');
    }
  });

  // Free the preview image when the modal is closed (X, backdrop or Escape)
  new MutationObserver(() => {
    if (document.getElementById('shareModal').hidden && sharePreviewUrl) {
      URL.revokeObjectURL(sharePreviewUrl);
      sharePreviewUrl = null;
      shareCardData = null;
    }
  }).observe(document.getElementById('shareModal'), { attributes: true, attributeFilter: ['hidden'] });

  // Backfill / Dismiss / Cancel auto-resume
  document.addEventListener('click', (e) => {
    const cancelBtn = e.target.closest('[data-cancel-enrich]');
    if (cancelBtn) {
      cancelAutoResume();
      renderAll();
      showToast('Otomatik tamamlama durduruldu.', 'info');
      return;
    }
    const dismissBtn = e.target.closest('[data-dismiss-missing]');
    if (dismissBtn) {
      const profile = activeProfile();
      let dismissedCount = 0;
      for (const m of profile.matches) {
        if (isApiMatchIncomplete(m)) {
          m.detailUnavailable = true;
          dismissedCount += 1;
        }
      }
      if (dismissedCount > 0) {
        cancelAutoResume();
        persistAndRender();
        const isTr = getLang() === 'tr';
        showToast(
          isTr
            ? 'Eksik arşiv maçları yoksayıldı ve buluta kaydedildi.'
            : 'Missing archived matches dismissed and saved to cloud.',
          'info'
        );
      }
      return;
    }
    const enrichBtn = e.target.closest('[data-enrich-missing]');
    if (!enrichBtn) return;
    handleEnrichMissing(enrichBtn);
  });

  // Demo clear button (optional legacy hook)
  document.getElementById('btnClearDemo')?.addEventListener('click', () => {
    const profile = activeProfile();
    profile.matches = profile.matches.filter((m) => m.source !== 'demo');
    profile.isDemoMode = false;
    welcomeDismissed = true;
    dismissedBannerLevel = null;
    persistAndRender();
    showToast('Örnek veriler temizlendi. Kendi KP yolculuğuna başlayabilirsin!', 'success');
  });

  // Status banner dismiss
  document.getElementById('statusBanner').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dismiss-banner]');
    if (!btn) return;
    dismissedBannerLevel = btn.dataset.dismissBanner;
    renderStatusBanner(activeProfile(), dismissedBannerLevel);
  });

  // Inline Target Rank dropdown on front-and-center Target Rank Road Strip
  document.getElementById('targetRankPanel')?.addEventListener('change', (e) => {
    const sel = e.target.closest('#inlineTargetRankSelect');
    if (!sel) return;
    const nextRankId = Number(sel.value);
    if (!nextRankId) return;
    const profile = activeProfile();
    profile.settings.targetRankId = nextRankId;
    persistAndRender();
    const tgtRank = getRankById(nextRankId);
    showToast(
      getLang() === 'tr'
        ? `Hedef rank "${getRankLabel(tgtRank)}" olarak güncellendi.`
        : `Target rank updated to "${getRankLabel(tgtRank)}".`,
      'success'
    );
  });

  // Calendar & Analytics month navigation
  document.getElementById('btnPrevMonth').addEventListener('click', () => shiftMonth(-1));
  document.getElementById('btnNextMonth').addEventListener('click', () => shiftMonth(1));
  document.getElementById('btnJumpToday').addEventListener('click', () => {
    const dt = new Date();
    viewYear = dt.getFullYear();
    viewMonth = dt.getMonth();
    selectedDate = getTodayKey();
    renderAll();
  });

  document.getElementById('btnAnalyticsPrevMonth').addEventListener('click', () => shiftMonth(-1));
  document.getElementById('btnAnalyticsNextMonth').addEventListener('click', () => shiftMonth(1));

  document.querySelectorAll('[data-chart-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      chartMode = btn.dataset.chartMode;
      document.querySelectorAll('[data-chart-mode]').forEach((b) => {
        b.classList.toggle('active', b.dataset.chartMode === chartMode);
      });
      renderAll();
    });
  });

  document.querySelectorAll('[data-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      analyticsScope = btn.dataset.scope;
      selectedSeason = 'all';
      document.querySelectorAll('[data-scope]').forEach((b) => {
        b.classList.toggle('active', b.dataset.scope === analyticsScope);
      });
      renderAll();
    });
  });

  const anaSubTabs = document.getElementById('analyticsSubTabs');
  if (anaSubTabs) {
    anaSubTabs.addEventListener('click', (e) => {
      const tabBtn = e.target.closest('[data-ana-tab]');
      if (!tabBtn) return;
      analyticsSubTab = tabBtn.dataset.anaTab || 'overview';
      anaSubTabs.querySelectorAll('[data-ana-tab]').forEach((b) => {
        const active = b.dataset.anaTab === analyticsSubTab;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      document.querySelectorAll('[data-ana-pane]').forEach((pane) => {
        pane.hidden = pane.dataset.anaPane !== analyticsSubTab;
      });
    });
  }

  // Calendar day selection
  document.getElementById('calendarGrid').addEventListener('click', (e) => {
    const cell = e.target.closest('.cal-day[data-date]');
    if (!cell || cell.disabled || cell.classList.contains('is-future') || cell.dataset.date > getTodayKey()) return;
    selectedDate = cell.dataset.date;
    const profile = activeProfile();
    renderCalendar(profile, viewYear, viewMonth, selectedDate);
    renderDayDetail(profile, selectedDate, { autoResumeState });
  });

  // Day Detail actions
  document.getElementById('dayDetailPanel').addEventListener('click', (e) => {
    const profile = activeProfile();
    const addBtn = e.target.closest('[data-add-for-date]');
    if (addBtn) {
      openMatchModal({ date: addBtn.dataset.addForDate });
      return;
    }

    const editBtn = e.target.closest('[data-edit-match]');
    if (editBtn) {
      const m = profile.matches.find((item) => item.id === editBtn.dataset.editMatch);
      if (m) openMatchModal({ editMatch: m });
      return;
    }

    const delBtn = e.target.closest('[data-delete-match]');
    if (delBtn) {
      const id = delBtn.dataset.deleteMatch;
      const idx = profile.matches.findIndex((item) => item.id === id);
      if (idx === -1) return;
      const removed = profile.matches[idx];
      if (removed.source === 'api') return;
      profile.matches.splice(idx, 1);
      persistAndRender();
      showToast('Maç silindi.', 'info', {
        actionLabel: 'Geri Al',
        onAction: () => {
          profile.matches.splice(idx, 0, removed);
          persistAndRender();
        },
      });
    }
  });

  // Match Tag chips
  document.getElementById('matchTagChips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-tag-id]');
    if (!chip) return;
    const id = chip.dataset.tagId;
    if (selectedMatchTags.has(id)) selectedMatchTags.delete(id);
    else selectedMatchTags.add(id);
    renderTagChipsPicker();
  });

  // Modal close buttons & backdrop clicks
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.hidden = true;
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeProfilePopover();
      closeSeasonPopover();
      closeModal('matchModal');
      closeModal('settingsModal');
      closeModal('profileModal');
      closeModal('authModal');
      closeModal('shareModal');
    }
  });

  // Cloud Auth modal wiring
  document.getElementById('btnCloudAuth').addEventListener('click', () => openAuthModal());
  document.getElementById('btnOpenAuthFromSettings').addEventListener('click', () => {
    closeModal('settingsModal');
    openAuthModal();
  });

  document.querySelectorAll('.auth-tab[data-auth-mode]').forEach((tab) => {
    tab.addEventListener('click', () => setAuthMode(tab.dataset.authMode));
  });

  const handleOAuthClick = async (provider, btnId) => {
    const isTr = getLang() === 'tr';
    const btn = document.getElementById(btnId);
    if (btn) btn.disabled = true;
    setAuthInlineMsg('');
    try {
      await signInWithOAuthProvider(provider);
    } catch (err) {
      setAuthInlineMsg(formatAuthError(err, isTr), 'error');
      if (btn) btn.disabled = false;
    }
  };
  document.getElementById('btnOAuthDiscord')?.addEventListener('click', () =>
    handleOAuthClick('discord', 'btnOAuthDiscord')
  );
  document.getElementById('btnOAuthGoogle')?.addEventListener('click', () =>
    handleOAuthClick('google', 'btnOAuthGoogle')
  );

  document.getElementById('authEmailForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const isTr = getLang() === 'tr';
    const cfg = getCloudConfig();
    if (!cfg.configured) {
      setAuthInlineMsg(
        isTr
          ? 'Supabase URL/anahtarı bulunamadı. Lütfen .env yapılandırmasını kontrol et.'
          : 'Supabase configuration is not available in /api/config.',
        'error'
      );
      return;
    }

    const email = document.getElementById('authEmailInput').value.trim();
    const password = document.getElementById('authPasswordInput').value;
    const submitBtn = document.getElementById('btnAuthSubmit');
    submitBtn.disabled = true;
    setAuthInlineMsg('');

    try {
      if (authMode === 'signup') {
        const res = await signUpWithPassword(email, password);
        if (res.alreadyRegistered) {
          setAuthMode('signin');
          setAuthInlineMsg(
            isTr
              ? 'Bu e-posta adresi zaten kayıtlı! "Giriş Yap" sekmesinden mevcut şifrenle giriş yapabilirsin.'
              : 'This email is already registered! Switch to Sign In and use your existing password.',
            'error'
          );
        } else if (res.needsEmailConfirm) {
          setAuthInlineMsg(
            isTr
              ? 'Hesap oluşturuldu! Giriş yapabilmek için e-postana gönderilen doğrulama bağlantısına tıkla (Spam klasörünü de kontrol et).'
              : 'Account created! Check your email inbox (and Spam folder) and click the confirmation link to finish signing in.',
            'success'
          );
        } else if (res.user) {
          await reconcileCloudOnSignIn(res.user);
          closeModal('authModal');
        }
      } else {
        const res = await signInWithPassword(email, password);
        if (res.user) {
          await reconcileCloudOnSignIn(res.user);
          closeModal('authModal');
        }
      }
    } catch (err) {
      setAuthInlineMsg(formatAuthError(err, isTr), 'error');
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById('btnMagicLink').addEventListener('click', async () => {
    const isTr = getLang() === 'tr';
    const email = document.getElementById('authEmailInput').value.trim();
    if (!email) {
      setAuthInlineMsg(
        isTr ? 'Önce e-posta adresini gir.' : 'Enter your email address first.',
        'error'
      );
      return;
    }
    try {
      await signInWithMagicLink(email);
      setAuthInlineMsg(
        isTr
          ? 'Tek tıkla giriş bağlantısı e-posta kutuna gönderildi!'
          : 'Magic link sent! Check your email inbox.',
        'success'
      );
    } catch (err) {
      setAuthInlineMsg(formatAuthError(err, isTr), 'error');
    }
  });

  document.getElementById('setPasswordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const isTr = getLang() === 'tr';
    const msgEl = document.getElementById('setPasswordMsg');
    const input = document.getElementById('newPasswordInput');
    const btn = document.getElementById('btnSetPassword');
    const showMsg = (text, type) => {
      msgEl.hidden = false;
      msgEl.textContent = text;
      msgEl.className = `auth-inline-msg ${type === 'error' ? 'is-error' : 'is-success'}`;
    };
    if (!getCloudUser()) {
      showMsg(isTr ? 'Önce giriş yapmalısın.' : 'Please sign in first.', 'error');
      return;
    }
    const pwd = input.value;
    if (pwd.length < 6) {
      showMsg(isTr ? 'Şifre en az 6 karakter olmalı.' : 'Password must be at least 6 characters.', 'error');
      return;
    }
    btn.disabled = true;
    try {
      await updateCloudPassword(pwd);
      input.value = '';
      showMsg(
        isTr
          ? 'Şifren kaydedildi! Artık telefonda "Giriş Yap" sekmesinden e-posta + bu şifreyle girebilirsin.'
          : 'Password saved! You can now sign in on other devices with email + this password.',
        'success'
      );
    } catch (err) {
      showMsg(formatAuthError(err, isTr), 'error');
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('btnForgotPassword').addEventListener('click', async () => {
    const isTr = getLang() === 'tr';
    const email = document.getElementById('authEmailInput').value.trim();
    if (!email) {
      setAuthInlineMsg(isTr ? 'Önce e-posta adresini gir.' : 'Enter your email address first.', 'error');
      return;
    }
    try {
      await sendPasswordResetEmail(email);
      setAuthInlineMsg(
        isTr
          ? 'Şifre belirleme bağlantısı e-postana gönderildi (Spam klasörünü de kontrol et). Bağlantıya tıklayınca siteye dönüp yeni şifreni belirleyebilirsin.'
          : 'Password setup link sent (check Spam too). Click it to return here and set a new password.',
        'success'
      );
    } catch (err) {
      setAuthInlineMsg(formatAuthError(err, isTr), 'error');
    }
  });

  document.getElementById('btnCloudSyncNow').addEventListener('click', async () => {
    const user = getCloudUser();
    if (!user) return;
    const isTr = getLang() === 'tr';
    try {
      await pushCloudState(user.id, rootState, { forceFull: true });
      showToast(isTr ? 'Veriler Supabase bulutuna kaydedildi!' : 'Saved to Supabase Cloud!', 'success');
    } catch (err) {
      showToast(err?.message || 'Bulut kaydı başarısız.', 'error');
    }
  });

  document.getElementById('btnCloudSignOut').addEventListener('click', async () => {
    const isTr = getLang() === 'tr';
    try {
      await signOutCloud();
      lastSyncedUserId = null;
      myPublicSnapshot = null;
      mySquads = [];
      activeSquadId = null;
      renderAll();
      showToast(isTr ? 'Bulut oturumundan çıkış yapıldı.' : 'Signed out of Supabase Cloud.', 'info');
    } catch (err) {
      showToast(err?.message || 'Çıkış yapılamadı.', 'error');
    }
  });

  // Squad & Public Profile interactive wiring
  const viewSquadEl = document.getElementById('viewSquad');
  if (viewSquadEl) {
    viewSquadEl.addEventListener('click', async (e) => {
      if (e.target.closest('[data-open-auth-modal]')) {
        openAuthModal();
        return;
      }

      const copyBtn = e.target.closest('[data-copy-text]');
      if (copyBtn) {
        await copyTextWithToast(copyBtn.dataset.copyText || '');
        return;
      }

      const prevBtn = e.target.closest('[data-preview-slug]');
      if (prevBtn) {
        openPublicProfileSlug(prevBtn.dataset.previewSlug);
        return;
      }

      const selectSquadBtn = e.target.closest('[data-select-squad]');
      if (selectSquadBtn) {
        activeSquadId = selectSquadBtn.dataset.selectSquad;
        renderAll();
        return;
      }

      const sortBtn = e.target.closest('[data-squad-sort]');
      if (sortBtn) {
        squadSortBy = sortBtn.dataset.squadSort || 'week_kp';
        renderAll();
        return;
      }

      if (e.target.closest('#btnClearPubSearch')) {
        await runPublicProfileSearch('');
        return;
      }

      if (e.target.closest('#btnRefreshSquads')) {
        await loadSquadAndSnapshotData();
        return;
      }

      const leaveBtn = e.target.closest('[data-leave-squad]');
      if (leaveBtn) {
        const sqId = leaveBtn.dataset.leaveSquad;
        const isTr = getLang() === 'tr';
        leaveBtn.disabled = true;
        try {
          await leaveSquad(sqId);
          await loadSquadAndSnapshotData({ refreshSnapshot: false });
          showToast(isTr ? 'Ekipten ayrıldın.' : 'Left the squad.', 'info');
        } catch (err) {
          showToast(formatSquadRpcError(err), 'error');
        }
      }
    });

    viewSquadEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (e.target.id === 'publicSearchForm') {
        const q = (document.getElementById('publicSearchInput')?.value || '').trim();
        if (q.length === 1) {
          showToast(t('pubSearchMinChars'), 'warn');
          return;
        }
        await runPublicProfileSearch(q);
        return;
      }

      const user = getCloudUser();
      const isTr = getLang() === 'tr';
      if (!user) {
        openAuthModal();
        return;
      }

      if (e.target.id === 'publicProfileForm') {
        const isPublic = Boolean(document.getElementById('togglePublicProfile')?.checked);
        const rawSlug = document.getElementById('publicSlugInput')?.value || '';
        const slug = sanitizePublicSlug(rawSlug, String(user.id).slice(0, 4));
        const btn = document.getElementById('btnSavePublicProfile');
        if (btn) btn.disabled = true;
        try {
          const payload = buildPublicSnapshotPayload(activeProfile(), user, { slug, isPublic });
          myPublicSnapshot = await upsertPublicSnapshot(payload);
          renderAll();
          showToast(
            isPublic
              ? isTr
                ? `Profilin @${myPublicSnapshot.slug} olarak yayınlandı!`
                : `Public profile live as @${myPublicSnapshot.slug}!`
              : isTr
              ? 'Profil ayarların kaydedildi (gizli mod).'
              : 'Profile settings saved (private).',
            'success'
          );
        } catch (err) {
          const msg = String(err?.message || '');
          if (msg.toLowerCase().includes('duplicate') || msg.toLowerCase().includes('unique')) {
            showToast(
              isTr ? 'Bu kullanıcı adı başka biri tarafından kullanılıyor. Farklı bir isim dene.' : 'That handle is already taken. Try another.',
              'error'
            );
          } else {
            showToast(err?.message || 'Profil kaydedilemedi.', 'error');
          }
        } finally {
          if (btn) btn.disabled = false;
        }
        return;
      }

      if (e.target.id === 'createSquadForm') {
        const name = document.getElementById('createSquadNameInput')?.value.trim() || '';
        if (name.length < 2) return;
        try {
          await syncPublicSnapshotInBackground({ ensureCreated: true });
          const created = await createSquad(name);
          if (created?.id) activeSquadId = created.id;
          await loadSquadAndSnapshotData({ refreshSnapshot: false });
          showToast(
            isTr
              ? `"${created?.name || name}" ekibi kuruldu! Davet kodu: ${created?.invite_code || ''}`
              : `Squad "${created?.name || name}" created! Invite code: ${created?.invite_code || ''}`,
            'success'
          );
        } catch (err) {
          showToast(formatSquadRpcError(err), 'error');
        }
        return;
      }

      if (e.target.id === 'joinSquadForm') {
        const code = (document.getElementById('joinSquadCodeInput')?.value || '').trim().toUpperCase();
        if (!code) return;
        try {
          await syncPublicSnapshotInBackground({ ensureCreated: true });
          const joined = await joinSquadByCode(code);
          if (joined?.id) activeSquadId = joined.id;
          await loadSquadAndSnapshotData({ refreshSnapshot: false });
          showToast(
            isTr ? `"${joined?.name || code}" ekibine katıldın!` : `Joined "${joined?.name || code}"!`,
            'success'
          );
        } catch (err) {
          showToast(formatSquadRpcError(err), 'error');
        }
      }
    });
  }

  const pubViewEl = document.getElementById('publicProfileView');
  if (pubViewEl) {
    pubViewEl.addEventListener('click', (e) => {
      if (e.target.closest('#btnExitPublicProfile')) {
        exitPublicProfileView();
      }
    });
  }

  // Match modal result toggle & KP presets
  document.getElementById('resultToggle').addEventListener('click', (e) => {
    const btn = e.target.closest('.res-btn');
    if (!btn) return;
    setResultToggle(btn.dataset.result, true);
  });

  document.getElementById('kpPresets').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-kp-preset]');
    if (!chip) return;
    document.getElementById('matchKpInput').value = chip.dataset.kpPreset;
  });

  // Match form submit
  document.getElementById('matchForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const profile = activeProfile();
    const editId = document.getElementById('matchEditId').value;
    const prevIdx = editId ? profile.matches.findIndex((m) => m.id === editId) : -1;
    const prevMatch = prevIdx !== -1 ? profile.matches[prevIdx] : null;

    // API-verified match: only allow updating coaching tags & short note; stats remain immutable
    if (prevMatch && prevMatch.source === 'api') {
      profile.matches[prevIdx] = {
        ...prevMatch,
        tags: Array.from(selectedMatchTags),
        note: document.getElementById('matchNoteInput').value.trim(),
      };
      dismissedBannerLevel = null;
      closeModal('matchModal');
      persistAndRender();
      showToast(
        getLang() === 'tr' ? 'Maç etiketleri ve notu güncellendi.' : 'Match tags & note updated.',
        'success'
      );
      return;
    }

    const chosenDate = document.getElementById('matchDateInput').value;
    if (chosenDate > getTodayKey()) {
      showToast('Bulunduğumuz günden sonraki günler için maç eklenemez.', 'warn');
      return;
    }

    if (!editId && profile.matches.some((m) => m.date === chosenDate && m.source === 'api')) {
      showToast(t('apiDayLockedToast'), 'warn');
      return;
    }

    let kpVal = Number(document.getElementById('matchKpInput').value);

    if (selectedMatchResult === 'win' && kpVal < 0) kpVal = Math.abs(kpVal);
    if (selectedMatchResult === 'loss' && kpVal > 0) kpVal = -Math.abs(kpVal);

    const matchPayload = {
      id: editId || `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      date: chosenDate,
      time: document.getElementById('matchTimeInput').value || '20:00',
      kp: kpVal,
      result: selectedMatchResult,
      map: document.getElementById('matchMapSelect').value,
      agent: document.getElementById('matchAgentSelect').value,
      score: document.getElementById('matchScoreInput').value.trim(),
      kda: document.getElementById('matchKdaInput').value.trim(),
      tags: Array.from(selectedMatchTags),
      note: document.getElementById('matchNoteInput').value.trim(),
      source: 'manual',
      matchId: null,
    };

    if (prevMatch) {
      profile.matches[prevIdx] = {
        ...prevMatch,
        ...matchPayload,
        source: prevMatch.source || 'manual',
        matchId: prevMatch.matchId || null,
        detailUnavailable: false,
      };
      showToast('Maç güncellendi.', 'success');
    } else {
      profile.matches.push(matchPayload);
      const shouldUpdateRank = document.getElementById('matchUpdateRank').checked;
      profile.settings.autoUpdateRank = shouldUpdateRank;
      if (shouldUpdateRank) {
        const updated = applyKpDeltaToRank(
          profile.settings.currentRankId,
          profile.settings.currentKp,
          kpVal
        );
        profile.settings.currentRankId = updated.currentRankId;
        profile.settings.currentKp = updated.currentKp;
      }
      showToast(
        `Maç kaydedildi (${kpVal > 0 ? `+${kpVal}` : kpVal} KP).`,
        kpVal >= 0 ? 'success' : 'warn'
      );
    }

    selectedDate = matchPayload.date;
    const [y, m] = matchPayload.date.split('-').map(Number);
    viewYear = y;
    viewMonth = m - 1;
    dismissedBannerLevel = null;

    closeModal('matchModal');
    persistAndRender();
    await checkMilestonesAndNotify(profile);
  });

  // Profile actions inside Settings
  document.getElementById('btnRenameProfile').addEventListener('click', () => {
    const profile = activeProfile();
    const nextName = document.getElementById('setProfileName').value.trim();
    if (renameProfile(rootState, profile.id, nextName)) {
      persistAndRender();
      showToast(`Profil adı "${nextName}" olarak güncellendi.`, 'success');
    }
  });

  document.getElementById('btnNewProfile').addEventListener('click', () => {
    openNewProfileModal();
  });

  // Request Browser Notification permission on checkbox enable
  document.getElementById('setNotifications').addEventListener('change', async (e) => {
    if (!e.target.checked) return;
    if (typeof Notification === 'undefined') {
      e.target.checked = false;
      showToast('Bu tarayıcı masaüstü bildirimlerini desteklemiyor.', 'warn');
      return;
    }
    if (Notification.permission === 'default') {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        e.target.checked = false;
        showToast('Bildirim izni verilmedi.', 'warn');
      }
    } else if (Notification.permission === 'denied') {
      e.target.checked = false;
      showToast('Tarayıcı ayarlarından bildirim izni engellenmiş.', 'warn');
    }
  });

  // Send Discord summary manually
  document.getElementById('btnSendDiscordNow').addEventListener('click', async () => {
    const profile = activeProfile();
    const webhookUrl = document.getElementById('setDiscordWebhook').value.trim();
    if (!webhookUrl) {
      showToast('Önce Discord Webhook URL\'sini gir.', 'warn');
      return;
    }
    profile.settings.discordWebhookUrl = webhookUrl;
    saveRootState(rootState);

    try {
      await sendDiscordWebhook({
        webhookUrl,
        embed: buildDiscordEmbed(profile),
      });
      showToast('Günlük KP özeti Discord\'a gönderildi!', 'success');
    } catch (err) {
      showToast(err.message || 'Discord gönderimi başarısız oldu.', 'error');
    }
  });

  // Send demo desktop notification
  document.getElementById('btnTestNotification').addEventListener('click', async () => {
    const isTr = getLang() === 'tr';
    if (typeof Notification === 'undefined') {
      showToast(
        isTr
          ? 'Tarayıcın masaüstü bildirimlerini desteklemiyor.'
          : 'Your browser does not support desktop notifications.',
        'warn'
      );
      return;
    }

    let perm = Notification.permission;
    if (perm === 'default') {
      perm = await Notification.requestPermission();
    }

    if (perm !== 'granted') {
      showToast(
        isTr
          ? 'Tarayıcı bildirim izni verilmedi. Adres çubuğundan izin verebilirsin.'
          : 'Notification permission denied. Please allow notifications in your browser settings.',
        'warn'
      );
      return;
    }

    const profile = activeProfile();
    const goal = Number(profile.settings.dailyGoal) || 25;
    const stopLoss = Math.abs(Number(profile.settings.stopLossLimit) || 40);

    try {
      new Notification(
        isTr ? 'KP // PROTOCOL — Deneme Bildirimi' : 'KP // PROTOCOL — Test Notification',
        {
          body: isTr
            ? `Bildirimler aktif! Günlük hedefin +${goal} KP, stop-loss limitin -${stopLoss} KP.`
            : `Notifications are active! Daily goal: +${goal} KP, stop-loss limit: -${stopLoss} KP.`,
          tag: 'kp-protocol-demo-notification',
        }
      );

      document.getElementById('setNotifications').checked = true;
      profile.settings.notificationsEnabled = true;
      saveRootState(rootState);

      showToast(
        isTr ? 'Deneme bildirimi gönderildi!' : 'Test notification sent!',
        'success'
      );
    } catch (err) {
      showToast(
        err?.message || (isTr ? 'Bildirim gönderilemedi.' : 'Failed to send notification.'),
        'error'
      );
    }
  });

  // Settings form submit
  document.getElementById('settingsForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const profile = activeProfile();
    const nextName = document.getElementById('setRiotName').value.trim();
    const nextTag = document.getElementById('setRiotTag').value.trim().replace(/^#/, '');
    const nextRegion = document.getElementById('setRegion').value;
    if (
      nextName !== profile.settings.riotName ||
      nextTag !== profile.settings.riotTag ||
      nextRegion !== profile.settings.region
    ) {
      profile.settings.puuid = null;
    }

    const profLabel = document.getElementById('setProfileName').value.trim();
    if (profLabel) profile.label = profLabel;

    profile.settings.dailyGoal = Math.max(5, Number(document.getElementById('setDailyGoal').value) || 25);
    profile.settings.stopLossLimit = Math.max(10, Math.abs(Number(document.getElementById('setStopLoss').value) || 30));
    profile.settings.currentRankId = Number(document.getElementById('setRankSelect').value);
    profile.settings.currentKp = Math.max(0, Number(document.getElementById('setCurrentKp').value) || 0);
    profile.settings.targetRankId = Number(document.getElementById('setTargetRankSelect').value);
    profile.settings.riotName = nextName;
    profile.settings.riotTag = nextTag;
    profile.settings.region = nextRegion;

    const apiKey = document.getElementById('setApiKey').value.trim();
    profile.settings.apiKey = apiKey;
    if (apiKey) rootState.sharedApiKey = apiKey;

    profile.settings.autoSyncMinutes = Number(document.getElementById('setAutoSync').value) || 0;
    profile.settings.notificationsEnabled = document.getElementById('setNotifications').checked;
    profile.settings.discordWebhookUrl = document.getElementById('setDiscordWebhook').value.trim();
    profile.settings.discordAutoSendOnGoal = document.getElementById('setDiscordAutoGoal').checked;

    dismissedBannerLevel = null;
    closeModal('settingsModal');
    persistAndRender();
    setupBackgroundSyncTimer();
    showToast('Ayarlar kaydedildi.', 'success');
  });

  // Export JSON (active profile)
  document.getElementById('btnExportJson').addEventListener('click', () => {
    const profile = activeProfile();
    const safeExport = {
      exportedAt: new Date().toISOString(),
      profileLabel: profile.label,
      settings: {
        ...profile.settings,
        apiKey: '',
        discordWebhookUrl: '',
      },
      matches: profile.matches,
    };
    const blob = new Blob([JSON.stringify(safeExport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `val-kp-backup-${getTodayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Yedek dosyası indirildi (API anahtarı ve Webhook URL hariç tutuldu).', 'success');
  });

  // Import JSON into active profile
  document.getElementById('inputImportJson').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed.matches)) throw new Error('Geçersiz yedek dosyası.');
      const profile = activeProfile();
      profile.matches = parsed.matches;
      if (parsed.settings) {
        const preservedKey = profile.settings.apiKey;
        const preservedHook = profile.settings.discordWebhookUrl;
        profile.settings = {
          ...profile.settings,
          ...parsed.settings,
          apiKey: parsed.settings.apiKey || preservedKey,
          discordWebhookUrl: parsed.settings.discordWebhookUrl || preservedHook,
        };
      }
      profile.isDemoMode = false;
      closeModal('settingsModal');
      persistAndRender();
      showToast(`${profile.matches.length} maç başarıyla içe aktarıldı.`, 'success');
    } catch (err) {
      showToast(`İçe aktarma hatası: ${err.message}`, 'error');
    } finally {
      e.target.value = '';
    }
  });

  // Load Demo Data into active profile
  document.getElementById('btnLoadDemo').addEventListener('click', () => {
    const profile = activeProfile();
    profile.matches = createDemoMatches();
    profile.settings.currentRankId = DEFAULT_SETTINGS.currentRankId;
    profile.settings.currentKp = DEFAULT_SETTINGS.currentKp;
    profile.settings.targetRankId = DEFAULT_SETTINGS.targetRankId;
    profile.isDemoMode = true;
    dismissedBannerLevel = null;
    closeModal('settingsModal');
    persistAndRender();
    showToast('Örnek maç verileri yüklendi.', 'info');
  });

  // Reset all matches in active profile
  document.getElementById('btnResetAll').addEventListener('click', () => {
    const profile = activeProfile();
    const backup = [...profile.matches];
    profile.matches = [];
    profile.isDemoMode = false;
    dismissedBannerLevel = null;
    closeModal('settingsModal');
    persistAndRender();
    showToast('Tüm maç kayıtları temizlendi.', 'warn', {
      actionLabel: 'Geri Al',
      onAction: () => {
        profile.matches = backup;
        persistAndRender();
      },
    });
  });

  // Factory Reset: clear local storage, session storage, SW caches & sign out on this device
  document.getElementById('btnFactoryReset')?.addEventListener('click', async () => {
    if (!window.confirm(t('factoryResetConfirm'))) return;
    try {
      await signOutCloud();
    } catch {
      // Best-effort sign-out
    }
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch {
      // Ignore storage errors
    }
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
    } catch {
      // Ignore SW cleanup errors
    }
    window.location.href = window.location.pathname;
  });
}

// ==================== INIT ====================
async function init() {
  const urlParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const initialSlug = urlParams.get('u');
  const initialJoin = urlParams.get('join');
  if (initialJoin) {
    try {
      sessionStorage.setItem('kp_pending_join_code', initialJoin.trim().toUpperCase());
    } catch {
      // Ignore storage failures
    }
    if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('join');
      const qs = cleanUrl.searchParams.toString();
      window.history.replaceState({}, '', `${cleanUrl.pathname}${qs ? `?${qs}` : ''}`);
    }
  }

  hydrateStaticIcons();
  populateSelects();
  bindEvents();
  if (initialSlug) {
    activePublicProfileSlug = sanitizePublicSlug(initialSlug);
    publicViewState = { loading: true, snapshot: null, error: '' };
  } else if (initialJoin) {
    currentView = 'squad';
    document.querySelectorAll('.nav-tab').forEach((tEl) => {
      const active = tEl.dataset.view === 'squad';
      tEl.classList.toggle('active', active);
      tEl.setAttribute('aria-selected', String(active));
    });
  }
  renderAll();
  setupBackgroundSyncTimer();
  loadValorantAssets(() => renderAll());

  const dbSync = await syncStateFromLocalDb(rootState);
  if (dbSync.adopted && dbSync.state) {
    rootState = dbSync.state;
    setLang(rootState.lang || 'tr');
    populateSelects();
    renderAll();
    setupBackgroundSyncTimer();
  }

  // Initialize Supabase Cloud Auth & auto-sync hook
  const cloudInit = await initCloud();
  subscribeSyncStatus(() => renderCloudStatusUi());

  if (initialSlug) {
    openPublicProfileSlug(initialSlug, { pushHistory: false });
  } else if (currentView === 'squad' && !publicSearchHasRun) {
    runPublicProfileSearch('');
  }

  registerCloudSaveHook((nextState) => {
    const user = getCloudUser();
    if (!user) return;
    pushCloudState(user.id, nextState)
      .then(() => syncPublicSnapshotInBackground())
      .catch((err) => {
        console.warn('Otomatik bulut kaydı hatası:', err);
      });
  });

  subscribeAuthState(async (event, _session, user) => {
    if (event === 'PASSWORD_RECOVERY' && user) {
      openAuthModal();
      const msgEl = document.getElementById('setPasswordMsg');
      if (msgEl) {
        msgEl.hidden = false;
        msgEl.className = 'auth-inline-msg is-success';
        msgEl.textContent =
          getLang() === 'tr'
            ? 'Bağlantı doğrulandı. Aşağıdan yeni şifreni belirle.'
            : 'Link verified. Set your new password below.';
      }
      document.getElementById('newPasswordInput')?.focus();
    }
    if (event === 'SIGNED_IN' && user) {
      await reconcileCloudOnSignIn(user);
    } else if (event === 'SIGNED_OUT') {
      lastSyncedUserId = null;
      myPublicSnapshot = null;
      mySquads = [];
      activeSquadId = null;
    }
    renderAll();
  });

  if (cloudInit.user) {
    await reconcileCloudOnSignIn(cloudInit.user, { showNotification: false });
  } else if (initialJoin && !initialSlug) {
    openAuthModal();
    setAuthInlineMsg(
      getLang() === 'tr'
        ? `Davet kodu (${initialJoin.toUpperCase()}) kaydedildi! Ekibe otomatik katılmak için giriş yap.`
        : `Invite code (${initialJoin.toUpperCase()}) saved! Sign in to join automatically.`,
      'info'
    );
  }
  renderCloudStatusUi();
}

init();

// PWA: offline app shell (only on http/https, never for file://)
if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('SW kaydı başarısız:', err));
  });
}
