// Sleek, scannable "Ne İşe Yarıyor?" / "How It Works" Guide View Renderer.

import { getLang } from './i18n.js';
import { ICONS } from './icons.js';

function copyForLang(isTr, hasRiot) {
  if (isTr) {
    return {
      heroBadge: 'PROTOCOL // RR',
      heroTitle: 'Mentalin bozulduğunda gereksiz KP kaybetme.',
      heroSub:
        'Çoğu oyuncu rankını tek kötü maçta değil, mental bozulduktan sonra maça devam ettiği için kaybeder. PROTOCOL // RR nerede durman gerektiğini gösterir.',
      ctaPrimary: hasRiot ? 'Takvime Git' : 'Hemen Başla',
      ctaPrimaryAction: hasRiot ? 'go-calendar' : 'start-now',
      ctaPrimaryIcon: hasRiot ? 'calendar' : 'sync',
      ctaSecondary: hasRiot ? 'Analitiğe Git' : 'Bulutu Aç',
      ctaSecondaryAction: hasRiot ? 'go-analytics' : 'open-cloud',
      ctaSecondaryIcon: hasRiot ? 'chart' : 'cloud',

      hud: [
        { tone: 'red', val: '-30 KP', label: 'Stop-Loss', note: 'Kayıp büyümeden oturumu kapat' },
        { tone: 'emerald', val: '+25 KP', label: 'Günlük Hedef', note: 'Kârda kalıp masadan kalk' },
        { tone: 'amber', val: '2 dk', label: 'Otomatik Takip', note: 'Site kapalıyken bile Discord özeti' },
      ],

      pillars: [
        {
          tone: 'red',
          icon: 'shield',
          title: 'Mental Koruması',
          desc: 'Arka arkaya kayıpta mentalin kırıldığında seni uyarır; kötü bir oturumda eskisi kadar KP kaybetmeni engeller.',
        },
        {
          tone: 'cyan',
          icon: 'target',
          title: 'Gerçek 30 Günlük Tempo',
          desc: 'Hayali vaatler yerine son 30 gündeki gerçek performansına göre temponu, en iyi haritanı ve ajanını gösterir.',
        },
        {
          tone: 'emerald',
          icon: 'bell',
          title: 'Kapalıyken Bile 2 Dk Takip',
          desc: 'Tarayıcı kapalıyken her 2 dk yeni maçını çeker, Discord’a özet ve Stop-Loss bildirimi atar.',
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
    heroBadge: 'PROTOCOL // RR',
    heroTitle: 'Stop giving back RR after your mental drops.',
    heroSub:
      'Most players don\'t lose rank from one bad game — they lose it by queueing tilted. PROTOCOL // RR helps you track sessions and stop on time.',
    ctaPrimary: hasRiot ? 'Open Calendar' : 'Get Started',
    ctaPrimaryAction: hasRiot ? 'go-calendar' : 'start-now',
    ctaPrimaryIcon: hasRiot ? 'calendar' : 'sync',
    ctaSecondary: hasRiot ? 'Open Analytics' : 'Enable Cloud',
    ctaSecondaryAction: hasRiot ? 'go-analytics' : 'open-cloud',
    ctaSecondaryIcon: hasRiot ? 'chart' : 'cloud',

    hud: [
      { tone: 'red', val: '-30 RR', label: 'Stop-Loss', note: 'Cut bad sessions before tilt spirals' },
      { tone: 'emerald', val: '+25 RR', label: 'Daily Goal', note: 'Lock in gains & end on a high note' },
      { tone: 'amber', val: '2 min', label: 'Auto-Sync', note: 'Discord recaps even when closed' },
    ],

    pillars: [
      {
        tone: 'red',
        icon: 'shield',
        title: 'Tilt Guard & Stop-Loss',
        desc: 'Alerts you when a session turns south so you stop queueing tilted and lose less RR.',
      },
      {
        tone: 'cyan',
        icon: 'target',
        title: 'Real 30-Day Pace',
        desc: 'No unrealistic promises — tracks your actual last-30-day pace, best maps, and agents.',
      },
      {
        tone: 'emerald',
        icon: 'bell',
        title: '2-Min Offline Discord Sync',
        desc: 'Auto-syncs every 2 min even when closed and sends match & Stop-Loss recaps to Discord.',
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
