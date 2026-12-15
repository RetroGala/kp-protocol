// UI rendering module for Dashboard KPIs, Profile Switcher, Calendar, Day Drawer,
// Target Rank Planner, Map/Agent Stats, and Smart Coaching Insights (TR/EN i18n).

import {
  RANKS,
  getAgentRole,
  getRankById,
  getTagMeta,
} from './constants.js';
import { getMapBannerUrl, renderAgentAvatar, renderRankVisual } from './assets.js';
import { ICONS } from './icons.js';
import {
  getDayFull,
  getDaysShort,
  getLang,
  getMonthName,
  getRankLabel,
  getTagLabel,
  t,
} from './i18n.js';
import {
  computeMapAndAgentStats,
  computeMonthSummary,
  computeRangeDailySeries,
  computeSessionFatigueStats,
  computeStreaks,
  computeTargetRankPlan,
  computeTiltStatus,
  computeTimeAndTagInsights,
  getAvailableSeasons,
  getMatchSeason,
  getMonthMatches,
  getTodayKey,
  groupMatchesByDate,
  summarizeDay,
} from './store.js';
import { renderKpChart } from './charts.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtSigned(num) {
  const n = Number(num) || 0;
  return n > 0 ? `+${n}` : `${n}`;
}

function wlShort(wins, losses, draws = 0) {
  const isEn = getLang() === 'en';
  const w = isEn ? 'W' : 'G';
  const l = isEn ? 'L' : 'M';
  const d = isEn ? 'D' : 'B';
  return `${wins}${w} - ${losses}${l}${draws ? ` ${draws}${d}` : ''}`;
}

function wlTip(wins, losses, draws = 0) {
  const parts = [`${wins} ${t('winWord')}`, `${losses} ${t('lossWord')}`];
  if (draws > 0) parts.push(`${draws} ${t('drawWord')}`);
  return parts.join(', ');
}

function isMatchIncomplete(m) {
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

function formatDateFull(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return {
    title: `${d} ${getMonthName(m - 1)} ${y}`,
    weekday: getDayFull(dt.getDay()),
  };
}

export function hydrateStaticIcons() {
  document.querySelectorAll('.icon-slot[data-icon]').forEach((el) => {
    const key = el.dataset.icon;
    if (ICONS[key]) el.innerHTML = ICONS[key];
  });
}

function buildProfileRowHtml(p, rootState) {
  const rank = getRankById(p.settings?.currentRankId);
  const isActive = p.id === rootState.activeProfileId;
  const canDelete = rootState.profiles.length > 1;
  const hasRiot = p.settings?.riotName && p.settings?.riotTag;
  const riotStr = hasRiot ? `${p.settings.riotName}#${p.settings.riotTag}` : '';
  const showRiotSub = riotStr && riotStr.toLowerCase() !== (p.label || '').toLowerCase();

  const subParts = [
    `${getRankLabel(rank)} (${p.settings?.currentKp ?? 0} KP)`,
    t('matchesShort', { n: (p.matches || []).length }),
  ];
  if (showRiotSub) subParts.unshift(riotStr);

  return `
    <div class="profile-row ${isActive ? 'active' : ''}" data-select-profile-id="${escapeHtml(p.id)}" role="button" tabindex="0">
      <div class="profile-row-left">
        <span class="profile-row-dot" style="background:${rank.color}; box-shadow:0 0 8px ${rank.color}66;"></span>
        <div class="profile-row-text">
          <div class="profile-row-title">
            <span>${escapeHtml(p.label)}</span>
            ${isActive ? `<span class="profile-active-badge">${t('activeBadge')}</span>` : ''}
          </div>
          <div class="profile-row-sub">${escapeHtml(subParts.join(' • '))}</div>
        </div>
      </div>
      ${
        canDelete
          ? `<button type="button" class="icon-action delete profile-row-del" data-delete-profile-id="${escapeHtml(p.id)}" title="${escapeHtml(t('deleteProfileTip'))}" aria-label="${escapeHtml(t('deleteProfileTip'))}">${ICONS.trash}</button>`
          : ''
      }
    </div>
  `;
}

export function renderProfileMenu(rootState) {
  const active =
    rootState.profiles.find((p) => p.id === rootState.activeProfileId) ||
    rootState.profiles[0];
  const pillName = document.getElementById('profilePillName');
  const pillDot = document.getElementById('profilePillDot');
  const popover = document.getElementById('profilePopover');
  const settingsList = document.getElementById('settingsProfileList');

  if (active && pillName) {
    pillName.textContent = active.label;
  }
  if (active && pillDot) {
    const rank = getRankById(active.settings?.currentRankId);
    pillDot.style.background = rank.color;
    pillDot.style.boxShadow = `0 0 8px ${rank.color}88`;
  }

  const rowsHtml = rootState.profiles
    .map((p) => buildProfileRowHtml(p, rootState))
    .join('');

  if (popover) {
    popover.innerHTML = `
      <div class="profile-pop-head">
        <span>${escapeHtml(t('profilesHeader'))}</span>
        <span class="profile-count-pill">${rootState.profiles.length}</span>
      </div>
      <div class="profile-pop-list">${rowsHtml}</div>
      <div class="profile-pop-foot">
        <button type="button" class="btn btn-sm btn-api-shortcut btn-rounded profile-add-cta" data-open-new-profile>
          <span class="icon-slot" style="width:14px;height:14px;">${ICONS.plus}</span>
          <span>${escapeHtml(t('newProfileOption').replace(/^\+\s*/, ''))}</span>
        </button>
      </div>
    `;
  }

  if (settingsList) {
    settingsList.innerHTML = rowsHtml;
  }
}

export function renderStatusBanner(profile, dismissedLevel) {
  const banner = document.getElementById('statusBanner');
  if (!banner) return;

  const tilt = computeTiltStatus(profile.matches, profile.settings);
  if (tilt.level === 'normal' || tilt.level === dismissedLevel) {
    banner.hidden = true;
    banner.innerHTML = '';
    return;
  }

  const iconSvg =
    tilt.level === 'goal_hit'
      ? ICONS.trophy
      : tilt.level === 'stop_loss'
      ? ICONS.shield
      : ICONS.warning;

  banner.className = `status-banner level-${tilt.level}`;
  banner.hidden = false;
  banner.innerHTML = `
    <div class="status-banner-main">
      <div class="status-banner-icon">${iconSvg}</div>
      <div>
        <div class="status-banner-title">${escapeHtml(tilt.title)}</div>
        <p class="status-banner-msg">${escapeHtml(tilt.message)}</p>
      </div>
    </div>
    <button type="button" class="btn btn-xs btn-ghost" data-dismiss-banner="${tilt.level}">${t('btnDismiss')}</button>
  `;
}

export function renderKpiStrip(profile, viewYear, viewMonth) {
  const container = document.getElementById('kpiStrip');
  if (!container) return;

  const { settings, matches } = profile;
  const rank = getRankById(settings.currentRankId);
  const rankPct = rank.id >= 24 ? 100 : Math.max(0, Math.min(100, Number(settings.currentKp) || 0));
  const kpToNextRank = rank.id >= 24 ? null : Math.max(0, 100 - (Number(settings.currentKp) || 0));

  const todayKey = getTodayKey();
  const todayMatches = matches.filter((m) => m.date === todayKey);
  const today = summarizeDay(todayMatches, settings.dailyGoal, settings.stopLossLimit);

  const streaks = computeStreaks(matches, settings.dailyGoal, settings.stopLossLimit);
  const monthSum = computeMonthSummary(matches, viewYear, viewMonth, settings);
  const monthName = getMonthName(viewMonth);

  const isEn = getLang() === 'en';
  const wChar = isEn ? 'W' : 'G';
  const lChar = isEn ? 'L' : 'M';

  const ringColor = today.goalReached
    ? 'var(--emerald)'
    : today.netKp < 0
    ? 'var(--crimson)'
    : today.count > 0
    ? 'var(--amber)'
    : 'var(--border-strong)';

  const ringPct =
    today.netKp < 0
      ? Math.min(100, Math.round((Math.abs(today.netKp) / Math.max(1, settings.stopLossLimit)) * 100))
      : Math.min(100, Math.max(0, today.progressPct));
  const ringCircumference = 144.51;
  const ringOffset = (ringCircumference * (1 - ringPct / 100)).toFixed(2);
  const ringCenterText = today.goalReached
    ? '✓'
    : today.netKp < 0
    ? `${fmtSigned(today.netKp)}`
    : `${today.progressPct}%`;

  const todayBadge = today.goalReached
    ? `<span class="kpi-badge green">${t('kpiGoalDone')}</span>`
    : today.status === 'stoploss'
    ? `<span class="kpi-badge red">${t('kpiStopLossBadge')}</span>`
    : today.count === 0
    ? `<span class="kpi-badge">${t('kpiNoMatch')}</span>`
    : `<span class="kpi-badge amber">${t('kpiRemainingKp', { kp: today.remainingKp })}</span>`;

  const riotLabel =
    settings.riotName && settings.riotTag
      ? `${escapeHtml(settings.riotName)}#${escapeHtml(settings.riotTag)}`
      : escapeHtml(profile.label || t('kpiManualReady'));

  const monthGoalText =
    monthSum.playedDays > 0
      ? `<span class="has-tip" data-tip="${t('kpiMonthGoalTip', {
          month: monthName,
          played: monthSum.playedDays,
          goal: monthSum.goalDays,
          target: settings.dailyGoal,
        })}">${monthSum.goalDays}/${monthSum.playedDays}</span>`
      : `<span>0</span>`;

  container.innerHTML = `
    <div class="hero-bar">
      <!-- Zone 1: Current Rank -->
      <div class="hero-zone hero-rank" style="--rank-color:${rank.color};">
        ${renderRankVisual(rank, 52)}
        <div class="hero-rank-body">
          <div class="hero-kicker">
            <span>${riotLabel}</span>
            ${kpToNextRank !== null ? `<span class="hero-muted">• ${t('kpiNextRank', { kp: kpToNextRank })}</span>` : ''}
          </div>
          <div class="hero-rank-line">
            <span class="hero-rank-name" style="color:${rank.color};">${escapeHtml(getRankLabel(rank))}</span>
            <span class="hero-rank-kp">${settings.currentKp}${rank.id < 24 ? '/100' : ''} KP</span>
          </div>
          <div class="progress-track hero-rank-track">
            <div class="progress-fill rank" style="width:${rankPct}%;--rank-color:${rank.color};"></div>
          </div>
        </div>
      </div>

      <!-- Zone 2: Today's Mission Ring -->
      <div class="hero-zone hero-mission">
        <div class="mission-ring-wrap" style="--ring-color:${ringColor};">
          <svg class="mission-ring-svg" viewBox="0 0 56 56" aria-hidden="true">
            <circle cx="28" cy="28" r="23" fill="none" stroke="rgba(255,255,255,0.07)" stroke-width="4.5" />
            <circle cx="28" cy="28" r="23" fill="none" stroke="${ringColor}" stroke-width="4.5" stroke-linecap="round"
              stroke-dasharray="${ringCircumference}" stroke-dashoffset="${ringOffset}" transform="rotate(-90 28 28)" />
          </svg>
          <span class="mission-ring-val" style="color:${ringColor};">${ringCenterText}</span>
        </div>
        <div class="hero-mission-body">
          <div class="hero-kicker">
            <span>${t('kpiTodayTitle', { goal: settings.dailyGoal })}</span>
            ${todayBadge}
          </div>
          <div class="hero-mission-nums">
            <span class="hero-big ${today.netKp > 0 ? 'text-green' : today.netKp < 0 ? 'text-red' : ''}">${fmtSigned(today.netKp)}</span>
            <span class="hero-sub">/ +${settings.dailyGoal} KP</span>
            ${
              streaks.currentStreak > 0
                ? `<span class="hero-streak-pill" title="${t('heroStreakTip', { best: streaks.bestStreak })}"><span class="icon-slot" style="width:12px;height:12px;">${ICONS.flame}</span>${t('heroStreakPill', { n: streaks.currentStreak })}</span>`
                : ''
            }
          </div>
          <div class="hero-foot-meta">
            <span class="has-tip" data-tip="${wlTip(today.wins, today.losses, today.draws)}">${today.count} (${today.wins}${wChar}-${today.losses}${lChar})</span>
            <span class="has-tip" data-tip="${t('kpiStopLossTip')}">Stop-Loss -${settings.stopLossLimit}</span>
          </div>
        </div>
      </div>

      <!-- Zone 3: Monthly Pulse -->
      <div class="hero-zone hero-month">
        <div class="hero-kicker">
          <span>${t('kpiMonthSummary', { month: monthName })}</span>
          <span class="kpi-badge ${monthSum.winrate >= 50 ? 'green' : 'red'} has-tip tip-right" data-tip="${t('kpiWinBadgeTip', {
            w: monthSum.wins,
            total: monthSum.wins + monthSum.losses,
          })}">%${monthSum.winrate} WR</span>
        </div>
        <div class="hero-mission-nums">
          <span class="hero-big ${monthSum.netKp > 0 ? 'text-green' : monthSum.netKp < 0 ? 'text-red' : ''}">${fmtSigned(monthSum.netKp)}</span>
          <span class="hero-sub">KP</span>
        </div>
        <div class="hero-foot-meta">
          <span class="has-tip" data-tip="${wlTip(monthSum.wins, monthSum.losses, monthSum.draws)}">${monthSum.totalMatches} (${monthSum.wins}${wChar}-${monthSum.losses}${lChar})</span>
          <span>${isEn ? 'Goal' : 'Hedef'}: ${monthGoalText}</span>
        </div>
      </div>
    </div>
  `;
}

export function renderCalendar(profile, viewYear, viewMonth, selectedDate) {
  const monthLabel = document.getElementById('calendarMonthLabel');
  const legendEl = document.getElementById('calendarLegend');
  const weekdayEl = document.getElementById('weekdayRow');
  const gridEl = document.getElementById('calendarGrid');
  if (!gridEl) return;

  const { dailyGoal, stopLossLimit } = profile.settings;
  monthLabel.textContent = `${getMonthName(viewMonth)} ${viewYear}`;

  legendEl.innerHTML = `
    <span class="legend-item has-tip" data-tip="${t('legGoalTip', { goal: dailyGoal })}"><span class="legend-dot goal"></span>${t('legGoal', { goal: dailyGoal })}</span>
    <span class="legend-item has-tip" data-tip="${t('legPartialTip')}"><span class="legend-dot partial"></span>${t('legPartial')}</span>
    <span class="legend-item has-tip" data-tip="${t('legNegativeTip')}"><span class="legend-dot negative"></span>${t('legNegative')}</span>
    <span class="legend-item has-tip tip-right" data-tip="${t('legStopLossTip', { limit: stopLossLimit })}"><span class="legend-dot stoploss"></span>${t('legStopLoss', { limit: stopLossLimit })}</span>
  `;

  weekdayEl.innerHTML = getDaysShort().map((d) => `<div class="weekday-cell">${d}</div>`).join('');

  const monthMatches = getMonthMatches(profile.matches, viewYear, viewMonth);
  const byDate = groupMatchesByDate(monthMatches);
  const todayKey = getTodayKey();

  const firstDayDate = new Date(viewYear, viewMonth, 1);
  const startOffset = (firstDayDate.getDay() + 6) % 7;
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  let html = '';

  for (let i = 0; i < startOffset; i++) {
    html += `<div class="cal-day cal-blank" aria-hidden="true"></div>`;
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateKey = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const isFuture = dateKey > todayKey;
    const list = byDate.get(dateKey) || [];
    const sum = summarizeDay(list, dailyGoal, stopLossLimit);

    const classes = [
      'cal-day',
      `status-${sum.status}`,
      dateKey === todayKey ? 'is-today' : '',
      dateKey === selectedDate ? 'is-selected' : '',
      isFuture ? 'is-future' : '',
    ]
      .filter(Boolean)
      .join(' ');

    let statusBadge = '';
    if (sum.status === 'goal') {
      statusBadge = `<span class="cal-status-icon goal">${ICONS.check}</span>`;
    } else if (sum.status === 'stoploss') {
      statusBadge = `<span class="cal-status-icon stoploss">${ICONS.warning}</span>`;
    }

    const kpColorClass =
      sum.status === 'goal'
        ? 'text-green'
        : sum.status === 'partial'
        ? 'text-amber'
        : sum.status === 'negative' || sum.status === 'stoploss'
        ? 'text-red'
        : '';

    const fillWidth =
      sum.status === 'negative' || sum.status === 'stoploss'
        ? Math.min(100, Math.round((Math.abs(sum.netKp) / Math.max(1, stopLossLimit)) * 100))
        : sum.progressPct;

    html += `
      <button type="button" class="${classes}" data-date="${dateKey}" ${isFuture ? `aria-disabled="true" data-tip="${t('futureDisabledTip')}"` : ''}>
        <div class="cal-day-top">
          <span class="cal-day-num">${day}</span>
          ${statusBadge}
        </div>
        <div>
          ${
            sum.count > 0
              ? `<div class="cal-kp-val ${kpColorClass}">${fmtSigned(sum.netKp)}</div>`
              : `<div class="cal-kp-empty">—</div>`
          }
        </div>
        <div class="cal-day-bottom">
          ${
            sum.count > 0
              ? `
                <div class="cal-dots has-tip" data-tip="${wlTip(sum.wins, sum.losses, sum.draws)}">
                  ${list
                    .slice(0, 6)
                    .map(
                      (m) =>
                        `<span class="cal-dot ${m.result === 'win' ? 'win' : m.result === 'loss' ? 'loss' : 'draw'}"></span>`
                    )
                    .join('')}
                  ${list.length > 6 ? `<span class="cal-dot-more">+${list.length - 6}</span>` : ''}
                </div>
                <div class="cal-mini-bar">
                  <div class="cal-mini-fill ${sum.status}" style="width:${fillWidth}%;"></div>
                </div>
              `
              : ''
          }
        </div>
      </button>
    `;
  }

  gridEl.innerHTML = html;
}

export function renderDayDetail(profile, selectedDate, { autoResumeState = null } = {}) {
  const panel = document.getElementById('dayDetailPanel');
  if (!panel) return;

  const { dailyGoal, stopLossLimit } = profile.settings;
  const todayKey = getTodayKey();
  const isToday = selectedDate === todayKey;
  const isFuture = selectedDate > todayKey;

  const dayMatches = profile.matches
    .filter((m) => m.date === selectedDate)
    .sort((a, b) => (b.time || '').localeCompare(a.time || ''));

  const sum = summarizeDay(dayMatches, dailyGoal, stopLossLimit);
  const { title, weekday } = formatDateFull(selectedDate);

  let pillText = isFuture ? t('dayUpcoming') : t('dayNoRecord');
  if (sum.status === 'goal') pillText = t('dayGoalDone');
  else if (sum.status === 'stoploss') pillText = t('dayStopLoss');
  else if (sum.status === 'negative') pillText = t('dayLeftGoal', { kp: dailyGoal - sum.netKp });
  else if (sum.status === 'partial') pillText = t('dayLeftGoalRem', { kp: sum.remainingKp });

  const netClass =
    sum.netKp > 0 ? 'text-green' : sum.netKp < 0 ? 'text-red' : 'text-muted';

  const barClass = sum.goalReached ? 'green' : sum.netKp < 0 ? 'red' : '';
  const barWidth =
    sum.netKp < 0
      ? Math.min(100, Math.round((Math.abs(sum.netKp) / Math.max(1, stopLossLimit)) * 100))
      : sum.progressPct;

  const unknownTip = t('unknownTip');
  const dayIncompleteCount = dayMatches.filter(isMatchIncomplete).length;

  const listHtml =
    dayMatches.length === 0
      ? `
        <div class="empty-state">
          <p>${isFuture ? t('dayEmptyFuture') : t('dayEmptyPast')}</p>
        </div>
      `
      : `
        <div class="match-list">
          ${dayMatches
            .map((m) => {
              const role = getAgentRole(m.agent);
              const kpClass = m.kp > 0 ? 'text-green' : m.kp < 0 ? 'text-red' : 'text-amber';
              const mapUnknown = !m.map || m.map === 'Bilinmiyor';
              const agentUnknown = !m.agent || m.agent === 'Bilinmiyor';
              const mapBg = mapUnknown ? null : getMapBannerUrl(m.map);
              const tagsHtml =
                Array.isArray(m.tags) && m.tags.length > 0
                  ? `<div class="match-tags-row">${m.tags
                      .map((tid) => {
                        const meta = getTagMeta(tid);
                        if (!meta) return '';
                        return `<span class="match-tag-pill" style="border-color:${meta.color}44;color:${meta.color};">${escapeHtml(getTagLabel(tid))}</span>`;
                      })
                      .join('')}</div>`
                  : '';

              return `
                <article class="match-item career-card res-${escapeHtml(m.result)}${mapBg ? ' has-map-bg' : ''}"${mapBg ? ` style="--map-bg: url('${escapeHtml(mapBg)}');"` : ''}>
                  <div class="career-row">
                    ${renderAgentAvatar(agentUnknown ? '?' : m.agent, role?.color || '#66788E', 40)}
                    <div class="career-main">
                      <div class="career-top-line">
                        <span class="match-map ${mapUnknown ? 'has-tip text-muted' : ''}" ${mapUnknown ? `data-tip="${unknownTip}"` : ''}>${escapeHtml(mapUnknown ? t('unknownWord') : m.map)}</span>
                        ${m.score ? `<span class="career-score">${escapeHtml(m.score)}</span>` : ''}
                        ${m.kda ? `<span class="career-kda has-tip" data-tip="${t('kdaTip')}">${escapeHtml(m.kda)}</span>` : ''}
                      </div>
                      <div class="career-sub-line">
                        <span class="career-agent ${agentUnknown ? 'has-tip text-muted' : ''}" ${agentUnknown ? `data-tip="${unknownTip}"` : ''} style="${role ? `color:${role.color};` : ''}">${escapeHtml(agentUnknown ? t('unknownWord') : m.agent)}</span>
                        ${m.time ? `<span>• ${escapeHtml(m.time)}</span>` : ''}
                        ${m.season ? `<span class="season-tag">${escapeHtml(m.season)}</span>` : ''}
                      </div>
                    </div>
                    <div class="career-right">
                      <span class="match-kp-badge ${kpClass}">${fmtSigned(m.kp)} KP</span>
                      <div class="match-actions">
                        <button type="button" class="icon-action" data-edit-match="${escapeHtml(m.id)}" title="${escapeHtml(t('apiTagNoteTitle'))}">${ICONS.edit}</button>
                      </div>
                    </div>
                  </div>
                  ${tagsHtml}
                  ${m.note ? `<div class="match-note">"${escapeHtml(m.note)}"</div>` : ''}
                </article>
              `;
            })
            .join('')}
        </div>
      `;

  panel.innerHTML = `
    <div class="day-header">
      <div>
        <h3 class="day-title">${title}</h3>
        <p class="day-sub">${weekday}${isToday ? ` • ${t('todayMarker')}` : ''}</p>
      </div>
    </div>

    <div class="day-summary-box">
      <div class="day-summary-row">
        <div>
          <span class="day-net-kp ${netClass}">${fmtSigned(sum.netKp)}</span>
          <span class="text-muted" style="font-size:13px; margin-left:4px;">/ +${dailyGoal} KP</span>
        </div>
        <span class="day-goal-pill ${sum.status}">${pillText}</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill ${barClass}" style="width:${barWidth}%;"></div>
      </div>
      <div class="kpi-foot">
        <span class="has-tip" data-tip="${wlTip(sum.wins, sum.losses, sum.draws)}">${sum.count} • ${wlShort(sum.wins, sum.losses, sum.draws)}</span>
        ${
          dayIncompleteCount > 0
            ? autoResumeState
              ? `<div style="display:flex;gap:6px;align-items:center;">
                   <span class="text-amber" data-countdown-label>${autoResumeState.secondsLeft}s...</span>
                   <button type="button" class="btn btn-xs btn-danger-outline" data-cancel-enrich>${t('btnStop')}</button>
                 </div>`
              : `<button type="button" class="btn btn-xs btn-api-shortcut" data-enrich-missing>${t('btnFetchMissingDay', { n: dayIncompleteCount })}</button>`
            : `<span>${sum.progressPct}%</span>`
        }
      </div>
    </div>

    ${listHtml}
  `;
}

export function renderRankPickerGridHtml(selectedRankId, attrName = 'data-pick-rank') {
  const activeId = Number(selectedRankId) || 21;
  const optionsHtml = RANKS.map((r) => {
    const isSelected = r.id === activeId;
    const isRadiant = r.id === 27 || r.tier === 'radiant';
    return `
      <button
        type="button"
        class="rank-grid-opt ${isSelected ? 'active' : ''} ${isRadiant ? 'is-radiant' : ''}"
        ${attrName}="${r.id}"
        role="option"
        aria-selected="${isSelected}"
        style="--rank-color:${r.color};"
      >
        ${renderRankVisual(r, 24)}
        <span class="rank-grid-opt-name">${escapeHtml(getRankLabel(r))}</span>
      </button>
    `;
  }).join('');

  return `
    <div class="rank-picker-head">
      <span>${escapeHtml(t('rankPickerTitle'))}</span>
    </div>
    <div class="rank-picker-grid">
      ${optionsHtml}
    </div>
  `;
}

export function renderSettingsRankCards(profile, selectedTargetRankId) {
  const curCard = document.getElementById('settingsCurrentRankCard');
  const tgtBtn = document.getElementById('setTargetRankBtn');
  const tgtHidden = document.getElementById('setTargetRankValue');
  const tgtPopover = document.getElementById('setTargetRankPopover');

  const s = profile?.settings || {};
  const curRank = getRankById(s.currentRankId);
  const curKp = Number(s.currentKp) || 0;
  const rankPct = curRank.id >= 24 ? 100 : Math.max(0, Math.min(100, curKp));

  if (curCard) {
    curCard.style.setProperty('--rank-color', curRank.color);
    curCard.innerHTML = `
      <div class="settings-rank-top">
        <span class="settings-rank-kicker">${escapeHtml(t('lblCurrentRank'))}</span>
        <span class="rank-auto-pill">${escapeHtml(t('rankAutoBadge'))}</span>
      </div>
      <div class="settings-rank-main">
        ${renderRankVisual(curRank, 38)}
        <div class="settings-rank-copy">
          <div class="settings-rank-name" style="color:${curRank.color};">${escapeHtml(getRankLabel(curRank))}</div>
          <div class="settings-rank-sub tabular">${curKp}${curRank.id < 24 ? ' / 100' : ''} KP</div>
        </div>
      </div>
      <div class="progress-track settings-rank-track">
        <div class="progress-fill rank" style="width:${rankPct}%;--rank-color:${curRank.color};"></div>
      </div>
    `;
  }

  const tgtRank = getRankById(selectedTargetRankId || s.targetRankId || 21);
  if (tgtHidden) {
    tgtHidden.value = String(tgtRank.id);
  }
  if (tgtBtn) {
    tgtBtn.style.setProperty('--rank-color', tgtRank.color);
    const curAbs = (curRank.id - 3) * 100 + Math.min(99, Math.max(0, curKp));
    const tgtAbs = (tgtRank.id - 3) * 100;
    const diffKp = Math.max(0, tgtAbs - curAbs);
    const subHtml =
      diffKp === 0
        ? escapeHtml(t('plannerReached'))
        : t('plannerKpNeeded', { kp: diffKp });
    tgtBtn.innerHTML = `
      <div class="settings-rank-top">
        <span class="settings-rank-kicker">${escapeHtml(t('lblTargetRank'))}</span>
        <span class="rank-picker-chevron">${ICONS.chevronDown}</span>
      </div>
      <div class="settings-rank-main">
        ${renderRankVisual(tgtRank, 38)}
        <div class="settings-rank-copy">
          <div class="settings-rank-name" style="color:${tgtRank.color};">${escapeHtml(getRankLabel(tgtRank))}</div>
          <div class="settings-rank-sub">${subHtml}</div>
        </div>
      </div>
    `;
  }
  if (tgtPopover) {
    tgtPopover.innerHTML = renderRankPickerGridHtml(tgtRank.id, 'data-settings-target-rank');
  }
}

export function renderTargetRankPlanner(profile) {
  const el = document.getElementById('targetRankPanel');
  if (!el) return;

  const plan = computeTargetRankPlan(profile.settings, profile.matches);
  const curName = getRankLabel(plan.currentRank);

  let etaHtml = '';
  if (plan.reached) {
    etaHtml = `<span class="kpi-badge green">${t('plannerReached')}</span>`;
  } else {
    const paceHtml =
      plan.daysAtActualPace !== null
        ? `<span class="planner-chip">${t('plannerAtPace', {
            avg: plan.actualAvgDailyKp > 0 ? `+${plan.actualAvgDailyKp}` : plan.actualAvgDailyKp,
            days: plan.daysAtActualPace,
          })}</span>`
        : plan.actualAvgDailyKp !== null && plan.actualAvgDailyKp <= 0
        ? `<span class="planner-chip warn">${t('plannerPaceNeg', { avg: plan.actualAvgDailyKp })}</span>`
        : '';

    etaHtml = `
      <div class="target-strip-eta">
        <span class="planner-chip">${t('plannerKpNeeded', { kp: plan.kpNeeded })}</span>
        <span class="planner-chip highlight">${t('plannerAtGoal', {
          goal: profile.settings.dailyGoal,
          days: plan.daysAtDailyGoal,
        })}</span>
        ${paceHtml}
      </div>
    `;
  }

  el.innerHTML = `
    <div class="target-strip-inner">
      <div class="target-strip-route">
        <div class="target-strip-rank">
          ${renderRankVisual(plan.currentRank, 38)}
          <div>
            <div class="target-strip-kicker">${escapeHtml(t('plannerTitle'))}</div>
            <div class="target-strip-rank-val" style="color:${plan.currentRank.color};">
              ${escapeHtml(curName)} <span class="target-strip-kp">(${plan.curKp} KP)</span>
            </div>
          </div>
        </div>

        <div class="target-strip-bar">
          <div class="progress-track" style="height:8px;">
            <div class="progress-fill target-road-fill" style="width:${plan.progressPct}%;--cur-rank-color:${plan.currentRank.color};--tgt-rank-color:${plan.targetRank.color};"></div>
          </div>
          <span class="target-strip-pct">${plan.progressPct}%</span>
        </div>

        <div class="target-strip-rank is-target">
          <div class="inline-rank-picker-wrap" id="inlineTargetRankWrap">
            <button
              type="button"
              id="inlineTargetRankBtn"
              class="target-rank-trigger"
              aria-haspopup="listbox"
              aria-expanded="false"
              style="--rank-color:${plan.targetRank.color};"
            >
              <span class="target-trigger-copy">
                <span class="target-strip-kicker">${escapeHtml(t('plannerTargetShort'))}</span>
                <span class="target-trigger-val" style="color:${plan.targetRank.color};">
                  <span>${escapeHtml(getRankLabel(plan.targetRank))}</span>
                  <span class="rank-picker-chevron">${ICONS.chevronDown}</span>
                </span>
              </span>
              ${renderRankVisual(plan.targetRank, 38)}
            </button>
            <div id="inlineTargetRankPopover" class="rank-picker-popover is-inline" role="listbox" hidden>
              ${renderRankPickerGridHtml(plan.targetRank.id, 'data-inline-target-rank')}
            </div>
          </div>
        </div>
      </div>

      ${etaHtml}
    </div>
  `;
}

function renderInsightsSection(profile, scopedMatches) {
  const el = document.getElementById('insightsPanel');
  if (!el) return;

  const { timeSlots, weekdayStats, tagStats, insights } =
    computeTimeAndTagInsights(scopedMatches);
  const daysShort = getDaysShort();

  const maxSlotAbs = Math.max(25, ...timeSlots.map((s) => Math.abs(s.netKp)));

  const insightsHtml = insights
    .map(
      (ins) => `
      <div class="insight-pill type-${ins.type}">
        <span class="icon-slot" style="width:15px;height:15px;">${
          ins.type === 'warn' ? ICONS.warning : ICONS.sparkles
        }</span>
        <span>${escapeHtml(ins.text)}</span>
      </div>
    `
    )
    .join('');

  const slotsHtml = timeSlots
    .map((s) => {
      const barW = s.matches > 0 ? Math.max(8, Math.round((Math.abs(s.netKp) / maxSlotAbs) * 100)) : 0;
      const kpClass = s.netKp > 0 ? 'text-green' : s.netKp < 0 ? 'text-red' : 'text-muted';
      return `
        <div class="time-slot-row">
          <div class="time-slot-meta">
            <span class="time-slot-name">${t(s.labelKey)}</span>
            <span class="stat-sub">${s.matches > 0 ? `${s.matches} • %${s.winrate}` : '—'}</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${s.netKp >= 0 ? 'green' : 'red'}" style="width:${barW}%;"></div>
          </div>
          <div class="time-slot-kp ${kpClass}">${s.matches > 0 ? `${fmtSigned(s.netKp)} KP` : '—'}</div>
        </div>
      `;
    })
    .join('');

  const weekdaysHtml = weekdayStats
    .map((w) => {
      const cls = w.matches === 0 ? 'empty' : w.netKp >= 0 ? 'pos' : 'neg';
      return `
        <div class="wd-box ${cls} has-tip" data-tip="${w.matches > 0 ? wlTip(w.wins, w.losses) : t('kpiNoMatch')}">
          <span class="wd-name">${daysShort[w.dayIndex]}</span>
          <strong class="wd-kp ${w.netKp > 0 ? 'text-green' : w.netKp < 0 ? 'text-red' : 'text-muted'}">${w.matches > 0 ? fmtSigned(w.netKp) : '—'}</strong>
          <span class="wd-sub">${w.matches > 0 ? `%${w.winrate}` : ''}</span>
        </div>
      `;
    })
    .join('');

  const tagsHtml =
    tagStats.length === 0
      ? `<p class="text-muted" style="font-size:12.5px;margin:0;">${t('noTagData')}</p>`
      : `<div class="stat-table">
          ${tagStats
            .map(
              (tg) => `
            <div class="stat-row">
              <div class="stat-name-col">
                <span class="stat-name" style="color:${tg.color};">${escapeHtml(getTagLabel(tg.id))}</span>
                <span class="stat-sub">${t('avgMatchSub', { n: tg.matches, avg: fmtSigned(tg.avgKp) })}</span>
              </div>
              <div class="stat-wl"><span class="has-tip" data-tip="${wlTip(tg.wins, tg.losses)}">${wlShort(tg.wins, tg.losses)}</span></div>
              <div class="stat-wr-col">
                <div class="stat-wr-label"><span>${t('winRateLabel')}</span><strong>%${tg.winrate}</strong></div>
                <div class="progress-track">
                  <div class="progress-fill ${tg.winrate >= 50 ? 'green' : 'red'}" style="width:${tg.winrate}%;"></div>
                </div>
              </div>
              <div class="stat-kp-col ${tg.netKp >= 0 ? 'text-green' : 'text-red'}">${fmtSigned(tg.netKp)}</div>
            </div>
          `
            )
            .join('')}
        </div>`;

  el.innerHTML = `
    <div class="panel-header">
      <div>
        <h3 class="panel-title">${t('insightsTitle')}</h3>
        <p class="panel-sub">${t('insightsSub')}</p>
      </div>
    </div>

    <div class="insights-callout-grid">${insightsHtml}</div>

    <div class="insights-subgrid">
      <div class="insight-subbox">
        <h4 class="insight-subhead">${t('timeOfDayTitle')}</h4>
        <div class="time-slots-list">${slotsHtml}</div>
        <h4 class="insight-subhead" style="margin-top:16px;">${t('weekdayTitle')}</h4>
        <div class="weekday-heatmap">${weekdaysHtml}</div>
      </div>

      <div class="insight-subbox">
        <h4 class="insight-subhead">${t('tagStatsTitle')}</h4>
        ${tagsHtml}
      </div>
    </div>
  `;
}

export function renderAnalytics(
  profile,
  viewYear,
  viewMonth,
  { chartMode = 'cumulative', scope = 'month', selectedSeason = 'all', autoResumeState = null }
) {
  const monthLabel = document.getElementById('analyticsMonthLabel');
  const chartSubtitle = document.getElementById('chartSubtitle');
  const chartContainer = document.getElementById('kpChartContainer');
  const highlightsEl = document.getElementById('analyticsHighlights');
  const mapEl = document.getElementById('mapStatsContainer');
  const agentEl = document.getElementById('agentStatsContainer');
  const rolesEl = document.getElementById('rolePillsContainer');
  const seasonPillName = document.getElementById('seasonPillName');
  const seasonPillDot = document.getElementById('seasonPillDot');
  const seasonPopover = document.getElementById('seasonPopover');

  if (!chartContainer) return;

  const seasons = getAvailableSeasons(profile.matches);
  const activeVal = selectedSeason !== 'all' && seasons.includes(selectedSeason) ? selectedSeason : 'all';

  if (seasonPillName) {
    seasonPillName.textContent =
      activeVal === 'all' ? t('allSeasonsOption') : `${t('seasonLabel')}: ${activeVal}`;
  }
  if (seasonPillDot) {
    seasonPillDot.style.background = activeVal === 'all' ? 'var(--cyan)' : 'var(--emerald)';
  }
  if (seasonPopover) {
    const allTotal = profile.matches.length;
    const allRow = `
      <div class="profile-row ${activeVal === 'all' ? 'active' : ''}" data-select-season="all">
        <div class="profile-row-left">
          <span class="profile-row-dot" style="background: var(--cyan);"></span>
          <div class="profile-row-text">
            <div class="profile-row-title">
              <span>${escapeHtml(t('allSeasonsOption'))}</span>
              ${activeVal === 'all' ? `<span class="profile-active-badge">${t('activeBadge')}</span>` : ''}
            </div>
            <span class="profile-row-sub">${escapeHtml(t('matchesShort', { n: allTotal }))}</span>
          </div>
        </div>
      </div>
    `;

    const seasonRows = seasons
      .map((s) => {
        const sMatches = profile.matches.filter((m) => getMatchSeason(m) === s);
        const netKp = sMatches.reduce((acc, m) => acc + (Number(m.kp) || 0), 0);
        const wins = sMatches.filter((m) => m.result === 'win').length;
        const wr = sMatches.length ? Math.round((wins / sMatches.length) * 100) : 0;
        const dotColor = netKp >= 0 ? 'var(--emerald)' : 'var(--val-red)';
        const isActive = s === activeVal;
        return `
          <div class="profile-row ${isActive ? 'active' : ''}" data-select-season="${escapeHtml(s)}">
            <div class="profile-row-left">
              <span class="profile-row-dot" style="background: ${dotColor};"></span>
              <div class="profile-row-text">
                <div class="profile-row-title">
                  <span>${escapeHtml(t('seasonLabel'))}: ${escapeHtml(s)}</span>
                  ${isActive ? `<span class="profile-active-badge">${t('activeBadge')}</span>` : ''}
                </div>
                <span class="profile-row-sub">${escapeHtml(t('matchesShort', { n: sMatches.length }))} • ${fmtSigned(netKp)} KP • %${wr} WR</span>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    seasonPopover.innerHTML = `
      <div class="profile-pop-head">
        <span>${escapeHtml(t('seasonFilterHeader'))}</span>
        <span class="profile-count-pill">${seasons.length + 1}</span>
      </div>
      <div class="profile-pop-list">
        ${allRow}
        ${seasonRows}
      </div>
    `;
  }

  const monthName = getMonthName(viewMonth);
  monthLabel.textContent = `${monthName} ${viewYear}`;

  const scopedMatches =
    activeVal && activeVal !== 'all'
      ? profile.matches.filter((m) => getMatchSeason(m) === activeVal)
      : scope === 'month'
      ? getMonthMatches(profile.matches, viewYear, viewMonth)
      : profile.matches;

  const isSeasonFilter = Boolean(activeVal && activeVal !== 'all');
  const isMonthChart = !isSeasonFilter && scope === 'month';
  const todayKey = getTodayKey();
  const monthSum = computeMonthSummary(profile.matches, viewYear, viewMonth, profile.settings);
  const chartSeries = isMonthChart ? monthSum.dailySeries : computeRangeDailySeries(scopedMatches);
  const allowFutureProjection = isMonthChart;

  const chartTitleEl = document.getElementById('chartTitle');
  if (chartTitleEl) {
    chartTitleEl.textContent = isSeasonFilter
      ? t('chartTitleSeason', { season: activeVal })
      : isMonthChart
      ? t('chartTitle')
      : t('chartTitleAll');
  }

  if (chartSubtitle) {
    if (isMonthChart) {
      chartSubtitle.textContent =
        chartMode === 'cumulative'
          ? t('chartSubCumulative', { month: monthName, year: viewYear })
          : t('chartSubDaily', {
              month: monthName,
              year: viewYear,
              goal: profile.settings.dailyGoal,
              limit: profile.settings.stopLossLimit,
            });
    } else {
      const playedDays = new Set(scopedMatches.map((m) => m.date).filter(Boolean)).size;
      chartSubtitle.textContent = t('chartSubRange', {
        matches: scopedMatches.length,
        days: playedDays,
      });
    }
  }

  let rankAnchor = null;
  const curId = Number(profile.settings.currentRankId);
  if (curId >= 3) {
    const curKp = Math.max(0, Number(profile.settings.currentKp) || 0);
    const currentAbsKp =
      curId >= 24 ? (24 - 3) * 100 + curKp : (curId - 3) * 100 + Math.min(99, curKp);
    let lastActualDate = null;
    for (let i = chartSeries.length - 1; i >= 0; i--) {
      const dt = chartSeries[i]?.date;
      if (dt && (!allowFutureProjection || dt <= todayKey)) {
        lastActualDate = dt;
        break;
      }
    }
    const kpAfterSeries = lastActualDate
      ? profile.matches
          .filter((m) => m.date && m.date > lastActualDate)
          .reduce((s, m) => s + (Number(m.kp) || 0), 0)
      : 0;
    rankAnchor = { seriesEndAbsKp: currentAbsKp - kpAfterSeries };
  }

  renderKpChart(chartContainer, chartSeries, {
    mode: chartMode,
    dailyGoal: profile.settings.dailyGoal,
    stopLossLimit: profile.settings.stopLossLimit,
    todayKey,
    allowFutureProjection,
    rankAnchor,
  });

  renderSessionFatigue(scopedMatches);
  const stats = computeMapAndAgentStats(scopedMatches);

  const missingBannerEl = document.getElementById('analyticsMissingBanner');
  if (missingBannerEl) {
    const incompleteCount = profile.matches.filter(isMatchIncomplete).length;
    if (incompleteCount > 0) {
      missingBannerEl.hidden = false;
      if (autoResumeState) {
        const reasonNote =
          autoResumeState.reason === 'rate_limit'
            ? t('autoReasonLimit')
            : t('autoReasonCooldown');
        missingBannerEl.innerHTML = `
          <div class="missing-banner-text">
            <span class="demo-pill" style="background:rgba(56,189,248,0.22);color:#7DD3FC;">${t('autoBadge')}</span>
            <span data-countdown-banner-text>${t('autoText', {
              reason: reasonNote,
              sec: autoResumeState.secondsLeft,
              n: incompleteCount,
            })}</span>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button type="button" class="btn btn-sm btn-api-shortcut" data-enrich-missing>${t('btnResumeNow')}</button>
            <button type="button" class="btn btn-sm btn-danger-outline" data-cancel-enrich>${t('btnStop')}</button>
          </div>
        `;
      } else {
        missingBannerEl.innerHTML = `
          <div class="missing-banner-text">
            <span class="demo-pill" style="background:rgba(255,184,0,0.2);color:#FCD34D;">${t('missingBadge')}</span>
            <span>${t('missingText', { n: incompleteCount })}</span>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm btn-api-shortcut" data-enrich-missing>
              <span class="icon-slot" style="width:15px;height:15px;">${ICONS.sync}</span>
              <span>${t('btnEnrichMissing')}</span>
            </button>
            <button type="button" class="btn btn-sm btn-ghost" data-dismiss-missing>${t('btnDismissMissing')}</button>
          </div>
        `;
      }
    } else {
      missingBannerEl.hidden = true;
      missingBannerEl.innerHTML = '';
    }
  }

  const unknownReason = t('unknownReason');
  const bestMapBg = stats.bestMap && stats.bestMap.name !== 'Bilinmiyor' ? getMapBannerUrl(stats.bestMap.name) : null;
  const worstMapBg = stats.worstMap && stats.worstMap.name !== 'Bilinmiyor' ? getMapBannerUrl(stats.worstMap.name) : null;

  highlightsEl.innerHTML = `
    <article class="highlight-card${bestMapBg ? ' has-map-bg' : ''}"${bestMapBg ? ` style="--map-bg: url('${escapeHtml(bestMapBg)}');"` : ''}>
      <div>
        <div class="highlight-label">${t('bestMap')}</div>
        <div class="highlight-name">${escapeHtml(stats.bestMap ? stats.bestMap.name : '—')}</div>
        <div class="highlight-meta">${
          stats.bestMap
            ? `<span class="has-tip tip-left" data-tip="${wlTip(stats.bestMap.wins, stats.bestMap.losses)}">${wlShort(stats.bestMap.wins, stats.bestMap.losses)}</span> • <span class="has-tip" data-tip="${t('winRateTip')}">${t('kpiWinBadge', { wr: stats.bestMap.winrate })}</span>`
            : t('noData')
        }</div>
      </div>
      <div class="highlight-kp ${stats.bestMap && stats.bestMap.netKp >= 0 ? 'text-green' : 'text-red'}">
        ${stats.bestMap ? `${fmtSigned(stats.bestMap.netKp)} KP` : ''}
      </div>
    </article>

    <article class="highlight-card">
      <div class="highlight-agent-wrap">
        ${stats.bestAgent ? renderAgentAvatar(stats.bestAgent.name, stats.bestAgent.roleColor || '#00E5A0', 44) : ''}
        <div>
          <div class="highlight-label">${t('bestAgent')}</div>
          <div class="highlight-name">${escapeHtml(stats.bestAgent ? stats.bestAgent.name : '—')}</div>
          <div class="highlight-meta">${
            stats.bestAgent
              ? `${escapeHtml(stats.bestAgent.roleLabel)} • <span class="has-tip" data-tip="${t('winRateTip')}">${t('kpiWinBadge', { wr: stats.bestAgent.winrate })}</span>`
              : t('noData')
          }</div>
        </div>
      </div>
      <div class="highlight-kp ${stats.bestAgent && stats.bestAgent.netKp >= 0 ? 'text-green' : 'text-red'}">
        ${stats.bestAgent ? `${fmtSigned(stats.bestAgent.netKp)} KP` : ''}
      </div>
    </article>

    <article class="highlight-card${worstMapBg ? ' has-map-bg' : ''}"${worstMapBg ? ` style="--map-bg: url('${escapeHtml(worstMapBg)}');"` : ''}>
      <div>
        <div class="highlight-label">${t('worstMap')}</div>
        <div class="highlight-name">${escapeHtml(stats.worstMap ? stats.worstMap.name : '—')}</div>
        <div class="highlight-meta">${
          stats.worstMap
            ? `<span class="has-tip" data-tip="${wlTip(stats.worstMap.wins, stats.worstMap.losses)}">${wlShort(stats.worstMap.wins, stats.worstMap.losses)}</span> • <span class="has-tip" data-tip="${t('winRateTip')}">${t('kpiWinBadge', { wr: stats.worstMap.winrate })}</span>`
            : t('notEnoughData')
        }</div>
      </div>
      <div class="highlight-kp ${stats.worstMap && stats.worstMap.netKp < 0 ? 'text-red' : 'text-amber'}">
        ${stats.worstMap ? `${fmtSigned(stats.worstMap.netKp)} KP` : ''}
      </div>
    </article>
  `;

  if (!stats.maps.length) {
    mapEl.innerHTML = `<div class="empty-state"><p>${t('noMapStats')}</p></div>`;
  } else {
    mapEl.innerHTML = `
      <div class="stat-table">
        ${stats.maps
          .map((m) => {
            const isUnknown = m.name === 'Bilinmiyor';
            const thumb = isUnknown ? null : getMapBannerUrl(m.name);
            return `
          <div class="stat-row">
            <div class="stat-name-col stat-visual-col">
              ${thumb ? `<img class="map-thumb" src="${escapeHtml(thumb)}" alt="${escapeHtml(m.name)}" loading="lazy" />` : ''}
              <div>
                <span class="stat-name ${isUnknown ? 'has-tip text-muted' : ''}" ${isUnknown ? `data-tip="${unknownReason}"` : ''}>${escapeHtml(isUnknown ? t('unknownWord') : m.name)}</span>
                <span class="stat-sub has-tip" data-tip="${t('avgMatchTip')}">${t('avgMatchSub', { n: m.matches, avg: fmtSigned(m.avgKp) })}</span>
              </div>
            </div>
            <div class="stat-wl"><span class="has-tip" data-tip="${wlTip(m.wins, m.losses)}">${wlShort(m.wins, m.losses)}</span></div>
            <div class="stat-wr-col">
              <div class="stat-wr-label"><span class="has-tip" data-tip="${t('winRateTip')}">${t('winRateLabel')}</span><strong>%${m.winrate}</strong></div>
              <div class="progress-track">
                <div class="progress-fill ${m.winrate >= 50 ? 'green' : 'red'}" style="width:${m.winrate}%;"></div>
              </div>
            </div>
            <div class="stat-kp-col ${m.netKp >= 0 ? 'text-green' : 'text-red'}"><span class="has-tip tip-right" data-tip="${t('netKpMapTip')}">${fmtSigned(m.netKp)}</span></div>
          </div>
        `;
          })
          .join('')}
      </div>
    `;
  }

  rolesEl.innerHTML = stats.roles
    .map(
      (r) => `
      <span class="role-pill has-tip" data-tip="${t('rolePillTip', {
        label: r.label,
        wl: wlTip(r.wins, r.losses),
        n: r.matches,
      })}">
        <span class="role-dot" style="background:${r.color};"></span>
        <span>${escapeHtml(r.label)}</span>
        <strong class="${r.netKp >= 0 ? 'text-green' : 'text-red'}">${fmtSigned(r.netKp)} KP</strong>
        <span class="text-muted">(%${r.winrate})</span>
      </span>
    `
    )
    .join('');

  if (!stats.agents.length) {
    agentEl.innerHTML = `<div class="empty-state"><p>${t('noAgentStats')}</p></div>`;
  } else {
    agentEl.innerHTML = `
      <div class="stat-table">
        ${stats.agents
          .map((a) => {
            const isUnknown = a.name === 'Bilinmiyor';
            return `
          <div class="stat-row">
            <div class="stat-name-col stat-visual-col">
              ${renderAgentAvatar(isUnknown ? '?' : a.name, a.roleColor || '#66788E', 32)}
              <div>
                <span class="stat-name ${isUnknown ? 'has-tip text-muted' : ''}" ${isUnknown ? `data-tip="${unknownReason}"` : ''}>${escapeHtml(isUnknown ? t('unknownWord') : a.name)}</span>
                <span class="stat-sub" style="color:${a.roleColor};">${escapeHtml(a.roleLabel)} • ${a.matches}</span>
              </div>
            </div>
            <div class="stat-wl"><span class="has-tip" data-tip="${wlTip(a.wins, a.losses)}">${wlShort(a.wins, a.losses)}</span></div>
            <div class="stat-wr-col">
              <div class="stat-wr-label"><span class="has-tip" data-tip="${t('winRateTip')}">${t('winRateLabel')}</span><strong>%${a.winrate}</strong></div>
              <div class="progress-track">
                <div class="progress-fill ${a.winrate >= 50 ? 'green' : 'red'}" style="width:${a.winrate}%;"></div>
              </div>
            </div>
            <div class="stat-kp-col ${a.netKp >= 0 ? 'text-green' : 'text-red'}"><span class="has-tip tip-right" data-tip="${t('netKpAgentTip')}">${fmtSigned(a.netKp)}</span></div>
          </div>
        `;
          })
          .join('')}
      </div>
    `;
  }

  renderInsightsSection(profile, scopedMatches);
}

function renderSessionFatigue(matches) {
  const el = document.getElementById('sessionFatiguePanel');
  if (!el) return;

  const stats = computeSessionFatigueStats(matches);
  const maxAbsAvg = Math.max(12, ...stats.buckets.map((b) => Math.abs(b.avgKp)));

  const cardsHtml =
    stats.totalMatches === 0
      ? `<p class="text-muted" style="font-size:13px;margin:0;">${t('fatigueNoData')}</p>`
      : `<div class="fatigue-grid">
          ${stats.buckets
            .map((b) => {
              const hasMatches = b.matches > 0;
              const avgTxt = hasMatches ? fmtSigned(b.avgKp) : '—';
              const avgCls = !hasMatches
                ? 'text-muted'
                : b.avgKp >= 5
                ? 'text-green'
                : b.avgKp < 0
                ? 'text-red'
                : 'text-amber';
              const barPct = hasMatches ? Math.max(8, Math.round((Math.abs(b.avgKp) / maxAbsAvg) * 100)) : 0;
              const barCls = b.avgKp >= 0 ? 'is-pos' : 'is-neg';
              const wrTxt = b.winrate === null ? '—' : `%${b.winrate}`;
              return `
                <article class="fatigue-card ${hasMatches ? '' : 'is-empty'}">
                  <div class="fatigue-card-top">
                    <span class="fatigue-slot">${escapeHtml(t(b.labelKey))}</span>
                    <span class="fatigue-count">${escapeHtml(t('matchesShort', { n: b.matches }))}</span>
                  </div>
                  <div class="fatigue-avg-row">
                    <strong class="fatigue-avg ${avgCls}">${avgTxt} KP</strong>
                    <span class="fatigue-avg-sub">${escapeHtml(t('fatigueAvgLabel'))}</span>
                  </div>
                  <div class="fatigue-bar-track">
                    <div class="fatigue-bar-fill ${barCls}" style="width:${barPct}%;"></div>
                  </div>
                  <div class="fatigue-meta">
                    <span>${escapeHtml(t('winRateLabel'))}: <strong>${wrTxt}</strong></span>
                    <span class="${b.netKp >= 0 ? 'text-green' : 'text-red'}">${hasMatches ? `${fmtSigned(b.netKp)} KP` : '—'}</span>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>`;

  const toneCls =
    stats.takeawayType === 'warn'
      ? 'is-warn'
      : stats.takeawayType === 'good'
      ? 'is-good'
      : 'is-neutral';

  el.innerHTML = `
    <div class="fatigue-head">
      <div>
        <h3 class="ws-title">${escapeHtml(t('fatigueTitle'))}</h3>
        <p class="panel-sub">${escapeHtml(t('fatigueSub'))}</p>
      </div>
      <span class="profile-count-pill">${escapeHtml(t('matchesShort', { n: stats.totalMatches }))}</span>
    </div>
    ${cardsHtml}
    ${stats.totalMatches > 0 ? `<div class="fatigue-takeaway ${toneCls}">${escapeHtml(stats.takeaway)}</div>` : ''}
  `;
}
