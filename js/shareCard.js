// Generates a sharp 1200x675 Valorant-style PNG summary card on an offscreen HTML5 Canvas
// and returns it as a Blob so the UI can preview, download or send it to Discord.

import { getRankById } from './constants.js';
import { getLang, getMonthName, getRankLabel, t } from './i18n.js';
import {
  computeMapAndAgentStats,
  computeMonthSummary,
  computeStreaks,
  getMatchSeason,
  getMonthMatches,
} from './store.js';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export async function buildShareCard({
  profile,
  viewYear,
  viewMonth,
  scope = 'month',
  selectedSeason = 'all',
}) {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const width = 1200;
  const height = 675;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const { settings, matches } = profile;
  const monthSum = computeMonthSummary(matches, viewYear, viewMonth, settings);
  const streaks = computeStreaks(matches, settings.dailyGoal, settings.stopLossLimit, settings.ruleHistory);
  const scopedMatches =
    selectedSeason && selectedSeason !== 'all'
      ? matches.filter((m) => getMatchSeason(m) === selectedSeason)
      : scope === 'month'
      ? getMonthMatches(matches, viewYear, viewMonth)
      : matches;
  const stats = computeMapAndAgentStats(scopedMatches);
  const rank = getRankById(settings.currentRankId);

  const periodLabel =
    selectedSeason && selectedSeason !== 'all'
      ? `${t('seasonLabel').toUpperCase()} ${selectedSeason}`
      : scope === 'month'
      ? `${getMonthName(viewMonth).toUpperCase()} ${viewYear}`
      : t('scopeAll').toUpperCase();

  // 1. Background & tactical grid
  ctx.fillStyle = '#0B1219';
  ctx.fillRect(0, 0, width, height);

  const glowRed = ctx.createRadialGradient(140, 40, 10, 140, 40, 480);
  glowRed.addColorStop(0, 'rgba(255, 70, 85, 0.20)');
  glowRed.addColorStop(1, 'rgba(255, 70, 85, 0)');
  ctx.fillStyle = glowRed;
  ctx.fillRect(0, 0, width, height);

  const glowEm = ctx.createRadialGradient(1060, 620, 10, 1060, 620, 520);
  glowEm.addColorStop(0, 'rgba(0, 229, 160, 0.16)');
  glowEm.addColorStop(1, 'rgba(0, 229, 160, 0)');
  ctx.fillStyle = glowEm;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = 'rgba(236, 232, 225, 0.035)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= width; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Outer card frame
  ctx.strokeStyle = 'rgba(236, 232, 225, 0.12)';
  ctx.lineWidth = 2;
  roundRect(ctx, 28, 28, width - 56, height - 56, 18);
  ctx.stroke();

  // 2. Header: KP Mark + Brand + Period + Profile/Riot ID
  ctx.fillStyle = '#FF4655';
  ctx.beginPath();
  ctx.moveTo(64, 62);
  ctx.lineTo(108, 62);
  ctx.lineTo(120, 74);
  ctx.lineTo(120, 118);
  ctx.lineTo(76, 118);
  ctx.lineTo(64, 106);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 26px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('KP', 92, 99);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ECE8E1';
  ctx.font = '800 34px "Barlow Condensed", sans-serif';
  ctx.fillText('KP // PROTOCOL', 138, 88);

  ctx.fillStyle = '#98A8BD';
  ctx.font = '600 16px Inter, sans-serif';
  ctx.fillText(t('shareReportTitle', { period: periodLabel }), 138, 113);

  const playerBadge =
    settings.riotName && settings.riotTag
      ? `${settings.riotName}#${settings.riotTag}`
      : profile.label || 'KP Player';

  ctx.font = '700 18px Inter, sans-serif';
  const badgeW = Math.max(180, ctx.measureText(playerBadge).width + 44);
  ctx.fillStyle = 'rgba(26, 41, 56, 0.9)';
  roundRect(ctx, width - 64 - badgeW, 66, badgeW, 44, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(236, 232, 225, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#ECE8E1';
  ctx.textAlign = 'center';
  ctx.fillText(playerBadge, width - 64 - badgeW / 2, 94);

  // 3. Top KPI Cards
  const scopeTotalNet = scopedMatches.reduce((s, m) => s + (Number(m.kp) || 0), 0);
  const scopeWins = scopedMatches.filter((m) => m.result === 'win').length;
  const scopeLosses = scopedMatches.filter((m) => m.result === 'loss').length;
  const scopeWr =
    scopeWins + scopeLosses > 0
      ? Math.round((scopeWins / (scopeWins + scopeLosses)) * 100)
      : 0;

  const useMonthSum = scope === 'month' && (!selectedSeason || selectedSeason === 'all');
  const netVal = useMonthSum ? monthSum.netKp : scopeTotalNet;
  const wrVal = useMonthSum ? monthSum.winrate : scopeWr;
  const kpiCards = [
    {
      label: t('shareNetKp'),
      value: `${netVal > 0 ? `+${netVal}` : netVal} KP`,
      sub: t('shareMatches', {
        n: useMonthSum ? monthSum.totalMatches : scopedMatches.length,
        w: useMonthSum ? monthSum.wins : scopeWins,
        l: useMonthSum ? monthSum.losses : scopeLosses,
      }),
      color: netVal >= 0 ? '#00E5A0' : '#FF4655',
    },
    {
      label: t('shareWinrate'),
      value: `%${wrVal}`,
      sub: t('shareDailyGoalSub', { goal: settings.dailyGoal }),
      color: wrVal >= 50 ? '#00E5A0' : '#FFB800',
    },
    {
      label: t('shareBestStreak'),
      value: t('shareDaysShort', { n: streaks.bestStreak }),
      sub: t('shareCurrentStreakSub', { n: streaks.currentStreak }),
      color: '#FFB800',
    },
  ];

  const cardW = 320;
  const cardH = 148;
  const gap = 24;
  const startX = 96;
  const rowY = 152;

  kpiCards.forEach((c, idx) => {
    const x = startX + idx * (cardW + gap);
    ctx.fillStyle = '#14202C';
    roundRect(ctx, x, rowY, cardW, cardH, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(236, 232, 225, 0.1)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Top accent bar
    ctx.fillStyle = c.color;
    roundRect(ctx, x + 1, rowY + 1, cardW - 2, 4, 2);
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#98A8BD';
    ctx.font = '700 13px Inter, sans-serif';
    ctx.fillText(c.label, x + 20, rowY + 34);

    ctx.fillStyle = c.color;
    ctx.font = '800 44px "Barlow Condensed", sans-serif';
    ctx.fillText(c.value, x + 20, rowY + 92);

    ctx.fillStyle = '#98A8BD';
    ctx.font = '500 14px Inter, sans-serif';
    ctx.fillText(c.sub, x + 20, rowY + 125);
  });

  // 4. Bottom Left: Daily Net KP Mini Bar Chart for the month
  const chartX = 64;
  const chartY = 326;
  const chartW = 680;
  const chartH = 266;

  ctx.fillStyle = '#14202C';
  roundRect(ctx, chartX, chartY, chartW, chartH, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(236, 232, 225, 0.1)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ECE8E1';
  ctx.font = '700 20px "Barlow Condensed", sans-serif';
  ctx.fillText(
    `${getMonthName(viewMonth).toUpperCase()} ${viewYear} — DAILY KP`,
    chartX + 22,
    chartY + 34
  );

  const series = monthSum.dailySeries;
  const maxAbs = Math.max(
    settings.dailyGoal + 5,
    ...series.map((d) => Math.abs(d.dailyKp))
  );
  const plotX = chartX + 26;
  const plotW = chartW - 52;
  const midY = chartY + 158;
  const halfH = 82;

  ctx.strokeStyle = 'rgba(236, 232, 225, 0.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(plotX, midY);
  ctx.lineTo(plotX + plotW, midY);
  ctx.stroke();

  const barStep = plotW / Math.max(1, series.length);
  const bw = Math.max(6, Math.min(14, barStep - 4));
  series.forEach((d, idx) => {
    if (d.matches === 0) return;
    const bx = plotX + idx * barStep + (barStep - bw) / 2;
    const bh = Math.max(4, (Math.abs(d.dailyKp) / maxAbs) * halfH);
    const by = d.dailyKp >= 0 ? midY - bh : midY;
    ctx.fillStyle =
      d.dailyKp >= settings.dailyGoal
        ? '#00E5A0'
        : d.dailyKp < 0
        ? '#FF4655'
        : '#FFB800';
    roundRect(ctx, bx, by, bw, bh, 2);
    ctx.fill();
  });

  // 5. Bottom Right: Best Map & Best Agent Cards + Rank Card
  const rightX = 764;
  const rightW = 372;

  const sideBoxes = [
    {
      title: t('shareBestMap'),
      name: stats.bestMap ? stats.bestMap.name : '—',
      meta: stats.bestMap
        ? `${stats.bestMap.wins}W - ${stats.bestMap.losses}L • ${stats.bestMap.winrate}%`
        : t('noData'),
      kp: stats.bestMap
        ? `${stats.bestMap.netKp > 0 ? `+${stats.bestMap.netKp}` : stats.bestMap.netKp} KP`
        : '',
      kpColor: stats.bestMap && stats.bestMap.netKp >= 0 ? '#00E5A0' : '#FF4655',
    },
    {
      title: t('shareBestAgent'),
      name: stats.bestAgent ? stats.bestAgent.name : '—',
      meta: stats.bestAgent
        ? `${stats.bestAgent.roleLabel} • ${stats.bestAgent.winrate}%`
        : t('noData'),
      kp: stats.bestAgent
        ? `${stats.bestAgent.netKp > 0 ? `+${stats.bestAgent.netKp}` : stats.bestAgent.netKp} KP`
        : '',
      kpColor: stats.bestAgent && stats.bestAgent.netKp >= 0 ? '#00E5A0' : '#FF4655',
    },
  ];

  sideBoxes.forEach((box, idx) => {
    const by = 326 + idx * 138;
    ctx.fillStyle = '#14202C';
    roundRect(ctx, rightX, by, rightW, 124, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(236, 232, 225, 0.1)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#98A8BD';
    ctx.font = '700 12px Inter, sans-serif';
    ctx.fillText(box.title, rightX + 20, by + 30);

    ctx.fillStyle = '#ECE8E1';
    ctx.font = '800 32px "Barlow Condensed", sans-serif';
    ctx.fillText(box.name, rightX + 20, by + 70);

    ctx.fillStyle = '#98A8BD';
    ctx.font = '500 14px Inter, sans-serif';
    ctx.fillText(box.meta, rightX + 20, by + 100);

    if (box.kp) {
      ctx.textAlign = 'right';
      ctx.fillStyle = box.kpColor;
      ctx.font = '800 30px "Barlow Condensed", sans-serif';
      ctx.fillText(box.kp, rightX + rightW - 20, by + 72);
    }
  });

  // Footer
  ctx.textAlign = 'left';
  ctx.fillStyle = '#66788E';
  ctx.font = '600 13px Inter, sans-serif';
  ctx.fillText('KP // PROTOCOL • VALORANT DAILY KP & RANK TRACKER', 64, height - 46);

  ctx.textAlign = 'right';
  ctx.fillText(`${getRankLabel(rank)} (${settings.currentKp} KP)`, width - 64, height - 46);

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) =>
        b
          ? resolve(b)
          : reject(new Error(getLang() === 'tr' ? 'PNG oluşturulamadı.' : 'Could not generate PNG.')),
      'image/png'
    );
  });
  return {
    blob,
    filename: `kp-protocol-${viewYear}-${String(viewMonth + 1).padStart(2, '0')}.png`,
  };
}

export function downloadShareBlob({ blob, filename }) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
