// Custom zero-dependency interactive SVG charts (localized via i18n):
// 1) Cumulative Monthly KP Progression Area/Line Chart (solid to today + dashed projection for rest of month)
// 2) Daily Net KP Bar Chart with +Goal, -StopLoss guides, and upcoming day slots

import { t } from './i18n.js';

export function renderKpChart(
  container,
  dailySeries,
  { mode = 'cumulative', dailyGoal = 25, stopLossLimit = 30, todayKey = null }
) {
  if (!container) return;

  if (!dailySeries || dailySeries.length === 0) {
    container.innerHTML = `<div class="chart-empty"><p>${t('chartEmpty')}</p></div>`;
    return;
  }

  const effectiveToday = todayKey || new Date().toISOString().slice(0, 10);
  const firstDate = dailySeries[0].date;
  const lastDate = dailySeries[dailySeries.length - 1].date;

  if (firstDate > effectiveToday) {
    container.innerHTML = `
      <div class="chart-empty">
        <p>${t('chartNotStarted')}</p>
      </div>
    `;
    return;
  }

  let actualEndIdx = dailySeries.length - 1;
  if (lastDate >= effectiveToday) {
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

  const hasFuture = actualEndIdx >= 0 && actualEndIdx < dailySeries.length - 1;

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
  const height = 278;
  const pad = { top: 24, right: 26, bottom: 34, left: 48 };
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

  let minVal = Math.min(0, ...scaleValues);
  let maxVal = Math.max(0, ...scaleValues);

  if (mode === 'daily') {
    maxVal = Math.max(maxVal, dailyGoal + 8);
    minVal = Math.min(minVal, -Math.abs(stopLossLimit) - 8);
  } else {
    const span = Math.max(30, maxVal - minVal);
    maxVal += Math.ceil(span * 0.14);
    minVal -= Math.ceil(span * 0.12);
  }

  const range = Math.max(1, maxVal - minVal);
  const xFor = (idx) =>
    dailySeries.length <= 1
      ? pad.left + plotW / 2
      : pad.left + (idx / (dailySeries.length - 1)) * plotW;
  const yFor = (val) => pad.top + ((maxVal - val) / range) * plotH;
  const zeroY = yFor(0);

  const ticks = 4;
  let gridSvg = '';
  for (let i = 0; i <= ticks; i++) {
    const val = Math.round(minVal + (range * i) / ticks);
    const y = yFor(val);
    gridSvg += `
      <line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>
      <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" fill="#8B9BB4" font-size="11" font-family="Inter, sans-serif">${val > 0 ? `+${val}` : val}</text>
    `;
  }

  const zeroLine = `<line x1="${pad.left}" y1="${zeroY}" x2="${width - pad.right}" y2="${zeroY}" stroke="rgba(236,232,225,0.22)" stroke-width="1.2"/>`;

  let xLabelsSvg = '';
  const step = Math.max(1, Math.ceil(dailySeries.length / 8));
  dailySeries.forEach((d, idx) => {
    if (idx % step === 0 || idx === dailySeries.length - 1 || idx === actualEndIdx) {
      const x = xFor(idx);
      const isTodayTick = hasFuture && idx === actualEndIdx;
      xLabelsSvg += `<text x="${x}" y="${height - 10}" text-anchor="middle" fill="${isTodayTick ? '#38BDF8' : '#8B9BB4'}" font-weight="${isTodayTick ? '700' : '400'}" font-size="11" font-family="Inter, sans-serif">${d.day}</text>`;
    }
  });

  let futureBackdropSvg = '';
  if (hasFuture) {
    const todayX = xFor(actualEndIdx);
    const futureW = Math.max(0, width - pad.right - todayX);
    futureBackdropSvg = `
      <rect x="${todayX.toFixed(1)}" y="${pad.top}" width="${futureW.toFixed(1)}" height="${plotH}" fill="url(#futureHatch)"/>
      <line x1="${todayX.toFixed(1)}" y1="${pad.top}" x2="${todayX.toFixed(1)}" y2="${pad.top + plotH}" stroke="#38BDF8" stroke-opacity="0.5" stroke-dasharray="4 4" stroke-width="1.2"/>
      <text x="${todayX.toFixed(1)}" y="${pad.top - 7}" text-anchor="middle" fill="#38BDF8" font-size="10.5" font-weight="700" font-family="Inter, sans-serif">${t('chartToday')}</text>
    `;
  }

  let seriesSvg = '';
  let refLinesSvg = '';
  const strokeColor = todayCum >= 0 ? '#00E5A0' : '#FF4655';

  if (mode === 'cumulative') {
    const actualSlice = dailySeries.slice(0, actualEndIdx + 1);
    const actualPoints = actualSlice.map(
      (d, i) => `${xFor(i).toFixed(1)},${yFor(d.cumulativeKp).toFixed(1)}`
    );
    const actualLinePath = `M ${actualPoints.join(' L ')}`;
    const actualAreaPath = `${actualLinePath} L ${xFor(actualEndIdx).toFixed(1)},${zeroY.toFixed(1)} L ${xFor(0).toFixed(1)},${zeroY.toFixed(1)} Z`;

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
        <text x="${(endX - 4).toFixed(1)}" y="${Math.max(pad.top + 12, endY - 8).toFixed(1)}" text-anchor="end" fill="#98A8BD" font-size="10.5" font-weight="600" font-family="Inter, sans-serif">${endLabel}</text>
      `;
    }

    seriesSvg = `
      <path d="${actualAreaPath}" fill="url(#kpAreaGrad)"/>
      <path d="${actualLinePath}" fill="none" stroke="${strokeColor}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/>
      ${futureLineSvg}
      ${dots}
    `;
  } else {
    const goalY = yFor(dailyGoal);
    const stopY = yFor(-Math.abs(stopLossLimit));
    refLinesSvg = `
      <line x1="${pad.left}" y1="${goalY}" x2="${width - pad.right}" y2="${goalY}" stroke="#00E5A0" stroke-opacity="0.55" stroke-dasharray="5 4" stroke-width="1.2"/>
      <text x="${width - pad.right}" y="${goalY - 5}" text-anchor="end" fill="#00E5A0" font-size="10" font-weight="600">${t('chartGoal', { goal: dailyGoal })}</text>
      <line x1="${pad.left}" y1="${stopY}" x2="${width - pad.right}" y2="${stopY}" stroke="#FF4655" stroke-opacity="0.5" stroke-dasharray="5 4" stroke-width="1.2"/>
      <text x="${width - pad.right}" y="${stopY + 12}" text-anchor="end" fill="#FF4655" font-size="10" font-weight="600">${t('chartStopLoss', { limit: Math.abs(stopLossLimit) })}</text>
    `;

    const barW = Math.max(6, Math.min(18, plotW / dailySeries.length - 4));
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

  const colW = plotW / Math.max(1, dailySeries.length);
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

  hits.forEach((el) => {
    el.addEventListener('mouseenter', () => {
      const idx = Number(el.dataset.idx);
      const d = dailySeries[idx];
      if (!d) return;

      const cx = xFor(idx).toFixed(1);
      if (crosshair) {
        crosshair.setAttribute('x1', cx);
        crosshair.setAttribute('x2', cx);
        crosshair.removeAttribute('hidden');
      }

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
        tooltip.innerHTML = `
          <div class="tt-date">${d.date}</div>
          <div class="tt-row"><span>${t('ttDailyNet')}</span><strong class="${d.dailyKp >= 0 ? 'text-green' : 'text-red'}">${dailySign} KP</strong></div>
          <div class="tt-row"><span>${t('ttCumulative')}</span><strong>${cumSign} KP</strong></div>
          <div class="tt-row"><span>${t('ttMatches')}</span><span>${t('ttMatchWl', { total: d.matches, w: d.wins, l: d.losses })}</span></div>
        `;
      }
      tooltip.hidden = false;
    });

    el.addEventListener('mousemove', (ev) => {
      const rect = wrap.getBoundingClientRect();
      let left = ev.clientX - rect.left + 14;
      let top = ev.clientY - rect.top - 12;
      if (left + 195 > rect.width) left = ev.clientX - rect.left - 205;
      if (top < 6) top = 6;
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
    });

    el.addEventListener('mouseleave', () => {
      tooltip.hidden = true;
      if (crosshair) crosshair.setAttribute('hidden', '');
    });
  });
}
