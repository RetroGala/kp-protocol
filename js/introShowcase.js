// Interactive 4-chapter (~14.6s) 30-Day Climb Intro Showcase modal.
// Chapters: 1) Daily +25 KP Goal -> 2) Stop-Loss Tilt Guard -> 3) 30-Day Calendar -> 4) Rank Road Finale.

import { renderAgentAvatar, renderRankVisual } from './assets.js';
import { getRankById } from './constants.js';
import { ICONS } from './icons.js';
import { getLang, getRankLabel, t } from './i18n.js';

const INTRO_STORAGE_KEY = 'val_kp_intro_state_v1';

// 30 simulated days summing to +750 KP (27 goal days, 2 partial, 1 stop-loss on Day 4)
const SIM_DAYS = [
  { day: 1, kp: 28, type: 'goal' },
  { day: 2, kp: 26, type: 'goal' },
  { day: 3, kp: 31, type: 'goal' },
  { day: 4, kp: -30, type: 'stoploss' },
  { day: 5, kp: 27, type: 'goal' },
  { day: 6, kp: 29, type: 'goal' },
  { day: 7, kp: 30, type: 'goal' },
  { day: 8, kp: 16, type: 'partial' },
  { day: 9, kp: 28, type: 'goal' },
  { day: 10, kp: 31, type: 'goal' },
  { day: 11, kp: 25, type: 'goal' },
  { day: 12, kp: 27, type: 'goal' },
  { day: 13, kp: 26, type: 'goal' },
  { day: 14, kp: 29, type: 'goal' },
  { day: 15, kp: 26, type: 'goal' },
  { day: 16, kp: 28, type: 'goal' },
  { day: 17, kp: 18, type: 'partial' },
  { day: 18, kp: 29, type: 'goal' },
  { day: 19, kp: 30, type: 'goal' },
  { day: 20, kp: 26, type: 'goal' },
  { day: 21, kp: 25, type: 'goal' },
  { day: 22, kp: 28, type: 'goal' },
  { day: 23, kp: 31, type: 'goal' },
  { day: 24, kp: 26, type: 'goal' },
  { day: 25, kp: 27, type: 'goal' },
  { day: 26, kp: 29, type: 'goal' },
  { day: 27, kp: 25, type: 'goal' },
  { day: 28, kp: 26, type: 'goal' },
  { day: 29, kp: 28, type: 'goal' },
  { day: 30, kp: 25, type: 'goal' },
];

const CHAPTERS = [
  { id: 0, labelKey: 'introTab1', duration: 3800 },
  { id: 1, labelKey: 'introTab2', duration: 3400 },
  { id: 2, labelKey: 'introTab3', duration: 3600 },
  { id: 3, labelKey: 'introTab4', duration: 3800 },
];

let storyTimers = [];
let skipTimers = [];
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

function clearStoryTimers() {
  for (const id of storyTimers) clearTimeout(id);
  storyTimers = [];
}

function clearAllTimers() {
  clearStoryTimers();
  for (const id of skipTimers) clearTimeout(id);
  skipTimers = [];
}

function scheduleStory(fn, ms) {
  const id = setTimeout(fn, ms);
  storyTimers.push(id);
  return id;
}

export function closeIntroShowcase() {
  clearAllTimers();
  closeLocked = false;
  if (escHandler) {
    document.removeEventListener('keydown', escHandler);
    escHandler = null;
  }
  const modal = document.getElementById('introShowcaseModal');
  if (modal) {
    modal.hidden = true;
    modal.innerHTML = '';
    modal.onclick = null;
  }
}

function renderChapter1Scene(stageEl) {
  const isTr = getLang() === 'tr';
  stageEl.innerHTML = `
    <div class="intro-scene">
      <div class="intro-scene-head">
        <h3 class="intro-scene-title">${t('introCh1Title')}</h3>
        <p class="intro-scene-sub">${t('introCh1Sub')}</p>
      </div>
      <div class="intro-ch1-grid">
        <div class="intro-match-stack">
          <div id="introMatch1" class="intro-match-card is-win">
            ${renderAgentAvatar('Jett', '#FF4655', 44)}
            <div class="intro-match-info">
              <strong>Ascent • Jett</strong>
              <span>13 - 8 • 24/13/5 KDA</span>
            </div>
            <div class="intro-match-kp pos">+19 KP</div>
          </div>
          <div id="introMatch2" class="intro-match-card is-win">
            ${renderAgentAvatar('Omen', '#A855F7', 44)}
            <div class="intro-match-info">
              <strong>Haven • Omen</strong>
              <span>13 - 10 • 19/14/9 KDA</span>
            </div>
            <div class="intro-match-kp pos">+14 KP</div>
          </div>
        </div>

        <div class="intro-goal-card">
          <div class="intro-goal-kicker">${t('introGoalBarLabel')}</div>
          <div id="introCh1BigVal" class="intro-goal-big">0 <span>/ +25 KP</span></div>
          <div class="progress-track intro-big-track">
            <div id="introCh1BarFill" class="progress-fill green" style="width:0%;"></div>
          </div>
          <div id="introCh1DonePill" class="intro-goal-done-pill">
            <span>${t('introCh1Done')}</span>
            <strong>• 🔥 ${isTr ? '1. Gün' : 'Day 1'}</strong>
          </div>
        </div>
      </div>
    </div>
  `;

  const m1 = document.getElementById('introMatch1');
  const m2 = document.getElementById('introMatch2');
  const valEl = document.getElementById('introCh1BigVal');
  const fillEl = document.getElementById('introCh1BarFill');
  const doneEl = document.getElementById('introCh1DonePill');

  scheduleStory(() => {
    if (m1) m1.classList.add('is-shown');
    if (valEl) valEl.innerHTML = `<span class="text-green">+19</span> <span>/ +25 KP</span>`;
    if (fillEl) fillEl.style.width = '76%';
  }, 450);

  scheduleStory(() => {
    if (m2) m2.classList.add('is-shown');
    if (valEl) valEl.innerHTML = `<span class="text-green">+33</span> <span>/ +25 KP</span>`;
    if (fillEl) fillEl.style.width = '100%';
  }, 1650);

  scheduleStory(() => {
    if (doneEl) doneEl.classList.add('is-shown');
  }, 1950);
}

function renderChapter2Scene(stageEl) {
  stageEl.innerHTML = `
    <div class="intro-scene">
      <div class="intro-scene-head">
        <h3 class="intro-scene-title">${t('introCh2Title')}</h3>
        <p class="intro-scene-sub">${t('introCh2Sub')}</p>
      </div>
      <div class="intro-ch2-grid">
        <div class="intro-match-stack">
          <div id="introLoss1" class="intro-match-card is-loss">
            ${renderAgentAvatar('Sova', '#38BDF8', 44)}
            <div class="intro-match-info">
              <strong>Abyss • Sova</strong>
              <span>8 - 13 • 13/17/6 KDA</span>
            </div>
            <div class="intro-match-kp neg">-16 KP</div>
          </div>
          <div id="introLoss2" class="intro-match-card is-loss">
            ${renderAgentAvatar('Clove', '#A855F7', 44)}
            <div class="intro-match-info">
              <strong>Sunset • Clove</strong>
              <span>9 - 13 • 15/18/8 KDA</span>
            </div>
            <div class="intro-match-kp neg">-18 KP</div>
          </div>
        </div>

        <div id="introStopLossCard" class="intro-stoploss-banner">
          <div class="intro-stoploss-top">
            <span class="icon-slot" style="width:20px;height:20px;">${ICONS.shield}</span>
            <span>${t('introStopLossBadge')}</span>
          </div>
          <div id="introCh2Val" class="intro-stoploss-big">0 KP</div>
          <div class="progress-track intro-big-track">
            <div id="introCh2Fill" class="progress-fill red" style="width:0%;"></div>
          </div>
          <p id="introCh2Msg" class="intro-stoploss-msg">${t('introCh2Banner')}</p>
        </div>
      </div>
    </div>
  `;

  const l1 = document.getElementById('introLoss1');
  const l2 = document.getElementById('introLoss2');
  const valEl = document.getElementById('introCh2Val');
  const fillEl = document.getElementById('introCh2Fill');
  const cardEl = document.getElementById('introStopLossCard');

  scheduleStory(() => {
    if (l1) l1.classList.add('is-shown');
    if (valEl) valEl.textContent = '-16 KP';
    if (fillEl) fillEl.style.width = '53%';
  }, 400);

  scheduleStory(() => {
    if (l2) l2.classList.add('is-shown');
    if (valEl) valEl.textContent = '-34 KP';
    if (fillEl) fillEl.style.width = '100%';
  }, 1200);

  scheduleStory(() => {
    if (cardEl) cardEl.classList.add('is-triggered');
  }, 1450);
}

function renderChapter3Scene(stageEl) {
  const isTr = getLang() === 'tr';
  const tilesHtml = SIM_DAYS.map(
    (d) => `
      <div class="intro-big-cell" data-big-day="${d.day}">
        <span class="intro-big-num">${d.day}</span>
        <span class="intro-big-kp">${d.kp > 0 ? `+${d.kp}` : d.kp}</span>
      </div>
    `
  ).join('');

  stageEl.innerHTML = `
    <div class="intro-scene">
      <div class="intro-scene-head">
        <h3 class="intro-scene-title">${t('introCh3Title')}</h3>
        <p class="intro-scene-sub">${t('introCh3Sub')}</p>
      </div>
      <div class="intro-cal-kpis">
        <div class="intro-kpi-pill">
          <span>${t('introCh3GoalDays')}</span>
          <strong id="introCh3Goals">0 / 30</strong>
        </div>
        <div class="intro-kpi-pill">
          <span>${isTr ? 'AKTİF SERİ' : 'STREAK'}</span>
          <strong id="introCh3Streak">🔥 0${isTr ? 'g' : 'd'}</strong>
        </div>
        <div class="intro-kpi-pill">
          <span>${t('introTotalKpLabel')}</span>
          <strong id="introCh3Net" class="text-green">+0 KP</strong>
        </div>
      </div>
      <div class="intro-big-cal">${tilesHtml}</div>
    </div>
  `;

  const goalsEl = document.getElementById('introCh3Goals');
  const streakEl = document.getElementById('introCh3Streak');
  const netEl = document.getElementById('introCh3Net');

  let goals = 0;
  let streak = 0;
  let net = 0;

  SIM_DAYS.forEach((step, idx) => {
    scheduleStory(() => {
      net += step.kp;
      if (step.type === 'goal') {
        goals += 1;
        streak += 1;
      } else if (step.type === 'stoploss') {
        streak = 0;
      }

      const cell = stageEl.querySelector(`[data-big-day="${step.day}"]`);
      if (cell) {
        cell.classList.add(
          step.type === 'goal' ? 'is-goal' : step.type === 'stoploss' ? 'is-stoploss' : 'is-partial'
        );
      }
      if (goalsEl) goalsEl.textContent = `${goals} / 30`;
      if (streakEl) streakEl.textContent = `🔥 ${streak}${isTr ? 'g' : 'd'}`;
      if (netEl) {
        netEl.textContent = `${net >= 0 ? `+${net}` : net} KP`;
        netEl.className = net >= 0 ? 'text-green' : 'text-red';
      }
    }, 180 + idx * 82);
  });
}

function renderChapter4Scene(stageEl) {
  const isTr = getLang() === 'tr';
  const milestones = [
    { rankId: 12, day: 1, kpText: '0 KP', pct: 0, delay: 220 },
    { rankId: 15, day: 13, kpText: '+300 KP', pct: 33, delay: 1050 },
    { rankId: 18, day: 25, kpText: '+600 KP', pct: 67, delay: 1900 },
    { rankId: 19, day: 30, kpText: '+750 KP', pct: 100, delay: 2700 },
  ];

  const nodesHtml = milestones
    .map((m, idx) => {
      const rank = getRankById(m.rankId);
      return `
        <div class="intro-road-node ${idx === 0 ? 'is-reached' : ''}" data-road-idx="${idx}">
          <div class="intro-road-day">${isTr ? `Gün ${m.day}` : `Day ${m.day}`}</div>
          <div class="intro-road-emblem">${renderRankVisual(rank, 60)}</div>
          <div class="intro-road-rank" style="color:${rank.color};">${getRankLabel(rank)}</div>
          <div class="intro-road-kp">${m.kpText}</div>
        </div>
      `;
    })
    .join('');

  stageEl.innerHTML = `
    <div class="intro-scene">
      <div class="intro-scene-head">
        <h3 class="intro-scene-title">${t('introCh4Title')}</h3>
        <p class="intro-scene-sub">${t('introCh4Sub')}</p>
      </div>
      <div class="intro-road-wrap">
        <div class="intro-road-track">
          <div id="introRoadFill" class="intro-road-fill" style="width:0%;"></div>
        </div>
        <div class="intro-road-nodes">${nodesHtml}</div>
      </div>
      <div id="introFinaleBanner" class="intro-finale-banner">
        <span class="icon-slot" style="width:18px;height:18px;">${ICONS.trophy}</span>
        <span>${t('introCh4Summary')}</span>
      </div>
    </div>
  `;

  const roadFill = document.getElementById('introRoadFill');
  const finaleEl = document.getElementById('introFinaleBanner');

  milestones.forEach((m, idx) => {
    scheduleStory(() => {
      if (roadFill) roadFill.style.width = `${m.pct}%`;
      const node = stageEl.querySelector(`[data-road-idx="${idx}"]`);
      if (node) node.classList.add('is-reached');
    }, m.delay);
  });

  scheduleStory(() => {
    if (finaleEl) finaleEl.classList.add('is-shown');
  }, 2950);
}

export function openIntroShowcase({ forceManual = false, onStartClick = null } = {}) {
  const modal = document.getElementById('introShowcaseModal');
  if (!modal) return;

  clearAllTimers();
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

  const tabsHtml = CHAPTERS.map(
    (ch) => `
      <button type="button" class="intro-story-tab" data-chapter-idx="${ch.id}">
        <div class="intro-story-bar">
          <div class="intro-story-bar-fill" style="width:0%;"></div>
        </div>
        <span class="intro-story-lbl">${t(ch.labelKey)}</span>
      </button>
    `
  ).join('');

  modal.innerHTML = `
    <div class="modal modal-rounded intro-modal" role="dialog" aria-modal="true" aria-labelledby="introModalHeading">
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

      <div id="introStoryTabs" class="intro-story-tabs">${tabsHtml}</div>

      <div id="introStage" class="intro-stage"></div>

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

  const stageEl = document.getElementById('introStage');

  const playChapter = (idx) => {
    clearStoryTimers();
    const ch = CHAPTERS[idx];
    if (!ch || !stageEl) return;

    modal.querySelectorAll('.intro-story-tab').forEach((tabEl, tIdx) => {
      tabEl.classList.toggle('is-active', tIdx === idx);
      tabEl.classList.toggle('is-done', tIdx < idx);
      const fill = tabEl.querySelector('.intro-story-bar-fill');
      if (!fill) return;
      fill.style.transition = 'none';
      if (tIdx < idx) {
        fill.style.width = '100%';
      } else {
        fill.style.width = '0%';
        if (tIdx === idx) {
          void fill.offsetWidth;
          fill.style.transition = `width ${ch.duration}ms linear`;
          fill.style.width = '100%';
        }
      }
    });

    if (idx === 0) renderChapter1Scene(stageEl);
    else if (idx === 1) renderChapter2Scene(stageEl);
    else if (idx === 2) renderChapter3Scene(stageEl);
    else renderChapter4Scene(stageEl);

    if (idx < CHAPTERS.length - 1) {
      scheduleStory(() => playChapter(idx + 1), ch.duration);
    }
  };

  if (isFirstVisit) {
    const cdEl = document.getElementById('introSkipCountdown');
    const closeBtn = document.getElementById('btnIntroClose');
    skipTimers.push(
      setTimeout(() => {
        if (cdEl) cdEl.textContent = `${t('introBtnSkip')} (2s)`;
      }, 1000),
      setTimeout(() => {
        if (cdEl) cdEl.textContent = `${t('introBtnSkip')} (1s)`;
      }, 2000),
      setTimeout(() => {
        closeLocked = false;
        if (cdEl) cdEl.hidden = true;
        if (closeBtn) closeBtn.hidden = false;
      }, 3000)
    );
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

  document.getElementById('introStoryTabs')?.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('[data-chapter-idx]');
    if (!tabBtn) return;
    playChapter(Number(tabBtn.dataset.chapterIdx) || 0);
  });

  document.getElementById('btnIntroStart')?.addEventListener('click', () => {
    closeIntroShowcase();
    if (typeof onStartClick === 'function') onStartClick();
  });

  document.getElementById('btnIntroReplayAgain')?.addEventListener('click', () => {
    playChapter(0);
  });

  document.getElementById('btnIntroDontShow')?.addEventListener('click', () => {
    const cur = readIntroState();
    writeIntroState({ ...cur, dismissedForever: true });
    closeIntroShowcase();
  });

  playChapter(0);
}
