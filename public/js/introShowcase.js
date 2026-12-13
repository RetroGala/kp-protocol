// Unified single-window (~12s) 30-Day Climb Intro Showcase modal.
// No tabs: Rank Road, Daily +25 KP Goal Bar, Agent/Map Event Card, and 30-Day Calendar animate together in sync.

import { renderAgentAvatar, renderRankVisual } from './assets.js';
import { RANKS, getRankById } from './constants.js';
import { ICONS } from './icons.js';
import { getLang, getRankLabel, t } from './i18n.js';

const INTRO_STORAGE_KEY = 'val_kp_intro_state_v1';
const BASE_RANK_ID = 12; // Altın 1 / Gold 1 (0 KP -> 1200 abs KP)

// 30 simulated days summing to +750 KP (27 goal days, 2 partial, 1 Stop-Loss on Day 4)
const SIM_DAYS = [
  { day: 1, kp: 28, type: 'goal', delay: 950, agent: 'Jett', color: '#FF4655', map: 'Ascent', score: '13-8' },
  { day: 2, kp: 26, type: 'goal', delay: 950, agent: 'Omen', color: '#A855F7', map: 'Haven', score: '13-10' },
  { day: 3, kp: 31, type: 'goal', delay: 950, agent: 'Clove', color: '#A855F7', map: 'Lotus', score: '13-6' },
  { day: 4, kp: -30, type: 'stoploss', delay: 1900, agent: 'Sova', color: '#38BDF8', map: 'Abyss', score: '8-13' },
  { day: 5, kp: 27, type: 'goal', delay: 250, agent: 'Raze', color: '#FF4655', map: 'Bind', score: '13-9' },
  { day: 6, kp: 29, type: 'goal', delay: 240, agent: 'Cypher', color: '#10B981', map: 'Sunset', score: '13-7' },
  { day: 7, kp: 30, type: 'goal', delay: 240, agent: 'Jett', color: '#FF4655', map: 'Ascent', score: '13-5' },
  { day: 8, kp: 16, type: 'partial', delay: 240, agent: 'Omen', color: '#A855F7', map: 'Split', score: '13-11' },
  { day: 9, kp: 28, type: 'goal', delay: 240, agent: 'Clove', color: '#A855F7', map: 'Pearl', score: '13-8' },
  { day: 10, kp: 31, type: 'goal', delay: 240, agent: 'Jett', color: '#FF4655', map: 'Icebox', score: '13-6' },
  { day: 11, kp: 25, type: 'goal', delay: 240, agent: 'Raze', color: '#FF4655', map: 'Bind', score: '13-9' },
  { day: 12, kp: 27, type: 'goal', delay: 240, agent: 'Sova', color: '#38BDF8', map: 'Ascent', score: '13-10' },
  { day: 13, kp: 26, type: 'goal', delay: 480, agent: 'Cypher', color: '#10B981', map: 'Sunset', score: '13-7' },
  { day: 14, kp: 29, type: 'goal', delay: 240, agent: 'Jett', color: '#FF4655', map: 'Haven', score: '13-8' },
  { day: 15, kp: 26, type: 'goal', delay: 240, agent: 'Omen', color: '#A855F7', map: 'Lotus', score: '13-10' },
  { day: 16, kp: 28, type: 'goal', delay: 240, agent: 'Clove', color: '#A855F7', map: 'Split', score: '13-8' },
  { day: 17, kp: 18, type: 'partial', delay: 240, agent: 'Raze', color: '#FF4655', map: 'Bind', score: '14-12' },
  { day: 18, kp: 29, type: 'goal', delay: 240, agent: 'Jett', color: '#FF4655', map: 'Ascent', score: '13-6' },
  { day: 19, kp: 30, type: 'goal', delay: 240, agent: 'Sova', color: '#38BDF8', map: 'Abyss', score: '13-7' },
  { day: 20, kp: 26, type: 'goal', delay: 240, agent: 'Cypher', color: '#10B981', map: 'Sunset', score: '13-9' },
  { day: 21, kp: 25, type: 'goal', delay: 240, agent: 'Omen', color: '#A855F7', map: 'Haven', score: '13-11' },
  { day: 22, kp: 28, type: 'goal', delay: 240, agent: 'Clove', color: '#A855F7', map: 'Pearl', score: '13-8' },
  { day: 23, kp: 31, type: 'goal', delay: 240, agent: 'Jett', color: '#FF4655', map: 'Ascent', score: '13-4' },
  { day: 24, kp: 26, type: 'goal', delay: 240, agent: 'Raze', color: '#FF4655', map: 'Bind', score: '13-9' },
  { day: 25, kp: 27, type: 'goal', delay: 480, agent: 'Jett', color: '#FF4655', map: 'Icebox', score: '13-7' },
  { day: 26, kp: 29, type: 'goal', delay: 240, agent: 'Cypher', color: '#10B981', map: 'Sunset', score: '13-8' },
  { day: 27, kp: 25, type: 'goal', delay: 240, agent: 'Omen', color: '#A855F7', map: 'Lotus', score: '13-10' },
  { day: 28, kp: 26, type: 'goal', delay: 240, agent: 'Clove', color: '#A855F7', map: 'Split', score: '13-9' },
  { day: 29, kp: 28, type: 'goal', delay: 240, agent: 'Sova', color: '#38BDF8', map: 'Ascent', score: '13-6' },
  { day: 30, kp: 25, type: 'goal', delay: 480, agent: 'Jett', color: '#FF4655', map: 'Haven', score: '13-5' },
];

const ROAD_MILESTONES = [
  { rankId: 12, minKp: 0, day: 1, kpText: '0 KP' },
  { rankId: 15, minKp: 300, day: 13, kpText: '+300 KP' },
  { rankId: 18, minKp: 600, day: 25, kpText: '+600 KP' },
  { rankId: 19, minKp: 750, day: 30, kpText: '+750 KP' },
];

let activeTimers = [];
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

function clearPlaybackTimers() {
  for (const id of activeTimers) clearTimeout(id);
  activeTimers = [];
}

function clearAllTimers() {
  clearPlaybackTimers();
  for (const id of skipTimers) clearTimeout(id);
  skipTimers = [];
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

  const isTr = getLang() === 'tr';
  const startRank = getRankById(BASE_RANK_ID);

  const roadNodesHtml = ROAD_MILESTONES.map((m, idx) => {
    const rank = getRankById(m.rankId);
    return `
      <div class="intro-road-node ${idx === 0 ? 'is-reached' : ''}" data-road-min="${m.minKp}">
        <div class="intro-road-emblem">${renderRankVisual(rank, 46)}</div>
        <div class="intro-road-meta">
          <span class="intro-road-rank" style="color:${rank.color};">${getRankLabel(rank)}</span>
          <span class="intro-road-kp">${isTr ? `Gün ${m.day}` : `Day ${m.day}`} • ${m.kpText}</span>
        </div>
      </div>
    `;
  }).join('');

  const calTilesHtml = SIM_DAYS.map(
    (d) => `
      <div class="intro-big-cell" data-big-day="${d.day}">
        <span class="intro-big-num">${d.day}</span>
        <span class="intro-big-kp">${d.kp > 0 ? `+${d.kp}` : d.kp}</span>
      </div>
    `
  ).join('');

  modal.innerHTML = `
    <div class="modal modal-rounded intro-modal" role="dialog" aria-modal="true" aria-labelledby="introModalHeading">
      <div class="intro-top-bar">
        <div class="intro-head-copy">
          <span class="welcome-badge" id="introModalHeading">${t('introBadge')}</span>
          <p class="intro-head-sub">${t('introUnifiedSub')}</p>
        </div>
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

      <!-- Top Full-Width Rank Road Strip -->
      <div class="intro-road-strip">
        <div class="intro-road-strip-head">
          <span id="introLiveRankBadge" class="intro-live-rank-badge" style="color:${startRank.color};">
            ${getRankLabel(startRank)} • 0 KP
          </span>
          <span id="introRoadRankUpTag" class="intro-rank-up-pill" hidden>${t('introRankUpBadge')}</span>
        </div>
        <div class="intro-road-track">
          <div id="introRoadFill" class="intro-road-fill" style="width:0%;"></div>
        </div>
        <div class="intro-road-nodes">${roadNodesHtml}</div>
      </div>

      <!-- Unified Main Canvas: Left Live Day Feed + Right 30-Day Calendar -->
      <div id="introUnifiedGrid" class="intro-unified-grid">
        <div class="intro-live-panel">
          <div class="intro-live-head">
            <strong id="introLiveDay" class="intro-live-day">${t('introDayLabel', { d: 1 })}</strong>
            <span id="introLiveStatus" class="intro-live-status">${t('introStatusGoal')}</span>
          </div>

          <div class="intro-goal-box">
            <div class="intro-goal-row">
              <span>${t('introGoalBarLabel')}</span>
              <strong id="introGoalVal">+0 / +25 KP</strong>
            </div>
            <div class="progress-track intro-big-track">
              <div id="introGoalFill" class="progress-fill green" style="width:0%;"></div>
            </div>
          </div>

          <div id="introEventCard" class="intro-event-card">
            <div id="introEventAvatar">${renderAgentAvatar('Jett', '#FF4655', 42)}</div>
            <div class="intro-event-info">
              <strong id="introEventMatch">Ascent • Jett</strong>
              <span id="introEventSub">13-8 • +28 KP</span>
            </div>
            <div id="introEventKp" class="intro-event-kp text-green">+28</div>
          </div>

          <div id="introLiveCaption" class="intro-live-caption">${t('introCaption1')}</div>

          <div class="intro-summary-grid">
            <div class="intro-sum-box">
              <span>${t('introCh3GoalDays')}</span>
              <strong id="introSumGoals">0 / 30</strong>
            </div>
            <div class="intro-sum-box">
              <span>${isTr ? 'SERİ' : 'STREAK'}</span>
              <strong id="introSumStreak">🔥 0${isTr ? 'g' : 'd'}</strong>
            </div>
            <div class="intro-sum-box">
              <span>${t('introTotalKpLabel')}</span>
              <strong id="introSumNet" class="text-green">+0 KP</strong>
            </div>
          </div>
        </div>

        <div class="intro-cal-panel">
          <div class="intro-cal-head">
            <h4>${t('introCalHeading')}</h4>
            <div class="intro-cal-legend">
              <span><i class="intro-dot is-goal"></i>+25 KP</span>
              <span><i class="intro-dot is-partial"></i>+KP</span>
              <span><i class="intro-dot is-stoploss"></i>Stop-Loss</span>
            </div>
          </div>
          <div class="intro-big-cal">${calTilesHtml}</div>
        </div>
      </div>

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

  const runPlayback = () => {
    clearPlaybackTimers();

    const roadFillEl = document.getElementById('introRoadFill');
    const liveRankBadgeEl = document.getElementById('introLiveRankBadge');
    const roadUpTagEl = document.getElementById('introRoadRankUpTag');
    const liveDayEl = document.getElementById('introLiveDay');
    const liveStatusEl = document.getElementById('introLiveStatus');
    const goalValEl = document.getElementById('introGoalVal');
    const goalFillEl = document.getElementById('introGoalFill');
    const eventCardEl = document.getElementById('introEventCard');
    const eventAvatarEl = document.getElementById('introEventAvatar');
    const eventMatchEl = document.getElementById('introEventMatch');
    const eventSubEl = document.getElementById('introEventSub');
    const eventKpEl = document.getElementById('introEventKp');
    const captionEl = document.getElementById('introLiveCaption');
    const sumGoalsEl = document.getElementById('introSumGoals');
    const sumStreakEl = document.getElementById('introSumStreak');
    const sumNetEl = document.getElementById('introSumNet');

    // Reset visuals cleanly for Replay
    modal.querySelectorAll('.intro-big-cell').forEach((c) => {
      c.className = 'intro-big-cell';
    });
    modal.querySelectorAll('.intro-road-node').forEach((n, idx) => {
      n.classList.toggle('is-reached', idx === 0);
    });
    if (roadFillEl) roadFillEl.style.width = '0%';
    if (roadUpTagEl) roadUpTagEl.hidden = true;
    if (goalFillEl) {
      goalFillEl.className = 'progress-fill green';
      goalFillEl.style.width = '0%';
    }

    let elapsed = 260;
    let totalKp = 0;
    let goalDays = 0;
    let streak = 0;
    let lastRankId = BASE_RANK_ID;

    SIM_DAYS.forEach((step) => {
      schedule(() => {
        totalKp += step.kp;
        if (step.type === 'goal') {
          goalDays += 1;
          streak += 1;
        } else if (step.type === 'stoploss') {
          streak = 0;
        }

        const { rank, kpInTier } = rankStateForTotalKp(totalKp);
        const rankedUp = rank.id > lastRankId;
        if (rankedUp) lastRankId = rank.id;

        // Road progress & nodes
        if (roadFillEl) {
          roadFillEl.style.width = `${Math.min(100, Math.max(0, Math.round((totalKp / 750) * 100)))}%`;
        }
        if (liveRankBadgeEl) {
          liveRankBadgeEl.textContent = `${getRankLabel(rank)} • ${kpInTier} KP`;
          liveRankBadgeEl.style.color = rank.color;
        }
        modal.querySelectorAll('.intro-road-node').forEach((node) => {
          const minKp = Number(node.dataset.roadMin) || 0;
          node.classList.toggle('is-reached', totalKp >= minKp);
        });
        if (roadUpTagEl && rankedUp) {
          roadUpTagEl.hidden = false;
        }

        // Left Live Panel updates
        if (liveDayEl) liveDayEl.textContent = t('introDayLabel', { d: step.day });
        if (liveStatusEl) {
          if (step.type === 'stoploss') {
            liveStatusEl.textContent = t('introStatusStopLoss');
            liveStatusEl.className = 'intro-live-status is-loss';
          } else if (rankedUp) {
            liveStatusEl.textContent = t('introRankUpBadge');
            liveStatusEl.className = 'intro-live-status is-rankup';
          } else if (step.type === 'goal') {
            liveStatusEl.textContent = t('introStatusGoal');
            liveStatusEl.className = 'intro-live-status is-goal';
          } else {
            liveStatusEl.textContent = t('introStatusPartial');
            liveStatusEl.className = 'intro-live-status is-partial';
          }
        }

        if (goalValEl && goalFillEl) {
          if (step.type === 'stoploss') {
            goalValEl.textContent = `${step.kp} KP`;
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

        if (eventCardEl && eventAvatarEl && eventMatchEl && eventSubEl && eventKpEl) {
          eventCardEl.className = `intro-event-card ${
            step.type === 'stoploss' ? 'is-loss' : step.type === 'goal' ? 'is-goal' : 'is-partial'
          }`;
          eventAvatarEl.innerHTML = renderAgentAvatar(step.agent, step.color, 42);
          eventMatchEl.textContent = `${step.map} • ${step.agent}`;
          eventSubEl.textContent = `${step.score} • ${
            step.type === 'stoploss'
              ? t('introStopLossBadge')
              : step.type === 'goal'
              ? t('introStatusGoal')
              : t('introStatusPartial')
          }`;
          eventKpEl.textContent = step.kp > 0 ? `+${step.kp}` : `${step.kp}`;
          eventKpEl.className = `intro-event-kp ${step.kp >= 0 ? 'text-green' : 'text-red'}`;
        }

        if (captionEl) {
          if (step.day <= 3) {
            captionEl.textContent = t('introCaption1');
            captionEl.className = 'intro-live-caption';
          } else if (step.day === 4) {
            captionEl.textContent = t('introCaption2');
            captionEl.className = 'intro-live-caption is-warn';
          } else if (step.day < 30) {
            captionEl.textContent = t('introCaption3');
            captionEl.className = 'intro-live-caption';
          } else {
            captionEl.textContent = t('introCaption4');
            captionEl.className = 'intro-live-caption is-finale';
          }
        }

        if (sumGoalsEl) sumGoalsEl.textContent = `${goalDays} / 30`;
        if (sumStreakEl) sumStreakEl.textContent = `🔥 ${streak}${isTr ? 'g' : 'd'}`;
        if (sumNetEl) {
          sumNetEl.textContent = `${totalKp >= 0 ? `+${totalKp}` : totalKp} KP`;
          sumNetEl.className = totalKp >= 0 ? 'text-green' : 'text-red';
        }

        // Right 30-Day Calendar tile illumination
        const prevCur = modal.querySelector('.intro-big-cell.is-current');
        if (prevCur) prevCur.classList.remove('is-current');
        const cell = modal.querySelector(`[data-big-day="${step.day}"]`);
        if (cell) {
          cell.classList.add(
            step.type === 'goal' ? 'is-goal' : step.type === 'stoploss' ? 'is-stoploss' : 'is-partial',
            'is-current'
          );
        }
      }, elapsed);

      elapsed += step.delay;
    });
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

  document.getElementById('btnIntroStart')?.addEventListener('click', () => {
    closeIntroShowcase();
    if (typeof onStartClick === 'function') onStartClick();
  });

  document.getElementById('btnIntroReplayAgain')?.addEventListener('click', () => {
    runPlayback();
  });

  document.getElementById('btnIntroDontShow')?.addEventListener('click', () => {
    const cur = readIntroState();
    writeIntroState({ ...cur, dismissedForever: true });
    closeIntroShowcase();
  });

  runPlayback();
}
