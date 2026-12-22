// 30-Day Challenge Badges, Shareable Public Profile (?u=<slug>), & Friends Squads Leaderboard (?join=<CODE>).

import { getRankById } from './constants.js';
import { renderRankVisual } from './assets.js';
import { ICONS } from './icons.js';
import { getKpUnit, getLang, getRankLabel, t } from './i18n.js';
import { computeChallengeBadges, getDefaultPublicSlug } from './store.js';

function esc(str) {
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

function getBaseShareUrl() {
  if (typeof window === 'undefined') return 'https://protocolrr.com';
  return `${window.location.origin}${window.location.pathname}`;
}

const ROADMAP_NODES = [3, 29, 67, 127, 199, 277, 359];

function computeRoadmapFillPct(done, nodes = ROADMAP_NODES) {
  const n = nodes.length;
  const val = Math.max(0, Number(done) || 0);
  if (!n || val <= 0) return 0;
  if (val >= nodes[n - 1]) return 100;
  if (val <= nodes[0]) {
    return Number(((((val / nodes[0]) * 0.5) / n) * 100).toFixed(2));
  }
  for (let i = 1; i < n; i++) {
    if (val <= nodes[i]) {
      const seg = (val - nodes[i - 1]) / (nodes[i] - nodes[i - 1]);
      return Number((((i - 0.5 + seg) / n) * 100).toFixed(2));
    }
  }
  return 100;
}

function renderProtocolRoadmapHtml(doneDays) {
  const done = Math.max(0, Number(doneDays) || 0);
  const fillPct = computeRoadmapFillPct(done, ROADMAP_NODES);
  const nextNode = ROADMAP_NODES.find((n) => done < n) || null;
  const unitChar = (t('dayUnitShort') || 'G').charAt(0).toLowerCase();

  const nodesHtml = ROADMAP_NODES.map((n) => {
    const isDone = done >= n;
    const isNext = nextNode === n;
    const cls = isDone ? 'is-done' : isNext ? 'is-next' : 'is-future';
    return `
      <div class="roadmap-node ${cls}" title="${n} ${esc(t('dayUnitShort'))}">
        <span class="roadmap-dot"></span>
        <span class="roadmap-label">${n}${esc(unitChar)}</span>
      </div>
    `;
  }).join('');

  return `
    <div class="protocol-roadmap" role="region" aria-label="${esc(t('challengeTitle'))}">
      <div class="roadmap-track">
        <div class="roadmap-fill" style="width:${fillPct}%;"></div>
      </div>
      <div class="roadmap-nodes">${nodesHtml}</div>
    </div>
  `;
}

function renderBadgesHtml(unlockedSet, progressMap = null) {
  const badgeOrder = [
    { id: 'streak_3', tier: 'tier-iron', rank: 'I', target: 3, icon: ICONS.flame },
    { id: 'iron_mental', tier: 'tier-bronze', rank: 'II', target: 7, icon: ICONS.shield },
    { id: 'streak_7', tier: 'tier-silver', rank: 'III', target: 13, icon: ICONS.target },
    { id: 'streak_14', tier: 'tier-gold', rank: 'IV', target: 29, icon: ICONS.chart },
    { id: 'disc_67', tier: 'tier-platinum', rank: 'V', target: 67, icon: ICONS.check },
    { id: 'disc_127', tier: 'tier-diamond', rank: 'VI', target: 127, icon: ICONS.sparkles },
    { id: 'disc_199', tier: 'tier-ascendant', rank: 'VII', target: 199, icon: ICONS.award },
    { id: 'disc_277', tier: 'tier-immortal', rank: 'VIII', target: 277, icon: ICONS.crown },
    { id: 'goal_30', tier: 'tier-radiant', rank: 'IX', target: 359, icon: ICONS.trophy },
  ];

  return badgeOrder
    .map((b) => {
      const unlocked = unlockedSet.has(b.id);
      const prog = progressMap?.get(b.id);
      const pct =
        prog && prog.target > 0
          ? Math.min(100, Math.round((prog.progress / prog.target) * 100))
          : unlocked
            ? 100
            : 0;
      const inProgress = !unlocked && pct > 0;
      const progText = prog ? `${prog.progress}/${prog.target}` : unlocked ? t('badgeUnlocked') : t('badgeLocked');
      const dayLabel = `${b.target} ${t('dayUnitShort')}`;
      return `
        <div class="badge-card ${b.tier} ${unlocked ? 'is-unlocked' : inProgress ? 'is-progress' : 'is-locked'}">
          <div class="badge-card-top">
            <span class="badge-tier-tag">${b.rank}</span>
            <span class="badge-day-chip">${esc(dayLabel)}</span>
            <span class="badge-state-pill">${esc(progText)}</span>
          </div>
          <div class="badge-card-main">
            <div class="badge-icon-wrap">${b.icon}</div>
            <div class="badge-body">
              <div class="badge-title-row">
                <span class="badge-title">${esc(t(`badge_${b.id}_title`))}</span>
              </div>
              <div class="badge-desc">${esc(t(`badge_${b.id}_desc`))}</div>
            </div>
          </div>
          ${
            prog
              ? `<div class="badge-mini-track"><div class="badge-mini-fill" style="width:${pct}%;"></div></div>`
              : ''
          }
        </div>
      `;
    })
    .join('');
}

function formatLeagueMonthLabel(seasonKey) {
  const [yStr, mStr] = String(seasonKey || '').split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m) return seasonKey || '';
  try {
    const d = new Date(Date.UTC(y, m - 1, 15));
    return d.toLocaleDateString(getLang() === 'en' ? 'en-US' : 'tr-TR', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  } catch {
    return seasonKey;
  }
}

function formatLeagueCountdown(endsAtIso) {
  if (!endsAtIso) return '';
  const diffMs = Math.max(0, new Date(endsAtIso).getTime() - Date.now());
  const totalHours = Math.floor(diffMs / 3600000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return t('leagueCountdownDays', { d: days, h: hours });
  return t('leagueCountdownHours', { h: Math.max(1, hours) });
}

function renderMonthlyLeaguePanel({ user, mySnapshot, leagueData, leagueLoading, leagueBusy }) {
  const isEn = getLang() === 'en';
  const season = leagueData?.season || null;
  const entries = Array.isArray(leagueData?.entries) ? leagueData.entries : [];
  const me = leagueData?.me || null;
  const isVerified = Boolean(me?.isVerified || mySnapshot?.is_verified);
  const winnerSlots = Number(season?.winner_slots) || 3;
  const minMatches = Number(season?.min_matches) || 6;
  const minParticipants = Number(season?.min_participants) || 5;
  const totalParticipants = Number(leagueData?.totalParticipants ?? entries.length) || 0;
  const prizeUnlocked = totalParticipants >= minParticipants;

  const monthLabel = season?.season_key ? formatLeagueMonthLabel(season.season_key) : '';
  const prizeText = isEn
    ? season?.prize_summary_en || t('leaguePrizeFallback')
    : season?.prize_summary_tr || t('leaguePrizeFallback');
  const countdownText = season?.ends_at ? formatLeagueCountdown(season.ends_at) : '';
  const sponsorText = season?.sponsor_name
    ? t('leagueSponsorTag', { name: season.sponsor_name })
    : '';

  let ctaHtml = '';
  if (!user) {
    ctaHtml = `
      <div class="league-cta-bar">
        <div class="league-cta-copy">
          <strong>${esc(t('leagueCtaSignInTitle'))}</strong>
          <span>${esc(t('leagueCtaSignInDesc'))}</span>
        </div>
        <button type="button" class="btn btn-sm btn-primary btn-rounded" data-open-auth-modal>
          <span class="icon-slot" style="width:14px;height:14px;">${ICONS.cloud}</span>
          <span>${esc(t('btnCloudSignIn'))}</span>
        </button>
      </div>
    `;
  } else if (!isVerified) {
    ctaHtml = `
      <div class="league-cta-bar is-verify">
        <div class="league-cta-copy">
          <strong>${esc(t('leagueCtaVerifyTitle'))}</strong>
          <span>${esc(t('leagueCtaVerifyDesc'))}</span>
        </div>
        <button type="button" class="btn btn-sm btn-primary btn-rounded" data-scroll-verify>
          <span class="icon-slot" style="width:14px;height:14px;">${ICONS.shield}</span>
          <span>${esc(t('leagueBtnVerifyFirst'))}</span>
        </button>
      </div>
    `;
  } else if (!me?.joined) {
    ctaHtml = `
      <div class="league-cta-bar is-ready">
        <div class="league-cta-copy">
          <strong>${esc(t('leagueCtaJoinTitle'))}</strong>
          <span>${esc(t('leagueCtaJoinDesc', { min: minMatches }))}</span>
        </div>
        <button type="button" id="btnJoinLeague" class="btn btn-sm btn-primary btn-rounded" ${leagueBusy ? 'disabled' : ''}>
          <span class="icon-slot" style="width:14px;height:14px;">${ICONS.trophy}</span>
          <span>${esc(leagueBusy ? t('leagueBtnBusy') : t('leagueBtnJoin'))}</span>
        </button>
      </div>
    `;
  } else {
    const myE = me.entry;
    const myQualText = myE.qualified
      ? t('leagueStatusQualified')
      : t('leagueStatusNeedMatches', { cur: myE.matches_played, min: minMatches });
    const chaseText =
      myE.rank <= winnerSlots
        ? t('leagueInPrizeZone', { top: winnerSlots })
        : me.pointsToTop > 0
          ? t('leaguePointsToTop', { top: winnerSlots, pts: me.pointsToTop })
          : '';
    ctaHtml = `
      <div class="league-cta-bar is-joined">
        <div class="league-my-stats">
          <span class="league-my-rank">#${myE.rank}</span>
          <div class="league-my-meta">
            <strong>${esc(myE.riot_id)} • ${myE.discipline_points} ${esc(t('leaguePtsShort'))}</strong>
            <span>${esc(myQualText)}${chaseText ? ` • ${esc(chaseText)}` : ''}</span>
          </div>
        </div>
        <button type="button" id="btnRefreshLeague" class="btn btn-sm btn-secondary btn-rounded" ${leagueBusy ? 'disabled' : ''}>
          <span class="icon-slot" style="width:14px;height:14px;">${ICONS.sync}</span>
          <span>${esc(leagueBusy ? t('leagueBtnBusy') : t('leagueBtnRefresh'))}</span>
        </button>
      </div>
    `;
  }

  let boardHtml = '';
  if (leagueLoading && !leagueData) {
    boardHtml = `<div class="empty-state">${esc(t('leagueLoading'))}</div>`;
  } else if (entries.length === 0) {
    boardHtml = `<div class="empty-state">${esc(t('leagueEmpty'))}</div>`;
  } else {
    const kpUnit = getKpUnit();
    boardHtml = `
      <div class="league-board">
        ${entries
          .slice(0, 20)
          .map((e) => {
            const isMe = Boolean(user && e.user_id === user.id);
            const inPrize = e.rank <= winnerSlots && e.qualified;
            const rankClass =
              e.rank === 1 ? 'is-gold' : e.rank === 2 ? 'is-silver' : e.rank === 3 ? 'is-bronze' : '';
            const rankObj = getRankById(e.current_rank_id || 0);
            const rankBadge = renderRankVisual(e.current_rank_id || 0, { size: 22 });
            const nameTag = e.slug
              ? `<button type="button" class="league-player-link" data-open-public-slug="${esc(e.slug)}">${esc(e.riot_id)}</button>`
              : `<span class="league-player-name">${esc(e.riot_id)}</span>`;
            const qualBadge = e.qualified
              ? `<span class="league-qual-chip is-ok">${esc(t('leagueQualShort'))}</span>`
              : `<span class="league-qual-chip">${e.matches_played}/${minMatches}</span>`;
            return `
              <div class="league-row ${isMe ? 'is-me' : ''} ${inPrize ? 'is-prize' : ''}">
                <span class="league-pos ${rankClass}">#${e.rank}</span>
                <div class="league-player-cell">
                  ${rankBadge}
                  <div class="league-player-copy">
                    <div class="league-player-top">
                      ${nameTag}
                      ${qualBadge}
                    </div>
                    <div class="league-player-sub">
                      <span>${esc(getRankLabel(rankObj))}</span>
                      <span>•</span>
                      <span>${e.goal_days} ${esc(t('leagueGoalDaysShort'))}</span>
                      <span>•</span>
                      <span>${e.stop_loss_saved_days} ${esc(t('leagueSlDaysShort'))}</span>
                      <span>•</span>
                      <span>${fmtSigned(e.month_net_kp)} ${esc(kpUnit)}</span>
                    </div>
                  </div>
                </div>
                <div class="league-pts-cell">
                  <strong>${e.discipline_points}</strong>
                  <span>${esc(t('leaguePtsShort'))}</span>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  const pastWinners = Array.isArray(leagueData?.pastWinners) ? leagueData.pastWinners : [];
  const pastWinnersHtml = pastWinners.length > 0
    ? `
      <div class="league-winners-archive">
        <div class="league-winners-head">
          <span class="icon-slot" style="width:14px;height:14px;">${ICONS.crown}</span>
          <span>${esc(t('leaguePastWinnersTitle'))}</span>
        </div>
        <div class="league-winners-list">
          ${pastWinners
            .map((w) => {
              const mLabel = formatLeagueMonthLabel(w.season_key);
              const note = isEn
                ? w.winner_note_en || w.prize_summary_en
                : w.winner_note_tr || w.prize_summary_tr;
              return `
                <div class="league-winner-pill">
                  <span class="league-winner-month">${esc(mLabel)}</span>
                  <strong>${esc(w.winner_riot_id)}</strong>
                  <span class="league-winner-note">${esc(note)}</span>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `
    : '';

  return `
    <div class="panel league-panel">
      <div class="league-header">
        <div class="league-title-wrap">
          <div class="league-kicker-row">
            <span class="league-live-pill">
              <span class="icon-slot" style="width:13px;height:13px;">${ICONS.trophy}</span>
              <span>${esc(t('leagueBadgeLabel'))}${monthLabel ? ` • ${esc(monthLabel)}` : ''}</span>
            </span>
            ${countdownText ? `<span class="league-countdown-pill">${esc(countdownText)}</span>` : ''}
            ${sponsorText ? `<span class="league-sponsor-pill">${esc(sponsorText)}</span>` : ''}
            <a href="https://discord.gg/s23f6rrxV" target="_blank" rel="noopener noreferrer" class="league-discord-pill">
              <span class="icon-slot" style="width:12px;height:12px;">${ICONS.externalLink}</span>
              <span>${esc(t('leagueDiscordPill'))}</span>
            </a>
          </div>
          <h3 class="panel-title">${esc(isEn ? season?.title_en || t('leagueTitle') : season?.title_tr || t('leagueTitle'))}</h3>
          <p class="panel-sub">${esc(t('leagueSub'))}</p>
        </div>
        <div class="league-prize-box ${prizeUnlocked ? 'is-unlocked' : ''}">
          <span class="league-prize-label">${esc(t('leaguePrizeLabel', { top: winnerSlots }))}</span>
          <strong class="league-prize-value">${esc(prizeText)}</strong>
          <span class="league-prize-gate ${prizeUnlocked ? 'is-ok' : ''}">${esc(
            prizeUnlocked
              ? t('leaguePrizeUnlocked', { cur: totalParticipants })
              : t('leaguePrizeGateProgress', { cur: totalParticipants, min: minParticipants })
          )}</span>
        </div>
      </div>

      <div class="league-rules-strip">
        <span><strong>+15</strong> ${esc(t('leagueRuleGoal'))}</span>
        <span><strong>+10</strong> ${esc(t('leagueRuleStopLoss'))}</span>
        <span><strong>+3</strong> ${esc(t('leagueRuleActiveDay'))}</span>
        <span><strong>+5×</strong> ${esc(t('leagueRuleStreak'))}</span>
        <span class="league-rule-note">${esc(t('leagueRuleVerifiedNote', { min: minMatches }))}</span>
      </div>

      ${ctaHtml}
      ${boardHtml}
      ${pastWinnersHtml}
    </div>
  `;
}

export function renderSquadView({
  container,
  profile,
  user,
  mySnapshot,
  squads = [],
  activeSquadId = null,
  sortBy = 'week_kp',
  loading = false,
  searchQuery = '',
  searchResults = [],
  searchLoading = false,
  searchHasRun = false,
  leagueData = null,
  leagueLoading = false,
  leagueBusy = false,
  pendingVerification = null,
  verifyBusy = false,
  verifyMessage = '',
}) {
  if (!container) return;

  const isTr = getLang() === 'tr';
  const challenge = computeChallengeBadges(profile?.matches || [], profile?.settings || {});
  const progressMap = new Map(challenge.badges.map((b) => [b.id, b]));
  const unlockedSet = new Set(challenge.badges.filter((b) => b.unlocked).map((b) => b.id));
  const startParts = String(challenge.challengeStartDate || '').split('-');
  const formattedStartDate =
    startParts.length === 3 ? `${startParts[2]}.${startParts[1]}.${startParts[0]}` : '';

  const isVerified = Boolean(mySnapshot?.is_verified);
  const isPublic = isVerified && Boolean(mySnapshot?.is_public);
  const effectiveSlug =
    isVerified && mySnapshot?.slug
      ? mySnapshot.slug
      : user
      ? getDefaultPublicSlug(profile, user)
      : 'player';
  const publicUrl = `${getBaseShareUrl()}?u=${encodeURIComponent(effectiveSlug)}`;

  let verifyBoxHtml = '';
  if (user) {
    if (isVerified) {
      const resetAtMs = mySnapshot?.challenge_reset_at ? new Date(mySnapshot.challenge_reset_at).getTime() : 0;
      const cooldownMs = 30 * 86400 * 1000;
      const remainingResetDays =
        resetAtMs && resetAtMs + cooldownMs > Date.now()
          ? Math.ceil((resetAtMs + cooldownMs - Date.now()) / 86400000)
          : 0;
      verifyBoxHtml = `
        <div class="verify-box is-verified">
          <div class="verify-status-row">
            <span class="verify-status-pill is-verified">${ICONS.shield} <span>${esc(t('verifyBadgeVerified'))}</span></span>
            <strong>${esc(mySnapshot.verified_riot_id || '')}</strong>
          </div>
          <div class="verify-reset-footer">
            <button type="button" id="btnResetChallenge" class="btn btn-xs btn-ghost btn-rounded" ${verifyBusy || remainingResetDays > 0 ? 'disabled' : ''}>
              <span>${esc(t('btnResetChallenge'))}</span>
            </button>
            <span class="form-hint">${esc(
              remainingResetDays > 0
                ? t('resetChallengeCooldownHint', { days: remainingResetDays })
                : t('resetChallengeAvailHint')
            )}</span>
          </div>
        </div>
      `;
    } else if (pendingVerification && pendingVerification.requiredCard) {
      const card = pendingVerification.requiredCard;
      const cardName = isTr ? card.nameTr : card.nameEn;
      verifyBoxHtml = `
        <div class="verify-box is-pending">
          <div class="verify-status-row">
            <span class="verify-status-pill is-pending">${esc(t('verifyBadgePending'))}</span>
            <strong>${esc(pendingVerification.riot_name)}#${esc(pendingVerification.riot_tag)}</strong>
          </div>
          <div class="verify-card-preview">
            <img class="verify-card-img" src="${esc(card.artUrl)}" alt="${esc(cardName)}" />
            <div class="verify-card-copy">
              <div class="verify-card-name">${esc(cardName)}</div>
              <p class="form-hint">${esc(t('verifyStepInstructions', { card: cardName }))}</p>
            </div>
          </div>
          <label class="checkbox-row verify-reset-row">
            <input type="checkbox" id="verifyResetChallenge" />
            <span>${esc(t('verifyResetOption'))}</span>
          </label>
          ${verifyMessage ? `<div class="verify-inline-msg">${esc(verifyMessage)}</div>` : ''}
          <div class="verify-actions-row">
            <button type="button" id="btnCheckRiotVerify" class="btn btn-sm btn-primary btn-rounded" ${verifyBusy ? 'disabled' : ''}>
              <span>${esc(verifyBusy ? t('verifyChecking') : t('btnCheckVerify'))}</span>
            </button>
            <button type="button" id="btnStartRiotVerify" class="btn btn-sm btn-ghost btn-rounded" ${verifyBusy ? 'disabled' : ''}>
              <span>${esc(t('btnSwapCard'))}</span>
            </button>
          </div>
        </div>
      `;
    } else {
      verifyBoxHtml = `
        <div class="verify-box is-unverified">
          <div class="verify-status-row">
            <span class="verify-status-pill is-unverified">${esc(t('verifyBadgeRequired'))}</span>
          </div>
          <p class="form-hint">${esc(t('verifyIntroHint'))}</p>
          ${verifyMessage ? `<div class="verify-inline-msg">${esc(verifyMessage)}</div>` : ''}
          <div class="verify-actions-row">
            <button type="button" id="btnStartRiotVerify" class="btn btn-sm btn-api-shortcut btn-rounded" ${verifyBusy ? 'disabled' : ''}>
              <span class="icon-slot" style="width:14px;height:14px;">${ICONS.shield}</span>
              <span>${esc(verifyBusy ? t('verifyChecking') : t('btnStartVerify'))}</span>
            </button>
          </div>
        </div>
      `;
    }
  }

  // 1. Challenge & Public Profile Left Column
  const publicProfileCardHtml = user
    ? `
      ${verifyBoxHtml}
      <form id="publicProfileForm" class="public-profile-form">
        <label class="checkbox-row public-toggle-row ${isVerified ? '' : 'is-disabled'}">
          <input type="checkbox" id="togglePublicProfile" ${isPublic ? 'checked' : ''} ${isVerified ? '' : 'disabled'} />
          <span>${esc(t('pubToggleLabel'))}</span>
        </label>
        ${!isVerified ? `<span class="form-hint">${esc(t('verifyCheckboxHint'))}</span>` : ''}
        <div class="form-group">
          <label class="form-label">${esc(t('pubLinkLabel'))}</label>
          <div class="public-link-box">
            <span class="public-link-text" title="${esc(publicUrl)}">${esc(publicUrl)}</span>
          </div>
          <span class="form-hint">${esc(t('pubSlugHint'))}</span>
        </div>
        <div class="public-actions-row">
          <button type="submit" id="btnSavePublicProfile" class="btn btn-sm btn-primary btn-rounded" ${isVerified ? '' : 'disabled'}>
            <span>${esc(t('btnSavePublic'))}</span>
          </button>
          <button type="button" id="btnCopyProfileLink" class="btn btn-sm btn-secondary btn-rounded" data-copy-text="${esc(publicUrl)}">
            <span class="icon-slot" style="width:14px;height:14px;">${ICONS.copy}</span>
            <span>${esc(t('btnCopyLink'))}</span>
          </button>
          <button type="button" id="btnPreviewPublicProfile" class="btn btn-sm btn-ghost btn-rounded" ${isPublic ? '' : 'disabled'} data-preview-slug="${esc(effectiveSlug)}">
            <span class="icon-slot" style="width:14px;height:14px;">${ICONS.externalLink}</span>
            <span>${esc(t('btnPreviewPublic'))}</span>
          </button>
        </div>
      </form>
    `
    : `
      <div class="squad-signin-box">
        <p class="form-hint">${esc(t('pubSignInCta'))}</p>
        <button type="button" class="btn btn-sm btn-primary btn-rounded" data-open-auth-modal>
          <span class="icon-slot" style="width:14px;height:14px;">${ICONS.cloud}</span>
          <span>${esc(t('btnCloudSignIn'))}</span>
        </button>
      </div>
    `;

  // 2. Squads Leaderboard Right Column
  const selectedSquad =
    squads.find((s) => s.id === activeSquadId) || squads[0] || null;

  let squadBodyHtml = '';
  if (!user) {
    squadBodyHtml = `
      <div class="squad-signin-box is-featured">
        <div class="squad-signin-icon">${ICONS.users}</div>
        <p>${esc(t('squadSignInCta'))}</p>
        <button type="button" class="btn btn-primary btn-rounded" data-open-auth-modal>
          <span class="icon-slot" style="width:15px;height:15px;">${ICONS.cloud}</span>
          <span>${esc(t('btnCloudSignIn'))}</span>
        </button>
      </div>
    `;
  } else {
    const formsHtml = `
      <div class="squad-forms-grid">
        <form id="createSquadForm" class="squad-inline-form">
          <input
            type="text"
            id="createSquadNameInput"
            class="input input-rounded"
            minlength="2"
            maxlength="40"
            required
            placeholder="${esc(t('squadCreatePlaceholder'))}"
          />
          <button type="submit" class="btn btn-sm btn-primary btn-rounded">
            <span class="icon-slot" style="width:14px;height:14px;">${ICONS.plus}</span>
            <span>${esc(t('btnCreateSquad'))}</span>
          </button>
        </form>
        <form id="joinSquadForm" class="squad-inline-form">
          <input
            type="text"
            id="joinSquadCodeInput"
            class="input input-rounded squad-code-input"
            minlength="4"
            maxlength="10"
            required
            placeholder="${esc(t('squadJoinPlaceholder'))}"
          />
          <button type="submit" class="btn btn-sm btn-secondary btn-rounded">
            <span>${esc(t('btnJoinSquad'))}</span>
          </button>
        </form>
      </div>
    `;

    const tabsHtml =
      squads.length > 0
        ? `
          <div class="squad-pills-row">
            ${squads
              .map(
                (sq) => `
                  <button
                    type="button"
                    class="squad-pill ${selectedSquad?.id === sq.id ? 'active' : ''}"
                    data-select-squad="${esc(sq.id)}"
                  >
                    <span>${esc(sq.name)}</span>
                    <span class="squad-pill-count">${sq.members?.length || 0}</span>
                  </button>
                `
              )
              .join('')}
          </div>
        `
        : '';

    let boardHtml = '';
    if (loading) {
      boardHtml = `<div class="squad-empty-state"><p>${isTr ? 'Ekipler yükleniyor...' : 'Loading squads...'}</p></div>`;
    } else if (!selectedSquad) {
      boardHtml = `
        <div class="squad-empty-state">
          <div class="squad-empty-icon">${ICONS.trophy}</div>
          <h4>${esc(t('squadEmptyTitle'))}</h4>
          <p>${esc(t('squadEmptySub'))}</p>
        </div>
      `;
    } else {
      const inviteLink = `${getBaseShareUrl()}?join=${encodeURIComponent(selectedSquad.invite_code)}`;
      const sortedMembers = [...(selectedSquad.members || [])].sort((a, b) => {
        const sa = a.snapshot || {};
        const sb = b.snapshot || {};
        if (sortBy === 'current_streak') {
          return (sb.current_streak || 0) - (sa.current_streak || 0) || (sb.week_kp || 0) - (sa.week_kp || 0);
        }
        if (sortBy === 'today_kp') {
          return (sb.today_kp || 0) - (sa.today_kp || 0) || (sb.week_kp || 0) - (sa.week_kp || 0);
        }
        return (sb.week_kp || 0) - (sa.week_kp || 0) || (sb.current_streak || 0) - (sa.current_streak || 0);
      });

      const rowsHtml = sortedMembers
        .map((mem, idx) => {
          const snap = mem.snapshot;
          const isMe = mem.user_id === user.id;
          const rank = getRankById(snap?.current_rank_id || 19);
          const name = snap?.display_name || (isMe ? (profile?.label || 'Sen') : (isTr ? 'Oyuncu' : 'Player'));
          const weekKp = Number(snap?.week_kp) || 0;
          const todayKp = Number(snap?.today_kp) || 0;
          const streak = Number(snap?.current_streak) || 0;
          const goalHit = Boolean(snap?.today_goal_hit);
          const todayBadge = goalHit
            ? `<span class="lb-today-badge is-goal">${esc(t('squadGoalHit'))} (${fmtSigned(todayKp)})</span>`
            : todayKp !== 0
            ? `<span class="lb-today-badge ${todayKp > 0 ? 'is-pos' : 'is-neg'}">${fmtSigned(todayKp)} ${getKpUnit()}</span>`
            : `<span class="lb-today-badge is-idle">${esc(t('squadNoMatch'))}</span>`;

          const pubBtn = snap?.is_public && snap?.slug
            ? `<button type="button" class="btn btn-icon-sm btn-ghost" data-preview-slug="${esc(snap.slug)}" title="${esc(t('btnPreviewPublic'))}">${ICONS.externalLink}</button>`
            : '';

          return `
            <div class="lb-row ${isMe ? 'is-me' : ''} ${idx < 3 ? `is-top-${idx + 1}` : ''}">
              <div class="lb-pos">#${idx + 1}</div>
              <div class="lb-player">
                ${renderRankVisual(rank, 32)}
                <div class="lb-player-meta">
                  <div class="lb-player-name">
                    <span>${esc(name)}</span>
                    ${
                      snap?.is_verified
                        ? `<span class="verified-check-badge" title="${esc(t('verifyBadgeVerified'))}">✓</span>`
                        : snap
                        ? `<span class="unverified-tag">${esc(t('verifyUnverifiedShort'))}</span>`
                        : ''
                    }
                    ${isMe ? `<span class="lb-me-tag">${isTr ? 'SEN' : 'YOU'}</span>` : ''}
                    ${pubBtn}
                  </div>
                  <div class="lb-player-sub">
                    <span>${esc(getRankLabel(rank))} (${snap?.current_kp ?? 0} ${getKpUnit()})</span>
                    <span>•</span>
                    <span>${snap?.week_wins ?? 0}${isTr ? 'G' : 'W'}-${snap?.week_losses ?? 0}${isTr ? 'M' : 'L'}</span>
                  </div>
                </div>
              </div>
              <div class="lb-metrics">
                ${todayBadge}
                <span class="lb-streak-pill" title="Streak">🔥 ${streak}${isTr ? 'g' : 'd'}</span>
                <div class="lb-week-kp ${weekKp >= 0 ? 'pos' : 'neg'}">${fmtSigned(weekKp)} ${getKpUnit()}</div>
              </div>
            </div>
          `;
        })
        .join('');

      boardHtml = `
        <div class="squad-active-header">
          <div class="squad-active-meta">
            <h4 class="squad-active-title">${esc(selectedSquad.name)}</h4>
            <div class="squad-code-chips">
              <span class="squad-member-chip">${esc(t('squadMembersCount', { n: sortedMembers.length }))}</span>
              <button type="button" class="squad-code-chip" data-copy-text="${esc(selectedSquad.invite_code)}" title="Kopyala">
                <span>${esc(t('squadInviteCodeLabel'))} <strong>${esc(selectedSquad.invite_code)}</strong></span>
                <span class="icon-slot" style="width:12px;height:12px;">${ICONS.copy}</span>
              </button>
              <button type="button" class="btn btn-xs btn-secondary btn-rounded" data-copy-text="${esc(inviteLink)}">
                <span class="icon-slot" style="width:12px;height:12px;">${ICONS.share}</span>
                <span>${esc(t('btnCopyInviteLink'))}</span>
              </button>
            </div>
          </div>
          <div class="squad-header-actions">
            <button type="button" id="btnRefreshSquads" class="btn btn-xs btn-ghost btn-rounded" title="Yenile">
              <span class="icon-slot" style="width:13px;height:13px;">${ICONS.sync}</span>
            </button>
            <button type="button" class="btn btn-xs btn-danger-outline btn-rounded" data-leave-squad="${esc(selectedSquad.id)}">
              <span>${esc(t('btnLeaveSquad'))}</span>
            </button>
          </div>
        </div>
        <div class="squad-sort-bar">
          <button type="button" class="seg-btn ${sortBy === 'week_kp' ? 'active' : ''}" data-squad-sort="week_kp">${esc(t('squadSortWeek'))}</button>
          <button type="button" class="seg-btn ${sortBy === 'current_streak' ? 'active' : ''}" data-squad-sort="current_streak">${esc(t('squadSortStreak'))}</button>
          <button type="button" class="seg-btn ${sortBy === 'today_kp' ? 'active' : ''}" data-squad-sort="today_kp">${esc(t('squadSortToday'))}</button>
        </div>
        <div class="lb-list">${rowsHtml}</div>
      `;
    }

    squadBodyHtml = `${formsHtml}${tabsHtml}${boardHtml}`;
  }

  container.innerHTML = `
    <div class="squad-layout">
      <!-- Band 0: Monthly Discipline League (Verified Free-to-Enter Monthly Competition) -->
      ${renderMonthlyLeaguePanel({ user, mySnapshot, leagueData, leagueLoading, leagueBusy })}

      <!-- Band 1: Full-width 1-Year Discipline Protocol & Milestone Board -->
      <div class="panel challenge-panel">
        <div class="panel-header">
          <div>
            <h3 class="panel-title">${esc(t('challengeTitle'))}</h3>
            <p class="panel-sub">${esc(
              formattedStartDate
                ? t('challengeSubSince', { date: formattedStartDate })
                : t('challengeSub')
            )}</p>
          </div>
          <div class="challenge-pills-wrap">
            <span class="challenge-progress-pill has-tip tip-right" data-tip="${esc(
              challenge.nextMilestone
                ? t('challengeDaysTip', {
                    next: challenge.nextMilestone,
                    left: Math.max(0, challenge.nextMilestone - (challenge.totalDisciplinedDays || 0)),
                    goals: challenge.totalGoalDays || 0,
                  })
                : t('challengeDaysAllDoneTip', { goals: challenge.totalGoalDays || 0 })
            )}">${esc(
              t('challengeDaysProgress', { done: challenge.totalDisciplinedDays || 0 })
            )}</span>
            <span class="challenge-meta-pill has-tip tip-right" data-tip="${esc(
              t('challengeBadgesTip', {
                unlocked: challenge.unlockedCount || 0,
                streak: challenge.currentStreak || 0,
              })
            )}">${esc(
              t('challengeBadgeRatio', { unlocked: challenge.unlockedCount || 0 })
            )}</span>
          </div>
        </div>
        ${renderProtocolRoadmapHtml(challenge.totalDisciplinedDays || 0)}
        <div class="badges-grid">
          ${renderBadgesHtml(unlockedSet, progressMap)}
        </div>
      </div>

      <!-- Band 2: Balanced Side-by-Side Squad League + Verified Public Profile -->
      <div class="squad-main-two-col">
        <div class="panel squad-league-panel">
          <div class="panel-header">
            <div>
              <h3 class="panel-title has-tip tip-left" data-tip="${esc(t('squadSub'))}">${esc(t('squadTitle'))}</h3>
            </div>
          </div>
          ${squadBodyHtml}
        </div>

        <div class="panel public-share-panel">
          <div class="panel-header">
            <div>
              <h3 class="panel-title has-tip tip-left" data-tip="${esc(t('pubSub'))}">${esc(t('pubTitle'))}</h3>
            </div>
          </div>
          ${publicProfileCardHtml}
        </div>
      </div>

      <!-- Band 3: Full-width Player Discovery & Top 10 Active Players -->
      <div class="panel pub-discovery-panel">
        <div class="pub-discovery-head">
          <div>
            <h4 class="pub-search-title has-tip tip-left" data-tip="${esc(t('pubSearchHint'))}">${esc(t('pubSearchTitle'))}</h4>
          </div>
          <form id="publicSearchForm" class="pub-search-form">
            <input
              type="search"
              id="publicSearchInput"
              class="input input-rounded"
              value="${esc(searchQuery)}"
              maxlength="40"
              placeholder="${esc(t('pubSearchPlaceholder'))}"
            />
            <button type="submit" class="btn btn-sm btn-secondary btn-rounded">
              <span class="icon-slot" style="width:14px;height:14px;">${ICONS.search}</span>
              <span>${esc(t('btnPubSearch'))}</span>
            </button>
          </form>
        </div>
        <div class="pub-results-header">
          <span class="pub-results-label">${
            searchQuery
              ? `${esc(t('pubSearchResultsTitle'))}: "${esc(searchQuery)}"`
              : esc(t('pubTopActiveTitle'))
          }</span>
          ${
            searchQuery
              ? `<button type="button" id="btnClearPubSearch" class="btn btn-xs btn-ghost">${esc(t('btnClearSearch'))}</button>`
              : `<span class="profile-count-pill">${searchResults.length}</span>`
          }
        </div>
        <div class="pub-search-results is-grid">
          ${
            searchLoading
              ? `<div class="pub-search-empty">${isTr ? 'Yükleniyor...' : 'Loading...'}</div>`
              : searchResults.length > 0
              ? searchResults
                  .map((item, idx) => {
                    const r = getRankById(item.current_rank_id || 19);
                    const wk = Number(item.week_kp) || 0;
                    const activeDays = Number(item.month_played_days) || 0;
                    const rankPosHtml = !searchQuery
                      ? `<span class="pub-rank-pos ${idx < 3 ? `is-top-${idx + 1}` : ''}">#${idx + 1}</span>`
                      : '';
                    return `
                      <button type="button" class="pub-search-row" data-preview-slug="${esc(item.slug)}">
                        <div class="pub-search-left">
                          ${rankPosHtml}
                          ${renderRankVisual(r, 28)}
                          <div class="pub-search-meta">
                            <div class="pub-search-name">
                              <span>${esc(item.display_name)}</span>
                              <span class="verified-check-badge" title="${esc(t('verifyBadgeVerified'))}">✓</span>
                            </div>
                            <div class="pub-search-sub">${esc(getRankLabel(r))} (${item.current_kp ?? 0} ${getKpUnit()}) • ${esc(t('pubActiveDaysShort', { n: activeDays }))}</div>
                          </div>
                        </div>
                        <div class="pub-search-right">
                          <span class="lb-streak-pill">🔥 ${item.current_streak || 0}${isTr ? 'g' : 'd'}</span>
                          <span class="pub-search-kp ${wk >= 0 ? 'pos' : 'neg'}">${fmtSigned(wk)} ${getKpUnit()}</span>
                        </div>
                      </button>
                    `;
                  })
                  .join('')
              : searchHasRun
              ? `<div class="pub-search-empty">${esc(searchQuery ? t('pubSearchEmpty') : t('pubTopEmpty'))}</div>`
              : ''
          }
        </div>
      </div>
    </div>
  `;
}

export function renderPublicProfileView({
  container,
  snapshot = null,
  loading = false,
  error = '',
}) {
  if (!container) return;
  const isTr = getLang() === 'tr';

  const topBar = `
    <div class="pub-view-topbar">
      <div class="pub-view-title-wrap">
        <span class="icon-slot" style="width:18px;height:18px;color:var(--val-red);">${ICONS.trophy}</span>
        <span>${esc(t('pubViewHeader'))}</span>
      </div>
      <button type="button" id="btnExitPublicProfile" class="btn btn-sm btn-primary btn-rounded">
        <span class="icon-slot" style="width:14px;height:14px;">${ICONS.arrowLeft}</span>
        <span>${esc(t('btnExitPublic'))}</span>
      </button>
    </div>
  `;

  if (loading) {
    container.innerHTML = `${topBar}<div class="panel pub-empty-panel"><p>${isTr ? 'Profil yükleniyor...' : 'Loading player profile...'}</p></div>`;
    return;
  }

  if (error || !snapshot) {
    container.innerHTML = `
      ${topBar}
      <div class="panel pub-empty-panel">
        <div class="squad-empty-icon">${ICONS.warning}</div>
        <h3>${esc(t('pubViewNotFound'))}</h3>
        <p>${esc(error || t('pubViewNotFoundSub'))}</p>
      </div>
    `;
    return;
  }

  const rank = getRankById(snapshot.current_rank_id || 19);
  const unlockedSet = new Set(Array.isArray(snapshot.badges) ? snapshot.badges : []);
  const recentDays = Array.isArray(snapshot.recent_days) ? snapshot.recent_days : [];

  const heatmapHtml = recentDays
    .map((day) => {
      const cls =
        day.status === 'goal'
          ? 'is-goal'
          : day.status === 'partial'
          ? 'is-partial'
          : day.status === 'stoploss'
          ? 'is-stoploss'
          : day.status === 'negative'
          ? 'is-negative'
          : 'is-empty';
      const tip = `${day.d}: ${fmtSigned(day.kp)} ${getKpUnit()} (${day.w || 0}${isTr ? 'G' : 'W'}-${day.l || 0}${isTr ? 'M' : 'L'})`;
      return `
        <div class="hm-cell ${cls}" title="${esc(tip)}">
          <span class="hm-day">${esc(String(day.d || '').slice(-2))}</span>
          <span class="hm-kp">${day.kp !== 0 ? fmtSigned(day.kp) : '·'}</span>
        </div>
      `;
    })
    .join('');

  container.innerHTML = `
    ${topBar}
    <div class="panel pub-hero-card">
      <div class="pub-hero-left">
        ${renderRankVisual(rank, 64)}
        <div class="pub-hero-identity">
          <div class="pub-hero-kicker">${esc(getRankLabel(rank))} • ${snapshot.current_kp ?? 0} ${getKpUnit()}</div>
          <h2 class="pub-hero-name">
            <span>${esc(snapshot.display_name)}</span>
            ${
              snapshot.is_verified !== false
                ? `<span class="verified-check-badge is-lg" title="${esc(t('verifyBadgeVerified'))}">✓ ${esc(t('verifyBadgeVerified'))}</span>`
                : ''
            }
          </h2>
          <div class="pub-hero-chips">
            <span class="hero-streak-pill">🔥 ${esc(t('heroStreakPill', { n: snapshot.current_streak || 0 }))}</span>
            <span class="pub-chip">${esc(t('pubDailyGoal'))}: +${snapshot.daily_goal || 25} ${getKpUnit()}</span>
            ${snapshot.best_agent ? `<span class="pub-chip">${esc(t('shareBestAgent'))}: ${esc(snapshot.best_agent)}</span>` : ''}
            ${snapshot.best_map ? `<span class="pub-chip">${esc(t('shareBestMap'))}: ${esc(snapshot.best_map)}</span>` : ''}
          </div>
        </div>
      </div>
      <div class="pub-stats-grid">
        <div class="pub-stat">
          <span>${esc(t('pubWeeklyKp'))}</span>
          <strong class="${(snapshot.week_kp || 0) >= 0 ? 'pos' : 'neg'}">${fmtSigned(snapshot.week_kp || 0)} ${getKpUnit()}</strong>
        </div>
        <div class="pub-stat">
          <span>${esc(t('pubMonthlyKp'))}</span>
          <strong class="${(snapshot.month_kp || 0) >= 0 ? 'pos' : 'neg'}">${fmtSigned(snapshot.month_kp || 0)} ${getKpUnit()}</strong>
        </div>
        <div class="pub-stat">
          <span>${esc(t('pubBestStreak'))}</span>
          <strong>${snapshot.best_streak || 0}${isTr ? 'g' : 'd'}</strong>
        </div>
        <div class="pub-stat">
          <span>${esc(t('pubChallenge30Label'))}</span>
          <strong>${snapshot.total_goal_days || 0} / 359</strong>
        </div>
      </div>
    </div>

    <div class="pub-bottom-grid">
      <div class="panel">
        <div class="panel-header">
          <div>
            <h3 class="panel-title">${esc(t('pubHeatmapTitle'))}</h3>
            <p class="panel-sub">+${snapshot.daily_goal || 25} ${getKpUnit()} ${isTr ? 'hedef disiplini' : 'goal discipline'}</p>
          </div>
        </div>
        <div class="hm-grid">${heatmapHtml}</div>
      </div>
      <div class="panel">
        <div class="panel-header">
          <div>
            <h3 class="panel-title">${esc(t('challengeTitle'))}</h3>
            <p class="panel-sub">${esc(t('challengeDaysProgress', { done: snapshot.total_goal_days || 0 }))}</p>
          </div>
        </div>
        <div class="badges-grid">${renderBadgesHtml(unlockedSet)}</div>
      </div>
    </div>
  `;
}
