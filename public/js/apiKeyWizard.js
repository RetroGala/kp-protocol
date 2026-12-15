// 3-Step Visual HenrikDev Personal API Key Setup Wizard
// Removes technical fear, highlights common stick-points (Discord server, Basic key, HDEV- format),
// provides 1-click clipboard paste + live key validation, and loops an 18-second visual walkthrough.

import { validateHenrikApiKey } from './api.js';
import { getLang } from './i18n.js';
import { ICONS } from './icons.js';

const DEMO_DURATION_MS = 18000;
const SCENE_DURATION_MS = 6000;

let demoRafId = null;
let demoLoopStart = 0;
let autoCloseTimer = null;
let escHandler = null;

export function formatApiValidationMessage(result, isTr = getLang() === 'tr') {
  const code = result?.code || 'NETWORK';
  if (code === 'VALID') {
    return isTr
      ? 'Bağlandı! Verilerin artık 3 dakikada bir otomatik senkronize edilecek.'
      : 'Connected! Your matches will now sync automatically every 3 minutes.';
  }
  if (code === 'RATE_LIMITED') {
    return isTr
      ? 'Bağlandı! Anahtar doğrulandı (şu an kısa limit beklemesinde), verilerin 3 dakikada bir otomatik senkronize edilecek.'
      : 'Connected! Key verified (briefly rate-limited), auto-sync every 3 minutes is active.';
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

function stopWizardTimers() {
  if (demoRafId !== null) {
    cancelAnimationFrame(demoRafId);
    demoRafId = null;
  }
  if (autoCloseTimer) {
    clearTimeout(autoCloseTimer);
    autoCloseTimer = null;
  }
}

export function closeApiKeyWizard() {
  stopWizardTimers();
  if (escHandler) {
    document.removeEventListener('keydown', escHandler);
    escHandler = null;
  }
  const modal = document.getElementById('apiKeyWizardModal');
  if (modal) {
    modal.hidden = true;
    modal.innerHTML = '';
    modal.onclick = null;
  }
}

function wizardCopy(isTr) {
  if (isTr) {
    return {
      badge: '30 SANİYELİK HIZLI KURULUM',
      title: 'Kendi Ücretsiz Anahtarını Bağla',
      sub: 'Kendi anahtarını eklediğinde maçların 3 dakikada bir otomatik güncellenir ve limitlere takılmazsın.',
      closeLabel: 'Kapat',
      step1Num: 'ADIM 1',
      step1Title: 'Discord Sunucusu & HenrikDev Paneli',
      step1Warn:
        'Önemli: Panele girerken Discord ile giriş yapman ve HenrikDev Discord sunucusunda bulunman gerekir (aksi halde panel hata verebilir).',
      btnJoinDiscord: '1. Discord Sunucusuna Katıl',
      btnOpenDashboard: '2. HenrikDev Panelini Aç',
      step2Num: 'ADIM 2',
      step2Title: 'Ücretsiz "Basic" Anahtarı Oluştur & Kopyala',
      step2Desc:
        'Panelde seçenekler arasından ücretsiz olan <strong>"Basic"</strong> anahtar tipini seç, <strong>"Generate Key"</strong> butonuna bas ve çıkan <code>HDEV-...</code> kodunu kopyala.',
      step3Num: 'ADIM 3',
      step3Title: 'Buraya Yapıştır & Anında Doğrula',
      placeholder: 'HDEV-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
      btnPaste: 'Yapıştır',
      btnVerify: 'Doğrula & Kaydet',
      verifying: 'HenrikDev üzerinden anahtar kontrol ediliyor...',
      trustNote:
        'Bu anahtar yalnızca herkese açık maç geçmişini okumaya yarar; Riot şifreni veya hesap bilgilerini içermez.',
      pastedOk: 'Panodan yapıştırıldı! Şimdi "Doğrula & Kaydet" butonuna bas.',
      pasteBlocked: 'Tarayıcı panoya erişemedi — kutuya sağ tıklayıp Yapıştır (Ctrl+V) yapabilirsin.',
      demoBadge: '18sn GÖRSEL REHBER',
      scenePills: ['1. Discord & Panel', '2. Basic + Generate Key', '3. Yapıştır & Doğrula'],
      s1Server: 'HenrikDev Discord Sunucusu',
      s1Joined: '✓ Sunucuda',
      s1CardTitle: 'HenrikDev Developer Portal',
      s1CardSub: 'Maç okuma anahtarı almak için Discord ile devam et',
      s1Btn: 'Discord ile Giriş Yap',
      s2TierLabel: 'Anahtar Tipi',
      s2TierBasic: 'Basic (Ücretsiz)',
      s2TierPro: 'Özel / Gelişmiş',
      s2GenBtn: 'Generate Key',
      s2CopyBtn: 'Kopyala',
      s2Copied: 'Kopyalandı!',
      s3Label: 'HenrikDev Anahtarın',
      s3PasteBtn: 'Yapıştır',
      s3VerifyBtn: 'Doğrula',
      s3Success: '✓ Bağlandı! Verilerin artık 3 dk’da bir senkronize edilecek',
    };
  }
  return {
    badge: '30-SECOND QUICK SETUP',
    title: 'Connect Your Free Personal Key',
    sub: 'Once connected, your matches auto-update every 3 minutes with zero shared rate limits.',
    closeLabel: 'Close',
    step1Num: 'STEP 1',
    step1Title: 'Join Discord Server & Open Dashboard',
    step1Warn:
      'Important: You must sign in with Discord and be inside the HenrikDev Discord server, otherwise the dashboard may show an access error.',
    btnJoinDiscord: '1. Join Discord Server',
    btnOpenDashboard: '2. Open HenrikDev Dashboard',
    step2Num: 'STEP 2',
    step2Title: 'Select Free "Basic" Key & Copy',
    step2Desc:
      'Pick the free <strong>"Basic"</strong> key tier, click <strong>"Generate Key"</strong>, and copy the code starting with <code>HDEV-...</code>.',
    step3Num: 'STEP 3',
    step3Title: 'Paste Here & Verify Instantly',
    placeholder: 'HDEV-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
    btnPaste: 'Paste',
    btnVerify: 'Verify & Save',
    verifying: 'Testing key with HenrikDev...',
    trustNote:
      'This key is strictly read-only for public match history; it never accesses your Riot password or account details.',
    pastedOk: 'Pasted from clipboard! Click "Verify & Save" to activate.',
    pasteBlocked: 'Clipboard access blocked — click the box and press Ctrl+V to paste.',
    demoBadge: '18s VISUAL LOOP',
    scenePills: ['1. Discord & Portal', '2. Basic + Generate Key', '3. Paste & Verify'],
    s1Server: 'HenrikDev Discord Server',
    s1Joined: '✓ Member',
    s1CardTitle: 'HenrikDev Developer Portal',
    s1CardSub: 'Sign in with Discord to create your free key',
    s1Btn: 'Continue with Discord',
    s2TierLabel: 'Key Tier',
    s2TierBasic: 'Basic (Free)',
    s2TierPro: 'Custom',
    s2GenBtn: 'Generate Key',
    s2CopyBtn: 'Copy',
    s2Copied: 'Copied!',
    s3Label: 'Your HenrikDev Key',
    s3PasteBtn: 'Paste',
    s3VerifyBtn: 'Verify',
    s3Success: '✓ Connected! Auto-sync every 3 minutes is active',
  };
}

export function openApiKeyWizard({ currentKey = '', region = 'eu', onVerified = null } = {}) {
  const modal = document.getElementById('apiKeyWizardModal');
  if (!modal) return;

  stopWizardTimers();
  if (escHandler) {
    document.removeEventListener('keydown', escHandler);
    escHandler = null;
  }

  const isTr = getLang() === 'tr';
  const copy = wizardCopy(isTr);

  modal.innerHTML = `
    <div class="modal modal-rounded apiwiz-modal" role="dialog" aria-modal="true" aria-labelledby="apiWizHeading">
      <div class="apiwiz-header">
        <div class="apiwiz-head-copy">
          <span class="welcome-badge" id="apiWizHeading">${copy.badge}</span>
          <h3 class="apiwiz-title">${copy.title}</h3>
          <p class="apiwiz-sub">${copy.sub}</p>
        </div>
        <button type="button" id="btnApiWizClose" class="btn btn-icon-sm btn-rounded-sm modal-close" aria-label="${copy.closeLabel}">
          <span class="icon-slot">${ICONS.close}</span>
        </button>
      </div>

      <div class="apiwiz-grid">
        <!-- Left: 3 Guided Action Steps -->
        <div class="apiwiz-steps-col">
          <div class="apiwiz-step-card">
            <div class="apiwiz-step-head">
              <span class="apiwiz-step-num">${copy.step1Num}</span>
              <h4 class="apiwiz-step-title">${copy.step1Title}</h4>
            </div>
            <div class="apiwiz-stick-alert">
              <span class="icon-slot">${ICONS.warning}</span>
              <span>${copy.step1Warn}</span>
            </div>
            <div class="apiwiz-btn-pair">
              <a href="https://discord.com/invite/X3GaVkX2YN" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-secondary">
                <span class="icon-slot">${ICONS.discord}</span>
                <span>${copy.btnJoinDiscord}</span>
              </a>
              <a href="https://api.henrikdev.xyz/dashboard/" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-api-shortcut">
                <span class="icon-slot">${ICONS.externalLink}</span>
                <span>${copy.btnOpenDashboard}</span>
              </a>
            </div>
          </div>

          <div class="apiwiz-step-card">
            <div class="apiwiz-step-head">
              <span class="apiwiz-step-num">${copy.step2Num}</span>
              <h4 class="apiwiz-step-title">${copy.step2Title}</h4>
            </div>
            <p class="apiwiz-step-desc">${copy.step2Desc}</p>
            <div class="apiwiz-format-pill">
              <span class="apiwiz-format-tag">FORMAT</span>
              <code>HDEV-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx</code>
            </div>
          </div>

          <form id="apiWizForm" class="apiwiz-step-card is-active-step">
            <div class="apiwiz-step-head">
              <span class="apiwiz-step-num">${copy.step3Num}</span>
              <h4 class="apiwiz-step-title">${copy.step3Title}</h4>
            </div>
            <div class="apiwiz-input-row">
              <input
                type="text"
                id="apiWizInput"
                class="input apiwiz-input"
                placeholder="${copy.placeholder}"
                autocomplete="off"
                spellcheck="false"
              />
              <button type="button" id="btnApiWizPaste" class="btn btn-sm btn-secondary apiwiz-paste-btn">
                <span class="icon-slot">${ICONS.copy}</span>
                <span>${copy.btnPaste}</span>
              </button>
            </div>
            <div class="api-trust-note">
              <span class="icon-slot">${ICONS.shield}</span>
              <span>${copy.trustNote}</span>
            </div>
            <div id="apiWizFeedback" class="api-verify-msg" hidden></div>
            <button type="submit" id="btnApiWizVerify" class="btn btn-primary btn-rounded apiwiz-submit-btn">
              <span class="icon-slot">${ICONS.check}</span>
              <span>${copy.btnVerify}</span>
            </button>
          </form>
        </div>

        <!-- Right: 18-Second Looping Silent Visual Walkthrough -->
        <div class="apiwiz-demo-col">
          <div class="apiwiz-browser">
            <div class="apiwiz-browser-bar">
              <div class="apiwiz-traffic">
                <span></span><span></span><span></span>
              </div>
              <div id="apiWizBrowserUrl" class="apiwiz-browser-url">api.henrikdev.xyz/dashboard</div>
              <span class="apiwiz-loop-badge">${copy.demoBadge}</span>
            </div>

            <div class="apiwiz-browser-stage" id="apiWizStage">
              <!-- Scene 1: Discord Server & Login -->
              <div class="apiwiz-scene" data-scene="0">
                <div class="apiwiz-mock-discord-pill">
                  <span class="icon-slot">${ICONS.discord}</span>
                  <span>${copy.s1Server}</span>
                  <strong>${copy.s1Joined}</strong>
                </div>
                <div class="apiwiz-mock-card">
                  <div class="apiwiz-mock-title">${copy.s1CardTitle}</div>
                  <div class="apiwiz-mock-sub">${copy.s1CardSub}</div>
                  <div id="apiWizS1Btn" class="apiwiz-mock-btn is-discord">${copy.s1Btn}</div>
                </div>
              </div>

              <!-- Scene 2: Select Basic & Generate Key -->
              <div class="apiwiz-scene" data-scene="1" hidden>
                <div class="apiwiz-mock-card">
                  <div class="apiwiz-mock-label">${copy.s2TierLabel}</div>
                  <div class="apiwiz-mock-tiers">
                    <span class="apiwiz-mock-tier is-selected">✓ ${copy.s2TierBasic}</span>
                    <span class="apiwiz-mock-tier">${copy.s2TierPro}</span>
                  </div>
                  <div id="apiWizS2Gen" class="apiwiz-mock-btn is-accent">${copy.s2GenBtn}</div>
                  <div id="apiWizS2KeyRow" class="apiwiz-mock-key-row" hidden>
                    <code>HDEV-8f2a-41c9-...-b70e</code>
                    <span id="apiWizS2Copy" class="apiwiz-mock-copy">${copy.s2CopyBtn}</span>
                  </div>
                </div>
              </div>

              <!-- Scene 3: Paste & Verify inside KP // PROTOCOL -->
              <div class="apiwiz-scene" data-scene="2" hidden>
                <div class="apiwiz-mock-card">
                  <div class="apiwiz-mock-label">${copy.s3Label}</div>
                  <div class="apiwiz-mock-input-row">
                    <span id="apiWizS3Code" class="apiwiz-mock-input-text">HDEV-...</span>
                    <span id="apiWizS3Paste" class="apiwiz-mock-mini-btn">${copy.s3PasteBtn}</span>
                  </div>
                  <div id="apiWizS3Verify" class="apiwiz-mock-btn is-green">${copy.s3VerifyBtn}</div>
                  <div id="apiWizS3Success" class="apiwiz-mock-success" hidden>${copy.s3Success}</div>
                </div>
              </div>

              <!-- Animated Cursor & Click Ripple -->
              <div id="apiWizSimRipple" class="apiwiz-sim-ripple" hidden></div>
              <div id="apiWizSimCursor" class="apiwiz-sim-cursor" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="#FFFFFF" stroke="#0F1923" stroke-width="1.8">
                  <path d="M4 3l7.2 17 2.6-6.2L20 11.2 4 3z" />
                </svg>
              </div>
            </div>

            <div class="apiwiz-progress-track">
              <div id="apiWizProgressFill" class="apiwiz-progress-fill" style="width:0%;"></div>
            </div>
          </div>

          <div class="apiwiz-scene-pills" id="apiWizScenePills">
            ${copy.scenePills
              .map(
                (lbl, idx) =>
                  `<button type="button" class="apiwiz-scene-pill ${idx === 0 ? 'is-active' : ''}" data-jump-scene="${idx}">${lbl}</button>`
              )
              .join('')}
          </div>
        </div>
      </div>
    </div>
  `;

  modal.hidden = false;

  const inputEl = document.getElementById('apiWizInput');
  if (inputEl && currentKey) {
    inputEl.value = currentKey.trim();
  }

  const feedbackEl = document.getElementById('apiWizFeedback');
  const setFeedback = (kind, msg) => {
    if (!feedbackEl) return;
    if (!msg) {
      feedbackEl.hidden = true;
      feedbackEl.textContent = '';
      feedbackEl.className = 'api-verify-msg';
      return;
    }
    const icon =
      kind === 'ok' ? ICONS.check : kind === 'err' ? ICONS.warning : ICONS.sync;
    feedbackEl.hidden = false;
    feedbackEl.className = `api-verify-msg is-${kind}`;
    feedbackEl.innerHTML = `<span class="icon-slot">${icon}</span><span>${msg}</span>`;
  };

  document.getElementById('btnApiWizClose')?.addEventListener('click', closeApiKeyWizard);
  modal.onclick = (e) => {
    if (e.target === modal) closeApiKeyWizard();
  };
  escHandler = (e) => {
    if (e.key === 'Escape') closeApiKeyWizard();
  };
  document.addEventListener('keydown', escHandler);

  inputEl?.addEventListener('input', () => setFeedback('', ''));

  document.getElementById('btnApiWizPaste')?.addEventListener('click', async () => {
    if (!inputEl) return;
    if (navigator.clipboard?.readText) {
      try {
        const clip = (await navigator.clipboard.readText()).trim();
        if (clip) {
          inputEl.value = clip;
          inputEl.focus();
          setFeedback('ok', copy.pastedOk);
          return;
        }
      } catch {
        // Permission blocked — fall through to manual Ctrl+V hint
      }
    }
    inputEl.focus();
    inputEl.select?.();
    setFeedback('busy', copy.pasteBlocked);
  });

  document.getElementById('apiWizForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!inputEl) return;
    const raw = inputEl.value.trim();
    inputEl.value = raw;

    const verifyBtn = document.getElementById('btnApiWizVerify');
    if (verifyBtn) verifyBtn.disabled = true;
    setFeedback('busy', copy.verifying);

    const res = await validateHenrikApiKey(raw, { region });
    if (verifyBtn) verifyBtn.disabled = false;

    if (!res.ok) {
      setFeedback('err', formatApiValidationMessage(res, isTr));
      inputEl.focus();
      return;
    }

    setFeedback('ok', formatApiValidationMessage(res, isTr));
    if (typeof onVerified === 'function') {
      onVerified(res.trimmed);
    }
    autoCloseTimer = setTimeout(() => {
      closeApiKeyWizard();
    }, 1250);
  });

  // 18-second visual browser recording animation
  const urlEl = document.getElementById('apiWizBrowserUrl');
  const progressEl = document.getElementById('apiWizProgressFill');
  const scenes = [...modal.querySelectorAll('.apiwiz-scene')];
  const scenePills = [...modal.querySelectorAll('[data-jump-scene]')];
  const cursorEl = document.getElementById('apiWizSimCursor');
  const rippleEl = document.getElementById('apiWizSimRipple');
  const s1Btn = document.getElementById('apiWizS1Btn');
  const s2Gen = document.getElementById('apiWizS2Gen');
  const s2KeyRow = document.getElementById('apiWizS2KeyRow');
  const s2Copy = document.getElementById('apiWizS2Copy');
  const s3Code = document.getElementById('apiWizS3Code');
  const s3Paste = document.getElementById('apiWizS3Paste');
  const s3Verify = document.getElementById('apiWizS3Verify');
  const s3Success = document.getElementById('apiWizS3Success');

  const urls = [
    'discord.gg/henrikdev → /dashboard',
    'api.henrikdev.xyz/dashboard',
    'kp-protocol.vercel.app/#ayarlar',
  ];

  const renderDemoAt = (elapsedMs) => {
    const tLoop = ((elapsedMs % DEMO_DURATION_MS) + DEMO_DURATION_MS) % DEMO_DURATION_MS;
    const sceneIdx = Math.min(2, Math.floor(tLoop / SCENE_DURATION_MS));
    const localT = (tLoop - sceneIdx * SCENE_DURATION_MS) / SCENE_DURATION_MS; // 0..1 within 6s

    if (progressEl) {
      progressEl.style.width = `${((tLoop / DEMO_DURATION_MS) * 100).toFixed(2)}%`;
    }
    if (urlEl) {
      urlEl.textContent = urls[sceneIdx];
    }

    scenes.forEach((sc, idx) => {
      sc.hidden = idx !== sceneIdx;
    });
    scenePills.forEach((p, idx) => {
      p.classList.toggle('is-active', idx === sceneIdx);
    });

    // Cursor coordinates inside stage (percentage x, y) & click state
    let cx = 50;
    let cy = 50;
    let clicking = false;

    if (sceneIdx === 0) {
      // Glide toward Discord login button and click around localT = 0.52
      const p1 = Math.min(1, localT / 0.45);
      cx = 22 + 28 * p1;
      cy = 34 + 38 * p1;
      clicking = localT >= 0.48 && localT <= 0.62;
      s1Btn?.classList.toggle('is-pressed', clicking);
    } else if (sceneIdx === 1) {
      // 0..0.38 move to Generate Key, 0.38..0.48 click, key appears, 0.55..0.85 move & click Copy
      if (localT < 0.48) {
        const p = Math.min(1, localT / 0.36);
        cx = 26 + 24 * p;
        cy = 32 + 24 * p;
        clicking = localT >= 0.36 && localT <= 0.46;
      } else {
        const p = Math.min(1, (localT - 0.48) / 0.28);
        cx = 50 + 28 * p;
        cy = 56 + 21 * p;
        clicking = localT >= 0.78 && localT <= 0.90;
      }
      const generated = localT >= 0.44;
      const copied = localT >= 0.80;
      s2Gen?.classList.toggle('is-pressed', localT >= 0.36 && localT <= 0.46);
      if (s2KeyRow) s2KeyRow.hidden = !generated;
      if (s2Copy) {
        s2Copy.textContent = copied ? copy.s2Copied : copy.s2CopyBtn;
        s2Copy.classList.toggle('is-copied', copied);
      }
    } else {
      // Scene 3: Move & click Paste at 0.32, then move & click Verify at 0.68
      if (localT < 0.44) {
        const p = Math.min(1, localT / 0.28);
        cx = 28 + 47 * p;
        cy = 24 + 17 * p;
        clicking = localT >= 0.28 && localT <= 0.39;
      } else {
        const p = Math.min(1, (localT - 0.44) / 0.22);
        cx = 75 - 25 * p;
        cy = 41 + 21 * p;
        clicking = localT >= 0.66 && localT <= 0.77;
      }
      const pasted = localT >= 0.34;
      const verified = localT >= 0.72;
      if (s3Code) {
        s3Code.textContent = pasted ? 'HDEV-8f2a-41c9-...-b70e' : 'HDEV-...';
        s3Code.classList.toggle('is-filled', pasted);
      }
      s3Paste?.classList.toggle('is-pressed', localT >= 0.28 && localT <= 0.39);
      s3Verify?.classList.toggle('is-pressed', localT >= 0.66 && localT <= 0.77);
      if (s3Success) s3Success.hidden = !verified;
    }

    if (cursorEl) {
      cursorEl.style.left = `${cx}%`;
      cursorEl.style.top = `${cy}%`;
      cursorEl.classList.toggle('is-clicking', clicking);
    }
    if (rippleEl) {
      rippleEl.hidden = !clicking;
      if (clicking) {
        rippleEl.style.left = `${cx}%`;
        rippleEl.style.top = `${cy}%`;
      }
    }
  };

  scenePills.forEach((pill) => {
    pill.addEventListener('click', () => {
      const idx = Number(pill.dataset.jumpScene) || 0;
      demoLoopStart = performance.now() - idx * SCENE_DURATION_MS;
      renderDemoAt(idx * SCENE_DURATION_MS + 100);
    });
  });

  demoLoopStart = performance.now();
  const tickDemo = (ts) => {
    if (modal.hidden) {
      demoRafId = null;
      return;
    }
    renderDemoAt(ts - demoLoopStart);
    demoRafId = requestAnimationFrame(tickDemo);
  };
  demoRafId = requestAnimationFrame(tickDemo);
}
