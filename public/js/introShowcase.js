// Zero-dependency 8-second 30-Day Climb Intro Showcase modal.
// Demonstrates Day 1 -> Day 30 daily +25 KP goal bars, Stop-Loss protection, streaks, and live Rank-Ups.

import { renderRankVisual } from './assets.js';
import { RANKS, getRankById } from './constants.js';
import { ICONS } from './icons.js';
import { getLang, getRankLabel, t } from './i18n.js';

const INTRO_STORAGE_KEY = 'val_kp_intro_state_v1';
const BASE_RANK_ID = 12; // Altın 1 / Gold 1 (0 KP anchor -> 1200 abs KP)

// 30 simulated days summing to exactly +750 KP (Altın 1 0 KP -> Elmas 2 50 KP)
const SIM_DAYS = [
  // Phase 1 (Days 1-3): Daily +25 KP discipline & streak start
  { day: 1, kp: 28, type: 'goal', delay: 520 },
  { day: 2, kp: 26, type: 'goal', delay: 500 },
  { day: 3, kp: 31, type: 'goal', delay: 500 },
  // Phase 2 (Day 4): Stop-Loss tilt protection pause
  { day: 4, kp: -30, type: 'stoploss', delay: 1150 },
  // Phase 3 (Days 5-30): Consistent climb through Platin & Elmas
  { day: 5, kp: 27, type: 'goal', delay: 230 },
  { day: 6, kp: 29, type: 'goal', delay: 200 },
  { day: 7, kp: 30, type: 'goal', delay: 185 },
  { day: 8, kp: 16, type: 'partial', delay: 175 },
  { day: 9, kp: 28, type: 'goal', delay: 165 },
  { day: 10, kp: 31, type: 'goal', delay: 155 },
  { day: 11, kp: 25, type: 'goal', delay: 145 },
  { day: 12, kp: 27, type: 'goal', delay: 135 },
  { day: 13, kp: 26, type: 'goal', delay: 130 },
  { day: 14, kp: 29, type: 'goal', delay: 130 },
  { day: 15, kp: 26, type: 'goal', delay: 125 },
  { day: 16, kp: 28, type: 'goal', delay: 120 },
  { day: 17, kp: 18, type: 'partial', delay: 120 },
  { day: 18, kp: 29, type: 'goal', delay: 115 },
  { day: 19, kp: 30, type: 'goal', delay: 110 },
  { day: 20, kp: 26, type: 'goal', delay: 105 },
  { day: 21, kp: 25, type: 'goal', delay: 105 },
  { day: 22, kp: 28, type: 'goal', delay: 100 },
  { day: 23, kp: 31, type: 'goal', delay: 100 },
  { day: 24, kp: 26, type: 'goal', delay: 95 },
  { day: 25, kp: 27, type: 'goal', delay: 95 },
  { day: 26, kp: 29, type: 'goal', delay: 95 },
  { day: 27, kp: 25, type: 'goal', delay: 95 },
  { day: 28, kp: 26, type: 'goal', delay: 95 },
  { day: 29, kp: 28, type: 'goal', delay: 95 },
  { day: 30, kp: 25, type: 'goal', delay: 120 },
];

let activeTimers = [];
let escHandler = null;
let closeLocked = false;

function readIntroState() {
  try {
    const raw = localStorage.getItem(INTRO_STORAGE_KEY);
    if (!raw) return { seenCount: 0, dismissedForever: false };
    const parsed = JSON.parse(raw);
    return {
      seenCount: Math.max(0, Number(parsed?.seenCount) || 0),
      dismissedForever: Boolean(parsed?.dismissedForever),
    };
  } catch {
    return { seenCount: 0, dismissedForever: false };
  }
}

function writeIntroState(state) {
  try {
    localStorage.setItem(INTRO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function shouldAutoOpenIntro({ user, profile }) {
  const st = readIntroState();
  if (st.dismissedForever) return false;
  if (user) return false;
  if (profile?.settings?.riotName && profile?.settings?.riotTag) return false;
  if (!profile?.isDemoMode) return false;
  return true;
}

function clearTimers() {
  for (const id of activeTimers) {
    clearTimeout(id);
  }
  activeTimers = [];
}

function schedule(fn, ms) {
  const id = setTimeout(fn, ms);
  activeTimers.push(id);
  return id;
}

function rankStateForTotalKp(totalKp) {
  const absKp = Math.max(0, (BASE_RANK_ID - 3) * 100 + totalKp);
  const rankId = Math.min(23, Math.max(3, Math.floor(absKp / 100) + 3));
  const kpInTier = absKp % 100;
  return {
    rank: getRankById(rankId) || RANKS[0],
    kpInTier,
  };
}

export function closeIntroShowcase() {
  clearTimers();
  closeLocked = false;
  if (escHandler) {
    document.removeEventListener('keydown', escHandler);
    escHandler = null;
  }
  const modal = document.getElementById('introShowcaseModal');
  if (modal) {
    modal.hidden = true;
    modal.innerHTML = '';
  }
}

export function openIntroShowcase({ forceManual = false, onStartClick = null } = {}) {
  const modal = document.getElementById('introShowcaseModal');
  if (!modal) return;

  clearTimers();
  if (escHandler) {
    document.removeEventListener('keydown', escHandler);
    escHandler = null;
  }

  const prev = readIntroState();
  const isFirstVisit = !forceManual && prev.seenCount === 0;
  if (!forceManual) {
    writeIntroState({ ...prev, seenCount: prev.seenCount + 1 });
  }

  closeLocked = isFirstVisit;
  const startRank = getRankById(BASE_RANK_ID);
  const isTr = getLang() === 'tr';

  const cellsHtml = SIM_DAYS.map(
    (d) => `<div class="intro-day-cell" data-intro-day="${d.day}"><span>${d.day}</span></div>`
  ).join('');

  modal.innerHTML = `
    <div class="modal modal-rounded intro-modal" role="dialog" aria-modal="true" aria-labelledby="introModalHeading">
      <div class="intro-progress-track">
        <div id="introProgressFill" class="intro-progress-fill" style="width:0%;"></div>
      </div>

      <div class="intro-top-bar">
        <span class="welcome-badge" id="introModalHeading">${t('introBadge')}</span>
        <div class="intro-top-right">
          ${
            isFirstVisit
              ? `<span id="introSkipCountdown" class="intro-skip-pill">${t('introBtnSkip')} (3s)</span>`
              : ''
          }
          <button
            type="button"
            id="btnIntroClose"
            class="btn btn-icon-sm btn-rounded-sm modal-close"
            aria-label="${t('btnClose')}"
            ${isFirstVisit ? 'hidden' : ''}
          >
            <span class="icon-slot">${ICONS.close}</span>
          </button>
        </div>
      </div>

      <div class="intro-hero-grid">
        <div class="intro-rank-card">
          <div id="introRankUpTag" class="intro-rank-up-tag" hidden>${t('introRankUpBadge')}</div>
          <div id="introRankVisual" class="intro-rank-visual">${renderRankVisual(startRank, 58)}</div>
          <div class="intro-rank-copy">
            <div id="introRankName" class="intro-rank-name" style="color:${startRank.color};">${getRankLabel(startRank)}</div>
            <div id="introRankKp" class="intro-rank-kp">0 KP</div>
          </div>
          <div class="intro-goal-wrap">
            <div class="intro-goal-row">
              <span>${t('introGoalBarLabel')}</span>
              <strong id="introGoalVal">0 / +25 KP</strong>
            </div>
            <div class="progress-track">
              <div id="introGoalFill" class="progress-fill green" style="width:0%;"></div>
            </div>
          </div>
        </div>

        <div class="intro-stats-card">
          <div class="intro-counters-row">
            <div class="intro-counter">
              <span class="intro-counter-lbl">${isTr ? 'TAKİP' : 'PROGRESS'}</span>
              <strong id="introDayNum">${t('introDayLabel', { d: 1 })}</strong>
            </div>
            <div class="intro-counter">
              <span class="intro-counter-lbl">${t('introTotalKpLabel')}</span>
              <strong id="introTotalKp" class="text-green">+0 KP</strong>
            </div>
            <div class="intro-counter">
              <span class="intro-counter-lbl">${isTr ? 'SERİ' : 'STREAK'}</span>
              <strong id="introStreakPill" class="intro-streak-val">🔥 0${isTr ? 'g' : 'd'}</strong>
            </div>
          </div>
          <div id="introCalGrid" class="intro-cal-grid">${cellsHtml}</div>
        </div>
      </div>

      <div id="introCaption" class="intro-caption">${t('introCaption1')}</div>

      <div class="intro-footer">
        <button type="button" id="btnIntroStart" class="btn btn-primary btn-rounded">
          <span>${t('introBtnStart')}</span>
        </button>
        <div class="intro-footer-secondary">
          <button type="button" id="btnIntroReplayAgain" class="btn btn-sm btn-ghost btn-rounded">
            <span class="icon-slot" style="width:14px;height:14px;">${ICONS.sync}</span>
            <span>${t('introBtnReplay')}</span>
          </button>
          ${
            !isFirstVisit && !forceManual
              ? `<button type="button" id="btnIntroDontShow" class="btn btn-sm btn-ghost btn-rounded">${t('introBtnDontShow')}</button>`
              : ''
          }
        </div>
      </div>
    </div>
  `;

  modal.hidden = false;

  // Unlock skip/close after 3 seconds on first visit
  if (isFirstVisit) {
    const cdEl = document.getElementById('introSkipCountdown');
    const closeBtn = document.getElementById('btnIntroClose');
    schedule(() => {
      if (cdEl) cdEl.textContent = `${t('introBtnSkip')} (2s)`;
    }, 1000);
    schedule(() => {
      if (cdEl) cdEl.textContent = `${t('introBtnSkip')} (1s)`;
    }, 2000);
    schedule(() => {
      closeLocked = false;
      if (cdEl) cdEl.hidden = true;
      if (closeBtn) closeBtn.hidden = false;
    }, 3000);
  }

  const attemptClose = () => {
    if (closeLocked) return;
    closeIntroShowcase();
  };

  document.getElementById('btnIntroClose')?.addEventListener('click', attemptClose);
  modal.onclick = (e) => {
    if (e.target === modal) attemptClose();
  };

  escHandler = (e) => {
    if (e.key === 'Escape') attemptClose();
  };
  document.addEventListener('keydown', escHandler);

  document.getElementById('btnIntroStart')?.addEventListener('click', () => {
    closeIntroShowcase();
    if (typeof onStartClick === 'function') onStartClick();
  });

  document.getElementById('btnIntroReplayAgain')?.addEventListener('click', () => {
    openIntroShowcase({ forceManual: true, onStartClick });
  });

  document.getElementById('btnIntroDontShow')?.addEventListener('click', () => {
    const cur = readIntroState();
    writeIntroState({ ...cur, dismissedForever: true });
    closeIntroShowcase();
  });

  // Run the 30-day climb timeline
  const progressFill = document.getElementById('introProgressFill');
  const rankVisualEl = document.getElementById('introRankVisual');
  const rankNameEl = document.getElementById('introRankName');
  const rankKpEl = document.getElementById('introRankKp');
  const rankUpTagEl = document.getElementById('introRankUpTag');
  const goalValEl = document.getElementById('introGoalVal');
  const goalFillEl = document.getElementById('introGoalFill');
  const dayNumEl = document.getElementById('introDayNum');
  const totalKpEl = document.getElementById('introTotalKp');
  const streakEl = document.getElementById('introStreakPill');
  const captionEl = document.getElementById('introCaption');

  let elapsed = 260;
  let totalKp = 0;
  let streak = 0;
  let lastRankId = BASE_RANK_ID;

  SIM_DAYS.forEach((step, idx) => {
    schedule(() => {
      totalKp += step.kp;
      if (step.type === 'goal') streak += 1;
      else if (step.type === 'stoploss') streak = 0;

      const { rank, kpInTier } = rankStateForTotalKp(totalKp);
      const rankedUp = rank.id > lastRankId;
      if (rankedUp) lastRankId = rank.id;

      if (progressFill) {
        progressFill.style.width = `${Math.round(((idx + 1) / SIM_DAYS.length) * 100)}%`;
      }
      if (dayNumEl) {
        dayNumEl.textContent = t('introDayLabel', { d: step.day });
      }
      if (totalKpEl) {
        totalKpEl.textContent = `${totalKp >= 0 ? `+${totalKp}` : totalKp} KP`;
        totalKpEl.className = totalKp >= 0 ? 'text-green' : 'text-red';
      }
      if (streakEl) {
        streakEl.textContent = `🔥 ${streak}${isTr ? 'g' : 'd'}`;
      }

      // Daily goal bar state
      if (goalValEl && goalFillEl) {
        if (step.type === 'stoploss') {
          goalValEl.textContent = `${step.kp} KP (${t('introStopLossBadge')})`;
          goalValEl.className = 'text-red';
          goalFillEl.className = 'progress-fill red';
          goalFillEl.style.width = '100%';
        } else {
          goalValEl.textContent = `+${step.kp} / +25 KP`;
          goalValEl.className = step.kp >= 25 ? 'text-green' : '';
          goalFillEl.className = `progress-fill ${step.kp >= 25 ? 'green' : 'amber'}`;
          goalFillEl.style.width = `${Math.min(100, Math.round((step.kp / 25) * 100))}%`;
        }
      }

      // Update mini calendar tile
      const prevActive = modal.querySelector('.intro-day-cell.is-active');
      if (prevActive) prevActive.classList.remove('is-active');
      const cell = modal.querySelector(`[data-intro-day="${step.day}"]`);
      if (cell) {
        cell.classList.add(
          step.type === 'goal' ? 'is-goal' : step.type === 'stoploss' ? 'is-stoploss' : 'is-partial',
          'is-active'
        );
      }

      // Rank display + promotion pulse
      if (rankNameEl && rankKpEl) {
        rankNameEl.textContent = getRankLabel(rank);
        rankNameEl.style.color = rank.color;
        rankKpEl.textContent = `${kpInTier} KP`;
      }
      if (rankedUp && rankVisualEl) {
        rankVisualEl.innerHTML = renderRankVisual(rank, 58);
        rankVisualEl.classList.remove('intro-rank-burst');
        void rankVisualEl.offsetWidth;
        rankVisualEl.classList.add('intro-rank-burst');
        if (rankUpTagEl) rankUpTagEl.hidden = false;
      }

      // Story caption transitions
      if (captionEl) {
        if (step.day <= 3) {
          captionEl.textContent = t('introCaption1');
          captionEl.className = 'intro-caption';
        } else if (step.day === 4) {
          captionEl.textContent = t('introCaption2');
          captionEl.className = 'intro-caption is-warn';
        } else if (step.day < 30) {
          captionEl.textContent = t('introCaption3');
          captionEl.className = 'intro-caption';
        } else {
          captionEl.textContent = t('introCaption4');
          captionEl.className = 'intro-caption is-finale';
        }
      }
    }, elapsed);

    elapsed += step.delay;
  });
}
