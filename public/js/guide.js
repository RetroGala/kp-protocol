// Interactive "Ne İşe Yarıyor?" / "How It Works" Guide View Renderer.

import { getLang } from './i18n.js';
import { ICONS } from './icons.js';

function copyForLang(isTr, hasRiot) {
  if (isTr) {
    return {
      heroBadge: '30 GÜNLÜK +25 KP PROTOKOLÜ • REHBER',
      heroTitle: 'Tracker.gg sadece geçmişi gösterir — KP // PROTOCOL seni her gün hedefine taşır.',
      heroSub:
        'Valorant derecelide tilt olup eksiye düşmeni engelleyen günlük +25 KP disiplini, Stop-Loss koruması, hedef rank geri sayımı ve site kapalıyken bile çalışan 3 dakikalık Discord bildirim sistemi.',
      ctaWatchIntro: '30g Tanıtımı İzle',
      ctaStartNow: hasRiot ? 'Ayarları & API’yi Yönet' : 'Hemen Riot ID Bağla',
      ctaGoCal: 'Takvime Git',

      stepsTitle: '4 Adımda Nasıl Çalışır?',
      stepsSub: 'Kurulum 30 saniye sürer — sonrasında tüm dereceli maçların otomatik olarak işlenir.',
      steps: [
        {
          num: '01',
          tone: 'red',
          icon: 'sync',
          title: 'Riot ID’ni Bağla & Maçları Çek',
          desc: 'Riot ID#TAG ve bölgende tek tıkla HenrikDev API üzerinden son dereceli maçların, haritalar, ajanlar, K/D/A ve anlık Rank/KP durumun otomatik çekilir.',
        },
        {
          num: '02',
          tone: 'amber',
          icon: 'flame',
          title: 'Günlük +25 KP Hedefi & Stop-Loss',
          desc: 'Her gün net +25 KP hedefini tutturduğunda takvimde yeşil gün ve seri yazılır. Stop-Loss (-30 KP) sınırına inersen sistem tilt olmadan masadan kalkman için uyarır.',
        },
        {
          num: '03',
          tone: 'cyan',
          icon: 'target',
          title: 'Hedef Rank Geri Sayımı & Analitik',
          desc: 'Hedef rankına kalan KP ve gerçek günlük tempona göre tahmini kaç gün kaldığı hesaplanır. Hangi saatte, haritada ve maç sırasında düştüğünü görürsün.',
        },
        {
          num: '04',
          tone: 'emerald',
          icon: 'bell',
          title: 'Bulut, Ekip Ligi & Kapalıyken Discord',
          desc: 'Discord veya Google ile bulutu açtığında tüm geçmişin kalıcı saklanır. Ücretsiz kendi API anahtarını eklersen site kapalıyken bile her 3 dakikada Discord’a rapor gelir.',
        },
      ],

      modulesTitle: 'Sitedeki Modüller',
      modulesSub: 'Her bölüm, rastgele maç atmak yerine ölçülebilir bir rank planına uyman için tasarlandı.',
      modules: [
        {
          tone: 'red',
          icon: 'calendar',
          title: 'Takvim & Günlük Disiplin',
          desc: 'Ayın her gününü net +KP performansına göre renk kodlu gör ve gün bazlı maç kartlarını incele.',
          bullets: [
            'Yeşil (+25 KP hedefi tamam), Amber (+KP), Kırmızı (eksi / Stop-Loss)',
            'Harita arka planlı maç kartları, K/D/A ve anlık KP değişimi',
            'Duo, Solo, Odaklı veya Tilt gibi tek tık etiketler ve maç notu',
          ],
          action: 'go-calendar',
          cta: 'Takvimi Aç',
        },
        {
          tone: 'cyan',
          icon: 'target',
          title: 'Hedef Rank Planlayıcı',
          desc: 'Bulunduğun ranktan ulaşmak istediğin ranka giden yolu somut gün ve KP hesabına çevirir.',
          bullets: [
            'Mevcut Rank & KP yalnızca Riot API üzerinden doğru biçimde güncellenir',
            '3 sütunlu görsel hedef rank seçici ile anında kalan KP hesabı',
            'Gerçek günlük +KP hızına göre hedefe tahmini gün geri sayımı',
          ],
          action: 'go-calendar',
          cta: 'Planlayıcıyı Gör',
        },
        {
          tone: 'amber',
          icon: 'chart',
          title: 'Analitik, Oturum Yorgunluğu & Koç',
          desc: 'Sadece toplam WR değil, seni yukarı veya aşağı çeken alışkanlıkları ortaya çıkarır.',
          bullets: [
            'Genel & Grafik: Kümülatif / günlük KP eğrisi ve 1., 2., 3., 4.+ maç yorgunluğu',
            'Harita & Ajan: En çok KP kazandıran harita, ajan ve rol kırılımı',
            'Koç & Alışkanlıklar: En verimli saat dilimi, gün ve paylaşılabilir KP Kartı',
          ],
          action: 'go-analytics',
          cta: 'Analitiğe Git',
        },
        {
          tone: 'emerald',
          icon: 'bell',
          title: 'Kişisel API & 3 Dk Otomatik Kontrol',
          desc: 'Kendi ücretsiz HenrikDev API anahtarını girerek paylaşımlı limitleri tamamen kaldırırsın.',
          bullets: [
            'HenrikDev Dashboard üzerinden Discord girişi ile ~30 saniyede ücretsiz alınır',
            'Her 3 dakikada bir arka plan senkronizasyonu otomatik açılır',
            'Maç bitimi, hedef tamamlanma ve Stop-Loss uyarıları site kapalıyken Discord’a gider',
          ],
          action: 'open-api-wizard',
          cta: '30sn Rehberle Bağla',
        },
        {
          tone: 'blue',
          icon: 'cloud',
          title: 'Bulut Hesabı & Çoklu Profil',
          desc: 'HenrikDev geçmiş penceresi kapansa bile oynadığın tüm maçlar kendi hesabında kalır.',
          bullets: [
            'Supabase PostgreSQL üzerinde kalıcı veri ve cihazlar arası anlık senkronizasyon',
            'Main, Alt veya Solo hesapların için bağımsız çoklu profil yönetimi',
            'Discord, Google veya e-posta ile giriş ve tek tık JSON yedek indirme',
          ],
          action: 'open-cloud',
          cta: 'Bulut Hesabını Aç',
        },
        {
          tone: 'purple',
          icon: 'users',
          title: 'Ekip (Squad) Ligi, Rozetler & Doğrulama',
          desc: 'Arkadaşlarınla rekabet et ve herkese açık profilinle En Aktif İlk 10 listesinde yer al.',
          bullets: [
            'Davet koduyla ekip kur, haftalık net +KP ve seri sıralamasında yarış',
            '30 Günlük Protokol rozetleri (yalnızca siteye katılımından sonraki günlerde sayılır)',
            'Oyun içi Oyuncu Kartı doğrulaması ile başkasının ID’ni kullanmasını kesin engeller',
          ],
          action: 'go-squad',
          cta: 'Ekip & Profile Git',
        },
      ],

      compareTitle: 'Kullanım Modları Karşılaştırması',
      compareSub: 'Hemen ücretsiz deneyebilir, bulut ve kendi ücretsiz API anahtarınla tüm otomasyonu açabilirsin.',
      currentBadge: 'Aktif Modun',
      recommendedBadge: 'Önerilen (Tam Ücretsiz)',
      tiers: [
        {
          id: 'guest',
          name: '1. Misafir Modu',
          sub: 'Kayıt olmadan anında test et',
          items: [
            { ok: true, text: 'Riot ID ile maç çekme, Takvim & Analitik' },
            { ok: true, text: 'Tarayıcıda (LocalStorage) geçici saklama' },
            { ok: false, text: 'Paylaşımlı API limiti & yalnızca manuel yenileme' },
            { ok: false, text: 'Ekip Ligi, Bulut yedek ve kapalıyken Discord kapalı' },
          ],
          action: hasRiot ? 'go-calendar' : 'start-now',
          cta: hasRiot ? 'Takvime Dön' : 'Riot ID ile Dene',
          ctaStyle: 'btn-ghost',
        },
        {
          id: 'cloud',
          name: '2. Bulut Hesabı',
          sub: 'Discord / Google / E-posta',
          items: [
            { ok: true, text: 'Tüm maç geçmişi ömür boyu kalıcı saklanır' },
            { ok: true, text: 'Çoklu cihaz senkronizasyonu & çoklu profil' },
            { ok: true, text: 'Ekip (Squad) Ligi, Rozetler & İlk 10 doğrulaması' },
            { ok: false, text: 'Kendi API anahtarın yoksa 3 dk kapalı Discord kapalıdır' },
          ],
          action: 'open-cloud',
          cta: 'Bulut Hesabını Yönet',
          ctaStyle: 'btn-secondary',
        },
        {
          id: 'pro',
          name: '3. Bulut + Kendi API Anahtarın',
          sub: 'En yüksek hız ve tam otomasyon',
          items: [
            { ok: true, text: 'Bulut hesabındaki tüm özellikler (kalıcı geçmiş + Ekip)' },
            { ok: true, text: 'Kişisel hızlı API kotası — bekleme / limit sürtünmesi yok' },
            { ok: true, text: '3 dakikada bir otomatik arka plan maç kontrolü' },
            { ok: true, text: 'Site kapalıyken bile her maç / hedef / Tilt’te Discord raporu' },
          ],
          action: 'open-api-wizard',
          cta: '30sn Rehberle Anahtar Bağla',
          ctaStyle: 'btn-primary',
        },
      ],

      faqTitle: 'Sıkça Sorulan Sorular',
      faqSub: 'Güvenlik, API anahtarı, Discord bildirimleri ve doğrulama hakkında en çok sorulanlar.',
      faqs: [
        {
          q: 'Riot hesabımın şifresini girmem gerekiyor mu?',
          a: 'Hayır. Hiçbir şekilde Riot şifresi istenmez. Yalnızca herkese açık Riot ID#TAG ve bölgen üzerinden HenrikDev Valorant API aracılığıyla dereceli maç geçmişin okunur.',
        },
        {
          q: 'Kendi ücretsiz HenrikDev API anahtarımı nasıl alırım?',
          a: 'Üstteki "30sn Rehberle Bağla" penceresini aç: (1) HenrikDev Discord sunucusuna katılıp Discord ile panele gir, (2) Ücretsiz "Basic" anahtarı seçip Generate Key’e bas ve HDEV-... kodunu kopyala, (3) Kutuya yapıştırıp Doğrula’ya bas. Bu anahtar yalnızca herkese açık maç geçmişini okur; Riot şifrene erişmez.',
        },
        {
          q: 'Tarayıcıyı kapatsam bile Discord bildirimi gerçekten geliyor mu?',
          a: 'Evet. Bulut hesabınla giriş yaptıktan sonra Ayarlar’dan kendi ücretsiz HenrikDev API anahtarını, Discord Webhook adresini ve 3 dakikalık Arka Plan Otomatik Kontrolü kaydettiğinde sunucu tarafı cron görevimiz her 3 dakikada bir yeni maçlarını kontrol edip Discord kanalına mesaj gönderir.',
        },
        {
          q: 'Başkası benim veya bir yayıncının Riot ID’sini girip En Aktif İlk 10’a çıkabilir mi?',
          a: 'Hayır. Herkese açık profil yayınlama ve En Aktif İlk 10 listesi Riot Hesap Doğrulaması ister. Sistem sana özel bir Valorant Oyuncu Kartı seçmeni ister; kartı oyun içinde takıp doğrulamadan profilin kamuya açılmaz ve ID kalıcı olarak senin bulut hesabına kilitlenir.',
        },
        {
          q: '1 yıl sonra eski maçlarım silinir mi?',
          a: 'Bulut hesabınla giriş yaptıysan her senkronize edilen maç Supabase PostgreSQL veritabanına kalıcı kaydedilir; API tarafında zamanla eski maçlar düşse bile senin KP // PROTOCOL geçmişin silinmez. Misafir modunda veriler yalnızca tarayıcı önbelleğinde tutulur.',
        },
        {
          q: 'Daha önce biri benim ID’mle siteye baktıysa rozet ilerlemem bozulur mu?',
          a: 'Hayır. 30 Günlük Protokol rozetleri yalnızca hesabını açtığın günden sonraki maçları sayar. Eğer daha önce biri ID’nle ilerleme başlattıysa bile Riot kart doğrulamasını tamamladıktan sonra "İlerlemeyi Sıfırdan Başlat" seçeneğini kullanabilirsin.',
        },
      ],
    };
  }

  return {
    heroBadge: '30-DAY +25 RR PROTOCOL • GUIDE',
    heroTitle: 'Tracker.gg only shows the past — KP // PROTOCOL guides your climb every day.',
    heroSub:
      'Daily +25 RR discipline that stops tilt before it wrecks your rank, live Stop-Loss protection, target rank countdown in days, and 3-minute Discord alerts that work even when the tab is closed.',
    ctaWatchIntro: 'Watch 30d Intro',
    ctaStartNow: hasRiot ? 'Manage Settings & API' : 'Connect Riot ID Now',
    ctaGoCal: 'Go to Calendar',

    stepsTitle: 'How It Works in 4 Steps',
    stepsSub: 'Setup takes 30 seconds — after that, every competitive match flows in automatically.',
    steps: [
      {
        num: '01',
        tone: 'red',
        icon: 'sync',
        title: 'Connect Riot ID & Pull Matches',
        desc: 'Enter your Riot ID#TAG and region to pull competitive matches, maps, agents, K/D/A, and current Rank/RR automatically via HenrikDev API.',
      },
      {
        num: '02',
        tone: 'amber',
        icon: 'flame',
        title: 'Daily +25 RR Goal & Stop-Loss',
        desc: 'Hit +25 net RR to lock a green day and grow your streak. Drop to your Stop-Loss (-30 RR) and Tilt Guard warns you to step away before losing more.',
      },
      {
        num: '03',
        tone: 'cyan',
        icon: 'target',
        title: 'Target Rank Countdown & Analytics',
        desc: 'See remaining RR and realistic days left to your target rank based on your actual daily pace, plus session fatigue, map/agent winrates, and best hours.',
      },
      {
        num: '04',
        tone: 'emerald',
        icon: 'bell',
        title: 'Cloud, Squad League & Offline Discord',
        desc: 'Sign in with Discord or Google to store match history forever. Add your free personal API key for 3-minute background checks and Discord alerts even offline.',
      },
    ],

    modulesTitle: 'Core Modules Inside KP // PROTOCOL',
    modulesSub: 'Every panel turns unstructured ranked grinding into an actionable daily system.',
    modules: [
      {
        tone: 'red',
        icon: 'calendar',
        title: 'Calendar & Daily Discipline',
        desc: 'See every day of the month color-coded by net RR and inspect full match breakdowns.',
        bullets: [
          'Green (+25 RR goal hit), Amber (positive RR), Red (negative / Stop-Loss)',
          'Map artwork match cards with scoreline, K/D/A, and exact RR delta',
          'One-click Duo, Solo, Focused, or Tilted mood tags and personal match notes',
        ],
        action: 'go-calendar',
        cta: 'Open Calendar',
      },
      {
        tone: 'cyan',
        icon: 'target',
        title: 'Target Rank Planner',
        desc: 'Turns the gap between your current tier and dream rank into a daily RR pace target.',
        bullets: [
          'Current Rank & RR stay accurate via read-only Riot API synchronization',
          'Visual 3-column Valorant Rank Picker with instant remaining RR math',
          'Live ETA countdown in days driven by your real average daily RR',
        ],
        action: 'go-calendar',
        cta: 'View Planner',
      },
      {
        tone: 'amber',
        icon: 'chart',
        title: 'Analytics, Session Fatigue & Coach',
        desc: 'Uncovers the habits lifting or dragging down your climb beyond basic winrate.',
        bullets: [
          'Overview & Chart: Cumulative/daily RR curves and 1st/2nd/3rd/4th+ match fatigue',
          'Maps & Agents: Top RR-gaining maps, agents, and role distribution',
          'Coach & Habits: Best hour/weekday coaching insights + shareable KP Card PNG',
        ],
        action: 'go-analytics',
        cta: 'Open Analytics',
      },
      {
        tone: 'emerald',
        icon: 'bell',
        title: 'Personal API Key & 3-Min Auto-Sync',
        desc: 'Add your own free HenrikDev API key to remove shared rate limits completely.',
        bullets: [
          'Free in ~30 seconds via Discord login on the HenrikDev Dashboard',
          'Unlocks automatic background checks every 3 minutes',
          'Sends Discord Webhook match summaries, goal hits, and Tilt alerts even offline',
        ],
        action: 'open-api-wizard',
        cta: 'Connect in 30s Guide',
      },
      {
        tone: 'blue',
        icon: 'cloud',
        title: 'Cloud Storage & Multi-Profile',
        desc: 'Keep every tracked match permanently, even long after Riot/API history windows expire.',
        bullets: [
          'Permanent Supabase PostgreSQL backup with cross-device sync',
          'Separate Main, Alt, or Solo Grind profiles inside one account',
          'Sign in with Discord, Google, or email + instant JSON backup export',
        ],
        action: 'open-cloud',
        cta: 'Manage Cloud Account',
      },
      {
        tone: 'purple',
        icon: 'users',
        title: 'Squad League, Badges & Verification',
        desc: 'Compete with friends weekly and earn a verified spot on the Top 10 Active Players board.',
        bullets: [
          'Create or join private Squads with an invite code and compete weekly',
          '30-Day Protocol challenge badges (counted strictly from your join date)',
          'In-game Riot Player Card verification stops anyone from spoofing your ID',
        ],
        action: 'go-squad',
        cta: 'Open Squad & Profile',
      },
    ],

    compareTitle: 'Usage Modes Compared',
    compareSub: 'Try instantly without signing up, then unlock permanent cloud storage and 3-minute offline alerts for free.',
    currentBadge: 'Active Mode',
    recommendedBadge: 'Recommended (100% Free)',
    tiers: [
      {
        id: 'guest',
        name: '1. Guest Mode',
        sub: 'Instant trial, no account needed',
        items: [
          { ok: true, text: 'Pull matches by Riot ID, full Calendar & Analytics' },
          { ok: true, text: 'Local browser storage on this device' },
          { ok: false, text: 'Shared API rate limit & manual refresh only' },
          { ok: false, text: 'No Cloud history, Squad League, or offline Discord alerts' },
        ],
        action: hasRiot ? 'go-calendar' : 'start-now',
        cta: hasRiot ? 'Back to Calendar' : 'Try with Riot ID',
        ctaStyle: 'btn-ghost',
      },
      {
        id: 'cloud',
        name: '2. Cloud Account',
        sub: 'Discord / Google / Email',
        items: [
          { ok: true, text: 'Match history stored permanently in Supabase Cloud' },
          { ok: true, text: 'Cross-device sync & multiple Main/Alt profiles' },
          { ok: true, text: 'Squad League, 30-Day Badges & Verified Top 10' },
          { ok: false, text: '3-min offline Discord alerts require a personal API key' },
        ],
        action: 'open-cloud',
        cta: 'Manage Cloud',
        ctaStyle: 'btn-secondary',
      },
      {
        id: 'pro',
        name: '3. Cloud + Personal API Key',
        sub: 'Fastest sync & full offline automation',
        items: [
          { ok: true, text: 'Everything in Cloud (permanent history + Squads)' },
          { ok: true, text: 'Dedicated personal API quota — zero shared throttling' },
          { ok: true, text: 'Automatic 3-minute background match monitoring' },
          { ok: true, text: 'Instant Discord reports per match / goal / Tilt even offline' },
        ],
        action: 'open-api-wizard',
        cta: 'Add Key with 30s Guide',
        ctaStyle: 'btn-primary',
      },
    ],

    faqTitle: 'Frequently Asked Questions',
    faqSub: 'Key answers about safety, API keys, offline Discord alerts, and account verification.',
    faqs: [
      {
        q: 'Do I ever need to enter my Riot password?',
        a: 'Never. KP // PROTOCOL only reads public competitive match history using your Riot ID#TAG and region via the HenrikDev Valorant API.',
      },
      {
        q: 'How do I get my own free HenrikDev API key?',
        a: 'Open the 30-second visual guide: (1) Join the HenrikDev Discord server and sign in on the dashboard with Discord, (2) Choose the free "Basic" key tier, click Generate Key, and copy the HDEV-... code, (3) Paste and click Verify. It only reads public match history and never touches your Riot password.',
      },
      {
        q: 'Do Discord notifications really work when the browser is closed?',
        a: 'Yes. Once you sign into Cloud and save your personal HenrikDev API key, Discord Webhook URL, and 3-minute Auto-Sync in Settings, our backend cron checks for finished competitive matches every 3 minutes and posts directly to your Discord channel.',
      },
      {
        q: 'Can someone else enter my Riot ID (or a pro player ID) to enter the Top 10?',
        a: 'No. Publishing a public profile and appearing in the Top 10 Active Players requires Riot ownership verification. You equip a randomly assigned Valorant Player Card in-game to prove ownership, locking that Riot ID to your cloud account.',
      },
      {
        q: 'Will my matches disappear after a year?',
        a: 'With a Cloud account, every synced match is permanently saved in Supabase PostgreSQL — even after HenrikDev’s recent-match window moves on. Guest mode relies only on your browser storage.',
      },
      {
        q: 'What if someone looked up my Riot ID before I joined?',
        a: '30-Day Protocol badges only count matches after your signup timestamp, and once you verify Riot ownership in-game you can reset challenge progress to start cleanly from scratch.',
      },
    ],
  };
}

export function renderGuideView({ container, profile, user, hasPersonalApi }) {
  if (!container) return;
  const isTr = getLang() === 'tr';
  const hasRiot = Boolean(profile?.settings?.riotName && profile?.settings?.riotTag);
  const copy = copyForLang(isTr, hasRiot);
  const activeTier = user && hasPersonalApi ? 'pro' : user ? 'cloud' : 'guest';

  const stepsHtml = copy.steps
    .map(
      (step) => `
      <article class="guide-step-card is-${step.tone}">
        <div class="guide-step-top">
          <span class="guide-step-num">${step.num}</span>
          <span class="guide-step-icon is-${step.tone}">
            <span class="icon-slot">${ICONS[step.icon] || ICONS.sparkles}</span>
          </span>
        </div>
        <h4 class="guide-step-title">${step.title}</h4>
        <p class="guide-step-desc">${step.desc}</p>
      </article>
    `
    )
    .join('');

  const modulesHtml = copy.modules
    .map(
      (mod) => `
      <article class="guide-module-card">
        <div class="guide-module-head">
          <span class="guide-step-icon is-${mod.tone}">
            <span class="icon-slot">${ICONS[mod.icon] || ICONS.sparkles}</span>
          </span>
          <h4 class="guide-module-title">${mod.title}</h4>
        </div>
        <p class="guide-module-desc">${mod.desc}</p>
        <ul class="guide-module-bullets">
          ${mod.bullets.map((b) => `<li>${b}</li>`).join('')}
        </ul>
        <button type="button" class="btn btn-sm btn-secondary guide-module-btn" data-guide-action="${mod.action}">
          <span>${mod.cta}</span>
          <span class="icon-slot" style="width:14px;height:14px;">${ICONS.chevronRight}</span>
        </button>
      </article>
    `
    )
    .join('');

  const tiersHtml = copy.tiers
    .map((tier) => {
      const isCurrent = tier.id === activeTier;
      const isRecommended = tier.id === 'pro';
      return `
      <article class="guide-tier-card ${isCurrent ? 'is-current' : ''} ${isRecommended ? 'is-recommended' : ''}">
        <div class="guide-tier-badges">
          ${isCurrent ? `<span class="guide-badge is-current">${copy.currentBadge}</span>` : ''}
          ${isRecommended ? `<span class="guide-badge is-recommended">${copy.recommendedBadge}</span>` : ''}
        </div>
        <h4 class="guide-tier-name">${tier.name}</h4>
        <p class="guide-tier-sub">${tier.sub}</p>
        <ul class="guide-tier-list">
          ${tier.items
            .map(
              (item) => `
            <li class="${item.ok ? 'is-ok' : 'is-no'}">
              <span class="guide-tier-mark">${item.ok ? ICONS.check : ICONS.close}</span>
              <span>${item.text}</span>
            </li>
          `
            )
            .join('')}
        </ul>
        <button type="button" class="btn btn-sm ${tier.ctaStyle} guide-tier-btn" data-guide-action="${tier.action}">
          <span>${tier.cta}</span>
        </button>
      </article>
    `;
    })
    .join('');

  const faqsHtml = copy.faqs
    .map(
      (faq, idx) => `
      <details class="guide-faq-item" ${idx === 0 ? 'open' : ''}>
        <summary class="guide-faq-summary">
          <span>${faq.q}</span>
          <span class="icon-slot guide-faq-chevron">${ICONS.chevronDown}</span>
        </summary>
        <p class="guide-faq-answer">${faq.a}</p>
      </details>
    `
    )
    .join('');

  container.innerHTML = `
    <div class="guide-stack">
      <section class="panel guide-hero">
        <div class="guide-hero-copy">
          <span class="welcome-badge">${copy.heroBadge}</span>
          <h2 class="guide-hero-title">${copy.heroTitle}</h2>
          <p class="guide-hero-sub">${copy.heroSub}</p>
        </div>
        <div class="guide-hero-actions">
          <button type="button" class="btn btn-primary btn-rounded" data-guide-action="watch-intro">
            <span class="icon-slot">${ICONS.sparkles}</span>
            <span>${copy.ctaWatchIntro}</span>
          </button>
          <button type="button" class="btn btn-secondary btn-rounded" data-guide-action="${hasRiot ? 'open-settings' : 'start-now'}">
            <span class="icon-slot">${hasRiot ? ICONS.settings : ICONS.sync}</span>
            <span>${copy.ctaStartNow}</span>
          </button>
          <button type="button" class="btn btn-ghost btn-rounded" data-guide-action="go-calendar">
            <span class="icon-slot">${ICONS.calendar}</span>
            <span>${copy.ctaGoCal}</span>
          </button>
        </div>
      </section>

      <section class="guide-section">
        <div class="guide-section-head">
          <h3 class="guide-section-title">${copy.stepsTitle}</h3>
          <p class="guide-section-sub">${copy.stepsSub}</p>
        </div>
        <div class="guide-steps-grid">${stepsHtml}</div>
      </section>

      <section class="guide-section">
        <div class="guide-section-head">
          <h3 class="guide-section-title">${copy.modulesTitle}</h3>
          <p class="guide-section-sub">${copy.modulesSub}</p>
        </div>
        <div class="guide-modules-grid">${modulesHtml}</div>
      </section>

      <section class="guide-section">
        <div class="guide-section-head">
          <h3 class="guide-section-title">${copy.compareTitle}</h3>
          <p class="guide-section-sub">${copy.compareSub}</p>
        </div>
        <div class="guide-tier-grid">${tiersHtml}</div>
      </section>

      <section class="guide-section">
        <div class="guide-section-head">
          <h3 class="guide-section-title">${copy.faqTitle}</h3>
          <p class="guide-section-sub">${copy.faqSub}</p>
        </div>
        <div class="guide-faq-grid">${faqsHtml}</div>
      </section>
    </div>
  `;
}
