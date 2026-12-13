// Weekly summary panel: this week vs last week, daily KP bars, goal reminder and tilt/break insights.

import { t, getDaysShort } from './i18n.js';

function key(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function mondayOf(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

function weekStats(matches, monday, goal) {
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const k = key(d);
    const list = matches.filter((m) => m.date === k);
    const net = list.reduce((s, m) => s + (Number(m.kp) || 0), 0);
    days.push({ key: k, count: list.length, net, goal: list.length > 0 && net >= goal });
  }
  const all = days.flatMap((d) => matches.filter((m) => m.date === d.key));
  const wins = all.filter((m) => m.result === 'win').length;
  const losses = all.filter((m) => m.result === 'loss').length;
  return {
    days,
    net: days.reduce((s, d) => s + d.net, 0),
    goalDays: days.filter((d) => d.goal).length,
    count: all.length,
    wins,
    losses,
    winrate: wins + losses > 0 ? Math.round((wins / (wins + losses)) * 100) : null,
  };
}

export function computeWeeklySummary(matches, settings, today = new Date()) {
  const goal = Number(settings.dailyGoal) || 25;
  const monday = mondayOf(today);
  const lastMonday = new Date(monday);
  lastMonday.setDate(monday.getDate() - 7);
  const thisWeek = weekStats(matches, monday, goal);
  const lastWeek = weekStats(matches, lastMonday, goal);

  const todayKey = key(today);
  const todayList = matches.filter((m) => m.date === todayKey);
  const todayNet = todayList.reduce((s, m) => s + (Number(m.kp) || 0), 0);

  // Performance of the match that follows a Tilt-tagged match (same day)
  const sorted = [...matches].sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`));
  const after = [];
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const isTilt = (sorted[i].tags || []).some((tg) => String(tg).toLowerCase().includes('tilt'));
    if (isTilt && sorted[i + 1].date === sorted[i].date) after.push(Number(sorted[i + 1].kp) || 0);
  }
  const tiltAvg = after.length ? Math.round(after.reduce((s, v) => s + v, 0) / after.length) : null;

  return {
    goal,
    thisWeek,
    lastWeek,
    deltaKp: thisWeek.net - lastWeek.net,
    todayCount: todayList.length,
    todayRemaining: Math.max(0, goal - todayNet),
    todayGoalReached: todayList.length > 0 && todayNet >= goal,
    stopLoss: Math.abs(Number(settings.stopLossLimit) || 0),
    todayNet,
    tiltAvg,
    tiltSamples: after.length,
    todayKey,
  };
}

const sign = (n) => (n > 0 ? `+${n}` : `${n}`);

export function renderWeeklySummary(profile) {
  const el = document.getElementById('weeklySummary');
  if (!el) return;
  const s = computeWeeklySummary(profile.matches || [], profile.settings || {});
  const w = s.thisWeek;
  const names = getDaysShort();
  const maxAbs = Math.max(s.goal, ...w.days.map((d) => Math.abs(d.net)));

  const bars = w.days
    .map((d, i) => {
      const h = d.count === 0 ? 0 : Math.max(8, Math.round((Math.abs(d.net) / maxAbs) * 100));
      const isNeg = d.count > 0 && d.net < 0;
      const cls = d.goal ? 'ws-bar-goal' : isNeg ? 'ws-bar-neg' : 'ws-bar-pos';
      const label = names[i] || '';
      const valText = d.count === 0 ? '—' : sign(d.net);
      const valCls = d.count === 0 ? '' : d.net > 0 ? 'pos' : d.net < 0 ? 'neg' : '';
      const titleAttr = `title="${d.key}: ${sign(d.net)} KP"`;
      const posBar =
        d.count > 0 && !isNeg
          ? `<div class="ws-bar ${cls}" style="height:${h}%" ${titleAttr}></div>`
          : d.count === 0
          ? `<div class="ws-bar ws-bar-empty" style="height:3px"></div>`
          : '';
      const negBar = isNeg ? `<div class="ws-bar ${cls}" style="height:${h}%" ${titleAttr}></div>` : '';
      return `<div class="ws-col${d.key === s.todayKey ? ' ws-today' : ''}"><span class="ws-val ${valCls}">${valText}</span><div class="ws-bar-track"><div class="ws-half is-pos">${posBar}</div><div class="ws-half is-neg">${negBar}</div></div><span>${label}</span></div>`;
    })
    .join('');

  let reminder = '';
  if (s.todayGoalReached) reminder = t('wsGoalDone');
  else if (s.stopLoss && s.todayNet <= -(s.stopLoss * 0.7) && s.todayCount > 0 && s.todayNet > -s.stopLoss)
    reminder = t('wsStopLossNear', { kp: s.stopLoss + s.todayNet });
  else if (s.todayNet <= -s.stopLoss && s.stopLoss && s.todayCount > 0) reminder = t('wsStopLossHit');
  else reminder = t('wsRemaining', { kp: s.todayRemaining });

  const tilt =
    s.tiltAvg === null
      ? ''
      : `<li>${t('wsTiltAfter', { kp: sign(s.tiltAvg), n: s.tiltSamples })}</li>`;

  el.innerHTML = `
    <div class="ws-head">
      <h3 class="ws-title">${t('wsTitle')}</h3>
      <span class="ws-reminder">${reminder}</span>
    </div>
    <div class="ws-grid">
      <div class="ws-stat"><span class="ws-label">${t('wsWeekKp')}</span><strong class="${w.net >= 0 ? 'pos' : 'neg'}">${sign(w.net)} KP</strong></div>
      <div class="ws-stat"><span class="ws-label">${t('wsGoalDays')}</span><strong>${w.goalDays} / 7</strong></div>
      <div class="ws-stat"><span class="ws-label">${t('wsMatches')}</span><strong>${w.count}${w.winrate === null ? '' : ` • %${w.winrate}`}</strong></div>
      <div class="ws-stat"><span class="ws-label">${t('wsVsLast')}</span><strong class="${s.deltaKp >= 0 ? 'pos' : 'neg'}">${sign(s.deltaKp)} KP</strong></div>
    </div>
    <div class="ws-bars">${bars}</div>
    <ul class="ws-notes">
      <li>${t('wsTodayRun', { n: s.todayCount })}</li>
      ${tilt}
    </ul>`;
}
