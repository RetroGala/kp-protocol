// Main application controller — multi-profile orchestration, i18n, match tags,
// HenrikDev sync & backfill countdown, background auto-sync, notifications, Discord webhook, and PNG export.

import {
  MATCH_TAGS,
  RANKS,
  REGIONS,
  clampDailyGoal,
  clampStopLossLimit,
  getRankById,
  getRuleForDate,
  recordRuleChange,
} from './constants.js';
import { loadValorantAssets } from './assets.js';
import { initMagneticCursor } from './cursor.js';
import { openIntroShowcase } from './introShowcase.js';
import {
  enrichMissingMatchesById,
  formatApiValidationMessage,
  sendDiscordImage,
  sendDiscordWebhook,
  syncFromHenrikApi,
  validateHenrikApiKey,
} from './api.js';
import {
  applyStaticTranslations,
  getLang,
  getRankLabel,
  getTagLabel,
  setLang,
  t,
} from './i18n.js';
import { renderWeeklySummary } from './weekly.js';
import { buildShareCard, downloadShareBlob } from './shareCard.js';
import {
  checkRiotVerification,
  createSquad,
  deleteCloudAccount,
  fetchMySnapshot,
  fetchMySquadsWithMembers,
  fetchPendingVerification,
  fetchPublicSnapshotBySlug,
  getCloudConfig,
  getCloudSyncStatus,
  getCloudUser,
  initCloud,
  joinSquadByCode,
  leaveSquad,
  linkOAuthIdentity,
  pullCloudState,
  pushCloudState,
  refreshCloudUser,
  resetVerifiedChallenge,
  revokeRiotVerification,
  searchPublicSnapshots,
  sendPasswordResetEmail,
  signInWithMagicLink,
  signInWithOAuthProvider,
  signInWithPassword,
  signOutCloud,
  signUpWithPassword,
  startRiotVerification,
  subscribeAuthState,
  subscribeSyncStatus,
  syncServerSnapshot,
  unlinkOAuthIdentity,
  updateCloudPassword,
  updatePublicProfilePrefs,
} from './cloud.js';
import { ICONS } from './icons.js';
import {
  computeTiltStatus,
  createProfile,
  deleteProfile,
  getActiveProfile,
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
import { renderGuideView } from './guide.js';
import {
  hydrateStaticIcons,
  renderAnalytics,
  renderCalendar,
  renderDayDetail,
  renderKpiStrip,
  renderProfileMenu,
  renderSettingsRankCards,
  renderStatusBanner,
  renderTargetRankPlanner,
} from './ui.js';

const now = new Date();

let rootState = loadRootState();
setLang(rootState.lang || 'en');

let currentView = 'calendar';
let viewYear = now.getFullYear();
let viewMonth = now.getMonth();
let selectedDate = getTodayKey();
let analyticsScope = 'month';
let selectedSeason = 'all';
let dismissedBannerLevel = null;
let byokBannerDismissed = false;
let selectedMatchTags = new Set();

let autoResumeTimer = null;
let autoResumeState = null;
let backgroundSyncTimer = null;
let authMode = 'signin';
let lastSyncedUserId = null;
let analyticsSubTab = 'overview';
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
let pendingVerification = null;
let verifyBusy = false;
let verifyMessage = '';
let lastServerSnapshotSyncAt = 0;
let lastServerSnapshotIdentity = '';
let lastVerifiedApiKey = '';

function setSettingsApiVerifyFeedback(kind = '', msg = '') {
  const el = document.getElementById('settingsApiVerifyMsg');
  if (!el) return;
  if (!msg) {
    el.hidden = true;
    el.textContent = '';
    el.className = 'api-verify-msg';
    return;
  }
  const icon =
    kind === 'ok' ? ICONS.check : kind === 'err' ? ICONS.warning : ICONS.sync;
  el.hidden = false;
  el.className = `api-verify-msg is-${kind}`;
  el.innerHTML = `<span class="icon-slot">${icon}</span><span>${msg}</span>`;
}

function activeProfile() {
  return getActiveProfile(rootState);
}

function hasPersonalApiKey(profile = activeProfile()) {
  return Boolean((profile?.settings?.apiKey || rootState.sharedApiKey || '').trim());
}

function isValidDiscordWebhookUrl(url) {
  const clean = String(url || '').trim();
  return /^https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_.-]+/.test(clean);
}

function updateDiscordControlState() {
  const webhookInput = document.getElementById('setDiscordWebhook');
  const autoGoalEl = document.getElementById('setDiscordAutoGoal');
  const autoMatchEl = document.getElementById('setDiscordAutoMatch');
  const sendNowBtn = document.getElementById('btnSendDiscordNow');
  const gateHintEl = document.getElementById('discordWebhookGateHint');
  const goalRowEl = document.getElementById('lblDiscordAutoGoalRow') || autoGoalEl?.closest('.checkbox-row');
  const matchRowEl = document.getElementById('lblDiscordAutoMatchRow') || autoMatchEl?.closest('.checkbox-row');
  if (!webhookInput) return;

  const rawUrl = webhookInput.value.trim();
  const isValid = isValidDiscordWebhookUrl(rawUrl);

  for (const [cbEl, rowEl] of [
    [autoGoalEl, goalRowEl],
    [autoMatchEl, matchRowEl],
  ]) {
    if (cbEl) {
      cbEl.disabled = !isValid;
      if (!isValid) cbEl.checked = false;
    }
    if (rowEl) {
      rowEl.classList.toggle('is-disabled', !isValid);
      if (isValid) rowEl.removeAttribute('aria-disabled');
      else rowEl.setAttribute('aria-disabled', 'true');
    }
  }

  if (sendNowBtn) {
    sendNowBtn.disabled = !isValid;
    sendNowBtn.title = isValid
      ? ''
      : t(rawUrl ? 'hintDiscordWebhookInvalid' : 'hintDiscordWebhookRequired');
  }

  if (gateHintEl) {
    if (isValid) {
      gateHintEl.hidden = true;
      gateHintEl.textContent = '';
      gateHintEl.className = 'form-hint form-hint-warn';
    } else if (rawUrl) {
      gateHintEl.hidden = false;
      gateHintEl.className = 'form-hint form-hint-error';
      gateHintEl.textContent = t('hintDiscordWebhookInvalid');
    } else {
      gateHintEl.hidden = false;
      gateHintEl.className = 'form-hint form-hint-warn';
      gateHintEl.textContent = t('hintDiscordWebhookRequired');
    }
  }
}

function updateNotificationControlState() {
  const notifEl = document.getElementById('setNotifications');
  const testBtn = document.getElementById('btnTestNotification');
  const gateHintEl = document.getElementById('notificationsGateHint');
  const rowEl = document.getElementById('lblNotificationsRow') || notifEl?.closest('.checkbox-row');
  const supported = typeof Notification !== 'undefined';
  const perm = supported ? Notification.permission : 'unsupported';
  const blocked = !supported || perm === 'denied';

  if (notifEl) {
    notifEl.disabled = blocked;
    if (blocked || perm !== 'granted') notifEl.checked = false;
  }
  if (rowEl) {
    rowEl.classList.toggle('is-disabled', blocked);
    if (blocked) rowEl.setAttribute('aria-disabled', 'true');
    else rowEl.removeAttribute('aria-disabled');
  }
  if (testBtn) {
    testBtn.disabled = blocked;
  }
  if (gateHintEl) {
    if (!supported) {
      gateHintEl.hidden = false;
      gateHintEl.className = 'form-hint form-hint-warn';
      gateHintEl.textContent = t('hintNotificationsUnsupported');
    } else if (perm === 'denied') {
      gateHintEl.hidden = false;
      gateHintEl.className = 'form-hint form-hint-error';
      gateHintEl.textContent = t('hintNotificationsDenied');
    } else {
      gateHintEl.hidden = true;
      gateHintEl.textContent = '';
      gateHintEl.className = 'form-hint form-hint-warn';
    }
  }
}

function updateAutoSyncControlState() {
  const keyInput = document.getElementById('setApiKey');
  const autoSelect = document.getElementById('setAutoSync');
  const hint = document.getElementById('autoSyncByokHint');
  const statusEl = document.getElementById('cloudAutoSyncStatus');
  if (!autoSelect) return;
  const wasDisabled = autoSelect.disabled;
  const hasKey = Boolean(keyInput?.value.trim());
  autoSelect.disabled = !hasKey;
  if (!hasKey) {
    autoSelect.value = '0';
  } else if (wasDisabled && autoSelect.value === '0') {
    autoSelect.value = '3';
  }
  if (hint) hint.hidden = hasKey;
  syncCustomSelect('setAutoSync');

  if (!statusEl) return;
  const mins = hasKey ? Number(autoSelect.value) || 0 : 0;
  if (!hasKey || mins <= 0) {
    statusEl.hidden = true;
    statusEl.textContent = '';
    return;
  }

  const cloudUser = getCloudUser();
  if (!cloudUser) {
    statusEl.hidden = false;
    statusEl.className = 'cloud-autosync-status is-warn';
    statusEl.textContent = t('bgSyncNeedCloud');
    return;
  }

  const meta = activeProfile()?.bgSyncMeta || {};
  statusEl.hidden = false;
  if (meta.lastBgSyncStatus === 'error' || meta.lastBgSyncStatus === 'rate_limited') {
    statusEl.className = 'cloud-autosync-status is-error';
    statusEl.textContent = t('bgSyncServerErr').replace(
      '{err}',
      meta.lastBgSyncError || meta.lastBgSyncStatus
    );
  } else if (meta.lastBgSyncAt) {
    const dt = new Date(meta.lastBgSyncAt);
    const when = Number.isNaN(dt.getTime())
      ? ''
      : dt.toLocaleString(getLang() === 'en' ? 'en-US' : 'tr-TR', {
          dateStyle: 'short',
          timeStyle: 'short',
        });
    statusEl.className = 'cloud-autosync-status is-active';
    statusEl.textContent = t('bgSyncServerLast').replace('{time}', when);
  } else {
    statusEl.className = 'cloud-autosync-status is-active';
    statusEl.textContent = t('bgSyncServerActive');
  }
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
  if (code.includes('manual_linking_disabled') || msg.includes('manual linking is disabled')) {
    return isTr
      ? 'Manuel hesap bağlama Supabase ayarlarında kapalı. Proje sahibi Supabase Dashboard → Authentication → Sign In / Providers → User Signups altından "Allow manual linking" seçeneğini açıp Save demelidir.'
      : 'Manual identity linking is disabled in Supabase. Enable "Allow manual linking" under Authentication → Sign In / Providers → User Signups and click Save.';
  }
  if (code.includes('identity_already_exists') || msg.includes('already linked')) {
    return isTr
      ? 'Bu Discord/Google hesabı zaten başka bir KP // PROTOCOL kullanıcısına bağlı. Çözüm: Çıkış yap → o boş hesaba gir → "Bu Bulut Hesabını Kalıcı Olarak Sil" de → ana hesabına dönüp yeniden "Bağla"ya bas.'
      : 'This Discord/Google account is already linked to another user. Fix: Sign out → sign into that extra account → click "Delete This Cloud Account Permanently" → return to your main account and link again.';
  }
  if (code.includes('single_identity_not_deletable') || msg.includes('at least one identity')) {
    return isTr
      ? 'Hesabında en az 1 giriş yöntemi kalmalıdır; tek aktif yöntemi kaldıramazsın.'
      : 'At least one sign-in method must remain on your account.';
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

function escAuthText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderLinkedProviders(user) {
  const listEl = document.getElementById('linkedProvidersList');
  if (!listEl) return;
  const isTr = getLang() === 'tr';
  const identities = Array.isArray(user?.identities) ? user.identities : [];
  const providers = [
    { id: 'google', name: 'Google', icon: ICONS.google },
    { id: 'discord', name: 'Discord', icon: ICONS.discord },
  ];

  listEl.innerHTML = providers
    .map((p) => {
      const match = identities.find((i) => String(i?.provider || '').toLowerCase() === p.id);
      const idData = match?.identity_data || {};
      const detail = match
        ? idData.email || idData.full_name || idData.name || (isTr ? 'Bağlı hesap' : 'Linked account')
        : isTr
        ? 'Bağlı değil'
        : 'Not connected';
      const canUnlink = Boolean(match && identities.length >= 2);
      const actionsHtml = match
        ? `
          <span class="linked-badge">${escAuthText(t('providerConnected'))}</span>
          ${
            canUnlink
              ? `<button type="button" class="btn btn-xs btn-ghost" data-unlink-provider="${p.id}">${escAuthText(t('btnUnlinkProvider'))}</button>`
              : ''
          }
        `
        : `<button type="button" class="btn btn-xs btn-secondary btn-rounded" data-link-provider="${p.id}">${escAuthText(t('btnLinkProvider'))}</button>`;

      return `
        <div class="linked-provider-row">
          <div class="linked-provider-info">
            <span class="icon-slot">${p.icon}</span>
            <div class="linked-provider-meta">
              <span class="linked-provider-name">${p.name}</span>
              <span class="linked-provider-sub">${escAuthText(detail)}</span>
            </div>
          </div>
          <div class="linked-provider-actions">${actionsHtml}</div>
        </div>
      `;
    })
    .join('');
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
    renderLinkedProviders(user);
  }

  const settingsCloudText = document.getElementById('settingsCloudStatusText');
  if (settingsCloudText) {
    settingsCloudText.textContent = user ? `Supabase: ${user.email || 'Active'}` : t('settingsCloudOff');
  }
}

function openAuthModal() {
  setAuthInlineMsg('');
  const linkedMsgEl = document.getElementById('linkedProvidersMsg');
  if (linkedMsgEl) {
    linkedMsgEl.hidden = true;
    linkedMsgEl.textContent = '';
  }
  renderCloudStatusUi();
  document.getElementById('authModal').hidden = false;
  if (getCloudUser()) {
    refreshCloudUser()
      .then(() => renderCloudStatusUi())
      .catch(() => {});
  }
}

async function reconcileCloudOnSignIn(user, { showNotification = true } = {}) {
  if (!user?.id || lastSyncedUserId === user.id) return;
  lastSyncedUserId = user.id;
  const isTr = getLang() === 'tr';

  try {
    const res = await pullCloudState(user.id);
    if (res.hasCloudData && res.state) {
      rootState = res.state;
      setLang(rootState.lang || 'en');
      saveRootState(rootState, { skipCloudSync: true });
      if (res.needsChallengeDateBackfill) {
        pushCloudState(user.id, rootState, { forceFull: true }).catch(() => {});
      }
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
      showToast(
        err?.message || (isTr ? 'Supabase senkronizasyon hatası.' : 'Supabase sync failed.'),
        'error'
      );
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
  const valid =
    nextView === 'analytics' || nextView === 'squad' || nextView === 'guide'
      ? nextView
      : 'calendar';
  currentView = valid;
  document.querySelectorAll('.nav-tab').forEach((tEl) => {
    const active = tEl.dataset.view === currentView;
    tEl.classList.toggle('active', active);
    tEl.setAttribute('aria-selected', String(active));
  });
  renderAll();
  if (currentView === 'squad') {
    if (getCloudUser()) {
      loadSquadAndSnapshotData({ refreshSnapshot: false });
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

function splitVerifiedRiotId(riotId) {
  const s = String(riotId || '').trim();
  const idx = s.lastIndexOf('#');
  if (idx <= 0) return { riotName: '', riotTag: '' };
  return { riotName: s.slice(0, idx).trim(), riotTag: s.slice(idx + 1).trim() };
}

function formatVerifyError(err, isTr) {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toUpperCase();
  if (code.includes('PUUID_ALREADY_CLAIMED') || msg.includes('PUUID_ALREADY_CLAIMED')) {
    return isTr
      ? 'Bu Valorant hesabı başka bir KP // PROTOCOL kullanıcısı tarafından zaten doğrulanmış.'
      : 'This Valorant account is already verified by another KP // PROTOCOL user.';
  }
  if (code.includes('CHALLENGE_EXPIRED') || msg.includes('CHALLENGE_EXPIRED')) {
    return isTr
      ? 'Doğrulama süresi doldu. Tekrar kart isteyip yeniden dene.'
      : 'Verification challenge expired. Request a new card and try again.';
  }
  if (code.includes('VERIFICATION_REQUIRED') || msg.includes('VERIFICATION_REQUIRED')) {
    return isTr
      ? 'Herkese açık profil açmak ve İlk 10 listesine girmek için önce Oyuncu Kartı doğrulamasını tamamlamalısın.'
      : 'Complete Player Card ownership verification before enabling your public profile.';
  }
  if (code.includes('RATE_LIMITED') || err?.status === 429) {
    const sec = Number(err?.retryAfter) || 60;
    if (hasPersonalApiKey()) {
      return isTr
        ? `HenrikDev API anahtarının dakikalık limiti (30 istek/dk) doldu. ~${sec} sn bekleyip tekrar dene.`
        : `Your HenrikDev API key hit its per-minute limit (30 req/min). Wait ~${sec}s and retry.`;
    }
    return isTr
      ? `Paylaşımlı sunucu API limiti doldu. ~${sec} sn bekleyip tekrar dene veya Ayarlardan kendi API anahtarını ekle.`
      : `Shared server API limit reached. Wait ~${sec}s and retry or add your own HenrikDev API key.`;
  }
  return err?.message || (isTr ? 'Doğrulama işlemi başarısız oldu.' : 'Verification failed.');
}

async function revokeVerificationOnIdentitySwitch() {
  if (!getCloudUser()) return;
  if (!myPublicSnapshot?.is_verified && !pendingVerification) return;
  pendingVerification = null;
  verifyMessage = '';
  if (myPublicSnapshot) {
    myPublicSnapshot = {
      ...myPublicSnapshot,
      is_verified: false,
      is_public: false,
      verified_puuid: null,
      verified_riot_id: '',
    };
  }
  lastServerSnapshotSyncAt = 0;
  try {
    await revokeRiotVerification();
  } catch (err) {
    console.warn('Doğrulama iptal edilemedi:', err?.message || err);
  }
}

async function syncPublicSnapshotInBackground({ ensureCreated = false, force = false } = {}) {
  const user = getCloudUser();
  if (!user?.id || !getCloudConfig().hasBackendApi) return null;
  const profile = activeProfile();
  const s = profile?.settings || {};

  try {
    if (!myPublicSnapshot) {
      myPublicSnapshot = await fetchMySnapshot(user.id);
    }
    if (!myPublicSnapshot && !ensureCreated) return null;

    let riotName = (s.riotName || '').trim();
    let riotTag = (s.riotTag || '').trim();
    let region = s.region || 'eu';

    if (myPublicSnapshot?.is_verified && myPublicSnapshot?.verified_riot_id) {
      const parsed = splitVerifiedRiotId(myPublicSnapshot.verified_riot_id);
      if (parsed.riotName && parsed.riotTag) {
        riotName = parsed.riotName;
        riotTag = parsed.riotTag;
        region = myPublicSnapshot.verified_region || region;
      }
    }

    if (!riotName || !riotTag) return null;

    const identityKey = `${riotName.toLowerCase()}#${riotTag.toLowerCase()}@${region.toLowerCase()}`;
    const nowMs = Date.now();
    if (
      !force &&
      lastServerSnapshotIdentity === identityKey &&
      nowMs - lastServerSnapshotSyncAt < 180_000
    ) {
      return myPublicSnapshot;
    }

    const saved = await syncServerSnapshot({
      riotName,
      riotTag,
      region,
      dailyGoal: clampDailyGoal(s.dailyGoal),
      stopLossLimit: clampStopLossLimit(s.stopLossLimit),
      ruleHistory: s.ruleHistory || [],
      targetRankId: Number(s.targetRankId) || 21,
      slug: myPublicSnapshot?.slug || '',
      isPublic: Boolean(myPublicSnapshot?.is_verified && myPublicSnapshot?.is_public),
      challengeStartDate: s.challengeStartDate || '',
      userApiKey: s.apiKey || rootState.sharedApiKey || '',
    });

    if (saved) {
      myPublicSnapshot = saved;
      lastServerSnapshotSyncAt = Date.now();
      lastServerSnapshotIdentity = identityKey;
    }
    return saved;
  } catch (err) {
    console.warn('Sunucu snapshot güncellemesi atlandı:', err?.message || err);
    return null;
  }
}

function syncChallengeStartDateFromSnapshot(snap) {
  if (!snap?.is_verified) return;
  const startDate = String(snap.challenge_start_date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return;
  const profile = activeProfile();
  if (profile?.settings && profile.settings.challengeStartDate !== startDate) {
    profile.settings.challengeStartDate = startDate;
    saveRootState(rootState);
  }
}

async function loadSquadAndSnapshotData({ refreshSnapshot = false } = {}) {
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
    if (refreshSnapshot || !myPublicSnapshot) {
      const fresh = await syncPublicSnapshotInBackground({
        ensureCreated: true,
        force: Boolean(refreshSnapshot),
      });
      if (fresh) myPublicSnapshot = fresh;
      mySquads = await fetchMySquadsWithMembers(user.id);
    } else {
      mySquads = squads;
    }
    syncChallengeStartDateFromSnapshot(myPublicSnapshot);
    if (!myPublicSnapshot?.is_verified && getCloudConfig().hasBackendApi) {
      try {
        pendingVerification = await fetchPendingVerification();
      } catch {
        pendingVerification = null;
      }
    } else {
      pendingVerification = null;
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
    currentView !== 'guide' &&
    (profile.isDemoMode || (profile.matches.length === 0 && !profile.settings.riotName));
  welcomeHero.hidden = !shouldShow;
  if (shouldShow) {
    const goalInput = document.getElementById('quickDailyGoal');
    if (goalInput && document.activeElement !== goalInput) {
      goalInput.value = profile.settings.dailyGoal || 25;
    }
  }
}

function renderByokNoticeBanner(profile) {
  const banner = document.getElementById('byokNoticeBanner');
  if (!banner) return;
  const hasRiotId = Boolean(profile?.settings?.riotName && profile?.settings?.riotTag);
  const shouldShow =
    !activePublicProfileSlug &&
    currentView !== 'guide' &&
    !byokBannerDismissed &&
    !profile?.isDemoMode &&
    hasRiotId &&
    !hasPersonalApiKey(profile);
  banner.hidden = !shouldShow;
}

function renderAll() {
  const profile = activeProfile();
  const activeLang = getLang();

  document.title =
    activeLang === 'tr'
      ? 'KP // PROTOCOL — Valorant Günlük KP Takipçisi'
      : 'KP // PROTOCOL — Valorant Daily RR Tracker';

  const langBtn = document.getElementById('btnLangToggle');
  if (langBtn) {
    langBtn.querySelectorAll('[data-lang-opt]').forEach((seg) => {
      seg.classList.toggle('is-active', seg.dataset.langOpt === activeLang);
    });
  }
  applyStaticTranslations();
  renderCloudStatusUi();

  const autoDot = document.getElementById('autoSyncDot');
  if (autoDot) {
    autoDot.hidden = !(hasPersonalApiKey(profile) && Number(profile.settings.autoSyncMinutes) > 0);
  }

  renderProfileMenu(rootState);

  const calSection = document.getElementById('viewCalendar');
  const anaSection = document.getElementById('viewAnalytics');
  const squadSection = document.getElementById('viewSquad');
  const guideSection = document.getElementById('viewGuide');
  const pubSection = document.getElementById('publicProfileView');
  const kpiSection = document.getElementById('kpiStrip');
  const targetStrip = document.getElementById('targetRankPanel');

  if (activePublicProfileSlug) {
    renderWelcomeHero(profile);
    renderByokNoticeBanner(profile);
    document.getElementById('statusBanner').hidden = true;
    kpiSection.hidden = true;
    if (targetStrip) targetStrip.hidden = true;
    calSection.hidden = true;
    anaSection.hidden = true;
    if (squadSection) squadSection.hidden = true;
    if (guideSection) guideSection.hidden = true;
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
  const showHeroBar = currentView !== 'analytics' && currentView !== 'guide';
  kpiSection.hidden = !showHeroBar;

  renderWelcomeHero(profile);
  if (currentView === 'guide') {
    const sb = document.getElementById('statusBanner');
    if (sb) sb.hidden = true;
  } else {
    renderStatusBanner(profile, dismissedBannerLevel);
  }
  renderByokNoticeBanner(profile);
  if (showHeroBar) renderKpiStrip(profile, viewYear, viewMonth);

  if (targetStrip) {
    const showTargetStrip = currentView === 'calendar';
    targetStrip.hidden = !showTargetStrip;
    if (showTargetStrip) renderTargetRankPlanner(profile);
  }

  calSection.hidden = currentView !== 'calendar';
  anaSection.hidden = currentView !== 'analytics';
  if (squadSection) squadSection.hidden = currentView !== 'squad';
  if (guideSection) guideSection.hidden = currentView !== 'guide';

  if (currentView === 'calendar') {
    renderCalendar(profile, viewYear, viewMonth, selectedDate);
    renderDayDetail(profile, selectedDate, { autoResumeState });
  } else if (currentView === 'analytics') {
    renderWeeklySummary(profile);
    renderAnalytics(profile, viewYear, viewMonth, {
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
      pendingVerification,
      verifyBusy,
      verifyMessage,
    });
  } else if (currentView === 'guide' && guideSection) {
    renderGuideView({
      container: guideSection,
      profile,
      user: getCloudUser(),
      hasPersonalApi: hasPersonalApiKey(profile),
    });
  }

  const settingsModal = document.getElementById('settingsModal');
  if (settingsModal && !settingsModal.hidden) {
    const selectedTgt = Number(document.getElementById('setTargetRankValue')?.value) || profile.settings.targetRankId || 21;
    renderSettingsRankCards(profile, selectedTgt);
  }
  syncAllCustomSelects();
}

function persistAndRender() {
  saveRootState(rootState);
  renderAll();
}

// ==================== CUSTOM UNIFIED SELECT DROPDOWNS ====================
const CUSTOM_SELECT_CONFIGS = {
  setRegion: { kind: 'region', align: 'right', rounded: false },
  quickRegion: { kind: 'region', align: 'left', rounded: true },
  setAutoSync: { kind: 'autosync', align: 'left', rounded: false },
};

function formatCustomOptionHtml(kind, val, rawLabel) {
  const safeVal = String(val || '').trim();
  const safeLabel = String(rawLabel || '').trim();
  if (kind === 'region') {
    const badge = safeVal.toUpperCase();
    const cleanName = safeLabel.replace(/\s*\([A-Z0-9]+\)\s*$/i, '').trim() || safeLabel;
    return `<span class="kp-opt-badge is-region">${escAuthText(badge)}</span><span class="kp-select-label">${escAuthText(cleanName)}</span>`;
  }
  const dotCls = safeVal === '0' ? 'is-off' : safeVal === '3' ? 'is-rec' : 'is-on';
  return `<span class="kp-opt-dot ${dotCls}"></span><span class="kp-select-label">${escAuthText(safeLabel)}</span>`;
}

function ensureCustomSelect(selectId) {
  const select = document.getElementById(selectId);
  const cfg = CUSTOM_SELECT_CONFIGS[selectId];
  if (!select || !cfg) return null;

  const existingWrap = select.closest(`.kp-select-wrap[data-kp-select-for="${selectId}"]`);
  if (existingWrap) return { select, wrap: existingWrap, cfg };

  const wrap = document.createElement('div');
  wrap.className = 'kp-select-wrap';
  wrap.dataset.kpSelectFor = selectId;
  select.parentNode.insertBefore(wrap, select);
  wrap.appendChild(select);

  select.classList.add('kp-native-select-hidden');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = `kp-select-trigger${cfg.rounded ? ' is-rounded' : ''}`;
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');

  const popover = document.createElement('div');
  popover.className = `kp-select-popover is-align-${cfg.align}`;
  popover.setAttribute('role', 'listbox');
  popover.hidden = true;

  wrap.appendChild(trigger);
  wrap.appendChild(popover);
  return { select, wrap, cfg };
}

function syncCustomSelect(selectId) {
  const ctx = ensureCustomSelect(selectId);
  if (!ctx) return;
  const { select, wrap, cfg } = ctx;
  const trigger = wrap.querySelector('.kp-select-trigger');
  const popover = wrap.querySelector('.kp-select-popover');
  if (!trigger || !popover) return;

  const opts = Array.from(select.options || []);
  const selectedOpt = opts.find((o) => o.value === select.value) || opts[0] || null;
  const isDisabled = Boolean(select.disabled);

  trigger.disabled = isDisabled;
  if (isDisabled) {
    trigger.setAttribute('aria-disabled', 'true');
    popover.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  } else {
    trigger.removeAttribute('aria-disabled');
  }

  const triggerInner = selectedOpt
    ? formatCustomOptionHtml(cfg.kind, selectedOpt.value, selectedOpt.textContent)
    : '<span class="kp-select-label">—</span>';
  trigger.innerHTML = `<span class="kp-select-trigger-main">${triggerInner}</span><span class="rank-picker-chevron">${ICONS.chevronDown}</span>`;

  popover.innerHTML = opts
    .map((o) => {
      const active = o.value === select.value;
      return `
        <button
          type="button"
          class="kp-select-opt ${active ? 'active' : ''}"
          data-kp-select-value="${escAuthText(o.value)}"
          role="option"
          aria-selected="${active}"
        >
          <span class="kp-select-opt-main">${formatCustomOptionHtml(cfg.kind, o.value, o.textContent)}</span>
          ${active ? `<span class="kp-select-check">${ICONS.check}</span>` : ''}
        </button>
      `;
    })
    .join('');
}

function syncAllCustomSelects() {
  for (const id of Object.keys(CUSTOM_SELECT_CONFIGS)) {
    syncCustomSelect(id);
  }
}

function closeCustomSelectPopovers(exceptId = null) {
  document.querySelectorAll('.kp-select-wrap[data-kp-select-for]').forEach((wrap) => {
    if (exceptId && wrap.dataset.kpSelectFor === exceptId) return;
    const pop = wrap.querySelector('.kp-select-popover');
    const btn = wrap.querySelector('.kp-select-trigger');
    if (pop) pop.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  });
}

// ==================== POPULATE FORM SELECTS ====================
function populateSelects() {
  const regionSelect = document.getElementById('setRegion');
  const quickRegionSelect = document.getElementById('quickRegion');
  const isEn = getLang() === 'en';
  const regionHtml = REGIONS.map(
    (r) => `<option value="${r.id}">${isEn ? r.labelEn : r.label}</option>`
  ).join('');
  regionSelect.innerHTML = regionHtml;
  if (quickRegionSelect) quickRegionSelect.innerHTML = regionHtml;
  syncAllCustomSelects();
}

function renderTagChipsPicker() {
  const container = document.getElementById('matchTagChips');
  if (!container) return;
  container.innerHTML = MATCH_TAGS.map((tg) => {
    const active = selectedMatchTags.has(tg.id);
    return `<button type="button" class="tag-chip ${active ? 'active' : ''}" data-tag-id="${tg.id}" style="--tag-color:${tg.color};">${getTagLabel(tg.id)}</button>`;
  }).join('');
}

// ==================== MATCH TAG & NOTE MODAL ====================
function openMatchModal({ editMatch = null } = {}) {
  if (!editMatch) return;
  const modal = document.getElementById('matchModal');
  const titleEl = document.getElementById('matchModalTitle');
  const submitBtn = document.getElementById('matchSubmitBtn');
  const editIdInput = document.getElementById('matchEditId');
  const noteInput = document.getElementById('matchNoteInput');
  const lockedBanner = document.getElementById('apiMatchLockedBanner');

  if (lockedBanner) {
    lockedBanner.hidden = false;
    const kpTxt = editMatch.kp > 0 ? `+${editMatch.kp}` : `${editMatch.kp}`;
    const metaSummary = `${editMatch.map || '—'} • ${editMatch.agent || '—'} • ${kpTxt} KP`;
    lockedBanner.textContent = `${t('apiMatchLockedBanner')} (${metaSummary})`;
  }

  titleEl.textContent = t('apiTagNoteTitle');
  submitBtn.textContent = t('btnSaveEdit');
  editIdInput.value = editMatch.id;
  noteInput.value = editMatch.note || '';
  selectedMatchTags = new Set(Array.isArray(editMatch.tags) ? editMatch.tags : []);

  renderTagChipsPicker();
  modal.hidden = false;
  noteInput.focus();
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.hidden = true;
  closeRankPopovers();
  closeCustomSelectPopovers();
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

function closeRankPopovers() {
  for (const [popId, btnId] of [
    ['setTargetRankPopover', 'setTargetRankBtn'],
    ['inlineTargetRankPopover', 'inlineTargetRankBtn'],
  ]) {
    const pop = document.getElementById(popId);
    const btn = document.getElementById(btnId);
    if (pop) pop.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }
}

function openNewProfileModal() {
  closeProfilePopover();
  const profile = activeProfile();
  const nameInput = document.getElementById('newProfName');
  nameInput.value = '';
  nameInput.placeholder = t('profileNamePlaceholder');
  document.getElementById('newProfGoal').value = profile.settings.dailyGoal || 25;
  document.getElementById('newProfRiotName').value = '';
  document.getElementById('newProfRiotTag').value = '';
  document.getElementById('profileModal').hidden = false;
  nameInput.focus();
}

function handleDeleteProfileById(profileId) {
  const isTr = getLang() === 'tr';
  if (rootState.profiles.length <= 1) {
    showToast(
      isTr ? 'En az bir hesap profili kalmalıdır.' : 'At least one account profile must remain.',
      'warn'
    );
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

    showToast(
      isTr ? `"${removed.label}" profili silindi.` : `Deleted profile "${removed.label}".`,
      'info',
      {
        actionLabel: isTr ? 'Geri Al' : 'Undo',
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
  document.getElementById('setDailyGoal').value = clampDailyGoal(s.dailyGoal);
  document.getElementById('setStopLoss').value = clampStopLossLimit(s.stopLossLimit);
  renderSettingsRankCards(profile, s.targetRankId || 21);
  closeRankPopovers();
  document.getElementById('setProfileName').value = profile.label || '';

  document.getElementById('setRiotName').value = s.riotName || '';
  document.getElementById('setRiotTag').value = s.riotTag || '';
  document.getElementById('setRegion').value = s.region || 'eu';
  document.getElementById('setApiKey').value = s.apiKey || rootState.sharedApiKey || '';

  const hasPersonalKey = hasPersonalApiKey(profile);
  const savedAuto = Number(s.autoSyncMinutes) || 0;
  const normalizedAuto = !hasPersonalKey
    ? 0
    : savedAuto === 3 || savedAuto === 5 || savedAuto === 10
      ? savedAuto
      : savedAuto > 0
        ? 3
        : 0;
  const autoSelectEl = document.getElementById('setAutoSync');
  if (autoSelectEl) {
    autoSelectEl.disabled = !hasPersonalKey;
    autoSelectEl.value = String(normalizedAuto);
  }
  updateAutoSyncControlState();
  document.getElementById('setNotifications').checked = Boolean(s.notificationsEnabled);
  updateNotificationControlState();
  setSettingsApiVerifyFeedback('', '');
  document.getElementById('setDiscordWebhook').value = s.discordWebhookUrl || '';
  document.getElementById('setDiscordAutoGoal').checked = Boolean(s.discordAutoSendOnGoal);
  const autoMatchEl = document.getElementById('setDiscordAutoMatch');
  if (autoMatchEl) autoMatchEl.checked = Boolean(s.discordAutoSendOnMatch);
  updateDiscordControlState();

  const resyncBtn = document.getElementById('btnResyncClean');
  if (resyncBtn) {
    const hasIdentity = Boolean((s.riotName || '').trim() && (s.riotTag || '').trim());
    resyncBtn.disabled = !hasIdentity;
    resyncBtn.title = hasIdentity ? '' : t('btnResyncNeedRiot');
  }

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
  closeCustomSelectPopovers();
  syncAllCustomSelects();
  renderCloudStatusUi();
}

// ==================== NOTIFICATIONS & DISCORD ====================
function buildDiscordEmbed(profile, { isStopLoss = false, latestMatch = null } = {}) {
  const isEn = getLang() === 'en';
  const todayKey = getTodayKey();
  const todayRule = getRuleForDate(profile.settings, todayKey);
  const todayMatches = profile.matches.filter((m) => m.date === todayKey);
  const sum = summarizeDay(todayMatches, todayRule.dailyGoal, todayRule.stopLossLimit);
  const rank = getRankById(profile.settings.currentRankId);
  const player =
    profile.settings.riotName && profile.settings.riotTag
      ? `${profile.settings.riotName}#${profile.settings.riotTag}`
      : profile.label;

  const netStr = sum.netKp > 0 ? `+${sum.netKp}` : `${sum.netKp}`;
  const goalReached = sum.goalReached;
  const stopLossHit = isStopLoss || sum.status === 'stoploss';
  const matchCountLabel = isEn
    ? `${sum.count} Matches (${sum.wins}W - ${sum.losses}L)`
    : `${sum.count} Maç (${sum.wins}G - ${sum.losses}M)`;

  const fields = [
    { name: isEn ? 'Player' : 'Oyuncu', value: player, inline: true },
    { name: 'Rank', value: `${getRankLabel(rank)} (${profile.settings.currentKp} KP)`, inline: true },
    { name: isEn ? 'Today Net KP' : 'Bugün Net KP', value: `${netStr} / +${todayRule.dailyGoal} KP`, inline: true },
    { name: isEn ? 'Matches' : 'Maçlar', value: matchCountLabel, inline: true },
  ];

  if (latestMatch) {
    const mKp = Number(latestMatch.kp) || 0;
    const isWin = mKp >= 0;
    const parts = [`${mKp > 0 ? `+${mKp}` : mKp} KP`];
    if (latestMatch.map) parts.push(latestMatch.map);
    if (latestMatch.agent) parts.push(latestMatch.agent);
    if (latestMatch.score) parts.push(latestMatch.score);
    if (latestMatch.kda) parts.push(`KDA ${latestMatch.kda}`);
    fields.push({
      name: isEn ? 'Latest Match' : 'Son Maç',
      value: parts.join(' • '),
      inline: false,
    });
    return {
      title: isEn
        ? `${isWin ? '🟢' : '🔴'} Match Logged (${mKp > 0 ? `+${mKp}` : mKp} KP)`
        : `${isWin ? '🟢' : '🔴'} Yeni Maç İşlendi (${mKp > 0 ? `+${mKp}` : mKp} KP)`,
      color: isWin ? 0x00e5a0 : 0xff4655,
      fields,
      footer: { text: 'KP // PROTOCOL • Valorant Rank Tracker' },
      timestamp: new Date().toISOString(),
    };
  }

  return {
    title: goalReached
      ? isEn
        ? `✅ Daily +${todayRule.dailyGoal} KP Goal Reached!`
        : `✅ Günlük +${todayRule.dailyGoal} KP Hedefi Tamamlandı!`
      : stopLossHit
        ? isEn
          ? `🛑 Tilt Guard Triggered (-${todayRule.stopLossLimit} KP Stop-Loss)`
          : `🛑 Tilt Koruması Tetiklendi (-${todayRule.stopLossLimit} KP Stop-Loss)`
        : isEn
          ? `📊 Daily Valorant KP Summary (${todayKey})`
          : `📊 Günlük Valorant KP Özeti (${todayKey})`,
    color: goalReached ? 0x00e5a0 : stopLossHit || sum.netKp < 0 ? 0xff4655 : 0xffb800,
    fields,
    footer: { text: 'KP // PROTOCOL • Valorant Rank Tracker' },
    timestamp: new Date().toISOString(),
  };
}

async function checkMilestonesAndNotify(
  profile,
  { newlyAddedTodayMatches = [], hadPriorBaseline = false } = {}
) {
  const isEn = getLang() === 'en';
  const todayKey = getTodayKey();
  const todayMatches = profile.matches.filter((m) => m.date === todayKey);
  if (todayMatches.length === 0) return;

  const todayRule = getRuleForDate(profile.settings, todayKey);
  const sum = summarizeDay(todayMatches, todayRule.dailyGoal, todayRule.stopLossLimit);
  const tilt = computeTiltStatus(profile.matches, profile.settings);

  // Browser Desktop Notification
  if (
    profile.settings.notificationsEnabled &&
    typeof Notification !== 'undefined' &&
    Notification.permission === 'granted'
  ) {
    if (sum.goalReached && profile.settings.lastNotifiedGoalDate !== todayKey) {
      profile.settings.lastNotifiedGoalDate = todayKey;
      new Notification(
        isEn
          ? `KP // PROTOCOL — +${todayRule.dailyGoal} KP Goal Reached!`
          : `KP // PROTOCOL — +${todayRule.dailyGoal} KP Hedefi Tamam!`,
        {
          body: isEn
            ? `You hit your daily goal with net +${sum.netKp} KP today.`
            : `Bugün net +${sum.netKp} KP ile hedefine ulaştın.`,
        }
      );
      saveRootState(rootState);
    } else if (
      tilt.level === 'stop_loss' &&
      profile.settings.lastNotifiedStopLossDate !== todayKey
    ) {
      profile.settings.lastNotifiedStopLossDate = todayKey;
      new Notification(
        isEn
          ? 'KP // PROTOCOL — Tilt Guard (Stop-Loss)'
          : 'KP // PROTOCOL — Tilt Koruması (Stop-Loss)',
        {
          body: isEn
            ? `Today's net KP dropped to ${sum.netKp}. Take a break before queueing again.`
            : `Bugün ${sum.netKp} KP seviyesine indin. Mola vermen önerilir.`,
        }
      );
      saveRootState(rootState);
    }
  }

  // Auto-send Discord Webhook when daily goal, stop-loss limit, or a new match occurs
  const webhookUrl = (profile.settings.discordWebhookUrl || '').trim();
  if (!isValidDiscordWebhookUrl(webhookUrl)) return;

  let discordSentThisSync = false;
  if (profile.settings.discordAutoSendOnGoal) {
    if (sum.goalReached && profile.settings.lastDiscordGoalDate !== todayKey) {
      profile.settings.lastDiscordGoalDate = todayKey;
      saveRootState(rootState);
      discordSentThisSync = true;
      try {
        await sendDiscordWebhook({
          webhookUrl,
          embed: buildDiscordEmbed(profile),
        });
        showToast(
          isEn
            ? 'Daily goal reached — Discord summary sent!'
            : 'Günlük hedef tamamlandı — Discord özet raporu gönderildi!',
          'success'
        );
      } catch (err) {
        console.warn('Otomatik Discord gönderimi başarısız:', err.message);
      }
    } else if (
      tilt.level === 'stop_loss' &&
      profile.settings.lastDiscordStopLossDate !== todayKey
    ) {
      profile.settings.lastDiscordStopLossDate = todayKey;
      saveRootState(rootState);
      discordSentThisSync = true;
      try {
        await sendDiscordWebhook({
          webhookUrl,
          embed: buildDiscordEmbed(profile, { isStopLoss: true }),
        });
        showToast(
          isEn
            ? 'Stop-Loss alert sent to Discord.'
            : 'Stop-Loss uyarısı Discord kanalına gönderildi.',
          'warn'
        );
      } catch (err) {
        console.warn('Otomatik Discord Stop-Loss gönderimi başarısız:', err.message);
      }
    }
  }

  if (
    !discordSentThisSync &&
    hadPriorBaseline &&
    profile.settings.discordAutoSendOnMatch &&
    newlyAddedTodayMatches.length > 0
  ) {
    const latest = newlyAddedTodayMatches[0];
    if (latest?.matchId && profile.settings.lastDiscordMatchId !== latest.matchId) {
      profile.settings.lastDiscordMatchId = latest.matchId;
      saveRootState(rootState);
      try {
        await sendDiscordWebhook({
          webhookUrl,
          embed: buildDiscordEmbed(profile, { latestMatch: latest }),
        });
      } catch (err) {
        console.warn('Otomatik maç Discord gönderimi başarısız:', err.message);
      }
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
async function handleApiSync({ silent = false, forceClean = false } = {}) {
  if (!silent) cancelAutoResume();
  const profile = activeProfile();
  const btn = document.getElementById('btnSync');
  const labelEl = btn.querySelector('.btn-label');
  const { riotName, riotTag, region, platform } = profile.settings;
  const apiKey = profile.settings.apiKey || rootState.sharedApiKey;
  if (silent && !apiKey) {
    return { ok: false, error: 'byok_required' };
  }
  const canUseServerKey = getCloudConfig().hasServerHenrikKey;

  if (!riotName || !riotTag || (!apiKey && !canUseServerKey)) {
    if (!silent) {
      const isTr = getLang() === 'tr';
      openSettingsModal();
      showToast(
        canUseServerKey
          ? isTr
            ? 'Otomatik senkronizasyon için önce Riot ID ve #TAG bilgini gir.'
            : 'Enter your Riot ID and #TAG before syncing.'
          : isTr
            ? 'Otomatik senkronizasyon için önce Riot ID ve HenrikDev API anahtarını gir.'
            : 'Enter your Riot ID and HenrikDev API key before syncing.',
        'warn'
      );
    }
    return { ok: false, error: 'missing_credentials' };
  }

  btn.disabled = true;
  btn.classList.add('btn-syncing');

  try {
    if (forceClean) {
      profile.matches = [];
      profile.settings.puuid = null;
      profile.settings.lastSyncAt = null;
    }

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
    const wasIncremental = !forceClean && usingSharedQuota && existingKnownMatchIds.length > 0;

    let result = await syncFromHenrikApi({
      riotName,
      riotTag,
      region,
      platform: platform || 'pc',
      apiKey,
      allowServerKey: canUseServerKey,
      existingKnownMatchIds,
      incremental: wasIncremental,
      existingMissingMatchIds,
      unavailableMatchIds,
      maxLookups: usingSharedQuota ? 0 : silent ? 4 : 10,
      onProgress: (msg) => {
        if (!silent && labelEl) labelEl.textContent = msg;
      },
    });

    const prevPuuid = profile.settings.puuid;
    const existingApi = profile.matches.filter((m) => m && m.source === 'api' && m.matchId);
    const fetchedIds = new Set((result.matches || []).map((m) => m.matchId).filter(Boolean));
    const fetchedDates = (result.matches || []).map((m) => m.date).filter(Boolean).sort();
    const oldestFetchedDate = fetchedDates[0] || '';
    const foreignAfterOldest = oldestFetchedDate
      ? existingApi.filter((m) => m.date && m.date > oldestFetchedDate && !fetchedIds.has(m.matchId))
      : [];
    const overlapCount = existingApi.filter((m) => fetchedIds.has(m.matchId)).length;
    const latestExistingDate = existingApi.map((m) => m.date).filter(Boolean).sort().pop() || '';
    const zeroOverlapInWindow =
      existingApi.length > 0 &&
      fetchedIds.size > 0 &&
      overlapCount === 0 &&
      latestExistingDate >= oldestFetchedDate;
    const puuidMismatch = Boolean(prevPuuid && result.puuid && prevPuuid !== result.puuid);

    let cleanedForeignCount = 0;
    let forceCloudReconcile = Boolean(forceClean);

    if (!forceClean && (puuidMismatch || foreignAfterOldest.length > 0 || zeroOverlapInWindow)) {
      cleanedForeignCount = profile.matches.length;
      profile.matches = [];
      forceCloudReconcile = true;
      if (puuidMismatch) {
        profile.settings.challengeStartDate = getTodayKey();
        revokeVerificationOnIdentitySwitch();
      }
      if (wasIncremental) {
        result = await syncFromHenrikApi({
          riotName,
          riotTag,
          region,
          platform: platform || 'pc',
          apiKey,
          allowServerKey: canUseServerKey,
          existingKnownMatchIds: [],
          incremental: false,
          existingMissingMatchIds: [],
          unavailableMatchIds: [],
          maxLookups: usingSharedQuota ? 0 : silent ? 4 : 10,
          onProgress: (msg) => {
            if (!silent && labelEl) labelEl.textContent = msg;
          },
        });
      }
    }

    if (result.puuid) {
      profile.matches = profile.matches.filter((m) => !m.puuid || m.puuid === result.puuid);
      profile.settings.puuid = result.puuid;
    }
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

    const hadPriorBaseline = existingKnownMatchIds.length > 0 && cleanedForeignCount === 0;
    const todayKey = getTodayKey();
    const newlyAddedTodayMatches = [];
    let addedCount = 0;
    let enrichedCount = 0;

    for (const m of result.matches) {
      const key = m.matchId || m.id;
      const existing = existingByKey.get(key);
      if (!existing) {
        if (result.puuid && !m.puuid) m.puuid = result.puuid;
        profile.matches.push(m);
        existingByKey.set(key, m);
        addedCount += 1;
        if (m.date === todayKey) newlyAddedTodayMatches.push(m);
      } else if (existing.source === 'api') {
        if (result.puuid && !existing.puuid) existing.puuid = result.puuid;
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
    await checkMilestonesAndNotify(profile, { newlyAddedTodayMatches, hadPriorBaseline });

    if (forceCloudReconcile) {
      const cloudUser = getCloudUser();
      if (cloudUser) {
        try {
          await pushCloudState(cloudUser.id, rootState, { forceFull: true });
          await syncPublicSnapshotInBackground({ ensureCreated: true });
        } catch (cloudErr) {
          console.warn('Temiz senkronizasyon bulut güncellemesi başarısız:', cloudErr?.message || cloudErr);
        }
      }
    }

    const isTr = getLang() === 'tr';
    const stillMissing = profile.matches.filter(isApiMatchIncomplete).length;
    if (!silent) {
      const parts = [];
      if (addedCount > 0) {
        parts.push(
          isTr
            ? `${addedCount} yeni maç eklendi`
            : `${addedCount} new match${addedCount > 1 ? 'es' : ''} added`
        );
      }
      if (enrichedCount > 0) {
        parts.push(
          isTr
            ? `${enrichedCount} maç detayı tamamlandı`
            : `${enrichedCount} match detail${enrichedCount > 1 ? 's' : ''} updated`
        );
      }
      let summaryMsg;
      if (cleanedForeignCount > 0 || forceClean) {
        summaryMsg = isTr
          ? `Önceki/yabancı hesap maçları temizlendi ve ${result.totalFetched} maç bu hesap için yeniden senkronize edildi (${addedCount} maç eklendi).`
          : `Previous account matches cleared and ${result.totalFetched} matches re-synced cleanly (${addedCount} added).`;
      } else {
        summaryMsg =
          parts.length > 0
            ? isTr
              ? `Senkronize edildi! ${parts.join(', ')} (Arşivden toplam ${result.totalFetched} maç tarandı).`
              : `Synced! ${parts.join(', ')} (${result.totalFetched} matches checked in archive).`
            : isTr
              ? `Güncel! Mevcut rank/KP yenilendi (Arşivde ${result.totalFetched} maç kontrol edildi).`
              : `Up to date! Rank & KP refreshed (${result.totalFetched} matches checked in archive).`;
      }

      if (stillMissing > 0 && result.rateLimited) {
        const waitSec = result.retryAfterSeconds || 60;
        summaryMsg += isTr
          ? ` API limiti nedeniyle ${waitSec} sn sonra kalan ${stillMissing} maç otomatik tamamlanacak.`
          : ` Due to API rate limit, ${stillMissing} remaining match details will auto-resume in ${waitSec}s.`;
        scheduleAutoResume(waitSec, stillMissing, 'rate_limit');
      }

      showToast(summaryMsg, result.rateLimited ? 'warn' : 'success');
    } else if (addedCount > 0) {
      showToast(
        isTr
          ? `Arka plan senkronizasyonu: ${addedCount} yeni maç eklendi.`
          : `Background sync: ${addedCount} new match${addedCount > 1 ? 'es' : ''} added.`,
        'success'
      );
    }
    return { ok: true, addedCount, totalFetched: result.totalFetched };
  } catch (err) {
    const isTr = getLang() === 'tr';
    const errMsg = err?.message || (isTr ? 'API senkronizasyonu başarısız oldu.' : 'API sync failed.');
    if (!silent) showToast(errMsg, 'error');
    return { ok: false, error: errMsg };
  } finally {
    btn.disabled = false;
    btn.classList.remove('btn-syncing');
    if (labelEl) labelEl.textContent = t('btnSync');
  }
}

async function handleEnrichMissing(triggerBtn, { isAuto = false } = {}) {
  cancelAutoResume();
  const isTr = getLang() === 'tr';
  const profile = activeProfile();
  const { riotName, riotTag, region, puuid } = profile.settings;
  const apiKey = profile.settings.apiKey || rootState.sharedApiKey;
  const canUseServerKey = getCloudConfig().hasServerHenrikKey;

  if (!riotName || !riotTag || (!apiKey && !canUseServerKey)) {
    if (!isAuto) {
      openSettingsModal();
      showToast(
        canUseServerKey
          ? isTr
            ? 'Eksik detayları çekmek için önce Riot ID ve #TAG bilgini gir.'
            : 'Enter your Riot ID and #TAG to fetch match details.'
          : isTr
            ? 'Eksik detayları çekmek için önce Riot ID ve HenrikDev API anahtarını gir.'
            : 'Enter your Riot ID and HenrikDev API key to fetch match details.',
        'warn'
      );
    }
    return;
  }

  const missingMatches = profile.matches.filter(isApiMatchIncomplete);
  if (missingMatches.length === 0) {
    if (!isAuto) {
      showToast(
        isTr ? 'Tüm API maçlarının detayları zaten dolu!' : 'All API match details are already filled!',
        'success'
      );
    }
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
      const prefix =
        updatedCount > 0
          ? isTr
            ? `${updatedCount} maç tamamlandı. `
            : `${updatedCount} match${updatedCount > 1 ? 'es' : ''} updated. `
          : '';
      const limitMsg = res.rateLimited
        ? isTr
          ? `API limiti (429) doldu; ${waitSec} sn sonra kalan ${stillMissing} maç otomatik devam edecek.`
          : `API rate limit (429) reached; ${stillMissing} remaining matches will auto-resume in ${waitSec}s.`
        : isTr
          ? `Güvenli hız için ${waitSec} sn sonra kalan ${stillMissing} maç otomatik tamamlanacak.`
          : `${stillMissing} remaining matches will auto-resume in ${waitSec}s for rate safety.`;
      showToast(`${prefix}${limitMsg}`, res.rateLimited ? 'warn' : 'info');
      scheduleAutoResume(waitSec, stillMissing, reason);
    } else if (updatedCount > 0) {
      showToast(
        isTr
          ? `${updatedCount} maçın eksik detayları tamamlandı!`
          : `Updated missing details for ${updatedCount} match${updatedCount > 1 ? 'es' : ''}!`,
        'success'
      );
    } else if (unavailableCount > 0) {
      showToast(
        isTr
          ? `${unavailableCount} eski maç HenrikDev arşivinde bulunamadı (404); tekrar sorulmamak üzere işaretlendi.`
          : `${unavailableCount} older match(es) unavailable in HenrikDev archive (404); marked as skipped.`,
        'info'
      );
    } else if (res.rateLimited) {
      scheduleAutoResume(res.retryAfterSeconds || 60, missingMatches.length, 'rate_limit');
      showToast(
        isTr
          ? 'HenrikDev API istek limiti doldu (429). Geri sayım bittiğinde otomatik devam edecek.'
          : 'HenrikDev API rate limit reached (429). Will auto-resume when countdown ends.',
        'warn'
      );
    }
  } catch (err) {
    showToast(
      err.message ||
        (isTr ? 'Eksik detaylar çekilirken hata oluştu.' : 'Failed to fetch missing match details.'),
      'error'
    );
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
  const canAutoSync = hasPersonalApiKey(profile);
  const mins = canAutoSync ? Number(profile.settings.autoSyncMinutes) || 0 : 0;
  if (mins > 0) {
    backgroundSyncTimer = setInterval(() => {
      handleApiSync({ silent: true });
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
  document.getElementById('btnQuickCloudAuth')?.addEventListener('click', () => {
    openAuthModal();
  });

  const focusQuickConnect = () => {
    const p = activeProfile();
    if (p?.settings?.riotName && p?.settings?.riotTag) {
      openSettingsModal();
      return;
    }
    switchView('calendar');
    renderAll();
    const input = document.getElementById('quickRiotName');
    if (input) {
      input.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => input.focus(), 220);
    }
  };

  document.getElementById('btnReplayIntro')?.addEventListener('click', () => {
    openIntroShowcase({ forceManual: true, onStartClick: focusQuickConnect });
  });

  const quickForm = document.getElementById('quickConnectForm');
  const quickErrEl = document.getElementById('quickConnectError');
  const setQuickErr = (msg = '') => {
    if (!quickErrEl) return;
    quickErrEl.hidden = !msg;
    quickErrEl.textContent = msg;
  };

  quickForm?.addEventListener('input', () => setQuickErr(''));

  quickForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    setQuickErr('');
    const isTr = getLang() === 'tr';
    const nameInput = document.getElementById('quickRiotName');
    const tagInput = document.getElementById('quickRiotTag');
    let rName = nameInput.value.trim();
    let rTag = tagInput.value.trim().replace(/^#/, '');
    if (rName.includes('#') && !rTag) {
      const idx = rName.lastIndexOf('#');
      rTag = rName.slice(idx + 1).trim();
      rName = rName.slice(0, idx).trim();
    }
    if (!rName || !rTag) {
      const msg = isTr
        ? 'Riot ID ve #TAG bilgini gir (ör. Oyuncu ve TR1).'
        : 'Enter both your Riot ID and #TAG (e.g. Player and EUW).';
      setQuickErr(msg);
      showToast(msg, 'warn');
      (!rName ? nameInput : tagInput).focus();
      return;
    }

    const profile = activeProfile();
    const apiKey = profile.settings.apiKey || rootState.sharedApiKey;
    const canUseServerKey = getCloudConfig().hasServerHenrikKey;
    const nextRegion = document.getElementById('quickRegion')?.value || 'eu';
    const nextGoal = clampDailyGoal(document.getElementById('quickDailyGoal')?.value);

    if (apiKey || canUseServerKey) {
      const prevSettings = { ...profile.settings };
      const prevLabel = profile.label;
      const prevIsDemo = profile.isDemoMode;
      const prevMatches = [...profile.matches];

      const hadDiffIdentity =
        Boolean(prevSettings.riotName && prevSettings.riotTag) &&
        (prevSettings.riotName.trim().toLowerCase() !== rName.toLowerCase() ||
          prevSettings.riotTag.trim().toLowerCase() !== rTag.toLowerCase() ||
          (prevSettings.region || 'eu').trim().toLowerCase() !== nextRegion.toLowerCase());

      if (hadDiffIdentity) {
        profile.matches = [];
        revokeVerificationOnIdentitySwitch();
      }
      const hadPrevRiot = Boolean(prevSettings.riotName && prevSettings.riotTag);
      const qTodayKey = getTodayKey();
      const qStopLoss = clampStopLossLimit(profile.settings.stopLossLimit);
      if (hadDiffIdentity || !hadPrevRiot) {
        profile.settings.ruleHistory = [
          { from: qTodayKey, dailyGoal: nextGoal, stopLossLimit: qStopLoss },
        ];
      } else {
        const qTodayMatches = profile.matches.filter(
          (m) => m && m.source !== 'demo' && m.date === qTodayKey
        );
        const { ruleHistory } = recordRuleChange(profile.settings, {
          nextDailyGoal: nextGoal,
          nextStopLossLimit: qStopLoss,
          todayKey: qTodayKey,
          todayMatches: qTodayMatches,
        });
        profile.settings.ruleHistory = ruleHistory;
      }
      profile.settings.riotName = rName;
      profile.settings.riotTag = rTag;
      profile.settings.region = nextRegion;
      profile.settings.dailyGoal = nextGoal;
      profile.settings.puuid = null;
      profile.settings.challengeStartDate = qTodayKey;

      const btn = document.getElementById('btnQuickStart');
      const btnLabel = btn?.querySelector('[data-i18n]');
      if (btn) {
        btn.disabled = true;
        btn.classList.add('btn-syncing');
      }
      if (btnLabel) {
        btnLabel.textContent = isTr ? 'Doğrulanıyor...' : 'Verifying...';
      }

      try {
        const res = await handleApiSync({ silent: false });
        if (res?.ok) {
          if (!prevLabel || prevLabel === 'Ana Hesap' || prevLabel === 'Main Account') {
            profile.label = `${rName}#${rTag}`;
          }
          dismissedBannerLevel = null;
          byokBannerDismissed = false;
          persistAndRender();
        } else {
          profile.settings = prevSettings;
          profile.label = prevLabel;
          profile.isDemoMode = prevIsDemo;
          profile.matches = prevMatches;
          setQuickErr(
            res?.error ||
              (isTr
                ? 'Riot ID veya bölge bulunamadı. Bilgilerini kontrol edip tekrar dene.'
                : 'Riot ID or region not found. Check your details and try again.')
          );
          nameInput.focus();
        }
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.classList.remove('btn-syncing');
        }
        if (btnLabel) {
          btnLabel.textContent = t('btnQuickStart');
        }
      }
      return;
    }

    // Fallback when neither server key nor user key is configured
    const hadPrevRiotFallback = Boolean(profile.settings.riotName && profile.settings.riotTag);
    const fTodayKey = getTodayKey();
    const fStopLoss = clampStopLossLimit(profile.settings.stopLossLimit);
    profile.matches = profile.matches.filter((m) => m.source !== 'demo');
    profile.isDemoMode = false;
    if (!hadPrevRiotFallback) {
      profile.settings.ruleHistory = [
        { from: fTodayKey, dailyGoal: nextGoal, stopLossLimit: fStopLoss },
      ];
    } else {
      const fTodayMatches = profile.matches.filter(
        (m) => m && m.source !== 'demo' && m.date === fTodayKey
      );
      const { ruleHistory } = recordRuleChange(profile.settings, {
        nextDailyGoal: nextGoal,
        nextStopLossLimit: fStopLoss,
        todayKey: fTodayKey,
        todayMatches: fTodayMatches,
      });
      profile.settings.ruleHistory = ruleHistory;
    }
    profile.settings.riotName = rName;
    profile.settings.riotTag = rTag;
    profile.settings.region = nextRegion;
    profile.settings.dailyGoal = nextGoal;
    profile.settings.puuid = null;
    profile.settings.challengeStartDate = fTodayKey;
    if (!profile.label || profile.label === 'Ana Hesap' || profile.label === 'Main Account') {
      profile.label = `${rName}#${rTag}`;
    }

    dismissedBannerLevel = null;
    persistAndRender();

    openSettingsModal();
    const detailsEl = document.getElementById('byokApiDetails');
    if (detailsEl) detailsEl.open = true;
    document.getElementById('setApiKey')?.focus();
    showToast(
      isTr
        ? `${rName}#${rTag} kaydedildi! Maçları otomatik çekmek için ücretsiz HenrikDev anahtarını ekleyebilirsin.`
        : `${rName}#${rTag} saved! Add your free HenrikDev key to sync matches automatically.`,
      'info'
    );
  });

  // Language Toggle (EN <-> TR)
  document.getElementById('btnLangToggle').addEventListener('click', (e) => {
    const clickedOpt = e.target.closest?.('[data-lang-opt]')?.dataset?.langOpt;
    const cur = getLang();
    const next =
      clickedOpt === 'en' || clickedOpt === 'tr'
        ? clickedOpt === cur
          ? cur === 'tr'
            ? 'en'
            : 'tr'
          : clickedOpt
        : cur === 'tr'
          ? 'en'
          : 'tr';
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

  document.getElementById('setTargetRankBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeCustomSelectPopovers();
    const pop = document.getElementById('setTargetRankPopover');
    const btn = document.getElementById('setTargetRankBtn');
    if (!pop || !btn) return;
    const nextHidden = !pop.hidden;
    pop.hidden = nextHidden;
    btn.setAttribute('aria-expanded', String(!nextHidden));
    if (!nextHidden) {
      pop.querySelector('.rank-grid-opt.active')?.scrollIntoView({ block: 'nearest' });
    }
  });

  document.getElementById('setTargetRankPopover')?.addEventListener('click', (e) => {
    const opt = e.target.closest('[data-settings-target-rank]');
    if (!opt) return;
    const nextRankId = Number(opt.dataset.settingsTargetRank);
    if (!nextRankId) return;
    renderSettingsRankCards(activeProfile(), nextRankId);
    closeRankPopovers();
  });

  document.addEventListener('click', (e) => {
    const customTrigger = e.target.closest('.kp-select-trigger');
    if (customTrigger) {
      if (customTrigger.disabled) return;
      const wrap = customTrigger.closest('.kp-select-wrap[data-kp-select-for]');
      if (!wrap) return;
      e.stopPropagation();
      const selectId = wrap.dataset.kpSelectFor;
      const pop = wrap.querySelector('.kp-select-popover');
      if (!pop) return;
      const nextHidden = !pop.hidden;
      closeProfilePopover();
      closeSeasonPopover();
      closeRankPopovers();
      closeCustomSelectPopovers(selectId);
      pop.hidden = nextHidden;
      customTrigger.setAttribute('aria-expanded', String(!nextHidden));
      return;
    }

    const customOpt = e.target.closest('.kp-select-opt');
    if (customOpt) {
      const wrap = customOpt.closest('.kp-select-wrap[data-kp-select-for]');
      if (!wrap) return;
      const selectId = wrap.dataset.kpSelectFor;
      const select = document.getElementById(selectId);
      const val = customOpt.dataset.kpSelectValue;
      if (select && val !== undefined) {
        select.value = val;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        syncCustomSelect(selectId);
      }
      closeCustomSelectPopovers();
      return;
    }

    if (!e.target.closest('.kp-select-wrap')) {
      closeCustomSelectPopovers();
    }

    const profWrap = document.getElementById('profileMenuWrap');
    if (profWrap && !profWrap.contains(e.target)) {
      closeProfilePopover();
    }
    const seasonWrap = document.getElementById('seasonMenuWrap');
    if (seasonWrap && !seasonWrap.contains(e.target)) {
      closeSeasonPopover();
    }
    const setRankWrap = document.getElementById('settingsTargetRankWrap');
    if (setRankWrap && !setRankWrap.contains(e.target)) {
      const pop = document.getElementById('setTargetRankPopover');
      const btn = document.getElementById('setTargetRankBtn');
      if (pop) pop.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
    const inlineRankWrap = document.getElementById('inlineTargetRankWrap');
    if (inlineRankWrap && !inlineRankWrap.contains(e.target)) {
      const pop = document.getElementById('inlineTargetRankPopover');
      const btn = document.getElementById('inlineTargetRankBtn');
      if (pop) pop.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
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
    const isTr = getLang() === 'tr';
    const label = document.getElementById('newProfName').value.trim();
    if (!label) return;

    const rNameInput = document.getElementById('newProfRiotName');
    const rTagInput = document.getElementById('newProfRiotTag');
    let rName = rNameInput.value.trim();
    let rTag = rTagInput.value.trim().replace(/^#/, '');
    if (rName.includes('#') && !rTag) {
      const idx = rName.lastIndexOf('#');
      rTag = rName.slice(idx + 1).trim();
      rName = rName.slice(0, idx).trim();
    }
    if ((rName && !rTag) || (!rName && rTag)) {
      showToast(
        isTr
          ? 'Riot ID ve #TAG bilgilerinin ikisini de gir (veya ikisini de boş bırak).'
          : 'Enter both Riot ID and #TAG (or leave both empty).',
        'warn'
      );
      (!rName ? rNameInput : rTagInput).focus();
      return;
    }

    cancelAutoResume();
    const prof = createProfile(rootState, label, { withDemo: false });
    prof.settings.currentKp = 0;
    prof.settings.dailyGoal = clampDailyGoal(document.getElementById('newProfGoal').value);
    prof.settings.riotName = rName;
    prof.settings.riotTag = rTag;

    dismissedBannerLevel = null;
    closeModal('profileModal');
    persistAndRender();
    setupBackgroundSyncTimer();
    if (!document.getElementById('settingsModal').hidden) {
      openSettingsModal();
    }
    showToast(isTr ? `"${label}" profili oluşturuldu.` : `Profile "${label}" created.`, 'success');
  });

  // Topbar buttons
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
      const previewImg = document.getElementById('sharePreviewImg');
      if (previewImg) {
        previewImg.src = sharePreviewUrl;
        previewImg.hidden = false;
      }
      const shareDcBtn = document.getElementById('btnShareDiscord');
      if (shareDcBtn) {
        const hasWebhook = isValidDiscordWebhookUrl(activeProfile().settings.discordWebhookUrl);
        shareDcBtn.disabled = !hasWebhook;
        shareDcBtn.title = hasWebhook ? '' : t('shareNoWebhook');
      }
      document.getElementById('shareModal').hidden = false;
    } catch (err) {
      const isTr = getLang() === 'tr';
      showToast(
        err.message || (isTr ? 'KP Performans Kartı oluşturulamadı.' : 'Could not build KP Card.'),
        'error'
      );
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
    if (!isValidDiscordWebhookUrl(webhookUrl)) {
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
      const isTr = getLang() === 'tr';
      showToast(
        err.message || (isTr ? 'Discord gönderimi başarısız.' : 'Discord upload failed.'),
        'error'
      );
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
      if (err?.name !== 'AbortError') {
        const isTr = getLang() === 'tr';
        showToast(err.message || (isTr ? 'Paylaşım başarısız.' : 'Sharing failed.'), 'error');
      }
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

  // Status banner dismiss
  document.getElementById('statusBanner').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dismiss-banner]');
    if (!btn) return;
    dismissedBannerLevel = btn.dataset.dismissBanner;
    renderStatusBanner(activeProfile(), dismissedBannerLevel);
  });

  // Personal API Key Guidance Banner actions
  document.getElementById('btnBannerEnterApiKey')?.addEventListener('click', () => {
    openSettingsModal();
    const detailsEl = document.getElementById('byokApiDetails');
    if (detailsEl) detailsEl.open = true;
    const keyEl = document.getElementById('setApiKey');
    if (keyEl) {
      keyEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => keyEl.focus(), 120);
    }
  });

  document.getElementById('btnDismissByokBanner')?.addEventListener('click', () => {
    byokBannerDismissed = true;
    renderByokNoticeBanner(activeProfile());
  });

  // Inline Target Rank custom picker on front-and-center Target Rank Road Strip
  document.getElementById('targetRankPanel')?.addEventListener('click', (e) => {
    const btn = e.target.closest('#inlineTargetRankBtn');
    if (btn) {
      e.stopPropagation();
      closeProfilePopover();
      closeSeasonPopover();
      const pop = document.getElementById('inlineTargetRankPopover');
      if (!pop) return;
      const nextHidden = !pop.hidden;
      pop.hidden = nextHidden;
      btn.setAttribute('aria-expanded', String(!nextHidden));
      if (!nextHidden) {
        pop.querySelector('.rank-grid-opt.active')?.scrollIntoView({ block: 'nearest' });
      }
      return;
    }

    const opt = e.target.closest('[data-inline-target-rank]');
    if (!opt) return;
    const nextRankId = Number(opt.dataset.inlineTargetRank);
    if (!nextRankId) return;
    closeRankPopovers();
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

  const switchToMonthScope = (delta) => {
    if (analyticsScope !== 'month' || selectedSeason !== 'all') {
      analyticsScope = 'month';
      selectedSeason = 'all';
      document.querySelectorAll('[data-scope]').forEach((b) => {
        b.classList.toggle('active', b.dataset.scope === 'month');
      });
    }
    shiftMonth(delta);
  };
  document.getElementById('btnAnalyticsPrevMonth').addEventListener('click', () => switchToMonthScope(-1));
  document.getElementById('btnAnalyticsNextMonth').addEventListener('click', () => switchToMonthScope(1));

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

  // Day Detail actions (Tags & Note only)
  document.getElementById('dayDetailPanel').addEventListener('click', (e) => {
    const profile = activeProfile();
    const editBtn = e.target.closest('[data-edit-match]');
    if (editBtn) {
      const m = profile.matches.find((item) => item.id === editBtn.dataset.editMatch);
      if (m) openMatchModal({ editMatch: m });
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
    if (backdrop.id === 'introShowcaseModal') return;
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.hidden = true;
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!document.getElementById('introShowcaseModal')?.hidden) {
        return;
      }
      const popoverOpen =
        !document.getElementById('setTargetRankPopover')?.hidden ||
        !document.getElementById('inlineTargetRankPopover')?.hidden ||
        Boolean(document.querySelector('.kp-select-popover:not([hidden])'));
      if (popoverOpen) {
        closeRankPopovers();
        closeCustomSelectPopovers();
        return;
      }
      closeProfilePopover();
      closeSeasonPopover();
      closeRankPopovers();
      closeCustomSelectPopovers();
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
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setAuthInlineMsg(
        isTr ? 'Geçerli bir e-posta adresi gir.' : 'Enter a valid email address.',
        'error'
      );
      document.getElementById('authEmailInput')?.focus();
      return;
    }
    const btn = document.getElementById('btnMagicLink');
    if (btn) btn.disabled = true;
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
    } finally {
      if (btn) btn.disabled = false;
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
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setAuthInlineMsg(
        isTr ? 'Geçerli bir e-posta adresi gir.' : 'Enter a valid email address.',
        'error'
      );
      document.getElementById('authEmailInput')?.focus();
      return;
    }
    const btn = document.getElementById('btnForgotPassword');
    if (btn) btn.disabled = true;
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
    } finally {
      if (btn) btn.disabled = false;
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
      pendingVerification = null;
      verifyBusy = false;
      verifyMessage = '';
      lastServerSnapshotSyncAt = 0;
      lastServerSnapshotIdentity = '';
      renderAll();
      showToast(isTr ? 'Bulut oturumundan çıkış yapıldı.' : 'Signed out of Supabase Cloud.', 'info');
    } catch (err) {
      showToast(err?.message || 'Çıkış yapılamadı.', 'error');
    }
  });

  document.getElementById('btnDeleteCloudAccount')?.addEventListener('click', async () => {
    const user = getCloudUser();
    if (!user) return;
    const isTr = getLang() === 'tr';
    const realMatches = rootState.profiles.reduce(
      (sum, p) => sum + (p.isDemoMode ? 0 : (p.matches || []).filter((m) => m.source !== 'demo').length),
      0
    );
    const identifier = user.email || user.user_metadata?.full_name || user.user_metadata?.name || user.id;
    const promptText = t('deleteCloudAccountPrompt', {
      account: identifier,
      matches: realMatches,
    });
    const typed = window.prompt(promptText, '');
    if (typed === null) return;
    const norm = typed.trim().toUpperCase();
    const accepted = isTr ? norm === 'SİL' || norm === 'SIL' : norm === 'DELETE';
    if (!accepted) {
      showToast(t('deleteCloudAccountCancelled'), 'warn');
      return;
    }

    const btn = document.getElementById('btnDeleteCloudAccount');
    if (btn) btn.disabled = true;
    try {
      await deleteCloudAccount();
      lastSyncedUserId = null;
      myPublicSnapshot = null;
      mySquads = [];
      activeSquadId = null;
      pendingVerification = null;
      verifyBusy = false;
      verifyMessage = '';
      lastServerSnapshotSyncAt = 0;
      lastServerSnapshotIdentity = '';
      renderAll();
      document.getElementById('authModal').hidden = false;
      showToast(t('deleteCloudAccountSuccess'), 'success');
    } catch (err) {
      showToast(err?.message || (isTr ? 'Bulut hesabı silinemedi.' : 'Failed to delete cloud account.'), 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.getElementById('linkedProvidersList')?.addEventListener('click', async (e) => {
    const linkBtn = e.target.closest('[data-link-provider]');
    const unlinkBtn = e.target.closest('[data-unlink-provider]');
    if (!linkBtn && !unlinkBtn) return;

    const user = getCloudUser();
    const isTr = getLang() === 'tr';
    const msgEl = document.getElementById('linkedProvidersMsg');
    const showLinkMsg = (text, type = 'error') => {
      if (!msgEl) return;
      if (!text) {
        msgEl.hidden = true;
        msgEl.textContent = '';
        msgEl.className = 'auth-inline-msg';
        return;
      }
      msgEl.hidden = false;
      msgEl.textContent = text;
      msgEl.className = `auth-inline-msg ${type === 'error' ? 'is-error' : 'is-success'}`;
    };

    if (!user) return;
    showLinkMsg('');

    if (linkBtn) {
      const provider = linkBtn.dataset.linkProvider;
      linkBtn.disabled = true;
      try {
        await linkOAuthIdentity(provider);
      } catch (err) {
        showLinkMsg(formatAuthError(err, isTr), 'error');
        linkBtn.disabled = false;
      }
      return;
    }

    if (unlinkBtn) {
      const provider = unlinkBtn.dataset.unlinkProvider;
      const identities = Array.isArray(user.identities) ? user.identities : [];
      const targetIdentity = identities.find(
        (i) => String(i?.provider || '').toLowerCase() === provider
      );
      if (!targetIdentity) return;
      const label = provider === 'google' ? 'Google' : provider === 'discord' ? 'Discord' : provider;
      if (!window.confirm(t('unlinkProviderConfirm', { provider: label }))) return;

      unlinkBtn.disabled = true;
      try {
        await unlinkOAuthIdentity(targetIdentity);
        renderCloudStatusUi();
        showLinkMsg(t('unlinkProviderSuccess'), 'success');
      } catch (err) {
        showLinkMsg(formatAuthError(err, isTr), 'error');
        unlinkBtn.disabled = false;
      }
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

      if (e.target.closest('#btnStartRiotVerify')) {
        const user = getCloudUser();
        const isTr = getLang() === 'tr';
        if (!user) {
          openAuthModal();
          return;
        }
        const profile = activeProfile();
        const s = profile.settings || {};
        if (!s.riotName || !s.riotTag) {
          openSettingsModal();
          showToast(t('verifyNeedRiotId'), 'warn');
          return;
        }
        verifyBusy = true;
        verifyMessage = '';
        renderAll();
        try {
          pendingVerification = await startRiotVerification({
            riotName: s.riotName,
            riotTag: s.riotTag,
            region: s.region || 'eu',
            excludeCardId: pendingVerification?.required_card_id || '',
            userApiKey: s.apiKey || rootState.sharedApiKey || '',
          });
          showToast(t('verifyStartedToast'), 'info');
        } catch (err) {
          const msg = formatVerifyError(err, isTr);
          verifyMessage = msg;
          showToast(msg, 'error');
        } finally {
          verifyBusy = false;
          renderAll();
        }
        return;
      }

      if (e.target.closest('#btnCheckRiotVerify')) {
        const user = getCloudUser();
        const isTr = getLang() === 'tr';
        if (!user) {
          openAuthModal();
          return;
        }
        const profile = activeProfile();
        const s = profile.settings || {};
        const resetChallenge = Boolean(document.getElementById('verifyResetChallenge')?.checked);
        verifyBusy = true;
        verifyMessage = '';
        renderAll();
        try {
          const checkRes = await checkRiotVerification({
            dailyGoal: clampDailyGoal(s.dailyGoal),
            stopLossLimit: clampStopLossLimit(s.stopLossLimit),
            ruleHistory: s.ruleHistory || [],
            targetRankId: Number(s.targetRankId) || 21,
            challengeStartDate: s.challengeStartDate || '',
            resetChallenge,
            userApiKey: s.apiKey || rootState.sharedApiKey || '',
          });
          if (checkRes?.verified) {
            pendingVerification = null;
            verifyMessage = '';
            if (checkRes.snapshot) {
              myPublicSnapshot = checkRes.snapshot;
              lastServerSnapshotSyncAt = Date.now();
              syncChallengeStartDateFromSnapshot(checkRes.snapshot);
            }
            showToast(t(resetChallenge ? 'verifySuccessResetToast' : 'verifySuccessToast'), 'success');
            if (!publicSearchQuery) runPublicProfileSearch('');
          } else {
            verifyMessage = t('verifyNotMatchedYet');
            showToast(t('verifyNotMatchedYet'), 'warn');
          }
        } catch (err) {
          const msg = formatVerifyError(err, isTr);
          verifyMessage = msg;
          if (String(err?.code || '').includes('CHALLENGE_EXPIRED')) {
            pendingVerification = null;
          }
          showToast(msg, 'error');
        } finally {
          verifyBusy = false;
          renderAll();
        }
        return;
      }

      if (e.target.closest('#btnResetChallenge')) {
        const user = getCloudUser();
        if (!user) {
          openAuthModal();
          return;
        }
        if (!myPublicSnapshot?.is_verified) {
          showToast(formatVerifyError({ code: 'VERIFICATION_REQUIRED' }, getLang() === 'tr'), 'warn');
          return;
        }
        if (!window.confirm(t('resetChallengeConfirm'))) return;

        const profile = activeProfile();
        const s = profile.settings || {};
        verifyBusy = true;
        renderAll();
        try {
          const snap = await resetVerifiedChallenge({
            riotName: s.riotName || '',
            riotTag: s.riotTag || '',
            region: s.region || 'eu',
            dailyGoal: clampDailyGoal(s.dailyGoal),
            stopLossLimit: clampStopLossLimit(s.stopLossLimit),
            targetRankId: Number(s.targetRankId) || 21,
            isPublic: Boolean(myPublicSnapshot?.is_public),
            userApiKey: s.apiKey || rootState.sharedApiKey || '',
          });
          if (snap) {
            myPublicSnapshot = snap;
            lastServerSnapshotSyncAt = Date.now();
            syncChallengeStartDateFromSnapshot(snap);
            profile.settings.ruleHistory = [
              {
                from: snap.challenge_start_date || getTodayKey(),
                dailyGoal: clampDailyGoal(s.dailyGoal),
                stopLossLimit: clampStopLossLimit(s.stopLossLimit),
              },
            ];
            saveRootState(rootState);
          }
          showToast(t('resetChallengeSuccessToast'), 'success');
          if (myPublicSnapshot?.is_public && !publicSearchQuery) runPublicProfileSearch('');
        } catch (err) {
          const msg = String(err?.code || err?.message || '').toUpperCase();
          if (msg.includes('RESET_COOLDOWN_ACTIVE') || err?.status === 429) {
            showToast(t('resetChallengeCooldownToast'), 'warn');
          } else {
            showToast(err?.message || (getLang() === 'tr' ? 'Mücadele sıfırlanamadı.' : 'Failed to reset challenge.'), 'error');
          }
        } finally {
          verifyBusy = false;
          renderAll();
        }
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
        await loadSquadAndSnapshotData({ refreshSnapshot: true });
        return;
      }

      const leaveBtn = e.target.closest('[data-leave-squad]');
      if (leaveBtn) {
        const sqId = leaveBtn.dataset.leaveSquad;
        const sqName = mySquads.find((s) => s.id === sqId)?.name || '';
        if (!window.confirm(t('leaveSquadConfirm', { name: sqName }))) return;
        const isTr = getLang() === 'tr';
        leaveBtn.disabled = true;
        try {
          await leaveSquad(sqId);
          await loadSquadAndSnapshotData({ refreshSnapshot: false });
          showToast(isTr ? 'Ekipten ayrıldın.' : 'Left the squad.', 'info');
        } catch (err) {
          leaveBtn.disabled = false;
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
        const btn = document.getElementById('btnSavePublicProfile');
        if (btn) btn.disabled = true;
        try {
          if (!myPublicSnapshot) {
            await syncPublicSnapshotInBackground({ ensureCreated: true, force: true });
          }
          myPublicSnapshot = await updatePublicProfilePrefs({ isPublic });
          renderAll();
          if (isPublic && !publicSearchQuery) runPublicProfileSearch('');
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
          if (msg.toUpperCase().includes('VERIFICATION_REQUIRED')) {
            showToast(formatVerifyError({ code: 'VERIFICATION_REQUIRED' }, isTr), 'warn');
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

  const guideViewEl = document.getElementById('viewGuide');
  if (guideViewEl) {
    guideViewEl.addEventListener('click', (e) => {
      const actionBtn = e.target.closest('[data-guide-action]');
      if (!actionBtn) return;
      const action = actionBtn.dataset.guideAction;
      if (action === 'watch-intro') {
        openIntroShowcase({ forceManual: true, onStartClick: focusQuickConnect });
      } else if (action === 'start-now') {
        focusQuickConnect();
      } else if (action === 'go-calendar') {
        switchView('calendar');
      } else if (action === 'go-analytics') {
        switchView('analytics');
      } else if (action === 'go-squad') {
        switchView('squad');
      } else if (action === 'open-settings') {
        openSettingsModal();
      } else if (action === 'open-cloud') {
        openAuthModal();
      }
    });
  }

  // Match Tags & Note form submit
  document.getElementById('matchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const profile = activeProfile();
    const editId = document.getElementById('matchEditId').value;
    const prevIdx = editId ? profile.matches.findIndex((m) => m.id === editId) : -1;
    if (prevIdx === -1) {
      closeModal('matchModal');
      return;
    }

    profile.matches[prevIdx] = {
      ...profile.matches[prevIdx],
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
  });

  // Profile actions inside Settings
  document.getElementById('btnRenameProfile').addEventListener('click', () => {
    const profile = activeProfile();
    const isTr = getLang() === 'tr';
    const nameInput = document.getElementById('setProfileName');
    const nextName = nameInput.value.trim();
    if (!nextName) {
      showToast(isTr ? 'Profil adı boş olamaz.' : 'Profile name cannot be empty.', 'warn');
      nameInput.focus();
      return;
    }
    if (renameProfile(rootState, profile.id, nextName)) {
      persistAndRender();
      showToast(
        isTr ? `Profil adı "${nextName}" olarak güncellendi.` : `Profile renamed to "${nextName}".`,
        'success'
      );
    }
  });

  document.getElementById('btnNewProfile').addEventListener('click', () => {
    openNewProfileModal();
  });

  // Request Browser Notification permission on checkbox enable
  document.getElementById('setNotifications').addEventListener('change', async (e) => {
    if (!e.target.checked) return;
    const isTr = getLang() === 'tr';
    if (typeof Notification === 'undefined') {
      e.target.checked = false;
      updateNotificationControlState();
      showToast(t('hintNotificationsUnsupported'), 'warn');
      return;
    }
    if (Notification.permission === 'default') {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        e.target.checked = false;
        updateNotificationControlState();
        showToast(
          perm === 'denied'
            ? t('hintNotificationsDenied')
            : isTr
              ? 'Bildirim izni verilmedi.'
              : 'Notification permission was not granted.',
          'warn'
        );
      }
    } else if (Notification.permission === 'denied') {
      e.target.checked = false;
      updateNotificationControlState();
      showToast(t('hintNotificationsDenied'), 'warn');
    }
  });

  // Send Discord summary manually
  document.getElementById('btnSendDiscordNow').addEventListener('click', async () => {
    const isTr = getLang() === 'tr';
    const profile = activeProfile();
    const webhookInput = document.getElementById('setDiscordWebhook');
    const webhookUrl = webhookInput.value.trim();
    if (!isValidDiscordWebhookUrl(webhookUrl)) {
      updateDiscordControlState();
      showToast(t(webhookUrl ? 'hintDiscordWebhookInvalid' : 'hintDiscordWebhookRequired'), 'warn');
      webhookInput.focus();
      return;
    }
    profile.settings.discordWebhookUrl = webhookUrl;
    saveRootState(rootState);

    const btn = document.getElementById('btnSendDiscordNow');
    if (btn) btn.disabled = true;
    try {
      await sendDiscordWebhook({
        webhookUrl,
        embed: buildDiscordEmbed(profile),
      });
      showToast(
        isTr ? 'Günlük KP özeti Discord\'a gönderildi!' : 'Daily KP summary sent to Discord!',
        'success'
      );
    } catch (err) {
      showToast(
        err.message || (isTr ? 'Discord gönderimi başarısız oldu.' : 'Failed to send Discord summary.'),
        'error'
      );
    } finally {
      updateDiscordControlState();
    }
  });

  // Send demo desktop notification
  document.getElementById('btnTestNotification').addEventListener('click', async () => {
    const isTr = getLang() === 'tr';
    if (typeof Notification === 'undefined') {
      updateNotificationControlState();
      showToast(t('hintNotificationsUnsupported'), 'warn');
      return;
    }

    let perm = Notification.permission;
    if (perm === 'default') {
      perm = await Notification.requestPermission();
    }
    updateNotificationControlState();

    if (perm !== 'granted') {
      showToast(
        perm === 'denied'
          ? t('hintNotificationsDenied')
          : isTr
            ? 'Tarayıcı bildirim izni verilmedi. Adres çubuğundan izin verebilirsin.'
            : 'Notification permission denied. Please allow notifications in your browser settings.',
        'warn'
      );
      return;
    }

    const profile = activeProfile();
    const goal = Number(profile.settings.dailyGoal) || 25;
    const stopLoss = Math.abs(Number(profile.settings.stopLossLimit) || 30);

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

  document.getElementById('setApiKey')?.addEventListener('input', () => {
    updateAutoSyncControlState();
    setSettingsApiVerifyFeedback('', '');
  });
  document.getElementById('btnSettingsPasteApiKey')?.addEventListener('click', async () => {
    const keyInput = document.getElementById('setApiKey');
    const isTr = getLang() === 'tr';
    if (!keyInput) return;
    if (navigator.clipboard?.readText) {
      try {
        const clip = (await navigator.clipboard.readText()).trim();
        if (clip) {
          keyInput.value = clip;
          updateAutoSyncControlState();
          setSettingsApiVerifyFeedback(
            'busy',
            isTr
              ? 'Panodan yapıştırıldı! Şimdi "Doğrula"ya veya "Ayarları Kaydet"e bas.'
              : 'Pasted from clipboard! Click "Verify" or "Save Settings".'
          );
          return;
        }
      } catch {
        // Permission denied -> manual paste fallback
      }
    }
    keyInput.focus();
    setSettingsApiVerifyFeedback(
      'busy',
      isTr ? 'Kutuya sağ tıkla veya Ctrl+V ile yapıştır.' : 'Right-click or press Ctrl+V to paste.'
    );
  });
  document.getElementById('btnSettingsVerifyApiKey')?.addEventListener('click', async () => {
    const keyInput = document.getElementById('setApiKey');
    const verifyBtn = document.getElementById('btnSettingsVerifyApiKey');
    const isTr = getLang() === 'tr';
    if (!keyInput) return;
    const raw = keyInput.value.trim();
    keyInput.value = raw;
    updateAutoSyncControlState();
    if (verifyBtn) verifyBtn.disabled = true;
    setSettingsApiVerifyFeedback(
      'busy',
      isTr ? 'HenrikDev üzerinden anahtar kontrol ediliyor...' : 'Checking key with HenrikDev...'
    );
    const region = document.getElementById('setRegion')?.value || activeProfile().settings.region || 'eu';
    const res = await validateHenrikApiKey(raw, { region });
    if (verifyBtn) verifyBtn.disabled = false;
    if (!res.ok) {
      setSettingsApiVerifyFeedback('err', formatApiValidationMessage(res, isTr));
      keyInput.focus();
      return;
    }
    lastVerifiedApiKey = res.trimmed;
    const autoEl = document.getElementById('setAutoSync');
    if (autoEl && (autoEl.disabled || autoEl.value === '0')) {
      autoEl.disabled = false;
      autoEl.value = '3';
    }
    updateAutoSyncControlState();
    setSettingsApiVerifyFeedback('ok', formatApiValidationMessage(res, isTr));
  });
  document.getElementById('setAutoSync')?.addEventListener('change', updateAutoSyncControlState);
  document.getElementById('setDiscordWebhook')?.addEventListener('input', updateDiscordControlState);
  document.getElementById('setDiscordWebhook')?.addEventListener('change', updateDiscordControlState);

  // Settings form submit
  document.getElementById('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const isTr = getLang() === 'tr';
    const profile = activeProfile();
    const riotNameInput = document.getElementById('setRiotName');
    const riotTagInput = document.getElementById('setRiotTag');
    let nextName = riotNameInput.value.trim();
    let nextTag = riotTagInput.value.trim().replace(/^#/, '');
    if (nextName.includes('#') && !nextTag) {
      const idx = nextName.lastIndexOf('#');
      nextTag = nextName.slice(idx + 1).trim();
      nextName = nextName.slice(0, idx).trim();
    }
    if ((nextName && !nextTag) || (!nextName && nextTag)) {
      showToast(
        isTr
          ? 'Riot ID ve #TAG bilgilerinin ikisini de gir (veya ikisini de boş bırak).'
          : 'Enter both Riot ID and #TAG (or leave both empty).',
        'warn'
      );
      (!nextName ? riotNameInput : riotTagInput).focus();
      return;
    }

    const webhookInput = document.getElementById('setDiscordWebhook');
    const rawWebhook = webhookInput.value.trim();
    const hasValidWebhook = isValidDiscordWebhookUrl(rawWebhook);
    if (rawWebhook && !hasValidWebhook) {
      updateDiscordControlState();
      showToast(t('hintDiscordWebhookInvalid'), 'error');
      webhookInput.focus();
      return;
    }

    const nextRegion = document.getElementById('setRegion').value;
    const keyInput = document.getElementById('setApiKey');
    const apiKey = keyInput.value.trim();
    keyInput.value = apiKey;
    const savedKey = (profile.settings.apiKey || rootState.sharedApiKey || '').trim();
    let justConnectedValidKey = false;

    if (apiKey && apiKey !== savedKey && apiKey !== lastVerifiedApiKey) {
      const submitBtn = document.querySelector('#settingsForm button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;
      setSettingsApiVerifyFeedback(
        'busy',
        isTr ? 'Anahtar doğrulanıyor...' : 'Verifying key...'
      );
      const res = await validateHenrikApiKey(apiKey, { region: nextRegion });
      if (submitBtn) submitBtn.disabled = false;
      if (!res.ok) {
        const detailsEl = document.getElementById('byokApiDetails');
        if (detailsEl) detailsEl.open = true;
        const msg = formatApiValidationMessage(res, isTr);
        setSettingsApiVerifyFeedback('err', msg);
        showToast(msg, 'error');
        keyInput.focus();
        return;
      }
      lastVerifiedApiKey = res.trimmed;
      justConnectedValidKey = true;
      setSettingsApiVerifyFeedback('ok', formatApiValidationMessage(res, isTr));
    }

    const prevName = (profile.settings.riotName || '').trim().toLowerCase();
    const prevTag = (profile.settings.riotTag || '').trim().toLowerCase();
    const prevRegion = (profile.settings.region || 'eu').trim().toLowerCase();
    const riotIdentityChanged =
      nextName.toLowerCase() !== prevName ||
      nextTag.toLowerCase() !== prevTag ||
      nextRegion.toLowerCase() !== prevRegion;
    const hadPreviousAccount = Boolean(prevName && prevTag);

    if (riotIdentityChanged) {
      profile.settings.puuid = null;
      profile.settings.lastSyncAt = null;
      revokeVerificationOnIdentitySwitch();
      if (hadPreviousAccount) {
        profile.matches = [];
        profile.settings.currentKp = 0;
        profile.settings.challengeStartDate = getTodayKey();
      } else if (nextName && nextTag) {
        profile.settings.challengeStartDate = getTodayKey();
      }
    }

    const profLabel = document.getElementById('setProfileName').value.trim();
    if (profLabel) profile.label = profLabel;

    const nextGoal = clampDailyGoal(document.getElementById('setDailyGoal').value);
    const nextStopLoss = clampStopLossLimit(document.getElementById('setStopLoss').value);
    const todayKey = getTodayKey();
    let deferredToTomorrow = false;

    if (riotIdentityChanged && (hadPreviousAccount || (nextName && nextTag))) {
      profile.settings.ruleHistory = [
        { from: todayKey, dailyGoal: nextGoal, stopLossLimit: nextStopLoss },
      ];
    } else {
      const todayMatches = profile.matches.filter(
        (m) => m && m.source !== 'demo' && m.date === todayKey
      );
      const resRule = recordRuleChange(profile.settings, {
        nextDailyGoal: nextGoal,
        nextStopLossLimit: nextStopLoss,
        todayKey,
        todayMatches,
      });
      profile.settings.ruleHistory = resRule.ruleHistory;
      deferredToTomorrow = resRule.deferredToTomorrow;
    }

    profile.settings.dailyGoal = nextGoal;
    profile.settings.stopLossLimit = nextStopLoss;
    profile.settings.targetRankId = Number(document.getElementById('setTargetRankValue')?.value) || profile.settings.targetRankId || 21;
    profile.settings.riotName = nextName;
    profile.settings.riotTag = nextTag;
    profile.settings.region = nextRegion;

    profile.settings.apiKey = apiKey;
    rootState.sharedApiKey = apiKey;

    const chosenAuto = Number(document.getElementById('setAutoSync').value) || 0;
    profile.settings.autoSyncMinutes = apiKey
      ? justConnectedValidKey && chosenAuto === 0
        ? 3
        : chosenAuto
      : 0;
    const notifGranted = typeof Notification !== 'undefined' && Notification.permission === 'granted';
    profile.settings.notificationsEnabled =
      notifGranted && document.getElementById('setNotifications').checked;
    profile.settings.discordWebhookUrl = hasValidWebhook ? rawWebhook : '';
    profile.settings.discordAutoSendOnGoal =
      hasValidWebhook && document.getElementById('setDiscordAutoGoal').checked;
    const autoMatchInput = document.getElementById('setDiscordAutoMatch');
    if (autoMatchInput) {
      profile.settings.discordAutoSendOnMatch = hasValidWebhook && autoMatchInput.checked;
    }

    dismissedBannerLevel = null;
    closeModal('settingsModal');
    persistAndRender();
    setupBackgroundSyncTimer();
    if (riotIdentityChanged && nextName && nextTag) {
      showToast(
        hadPreviousAccount
          ? isTr
            ? 'Riot hesabı değiştirildi — eski hesap verileri temizlendi, yeni hesap senkronize ediliyor...'
            : 'Riot account changed — previous data cleared, syncing new account...'
          : isTr
          ? 'Ayarlar kaydedildi — hesap senkronize ediliyor...'
          : 'Settings saved — syncing account...',
        'info'
      );
      handleApiSync({ silent: false });
    } else if (deferredToTomorrow) {
      showToast(
        isTr
          ? 'Ayarlar kaydedildi — yeni Stop-Loss limiti yarından itibaren geçerli olacak (bugünkü serin korundu).'
          : 'Settings saved — new Stop-Loss limit takes effect tomorrow (today’s streak is preserved).',
        'info'
      );
    } else if (justConnectedValidKey) {
      showToast(
        formatApiValidationMessage({ ok: true, code: 'VALID' }, isTr),
        'success'
      );
    } else {
      showToast(isTr ? 'Ayarlar kaydedildi.' : 'Settings saved.', 'success');
    }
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
    const isTr = getLang() === 'tr';
    showToast(
      isTr
        ? 'Yedek dosyası indirildi (API anahtarı ve Webhook URL hariç tutuldu).'
        : 'Backup downloaded (API key & Webhook URL excluded).',
      'success'
    );
  });

  // Clean Re-Sync: wipe active profile matches and pull a fresh full archive for the active Riot ID
  document.getElementById('btnResyncClean')?.addEventListener('click', () => {
    closeModal('settingsModal');
    handleApiSync({ silent: false, forceClean: true });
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
  const hashParams =
    typeof window !== 'undefined' && window.location.hash
      ? new URLSearchParams(window.location.hash.replace(/^#/, ''))
      : new URLSearchParams();
  const oauthErrorCode = urlParams.get('error_code') || hashParams.get('error_code') || '';
  const oauthErrorDesc =
    urlParams.get('error_description') ||
    hashParams.get('error_description') ||
    urlParams.get('error') ||
    hashParams.get('error') ||
    '';
  if (oauthErrorDesc && typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
    const cleanUrl = new URL(window.location.href);
    ['error', 'error_code', 'error_description'].forEach((k) => cleanUrl.searchParams.delete(k));
    const qs = cleanUrl.searchParams.toString();
    const keepHash =
      cleanUrl.hash && !/error(_code|_description)?=/i.test(cleanUrl.hash) ? cleanUrl.hash : '';
    window.history.replaceState({}, '', `${cleanUrl.pathname}${qs ? `?${qs}` : ''}${keepHash}`);
  }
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
  initMagneticCursor();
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
    setLang(rootState.lang || 'en');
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
      pendingVerification = null;
      verifyBusy = false;
      verifyMessage = '';
      lastServerSnapshotSyncAt = 0;
      lastServerSnapshotIdentity = '';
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
  if (oauthErrorDesc) {
    showToast(
      formatAuthError({ code: oauthErrorCode, message: oauthErrorDesc }, getLang() === 'tr'),
      'error'
    );
  }
}

init();

// PWA: offline app shell (only on http/https, never for file://)
if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('SW kaydı başarısız:', err));
  });
}
