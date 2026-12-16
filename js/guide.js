// Sleek, scannable "Ne İşe Yarıyor?" / "How It Works" Guide View Renderer.

import { getLang } from './i18n.js';
import { ICONS } from './icons.js';

function copyForLang(isTr, hasRiot) {
  if (isTr) {
    return {
      heroBadge: 'KP // PROTOCOL',
      heroTitle: 'Mentalin bozulmadan istikrarlı rank çık.',
      heroSub:
        'Tracker.gg sadece geçmişi gösterir — KP // PROTOCOL günlük hedef ve Stop-Loss disipliniyle kayıpları sınırlayıp tırmanışını ölçülebilir kılar.',
      ctaPrimary: hasRiot ? 'Takvime Git' : 'Hemen Başla',
      ctaPrimaryAction: hasRiot ? 'go-calendar' : 'start-now',
      ctaPrimaryIcon: hasRiot ? 'calendar' : 'sync',
      ctaSecondary: hasRiot ? 'Analitiğe Git' : 'Bulutu Aç',
      ctaSecondaryAction: hasRiot ? 'go-analytics' : 'open-cloud',
      ctaSecondaryIcon: hasRiot ? 'chart' : 'cloud',

      hud: [
        { tone: 'emerald', val: '+25 KP', label: 'Günlük Hedef', note: 'Hedefi tuttur, masadan kârla kalk' },
        { tone: 'red', val: '-30 KP', label: 'Stop-Loss', note: 'Mental kırılmadan seriyi koru' },
        { tone: 'amber', val: '2 dk', label: 'Otomatik Takip', note: 'Site kapalıyken bile Discord özeti' },
      ],

      pillars: [
        {
          tone: 'red',
          icon: 'shield',
          title: 'Mental Koruması',
          desc: 'Arka arkaya kayıpta mentalin kırılmadan seni uyarır. Bir gecede 150 KP yakmazsın.',
        },
        {
          tone: 'cyan',
          icon: 'target',
          title: 'Hedef Rank Geri Sayımı',
          desc: 'Gerçek günlük hızına göre hedef rankına kaç gün kaldığını ve en iyi harita/ajanını görürsün.',
        },
        {
          tone: 'emerald',
          icon: 'bell',
          title: 'Kapalıyken Bile 2 Dk Takip',
          desc: 'Tarayıcı kapalıyken her 2 dk yeni maçını çeker, Discord’a özet ve hedef bildirimi atar.',
        },
      ],

      setupTitle: '30 Saniyede Hazırsın',
      doneLabel: 'Hazır',
      steps: [
        {
          num: '01',
          key: 'riot',
          title: 'Riot ID Bağla',
          desc: 'Şifre gerekmez, sadece ID#TAG.',
          cta: 'Bağla',
          action: 'start-now',
        },
        {
          num: '02',
          key: 'cloud',
          title: 'Bulutu Aç',
          desc: 'Discord veya Google ile geçmişin kaybolmasın.',
          cta: 'Giriş Yap',
          action: 'open-cloud',
        },
        {
          num: '03',
          key: 'api',
          title: 'Ücretsiz API & Discord',
          desc: '2 dk otomatik kontrol ve Harita/Ajan analitiği.',
          cta: 'Ayarlar',
          action: 'open-settings',
        },
      ],

      trust: [
        { icon: 'shield', text: 'Riot şifresi asla istenmez' },
        { icon: 'sparkles', text: '%100 Ücretsiz' },
        { icon: 'trophy', text: 'Oyuncu Kartı doğrulamalı İlk 10' },
      ],
    };
  }

  return {
    heroBadge: 'KP // PROTOCOL',
    heroTitle: 'Climb ranked steadily without tilting.',
    heroSub:
      'Tracker.gg only shows the past — KP // PROTOCOL pairs daily goals with Stop-Loss discipline to protect your rank and track real progress.',
    ctaPrimary: hasRiot ? 'Open Calendar' : 'Get Started',
    ctaPrimaryAction: hasRiot ? 'go-calendar' : 'start-now',
    ctaPrimaryIcon: hasRiot ? 'calendar' : 'sync',
    ctaSecondary: hasRiot ? 'Open Analytics' : 'Enable Cloud',
    ctaSecondaryAction: hasRiot ? 'go-analytics' : 'open-cloud',
    ctaSecondaryIcon: hasRiot ? 'chart' : 'cloud',

    hud: [
      { tone: 'emerald', val: '+25 RR', label: 'Daily Goal', note: 'Lock gains & end on a high note' },
      { tone: 'red', val: '-30 RR', label: 'Stop-Loss', note: 'Cut losses before tilt kicks in' },
      { tone: 'amber', val: '2 min', label: 'Auto-Sync', note: 'Discord alerts even when closed' },
    ],

    pillars: [
      {
        tone: 'red',
        icon: 'shield',
        title: 'Tilt Guard & Stop-Loss',
        desc: 'Alerts you before a losing streak snowballs. No more -150 RR nights.',
      },
      {
        tone: 'cyan',
        icon: 'target',
        title: 'Live Rank Countdown',
        desc: 'Shows exact days left to your dream rank from your real pace, plus your best maps & agents.',
      },
      {
        tone: 'emerald',
        icon: 'bell',
        title: '2-Min Offline Discord Sync',
        desc: 'Auto-syncs every 2 min even when closed and sends instant match & goal recaps to Discord.',
      },
    ],

    setupTitle: 'Ready in 30 Seconds',
    doneLabel: 'Done',
    steps: [
      {
        num: '01',
        key: 'riot',
        title: 'Connect Riot ID',
        desc: 'No password needed, just ID#TAG.',
        cta: 'Connect',
        action: 'start-now',
      },
      {
        num: '02',
        key: 'cloud',
        title: 'Enable Cloud',
        desc: 'Sign in with Discord or Google to keep history forever.',
        cta: 'Sign In',
        action: 'open-cloud',
      },
      {
        num: '03',
        key: 'api',
        title: 'Free API & Discord',
        desc: 'Unlock 2-min auto-sync and Map & Agent analytics.',
        cta: 'Settings',
        action: 'open-settings',
      },
    ],

    trust: [
      { icon: 'shield', text: 'Riot password never asked' },
      { icon: 'sparkles', text: '100% Free' },
      { icon: 'trophy', text: 'Player Card verified Top 10' },
    ],
  };
}

export function renderGuideView({ container, profile, user, hasPersonalApi }) {
  if (!container) return;
  const isTr = getLang() === 'tr';
  const hasRiot = Boolean(profile?.settings?.riotName && profile?.settings?.riotTag);
  const copy = copyForLang(isTr, hasRiot);

  const stepDone = {
    riot: hasRiot,
    cloud: Boolean(user),
    api: Boolean(hasPersonalApi),
  };
  const completedCount = Object.values(stepDone).filter(Boolean).length;

  const hudHtml = copy.hud
    .map(
      (item) => `
      <div class="guide-hud-row is-${item.tone}">
        <span class="guide-hud-val">${item.val}</span>
        <div class="guide-hud-meta">
          <strong>${item.label}</strong>
          <span>${item.note}</span>
        </div>
      </div>
    `
    )
    .join('');

  const pillarsHtml = copy.pillars
    .map(
      (p) => `
      <article class="guide-pillar-card is-${p.tone}">
        <span class="guide-step-icon is-${p.tone}">
          <span class="icon-slot">${ICONS[p.icon] || ICONS.sparkles}</span>
        </span>
        <h3 class="guide-pillar-title">${p.title}</h3>
        <p class="guide-pillar-desc">${p.desc}</p>
      </article>
    `
    )
    .join('');

  const stepsHtml = copy.steps
    .map((step) => {
      const done = Boolean(stepDone[step.key]);
      return `
      <div class="guide-setup-item ${done ? 'is-done' : ''}">
        <div class="guide-setup-left">
          <span class="guide-setup-badge">${done ? ICONS.check : step.num}</span>
          <div class="guide-setup-text">
            <strong>${step.title}</strong>
            <span>${step.desc}</span>
          </div>
        </div>
        ${
          done
            ? `<span class="guide-done-pill">${copy.doneLabel}</span>`
            : `<button type="button" class="btn btn-xs btn-secondary btn-rounded" data-guide-action="${step.action}">${step.cta}</button>`
        }
      </div>
    `;
    })
    .join('');

  const trustHtml = copy.trust
    .map(
      (item) => `
      <span class="guide-trust-pill">
        <span class="icon-slot">${ICONS[item.icon] || ICONS.check}</span>
        <span>${item.text}</span>
      </span>
    `
    )
    .join('');

  container.innerHTML = `
    <div class="guide-stack">
      <section class="panel guide-hero">
        <div class="guide-hero-copy">
          <span class="welcome-kicker">${copy.heroBadge}</span>
          <h2 class="guide-hero-title">${copy.heroTitle}</h2>
          <p class="guide-hero-sub">${copy.heroSub}</p>
          <div class="guide-hero-actions">
            <button type="button" class="btn btn-primary btn-rounded" data-guide-action="${copy.ctaPrimaryAction}">
              <span class="icon-slot" style="width:15px;height:15px;">${ICONS[copy.ctaPrimaryIcon]}</span>
              <span>${copy.ctaPrimary}</span>
            </button>
            <button type="button" class="btn btn-secondary btn-rounded" data-guide-action="${copy.ctaSecondaryAction}">
              <span class="icon-slot" style="width:15px;height:15px;">${ICONS[copy.ctaSecondaryIcon]}</span>
              <span>${copy.ctaSecondary}</span>
            </button>
          </div>
        </div>
        <div class="guide-hero-hud" aria-hidden="true">
          ${hudHtml}
        </div>
      </section>

      <section class="guide-pillars-grid">
        ${pillarsHtml}
      </section>

      <section class="panel guide-setup-panel">
        <div class="guide-setup-head">
          <h3 class="guide-section-title">${copy.setupTitle}</h3>
          <span class="guide-setup-count ${completedCount === 3 ? 'is-complete' : ''}">${completedCount} / 3</span>
        </div>
        <div class="guide-setup-grid">
          ${stepsHtml}
        </div>
      </section>

      <div class="guide-trust-bar">
        ${trustHtml}
      </div>
    </div>
  `;
}
