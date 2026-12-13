// Valorant RR Ring Rank-Up Cinematic Intro Showcase (Alternative B + Per-Day Animated +25 KP Bar).
// 60fps SVG RR gauge (0->100 KP) with shockwave bursts, particle confetti, 30-day progress ribbon,
// and per-day 0%->100% Daily +25 KP goal bar fill animation.

import { renderRankVisual } from './assets.js';
import { RANKS, getRankById } from './constants.js';
import { ICONS } from './icons.js';
import { getLang, getRankLabel, t } from './i18n.js';

const INTRO_STORAGE_KEY = 'val_kp_intro_state_v1';
const BASE_RANK_ID = 12; // Altın 1 / Gold 1 (0 KP -> 1200 abs KP)
const MID_RANK_ID = 16; // Platin 2 / Platinum 2
const TARGET_RANK_ID = 19; // Elmas 2 / Diamond 2
const TOTAL_TARGET_KP = 750;
const RING_RADIUS = 84;
const RING_CIRC = 2 * Math.PI * RING_RADIUS; // ~527.79

// 30 simulated days summing to +750 KP (27 goal days, 2 partial, 1 Stop-Loss on Day 4),
// each split into 2 discrete matches with varied Match 1 / Match 2 proportions.
const SIM_DAYS = [
  { day: 1, kp: 28, chunks: [15, 13], type: 'goal', delay: 880 },
  { day: 2, kp: 26, chunks: [6, 20], type: 'goal', delay: 880 },
  { day: 3, kp: 31, chunks: [22, 9], type: 'goal', delay: 880 },
  { day: 4, kp: -30, chunks: [-13, -17], type: 'stoploss', delay: 1450 },
  { day: 5, kp: 27, chunks: [8, 19], type: 'goal', delay: 340 },
  { day: 6, kp: 29, chunks: [21, 8], type: 'goal', delay: 340 },
  { day: 7, kp: 30, chunks: [12, 18], type: 'goal', delay: 340 },
  { day: 8, kp: 16, chunks: [5, 11], type: 'partial', delay: 340 },
  { day: 9, kp: 28, chunks: [23, 5], type: 'goal', delay: 340 },
  { day: 10, kp: 31, chunks: [10, 21], type: 'goal', delay: 340 },
  { day: 11, kp: 25, chunks: [19, 6], type: 'goal', delay: 340 },
  { day: 12, kp: 27, chunks: [7, 20], type: 'goal', delay: 340 },
  { day: 13, kp: 26, chunks: [17, 9], type: 'goal', delay: 520 },
  { day: 14, kp: 29, chunks: [22, 7], type: 'goal', delay: 340 },
  { day: 15, kp: 26, chunks: [5, 21], type: 'goal', delay: 340 },
  { day: 16, kp: 28, chunks: [14, 14], type: 'goal', delay: 340 },
  { day: 17, kp: 18, chunks: [13, 5], type: 'partial', delay: 340 },
  { day: 18, kp: 29, chunks: [9, 20], type: 'goal', delay: 340 },
  { day: 19, kp: 30, chunks: [23, 7], type: 'goal', delay: 340 },
  { day: 20, kp: 26, chunks: [11, 15], type: 'goal', delay: 340 },
  { day: 21, kp: 25, chunks: [18, 7], type: 'goal', delay: 340 },
  { day: 22, kp: 28, chunks: [6, 22], type: 'goal', delay: 340 },
  { day: 23, kp: 31, chunks: [21, 10], type: 'goal', delay: 340 },
  { day: 24, kp: 26, chunks: [13, 13], type: 'goal', delay: 340 },
  { day: 25, kp: 27, chunks: [22, 5], type: 'goal', delay: 520 },
  { day: 26, kp: 29, chunks: [8, 21], type: 'goal', delay: 340 },
  { day: 27, kp: 25, chunks: [16, 9], type: 'goal', delay: 340 },
  { day: 28, kp: 26, chunks: [20, 6], type: 'goal', delay: 340 },
  { day: 29, kp: 28, chunks: [7, 21], type: 'goal', delay: 340 },
  { day: 30, kp: 25, chunks: [19, 6], type: 'goal', delay: 520 },
];

// Precompute exact timeline intervals and cumulative totals
const TIMELINE = (() => {
  let tMs = 0;
  let cumKp = 0;
  let goalCount = 0;
  let streak = 0;
  return SIM_DAYS.map((d) => {
    const startMs = tMs;
    const endMs = tMs + d.delay;
    const cumBefore = cumKp;
    cumKp += d.kp;
    if (d.type === 'goal') {
      goalCount += 1;
      streak += 1;
    } else if (d.type === 'stoploss') {
      streak = 0;
    }
    tMs = endMs;
    return {
      ...d,
      startMs,
      endMs,
      cumBefore,
      cumAfter: cumKp,
      goalCount,
      streak,
    };
  });
})();

const TOTAL_DURATION_MS = TIMELINE[TIMELINE.length - 1].endMs;

let rafId = null;
let skipTimers = [];
let discordToastTimer = null;
let escHandler = null;
let closeLocked = false;
let particles = [];
let audioCtx = null;
let soundEnabled = false;

function ensureAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone({ freq = 440, endFreq = null, duration = 0.08, type = 'sine', gain = 0.05, delay = 0 } = {}) {
  if (!soundEnabled) return;
  try {
    const ctx = ensureAudioContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(gain, now + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch {
    // Ignore audio synthesis errors
  }
}

function playMatchTick(isPos) {
  playTone({
    freq: isPos ? 540 : 250,
    endFreq: isPos ? 660 : 190,
    duration: 0.055,
    type: isPos ? 'triangle' : 'sawtooth',
    gain: 0.032,
  });
}

function playGoalChime() {
  playTone({ freq: 587.33, duration: 0.11, type: 'sine', gain: 0.045, delay: 0 });
  playTone({ freq: 880, duration: 0.15, type: 'sine', gain: 0.045, delay: 0.065 });
}

function playStopLossSound() {
  playTone({ freq: 240, endFreq: 135, duration: 0.24, type: 'sawtooth', gain: 0.045, delay: 0 });
  playTone({ freq: 185, endFreq: 115, duration: 0.24, type: 'triangle', gain: 0.045, delay: 0.11 });
}

function playRankUpChime() {
  playTone({ freq: 523.25, duration: 0.11, type: 'triangle', gain: 0.05, delay: 0 });
  playTone({ freq: 659.25, duration: 0.11, type: 'triangle', gain: 0.05, delay: 0.07 });
  playTone({ freq: 783.99, duration: 0.14, type: 'triangle', gain: 0.055, delay: 0.14 });
  playTone({ freq: 1046.5, duration: 0.24, type: 'sine', gain: 0.06, delay: 0.21 });
}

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

function clearPlayback() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (discordToastTimer) {
    clearTimeout(discordToastTimer);
    discordToastTimer = null;
  }
  particles = [];
}

function clearAllTimers() {
  clearPlayback();
  for (const id of skipTimers) clearTimeout(id);
  skipTimers = [];
}

function rankStateForLiveCum(liveCum) {
  const safeCum = Math.max(0, liveCum);
  const absKp = (BASE_RANK_ID - 3) * 100 + safeCum;
  const rankId = Math.min(23, Math.max(3, Math.floor(absKp / 100) + 3));
  const kpInTier = Math.round(safeCum) % 100;
  return {
    rank: getRankById(rankId) || RANKS[0],
    kpInTier,
    exactPct: Math.max(0, Math.min(100, safeCum - Math.floor(safeCum / 100) * 100)),
  };
}

export function closeIntroShowcase() {
  clearAllTimers();
  closeLocked = false;
  soundEnabled = false;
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
  const midRank = getRankById(MID_RANK_ID);
  const targetRank = getRankById(TARGET_RANK_ID);
  soundEnabled = false;

  const ribbonHtml = SIM_DAYS.map(
    (d) => `<div class="intro-ribbon-cell" data-ribbon-day="${d.day}"><span>${d.day}</span></div>`
  ).join('');

  modal.innerHTML = `
    <div class="modal modal-rounded intro-modal" role="dialog" aria-modal="true" aria-labelledby="introModalHeading">
      <div class="intro-top-bar">
        <div class="intro-head-copy">
          <span class="welcome-badge" id="introModalHeading">${t('introBadge')}</span>
          <p class="intro-head-sub">${t('introUnifiedSub')}</p>
        </div>
        <div class="intro-top-right">
          <button
            type="button"
            id="btnIntroSound"
            class="btn btn-sm btn-ghost btn-rounded intro-sound-btn"
            aria-pressed="false"
          >🔇 ${t('introSoundOff')}</button>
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

      <div id="introDiscordToast" class="intro-discord-toast" hidden></div>

      <div class="intro-roadmap-strip">
        <div class="intro-roadmap-node">
          ${renderRankVisual(startRank, 24)}
          <span>${t('introRoadStart')}: <strong>${getRankLabel(startRank)}</strong></span>
        </div>
        <div class="intro-roadmap-track">
          <div id="introRoadmapFill" class="intro-roadmap-fill" style="width:0%;"></div>
          <div id="introRoadmapDot" class="intro-roadmap-dot" style="left:0%;"></div>
          <span class="intro-roadmap-mid">${getRankLabel(midRank)}</span>
        </div>
        <div class="intro-roadmap-node is-target">
          ${renderRankVisual(targetRank, 24)}
          <span>${t('introRoadTarget')}: <strong>${getRankLabel(targetRank)}</strong> (+750 KP)</span>
        </div>
      </div>

      <!-- Alternative B Core: Valorant RR Gauge + Animated Daily +25 KP Bar & 30d Ribbon -->
      <div class="intro-rr-grid">
        <div class="intro-ring-stage">
          <canvas id="introRingParticles" class="intro-ring-particles"></canvas>
          <div id="introRingShockwave" class="intro-shockwave" hidden></div>
          <div id="introRingDeltaPop" class="intro-ring-delta-pop" hidden></div>

          <div class="intro-ring-gauge">
            <svg class="intro-ring-svg" viewBox="0 0 200 200">
              <circle cx="100" cy="100" r="${RING_RADIUS}" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="11" />
              <circle
                id="introRingProgress"
                cx="100"
                cy="100"
                r="${RING_RADIUS}"
                fill="none"
                stroke="${startRank.color}"
                stroke-width="11"
                stroke-linecap="round"
                stroke-dasharray="${RING_CIRC.toFixed(2)}"
                stroke-dashoffset="${RING_CIRC.toFixed(2)}"
              />
            </svg>
            <div class="intro-ring-center">
              <div id="introRingEmblem" class="intro-ring-emblem">${renderRankVisual(startRank, 82)}</div>
              <div id="introRingRankLabel" class="intro-ring-rank" style="color:${startRank.color};">${getRankLabel(startRank)}</div>
              <div id="introRingKpText" class="intro-ring-kp">0 / 100 KP</div>
              <div id="introRingBurstTag" class="intro-rank-up-pill" hidden>${t('introRankUpBadge')}</div>
            </div>
          </div>

          <div id="introStopLossCallout" class="intro-stoploss-callout" hidden>${t('introStopLossCallout')}</div>
        </div>

        <div class="intro-right-col">
          <div class="intro-top-kpis">
            <div class="intro-sum-box">
              <span>${isTr ? 'GÜN' : 'DAY'}</span>
              <strong id="introDayPill">1 / 30</strong>
            </div>
            <div class="intro-sum-box">
              <span>${t('introTotalKpLabel')}</span>
              <strong id="introNetPill" class="text-green">+0 KP</strong>
            </div>
            <div class="intro-sum-box">
              <span>${isTr ? 'SERİ' : 'STREAK'}</span>
              <strong id="introStreakPill">🔥 0${isTr ? 'g' : 'd'}</strong>
            </div>
          </div>

          <div class="intro-daily-card">
            <div class="intro-goal-row">
              <span class="intro-goal-label">
                <span>${t('introGoalBarLabel')}</span>
                <span id="introMatchChip" class="intro-match-chip" hidden></span>
              </span>
              <strong id="introDailyVal">+0 / +25 KP</strong>
            </div>
            <div class="progress-track intro-big-track">
              <div id="introDailyBar" class="progress-fill green" style="width:0%;transition:none;"></div>
            </div>
            <p id="introRingStory" class="intro-ring-story">${t('introRingSub')}</p>
          </div>

          <div class="intro-ribbon-card">
            <div class="intro-ribbon-head">
              <span>${t('introRibbonHeading')}</span>
              <strong id="introRibbonGoals">0 / 30</strong>
            </div>
            <div id="introRibbon" class="intro-ribbon-grid">${ribbonHtml}</div>
          </div>
        </div>
      </div>

      <div class="intro-footer">
        <button
          type="button"
          id="btnIntroStart"
          class="btn btn-primary btn-rounded"
          ${isFirstVisit ? 'disabled aria-disabled="true"' : ''}
        >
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

  const ringProgressEl = document.getElementById('introRingProgress');
  const ringStageEl = modal.querySelector('.intro-ring-stage');
  const ringEmblemEl = document.getElementById('introRingEmblem');
  const ringLabelEl = document.getElementById('introRingRankLabel');
  const ringKpEl = document.getElementById('introRingKpText');
  const ringBurstEl = document.getElementById('introRingBurstTag');
  const ringDeltaPopEl = document.getElementById('introRingDeltaPop');
  const stopLossCalloutEl = document.getElementById('introStopLossCallout');
  const shockEl = document.getElementById('introRingShockwave');
  const particlesCanvas = document.getElementById('introRingParticles');

  const roadmapFillEl = document.getElementById('introRoadmapFill');
  const roadmapDotEl = document.getElementById('introRoadmapDot');
  const discordToastEl = document.getElementById('introDiscordToast');

  const dayPillEl = document.getElementById('introDayPill');
  const netPillEl = document.getElementById('introNetPill');
  const streakPillEl = document.getElementById('introStreakPill');
  const dailyValEl = document.getElementById('introDailyVal');
  const dailyBarEl = document.getElementById('introDailyBar');
  const matchChipEl = document.getElementById('introMatchChip');
  const storyEl = document.getElementById('introRingStory');
  const ribbonGoalsEl = document.getElementById('introRibbonGoals');

  const showDiscordPreviewToast = (text, variant = 'goal') => {
    if (!discordToastEl) return;
    if (discordToastTimer) {
      clearTimeout(discordToastTimer);
      discordToastTimer = null;
    }
    discordToastEl.textContent = text;
    discordToastEl.className = `intro-discord-toast is-${variant}`;
    discordToastEl.hidden = false;
    void discordToastEl.offsetWidth;
    discordToastEl.classList.add('is-visible');
    discordToastTimer = setTimeout(() => {
      if (discordToastEl) discordToastEl.hidden = true;
      discordToastTimer = null;
    }, variant === 'finale' ? 2600 : 1700);
  };

  const spawnBurst = (color, count = 24) => {
    if (!particlesCanvas) return;
    const rect = particlesCanvas.getBoundingClientRect();
    const cx = (rect.width || 240) / 2;
    const cy = (rect.height || 240) / 2;
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
      const spd = 2 + Math.random() * 3.6;
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 1,
        color,
        size: 2.2 + Math.random() * 2.2,
      });
    }
  };

  const drawParticlesFrame = () => {
    if (!particlesCanvas) return;
    const rect = particlesCanvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const cw = Math.max(160, Math.round(rect.width * dpr));
    const ch = Math.max(160, Math.round(rect.height * dpr));
    if (particlesCanvas.width !== cw || particlesCanvas.height !== ch) {
      particlesCanvas.width = cw;
      particlesCanvas.height = ch;
    }
    const ctx = particlesCanvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, rect.width || 240, rect.height || 240);

    particles = particles.filter((pt) => pt.life > 0.03);
    for (const pt of particles) {
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.vx *= 0.96;
      pt.vy *= 0.96;
      pt.life *= 0.93;
      ctx.globalAlpha = pt.life;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  const runPlayback = () => {
    clearPlayback();

    let animStartTs = 0;
    let lastRankId = BASE_RANK_ID;
    let lastStepDay = -1;
    let lastChunkKey = '';
    let burstHideAt = 0;

    if (ringEmblemEl) ringEmblemEl.innerHTML = renderRankVisual(startRank, 82);
    if (ringLabelEl) {
      ringLabelEl.textContent = getRankLabel(startRank);
      ringLabelEl.style.color = startRank.color;
    }
    if (ringBurstEl) ringBurstEl.hidden = true;
    if (ringStageEl) ringStageEl.classList.remove('is-stoploss-alert');
    if (stopLossCalloutEl) stopLossCalloutEl.hidden = true;
    if (discordToastEl) discordToastEl.hidden = true;
    if (roadmapFillEl) roadmapFillEl.style.width = '0%';
    if (roadmapDotEl) roadmapDotEl.style.left = '0%';
    if (ringDeltaPopEl) {
      ringDeltaPopEl.hidden = true;
      ringDeltaPopEl.classList.remove('is-popping');
    }
    if (shockEl) shockEl.hidden = true;
    if (matchChipEl) {
      matchChipEl.hidden = true;
      matchChipEl.textContent = '';
    }
    modal.querySelectorAll('.intro-ribbon-cell').forEach((c) => {
      c.className = 'intro-ribbon-cell';
    });

    const tick = (ts) => {
      if (!animStartTs) animStartTs = ts;
      const elapsed = Math.min(TOTAL_DURATION_MS, ts - animStartTs);

      let stepIdx = TIMELINE.length - 1;
      for (let i = 0; i < TIMELINE.length; i++) {
        if (elapsed <= TIMELINE[i].endMs) {
          stepIdx = i;
          break;
        }
      }
      const step = TIMELINE[stepIdx];
      const dur = Math.max(1, step.endMs - step.startMs);
      const localT = Math.max(0, Math.min(1, (elapsed - step.startMs) / dur));
      const [m1, m2] = step.chunks;

      // Discrete 2-match phase per day: 0 = day reset, 1 = Match 1 snap, 2 = Match 2 snap
      let chunkPhase = 2;
      if (elapsed < TOTAL_DURATION_MS) {
        if (localT < 0.08) chunkPhase = 0;
        else if (localT < 0.52) chunkPhase = 1;
        else chunkPhase = 2;
      }

      // Sync RR SVG Ring & net KP to the same 2 match impulses (85ms ease-out snap per match)
      const snapFrac = Math.min(0.22, 85 / dur);
      let liveDelta = 0;
      if (elapsed >= TOTAL_DURATION_MS) {
        liveDelta = step.kp;
      } else if (localT >= 0.52) {
        const t2 = Math.min(1, (localT - 0.52) / snapFrac);
        const e2 = 1 - Math.pow(1 - t2, 2);
        liveDelta = m1 + m2 * e2;
      } else if (localT >= 0.08) {
        const t1 = Math.min(1, (localT - 0.08) / snapFrac);
        const e1 = 1 - Math.pow(1 - t1, 2);
        liveDelta = m1 * e1;
      }
      const liveCum = step.cumBefore + liveDelta;
      const roundedLiveCum = Math.round(liveCum);
      const { rank, kpInTier, exactPct } = rankStateForLiveCum(liveCum);

      // Update RR SVG Gauge smoothly
      if (ringProgressEl) {
        const dashOffset = RING_CIRC * (1 - exactPct / 100);
        ringProgressEl.style.strokeDashoffset = dashOffset.toFixed(2);
        ringProgressEl.style.stroke = step.type === 'stoploss' && localT < 0.85 ? '#FF4655' : rank.color;
      }
      if (ringLabelEl) {
        ringLabelEl.textContent = getRankLabel(rank);
        ringLabelEl.style.color = rank.color;
      }
      if (ringKpEl) {
        ringKpEl.textContent = `${kpInTier} / 100 KP`;
      }

      // Trigger shockwave + confetti + triad chime when crossing into a new rank tier
      if (rank.id > lastRankId) {
        lastRankId = rank.id;
        playRankUpChime();
        if (ringEmblemEl) {
          ringEmblemEl.innerHTML = renderRankVisual(rank, 82);
          ringEmblemEl.classList.remove('intro-emblem-pop');
          void ringEmblemEl.offsetWidth;
          ringEmblemEl.classList.add('intro-emblem-pop');
        }
        if (ringBurstEl) {
          ringBurstEl.hidden = false;
          burstHideAt = elapsed + 850;
        }
        if (shockEl) {
          shockEl.style.borderColor = rank.color;
          shockEl.classList.remove('intro-shock-anim');
          shockEl.hidden = false;
          void shockEl.offsetWidth;
          shockEl.classList.add('intro-shock-anim');
        }
        spawnBurst(rank.color, 26);
      } else if (ringBurstEl && elapsed > burstHideAt) {
        ringBurstEl.hidden = true;
      }

      // Discrete 2-chunk instant jump for Daily +25 KP Goal Bar (no linear sweep)
      const chunkKey = `${step.day}:${chunkPhase}`;
      if (chunkKey !== lastChunkKey && dailyBarEl && dailyValEl) {
        lastChunkKey = chunkKey;
        const denom = step.type === 'stoploss' ? 30 : 25;
        if (chunkPhase === 0) {
          dailyBarEl.className = `progress-fill ${step.type === 'stoploss' ? 'red' : 'amber'}`;
          dailyBarEl.style.width = '0%';
          dailyValEl.textContent = step.type === 'stoploss' ? '0 KP' : '+0 / +25 KP';
          dailyValEl.className = '';
          if (matchChipEl) {
            matchChipEl.hidden = true;
            matchChipEl.textContent = '';
          }
        } else {
          const discreteDayKp = chunkPhase === 1 ? m1 : m1 + m2;
          const matchDelta = chunkPhase === 1 ? m1 : m2;
          const pct = Math.min(100, Math.round((Math.abs(discreteDayKp) / denom) * 100));
          const isGoalNow = step.type !== 'stoploss' && discreteDayKp >= 25;

          dailyBarEl.className = `progress-fill ${
            step.type === 'stoploss' ? 'red' : isGoalNow ? 'green' : 'amber'
          }`;
          dailyBarEl.style.width = `${pct}%`;
          dailyBarEl.classList.remove('intro-bar-snap');
          void dailyBarEl.offsetWidth;
          dailyBarEl.classList.add('intro-bar-snap');

          if (step.type === 'stoploss') {
            dailyValEl.textContent =
              chunkPhase === 2 ? `${discreteDayKp} KP (${t('introStopLossBadge')})` : `${discreteDayKp} KP`;
            dailyValEl.className = 'text-red';
          } else {
            dailyValEl.textContent = `+${discreteDayKp} / +25 KP`;
            dailyValEl.className = isGoalNow ? 'text-green' : '';
          }

          if (matchChipEl) {
            const matchNum = chunkPhase === 1 ? (isTr ? '1. Maç' : 'M1') : isTr ? '2. Maç' : 'M2';
            matchChipEl.textContent = `${matchNum} ${matchDelta > 0 ? `+${matchDelta}` : matchDelta}`;
            matchChipEl.className = `intro-match-chip ${
              step.type === 'stoploss' ? 'is-neg' : isGoalNow ? 'is-goal' : ''
            }`;
            matchChipEl.hidden = false;
          }

          if (ringDeltaPopEl && elapsed < TOTAL_DURATION_MS) {
            ringDeltaPopEl.textContent = `${matchDelta > 0 ? `+${matchDelta}` : matchDelta} KP`;
            ringDeltaPopEl.className = `intro-ring-delta-pop ${matchDelta >= 0 ? 'is-pos' : 'is-neg'}`;
            ringDeltaPopEl.hidden = false;
            void ringDeltaPopEl.offsetWidth;
            ringDeltaPopEl.classList.add('is-popping');
          }

          playMatchTick(matchDelta >= 0);

          if (chunkPhase === 2) {
            if (step.type === 'stoploss') {
              if (ringStageEl) ringStageEl.classList.add('is-stoploss-alert');
              if (stopLossCalloutEl) stopLossCalloutEl.hidden = false;
              playStopLossSound();
              showDiscordPreviewToast(t('introDiscordStopToast'), 'stoploss');
            } else if (step.type === 'goal') {
              if ([1, 2, 3, 13, 25, 30].includes(step.day)) {
                playGoalChime();
              }
              if (step.day === 1) {
                showDiscordPreviewToast(t('introDiscordGoalToast'), 'goal');
              } else if (step.day === 30) {
                showDiscordPreviewToast(t('introDiscordFinaleToast'), 'finale');
              }
            }
          }
        }
      }

      if (step.type !== 'stoploss') {
        if (ringStageEl) ringStageEl.classList.remove('is-stoploss-alert');
        if (stopLossCalloutEl) stopLossCalloutEl.hidden = true;
      }

      const roadPct = Math.max(0, Math.min(100, (liveCum / TOTAL_TARGET_KP) * 100));
      if (roadmapFillEl) roadmapFillEl.style.width = `${roadPct.toFixed(1)}%`;
      if (roadmapDotEl) roadmapDotEl.style.left = `${roadPct.toFixed(1)}%`;

      // Per-day discrete updates (ribbon, top counters, story note)
      if (step.day !== lastStepDay) {
        lastStepDay = step.day;
        if (dayPillEl) dayPillEl.textContent = `${step.day} / 30`;
        if (ribbonGoalsEl) ribbonGoalsEl.textContent = `${step.goalCount} / 30`;
        if (streakPillEl) streakPillEl.textContent = `🔥 ${step.streak}${isTr ? 'g' : 'd'}`;

        if (step.type === 'stoploss') {
          spawnBurst('#FF4655', 18);
          if (storyEl) {
            storyEl.textContent = t('introCaption2');
            storyEl.className = 'intro-ring-story is-warn';
          }
        } else if (step.day === 30) {
          if (storyEl) {
            storyEl.textContent = t('introCaption4');
            storyEl.className = 'intro-ring-story is-finale';
          }
        } else if (step.day <= 3) {
          if (storyEl) {
            storyEl.textContent = t('introRingSub');
            storyEl.className = 'intro-ring-story';
          }
        } else if (storyEl) {
          storyEl.textContent = t('introCaption3');
          storyEl.className = 'intro-ring-story';
        }

        const prevActive = modal.querySelector('.intro-ribbon-cell.is-active');
        if (prevActive) prevActive.classList.remove('is-active');
        const rCell = modal.querySelector(`[data-ribbon-day="${step.day}"]`);
        if (rCell) {
          rCell.classList.add(
            step.type === 'goal' ? 'is-goal' : step.type === 'stoploss' ? 'is-stoploss' : 'is-partial',
            'is-active'
          );
        }
      }

      if (netPillEl) {
        netPillEl.textContent = `${roundedLiveCum >= 0 ? `+${roundedLiveCum}` : roundedLiveCum} KP`;
      }

      drawParticlesFrame();

      if (elapsed < TOTAL_DURATION_MS || particles.length > 0) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };

    rafId = requestAnimationFrame(tick);
  };

  if (isFirstVisit) {
    const cdEl = document.getElementById('introSkipCountdown');
    const closeBtn = document.getElementById('btnIntroClose');
    const startBtn = document.getElementById('btnIntroStart');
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
        if (startBtn) {
          startBtn.disabled = false;
          startBtn.removeAttribute('aria-disabled');
        }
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
    if (closeLocked) return;
    closeIntroShowcase();
    if (typeof onStartClick === 'function') onStartClick();
  });

  document.getElementById('btnIntroSound')?.addEventListener('click', (e) => {
    const btn = e.currentTarget;
    soundEnabled = !soundEnabled;
    if (soundEnabled) {
      ensureAudioContext();
      playMatchTick(true);
    }
    if (btn) {
      btn.setAttribute('aria-pressed', soundEnabled ? 'true' : 'false');
      btn.classList.toggle('is-on', soundEnabled);
      btn.textContent = soundEnabled ? `🔊 ${t('introSoundOn')}` : `🔇 ${t('introSoundOff')}`;
    }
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
