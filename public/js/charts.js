// Custom zero-dependency interactive SVG charts (localized via i18n):
// 1) Cumulative KP Progression Area/Line Chart (with Rank Threshold Lines & optional dashed month projection)
// 2) Daily Net KP Bar Chart with +Goal, -StopLoss guides, and upcoming day slots
// Supports both desktop hover and mobile touch/tap tooltips with outside dismissal.

import { RANKS } from './constants.js';
import { getRankLabel, t } from './i18n.js';

export function renderKpChart(
  container,
  dailySeries,
  {
    mode = 'cumulative',
    dailyGoal = 25,
    stopLossLimit = 30,
    todayKey = null,
    allowFutureProjection = true,
    rankAnchor = null,
  }
) {
  if (!container) return;

  if (container._outsideDismiss) {
    document.removeEventListener('pointerdown', container._outsideDismiss);
    container._outsideDismiss = null;
  }

  if (!dailySeries || dailySeries.length === 0) {
    container.innerHTML = `<div class="chart-empty"><p>${t('chartEmpty')}</p></div>`;
    return;
  }

  const effectiveToday = todayKey || new Date().toISOString().slice(0, 10);
  const firstDate = dailySeries[0].date;
  const lastDate = dailySeries[dailySeries.length - 1].date;

  if (allowFutureProjection && firstDate > effectiveToday) {
    container.innerHTML = `
      <div class="chart-empty">
        <p>${t('chartNotStarted')}</p>
      </div>
    `;
    return;
  }

  let actualEndIdx = dailySeries.length - 1;
  if (allowFutureProjection && lastDate >= effectiveToday) {
    const idx = dailySeries.findIndex((d) => d.date === effectiveToday);
    if (idx !== -1) actualEndIdx = idx;
  }

  const hasData = dailySeries.slice(0, actualEndIdx + 1).some((d) => d.matches > 0);
  if (!hasData) {
    container.innerHTML = `
      <div class="chart-empty">
        <p>${t('chartEmpty')}</p>
      </div>
    `;
    return;
  }

  const hasFuture = allowFutureProjection && actualEndIdx >= 0 && actualEndIdx < dailySeries.length - 1;

  // Compute dashed projection values for future days (Cumulative mode)
  const projectedCum = new Array(dailySeries.length).fill(null);
  const todayCum = dailySeries[actualEndIdx].cumulativeKp;
  if (hasFuture) {
    projectedCum[actualEndIdx] = todayCum;
    const remainingDays = dailySeries.length - 1 - actualEndIdx;
    let projectedEnd = todayCum;
    if (todayCum > 0) {
      const pace = todayCum / (actualEndIdx + 1);
      const rawEnd = Math.round(todayCum + pace * remainingDays);
      const capEnd = Math.round(Math.max(todayCum * 1.85, todayCum + dailyGoal * 4));
      projectedEnd = Math.min(rawEnd, capEnd);
    }
    for (let i = actualEndIdx + 1; i < dailySeries.length; i++) {
      const ratio = (i - actualEndIdx) / remainingDays;
      projectedCum[i] = Math.round(todayCum + (projectedEnd - todayCum) * ratio);
    }
  }

  const width = 760;
  const height = 300;
  const pad = { top: 26, right: 26, bottom: 38, left: 52 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const scaleValues = [];
  for (let i = 0; i < dailySeries.length; i++) {
    if (i <= actualEndIdx) {
      scaleValues.push(mode === 'cumulative' ? dailySeries[i].cumulativeKp : dailySeries[i].dailyKp);
    } else if (mode === 'cumulative' && projectedCum[i] !== null) {
      scaleValues.push(projectedCum[i]);
    }
  }

  let rawMin = Math.min(0, ...scaleValues);
  let rawMax = Math.max(0, ...scaleValues);

  if (mode === 'daily') {
    rawMax = Math.max(rawMax, dailyGoal + 10);
    rawMin = Math.min(rawMin, -Math.abs(stopLossLimit) - 10);
  } else {
    const span = Math.max(30, rawMax - rawMin);
    rawMax += Math.ceil(span * 0.14);
    rawMin -= Math.ceil(span * 0.12);
  }

  const candidateSteps = [5, 10, 15, 20, 25, 40, 50, 75, 100, 150, 200, 250, 500];
  const niceStep =
    candidateSteps.find((s) => Math.ceil((rawMax - rawMin) / s) <= 5) ||
    Math.max(100, Math.ceil((rawMax - rawMin) / 4 / 100) * 100);
  const minVal = Math.floor(rawMin / niceStep) * niceStep;
  let maxVal = Math.ceil(rawMax / niceStep) * niceStep;
  if (maxVal === minVal) maxVal = minVal + niceStep;

  const range = Math.max(1, maxVal - minVal);
  const xFor = (idx) =>
    dailySeries.length <= 1
      ? pad.left + plotW / 2
      : pad.left + (idx / (dailySeries.length - 1)) * plotW;
  const yFor = (val) => pad.top + ((maxVal - val) / range) * plotH;
  const zeroY = yFor(0);

  const tickValues = [];
  for (let v = minVal, iter = 0; v <= maxVal + 0.001 && iter <= 8; v += niceStep, iter++) {
    tickValues.push(Math.round(v));
  }
  let gridSvg = '';
  for (const val of tickValues) {
    const y = yFor(val);
    gridSvg += `
      <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>
      <text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#8B9BB4" font-size="11.5" font-family="Inter, sans-serif">${val > 0 ? `+${val}` : val}</text>
    `;
  }

  const zeroLine = `<line x1="${pad.left}" y1="${zeroY.toFixed(1)}" x2="${width - pad.right}" y2="${zeroY.toFixed(1)}" stroke="rgba(236,232,225,0.22)" stroke-width="1.2"/>`;

  let xLabelsSvg = '';
  const maxXTicks = String(dailySeries[0]?.day ?? '').includes('.') ? 6 : 8;
  const step = Math.max(1, Math.ceil(dailySeries.length / maxXTicks));
  dailySeries.forEach((d, idx) => {
    if (idx % step === 0 || idx === dailySeries.length - 1 || (hasFuture && idx === actualEndIdx)) {
      const x = xFor(idx);
      const isTodayTick = hasFuture && idx === actualEndIdx;
      xLabelsSvg += `<text x="${x.toFixed(1)}" y="${height - 10}" text-anchor="middle" fill="${isTodayTick ? '#38BDF8' : '#8B9BB4'}" font-weight="${isTodayTick ? '700' : '400'}" font-size="11.5" font-family="Inter, sans-serif">${d.day}</text>`;
    }
  });

  let futureBackdropSvg = '';
  if (hasFuture) {
    const todayX = xFor(actualEndIdx);
    const futureW = Math.max(0, width - pad.right - todayX);
    futureBackdropSvg = `
      <rect x="${todayX.toFixed(1)}" y="${pad.top}" width="${futureW.toFixed(1)}" height="${plotH}" fill="url(#futureHatch)"/>
      <line x1="${todayX.toFixed(1)}" y1="${pad.top}" x2="${todayX.toFixed(1)}" y2="${pad.top + plotH}" stroke="#38BDF8" stroke-opacity="0.5" stroke-dasharray="4 4" stroke-width="1.2"/>
      <text x="${todayX.toFixed(1)}" y="${pad.top - 7}" text-anchor="middle" fill="#38BDF8" font-size="11" font-weight="700" font-family="Inter, sans-serif">${t('chartToday')}</text>
    `;
  }

  // Horizontal Rank Threshold Estimator (Cumulative Mode)
  const hasRankAnchor = Boolean(
    mode === 'cumulative' && rankAnchor && typeof rankAnchor.seriesEndAbsKp === 'number'
  );
  const baseAbsKp = hasRankAnchor ? rankAnchor.seriesEndAbsKp - todayCum : 0;

  const estimateRankAtCum = (cumVal) => {
    if (!hasRankAnchor) return null;
    const abs = Math.max(0, Math.round(baseAbsKp + cumVal));
    let rank = null;
    let kp = 0;
    if (abs >= 2100) {
      rank = RANKS.find((r) => r.id === 24);
      kp = abs - 2100;
    } else {
      const rankId = Math.max(3, Math.min(23, Math.floor(abs / 100) + 3));
      rank = RANKS.find((r) => r.id === rankId);
      kp = abs % 100;
    }
    return rank ? { rank, label: getRankLabel(rank), kp } : null;
  };

  let seriesSvg = '';
  let refLinesSvg = '';
  let hasRankThresholds = false;
  const strokeColor = todayCum >= 0 ? '#00E5A0' : '#FF4655';

  if (mode === 'cumulative') {
    if (hasRankAnchor) {
      const candidates = [];
      for (const r of RANKS) {
        if (r.id < 3 || r.id > 24) continue;
        const threshCum = (r.id - 3) * 100 - baseAbsKp;
        if (threshCum >= minVal + range * 0.06 && threshCum <= maxVal - range * 0.06) {
          candidates.push({ rank: r, threshCum, y: yFor(threshCum) });
        }
      }

      let pool = candidates;
      if (pool.length > 4) {
        const major = pool.filter((c) => c.rank.id % 3 === 0);
        if (major.length > 0) pool = major;
      }
      // Enforce >= 24px vertical gap between rendered rank labels
      const chosen = [];
      for (const c of pool) {
        if (chosen.every((prev) => Math.abs(prev.y - c.y) >= 24)) {
          chosen.push(c);
        }
      }

      if (chosen.length > 0) {
        hasRankThresholds = true;
        refLinesSvg = chosen
          .map(
            (c) => `
              <line x1="${pad.left}" y1="${c.y.toFixed(1)}" x2="${width - pad.right}" y2="${c.y.toFixed(1)}" stroke="${c.rank.color}" stroke-opacity="0.34" stroke-dasharray="3 4" stroke-width="1.1"/>
              <text x="${(pad.left + 6).toFixed(1)}" y="${Math.max(pad.top + 11, c.y - 4).toFixed(1)}" text-anchor="start" fill="${c.rank.color}" fill-opacity="0.95" font-size="10.5" font-weight="700" font-family="Inter, sans-serif" style="paint-order:stroke;stroke:#0F1923;stroke-width:3px;stroke-linejoin:round;">${getRankLabel(c.rank)}</text>
            `
          )
          .join('');
      }
    }

    const actualSlice = dailySeries.slice(0, actualEndIdx + 1);
    const actualPoints = actualSlice.map(
      (d, i) => `${xFor(i).toFixed(1)},${yFor(d.cumulativeKp).toFixed(1)}`
    );
    const actualLinePath = `M ${actualPoints.join(' L ')}`;
    const actualAreaPath =
      actualSlice.length > 1
        ? `${actualLinePath} L ${xFor(actualEndIdx).toFixed(1)},${zeroY.toFixed(1)} L ${xFor(0).toFixed(1)},${zeroY.toFixed(1)} Z`
        : '';

    const dots = actualSlice
      .map((d, i) => {
        const cx = xFor(i).toFixed(1);
        const cy = yFor(d.cumulativeKp).toFixed(1);
        if (i === actualEndIdx && hasFuture) {
          return `
            <circle cx="${cx}" cy="${cy}" r="8" fill="${strokeColor}" fill-opacity="0.18"/>
            <circle class="chart-dot" data-idx="${i}" cx="${cx}" cy="${cy}" r="4.8" fill="${strokeColor}" stroke="#0F1923" stroke-width="2"/>
          `;
        }
        if (d.matches === 0) return '';
        const dotColor =
          d.dailyKp >= dailyGoal ? '#00E5A0' : d.dailyKp < 0 ? '#FF4655' : '#FFB800';
        return `<circle class="chart-dot" data-idx="${i}" cx="${cx}" cy="${cy}" r="4.2" fill="${dotColor}" stroke="#0F1923" stroke-width="2"/>`;
      })
      .join('');

    let futureLineSvg = '';
    if (hasFuture) {
      const futurePoints = [];
      for (let i = actualEndIdx; i < dailySeries.length; i++) {
        futurePoints.push(`${xFor(i).toFixed(1)},${yFor(projectedCum[i]).toFixed(1)}`);
      }
      const futurePath = `M ${futurePoints.join(' L ')}`;
      const lastProj = projectedCum[dailySeries.length - 1];
      const endX = xFor(dailySeries.length - 1);
      const endY = yFor(lastProj);
      const endLabel = t('chartEst', { val: lastProj > 0 ? `+${lastProj}` : lastProj });

      futureLineSvg = `
        <path d="${futurePath}" fill="none" stroke="${strokeColor}" stroke-opacity="0.72" stroke-width="2.2" stroke-dasharray="6 5" stroke-linecap="round"/>
        <circle cx="${endX.toFixed(1)}" cy="${endY.toFixed(1)}" r="3.5" fill="#0F1923" stroke="${strokeColor}" stroke-opacity="0.75" stroke-width="2"/>
        <text x="${(endX - 4).toFixed(1)}" y="${Math.max(pad.top + 12, endY - 8).toFixed(1)}" text-anchor="end" fill="#B6C4D6" font-size="11" font-weight="600" font-family="Inter, sans-serif" style="paint-order:stroke;stroke:#0F1923;stroke-width:3px;stroke-linejoin:round;">${endLabel}</text>
      `;
    }

    seriesSvg = `
      ${actualAreaPath ? `<path d="${actualAreaPath}" fill="url(#kpAreaGrad)"/>` : ''}
      ${actualSlice.length > 1 ? `<path d="${actualLinePath}" fill="none" stroke="${strokeColor}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/>` : ''}
      ${futureLineSvg}
      ${dots}
    `;
  } else {
    const goalY = yFor(dailyGoal);
    const stopY = yFor(-Math.abs(stopLossLimit));
    refLinesSvg = `
      <line x1="${pad.left}" y1="${goalY.toFixed(1)}" x2="${width - pad.right}" y2="${goalY.toFixed(1)}" stroke="#00E5A0" stroke-opacity="0.55" stroke-dasharray="5 4" stroke-width="1.2"/>
      <text x="${width - pad.right}" y="${Math.max(pad.top + 11, goalY - 5).toFixed(1)}" text-anchor="end" fill="#00E5A0" font-size="10.5" font-weight="600">${t('chartGoal', { goal: dailyGoal })}</text>
      <line x1="${pad.left}" y1="${stopY.toFixed(1)}" x2="${width - pad.right}" y2="${stopY.toFixed(1)}" stroke="#FF4655" stroke-opacity="0.5" stroke-dasharray="5 4" stroke-width="1.2"/>
      <text x="${width - pad.right}" y="${Math.min(pad.top + plotH - 4, stopY + 13).toFixed(1)}" text-anchor="end" fill="#FF4655" font-size="10.5" font-weight="600">${t('chartStopLoss', { limit: Math.abs(stopLossLimit) })}</text>
    `;

    const barW = Math.max(5, Math.min(18, plotW / Math.max(1, dailySeries.length) - 4));
    seriesSvg = dailySeries
      .map((d, i) => {
        if (i > actualEndIdx) {
          const x = xFor(i) - barW / 2;
          return `<rect x="${x.toFixed(1)}" y="${(zeroY - 3).toFixed(1)}" width="${barW.toFixed(1)}" height="6" rx="1.5" fill="rgba(152,168,189,0.08)" stroke="rgba(152,168,189,0.28)" stroke-dasharray="2 2" stroke-width="1"/>`;
        }
        if (d.matches === 0) return '';
        const x = xFor(i) - barW / 2;
        const yVal = yFor(d.dailyKp);
        const y = d.dailyKp >= 0 ? yVal : zeroY;
        const h = Math.max(3, Math.abs(yVal - zeroY));
        const fill =
          d.dailyKp >= dailyGoal
            ? '#00E5A0'
            : d.dailyKp <= -Math.abs(stopLossLimit)
            ? '#FF2E4C'
            : d.dailyKp < 0
            ? '#FF4655'
            : '#FFB800';
        return `<rect class="chart-bar" data-idx="${i}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${fill}" fill-opacity="0.88"/>`;
      })
      .join('');
  }

  const colW = Math.max(16, plotW / Math.max(1, dailySeries.length));
  const hitAreas = dailySeries
    .map((_, i) => {
      const x = xFor(i) - colW / 2;
      return `<rect class="chart-hit" data-idx="${i}" x="${x.toFixed(1)}" y="${pad.top}" width="${colW.toFixed(1)}" height="${plotH}" fill="transparent"/>`;
    })
    .join('');

  const legendHtml = `
    <div class="chart-legend">
      <span class="chart-legend-item">
        <span class="chart-swatch-solid" style="background:${mode === 'cumulative' ? strokeColor : '#00E5A0'};"></span>
        <span>${t('chartLegendActual')}</span>
      </span>
      ${
        hasFuture
          ? `<span class="chart-legend-item">
               <span class="chart-swatch-dashed" style="border-color:${mode === 'cumulative' ? strokeColor : '#98A8BD'};"></span>
               <span>${mode === 'cumulative' ? t('chartLegendProj') : t('chartLegendUpcoming')}</span>
             </span>`
          : ''
      }
      ${
        hasRankThresholds
          ? `<span class="chart-legend-item">
               <span class="chart-swatch-dashed" style="border-color:#FFB800;"></span>
               <span>${t('chartLegendRankLines')}</span>
             </span>`
          : ''
      }
    </div>
  `;

  container.innerHTML = `
    <div class="chart-wrap">
      <svg class="kp-chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="kpAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${strokeColor}" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="${strokeColor}" stop-opacity="0.01"/>
          </linearGradient>
          <pattern id="futureHatch" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
            <rect width="8" height="8" fill="rgba(152, 168, 189, 0.025)"/>
            <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(152, 168, 189, 0.08)" stroke-width="1.5"/>
          </pattern>
        </defs>
        ${gridSvg}
        ${futureBackdropSvg}
        ${zeroLine}
        ${refLinesSvg}
        <line id="chartCrosshair" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}" stroke="rgba(236, 232, 225, 0.25)" stroke-dasharray="3 3" stroke-width="1" hidden/>
        ${seriesSvg}
        ${xLabelsSvg}
        ${hitAreas}
      </svg>
      <div class="chart-tooltip" id="chartTooltip" hidden></div>
    </div>
    ${legendHtml}
  `;

  const tooltip = container.querySelector('#chartTooltip');
  const crosshair = container.querySelector('#chartCrosshair');
  const wrap = container.querySelector('.chart-wrap');
  const hits = container.querySelectorAll('.chart-hit');

  let lockedIdx = null;
  let lastTouchTs = 0;

  const setActiveShape = (idx) => {
    container.querySelectorAll('.chart-dot.is-active, .chart-bar.is-active').forEach((n) => {
      n.classList.remove('is-active');
    });
    if (idx !== null && idx !== undefined) {
      container
        .querySelectorAll(`.chart-dot[data-idx="${idx}"], .chart-bar[data-idx="${idx}"]`)
        .forEach((n) => n.classList.add('is-active'));
    }
  };

  const hideTooltip = () => {
    lockedIdx = null;
    if (tooltip) tooltip.hidden = true;
    if (crosshair) crosshair.setAttribute('hidden', '');
    setActiveShape(null);
  };

  const showTooltipFor = (idx, { clientX = null, clientY = null } = {}) => {
    const d = dailySeries[idx];
    if (!d || !tooltip || !wrap) return;

    const cx = xFor(idx).toFixed(1);
    if (crosshair) {
      crosshair.setAttribute('x1', cx);
      crosshair.setAttribute('x2', cx);
      crosshair.removeAttribute('hidden');
    }
    setActiveShape(idx);

    if (idx > actualEndIdx) {
      const proj = projectedCum[idx];
      const projSign = proj > 0 ? `+${proj}` : `${proj}`;
      tooltip.innerHTML = `
        <div class="tt-date">${d.date} <span class="text-muted">${t('ttUpcoming')}</span></div>
        ${
          mode === 'cumulative' && proj !== null
            ? `<div class="tt-row"><span>${t('ttEstCum')}</span><strong>${projSign} KP</strong></div>`
            : `<div class="tt-row"><span>${t('ttStatus')}</span><span class="text-muted">${t('ttNotPlayed')}</span></div>`
        }
      `;
    } else {
      const dailySign = d.dailyKp > 0 ? `+${d.dailyKp}` : `${d.dailyKp}`;
      const cumSign = d.cumulativeKp > 0 ? `+${d.cumulativeKp}` : `${d.cumulativeKp}`;
      const estRank = estimateRankAtCum(d.cumulativeKp);
      tooltip.innerHTML = `
        <div class="tt-date">${d.date}</div>
        <div class="tt-row"><span>${t('ttDailyNet')}</span><strong class="${d.dailyKp >= 0 ? 'text-green' : 'text-red'}">${dailySign} KP</strong></div>
        <div class="tt-row"><span>${t('ttCumulative')}</span><strong>${cumSign} KP</strong></div>
        ${
          estRank
            ? `<div class="tt-row"><span>${t('ttEstRank')}</span><strong style="color:${estRank.rank.color};">${estRank.label} (${estRank.kp})</strong></div>`
            : ''
        }
        <div class="tt-row"><span>${t('ttMatches')}</span><span>${t('ttMatchWl', { total: d.matches, w: d.wins, l: d.losses })}</span></div>
      `;
    }

    tooltip.hidden = false;
    const rect = wrap.getBoundingClientRect();
    const ttW = tooltip.offsetWidth || 175;
    const ttH = tooltip.offsetHeight || 92;

    if (clientX !== null && clientY !== null) {
      let left = clientX - rect.left + 14;
      if (left + ttW > rect.width - 6) left = clientX - rect.left - ttW - 14;
      left = Math.max(6, Math.min(left, Math.max(6, rect.width - ttW - 6)));
      let top = clientY - rect.top - 12;
      top = Math.max(6, Math.min(top, Math.max(6, rect.height - ttH - 6)));
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
    } else {
      const pxX = (xFor(idx) / width) * rect.width;
      const left = Math.max(6, Math.min(pxX - ttW / 2, Math.max(6, rect.width - ttW - 6)));
      tooltip.style.left = `${left}px`;
      tooltip.style.top = '8px';
    }
  };

  hits.forEach((el) => {
    const idx = Number(el.dataset.idx);

    el.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'touch' || ev.pointerType === 'pen') {
        lastTouchTs = Date.now();
        ev.stopPropagation();
        if (lockedIdx === idx) {
          hideTooltip();
        } else {
          lockedIdx = idx;
          showTooltipFor(idx);
        }
      }
    });

    el.addEventListener('click', (ev) => {
      if (Date.now() - lastTouchTs < 450) return;
      ev.stopPropagation();
      if (lockedIdx === idx) {
        hideTooltip();
      } else {
        lockedIdx = idx;
        showTooltipFor(idx, { clientX: ev.clientX, clientY: ev.clientY });
      }
    });

    el.addEventListener('mouseenter', () => {
      if (Date.now() - lastTouchTs < 600) return;
      if (lockedIdx === null) showTooltipFor(idx);
    });

    el.addEventListener('mousemove', (ev) => {
      if (Date.now() - lastTouchTs < 600) return;
      if (lockedIdx === null) showTooltipFor(idx, { clientX: ev.clientX, clientY: ev.clientY });
    });

    el.addEventListener('mouseleave', () => {
      if (lockedIdx === null) hideTooltip();
    });
  });

  const outsideDismiss = (ev) => {
    if (!container.isConnected) {
      document.removeEventListener('pointerdown', outsideDismiss);
      return;
    }
    if (!wrap.contains(ev.target)) {
      hideTooltip();
    }
  };
  document.addEventListener('pointerdown', outsideDismiss);
  container._outsideDismiss = outsideDismiss;
}
