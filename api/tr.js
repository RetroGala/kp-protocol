// Localized Turkish entry page for Google Search hreflang (/tr)
// Serves the exact same PROTOCOL // RR app with Turkish <head> SEO metadata and initial lang='tr'.

import fs from 'node:fs';
import path from 'node:path';

let cachedTrHtml = '';

function buildTurkishHtml() {
  if (cachedTrHtml) return cachedTrHtml;
  const htmlPath = path.join(process.cwd(), 'public', 'index.html');
  let html = fs.readFileSync(htmlPath, 'utf8');

  html = html.replace('<html lang="en">', '<html lang="tr">');
  html = html.replace(
    '<meta charset="UTF-8" />',
    '<meta charset="UTF-8" />\n  <base href="/" />\n  <script>window.__INITIAL_LANG__="tr";</script>'
  );
  html = html.replace(
    /<title>[\s\S]*?<\/title>/,
    '<title>Protocol RR — Valorant Günlük KP &amp; Stop-Loss Takipçisi</title>'
  );
  html = html.replace(
    /<meta name="description" content="[^"]*" \/>/,
    '<meta name="description" content="Protocol RR ile kötü günlerde eskisi kadar KP kaybetme. Valorant günlük dereceli takvimi, Stop-Loss uyarısı, 30 günlük gerçek tempo, Harita &amp; Ajan analitiği ve 1 dk çevrimdışı Discord özeti." />'
  );
  html = html.replace(
    '<link rel="canonical" href="https://protocolrr.com/" />',
    '<link rel="canonical" href="https://protocolrr.com/tr" />'
  );
  html = html.replace(
    '<meta property="og:locale" content="en_US" />',
    '<meta property="og:locale" content="tr_TR" />'
  );
  html = html.replace(
    '<meta property="og:locale:alternate" content="tr_TR" />',
    '<meta property="og:locale:alternate" content="en_US" />'
  );
  html = html.replace(
    '<meta property="og:url" content="https://protocolrr.com/" />',
    '<meta property="og:url" content="https://protocolrr.com/tr" />'
  );
  html = html.replace(
    /<meta property="og:title" content="[^"]*" \/>/,
    '<meta property="og:title" content="Protocol RR — Valorant Günlük KP &amp; Stop-Loss Takipçisi" />'
  );
  html = html.replace(
    /<meta property="og:description" content="[^"]*" \/>/,
    '<meta property="og:description" content="Protocol RR ile kötü günlerde eskisi kadar KP kaybetme. Günlük dereceli takvimi, Stop-Loss uyarısı, 30 günlük gerçek tempo, Harita &amp; Ajan analitiği ve 1 dk Discord özeti." />'
  );
  html = html.replace(
    /<meta name="twitter:title" content="[^"]*" \/>/,
    '<meta name="twitter:title" content="Protocol RR — Valorant Günlük KP &amp; Stop-Loss Takipçisi" />'
  );
  html = html.replace(
    /<meta name="twitter:description" content="[^"]*" \/>/,
    '<meta name="twitter:description" content="Kötü günlerde eskisi kadar KP kaybetme. Günlük dereceli takvimi, Stop-Loss uyarısı, 30 günlük gerçek tempo ve Discord özeti." />'
  );
  html = html.replace(
    'Stop losing extra RR on bad days.',
    'Kötü günlerde eskisi kadar KP kaybetme.'
  );
  html = html.replace(
    'Protocol RR tracks your daily Valorant calendar, Stop-Loss guard, and real 30-day pace — just enter your Riot ID.',
    'Protocol RR ile günlük Valorant KP takvimini, Stop-Loss sınırını ve son 30 günlük gerçek temponu gör — Riot ID’ni girmen yeterli.'
  );
  html = html.replace(
    'Fetch My Matches',
    'Maçlarımı Getir'
  );

  // Localize static shell, FAQ accordion & FAQPage JSON-LD for Turkish Google Search indexing
  const trReplacements = [
    ['>Calendar<', '>Takvim<'],
    ['>Analytics<', '>Analitik<'],
    ['>Squad &amp; Profile<', '>Ekip &amp; Profil<'],
    ['>How It Works<', '>Ne İşe Yarıyor?<'],
    ['>MONTHLY VP PRIZE<', '>AYLIK VP ÖDÜLÜ<'],
    [
      '1st Place: Battle Pass (1,000 VP) • Free entry for verified accounts',
      '1.ye Battle Pass (1.000 VP) • Ücretsiz katılım, sadece doğrulanmış hesaplar',
    ],
    ['>Join League →<', '>Lige Git →<'],
    ['>Discord Community<', '>Discord Topluluğu<'],
    ['>Feedback<', '>Geri Bildirim<'],
    ['>Privacy &amp; Rules<', '>Gizlilik &amp; Kurallar<'],
    [
      "Protocol RR isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Valorant and Riot Games are trademarks or registered trademarks of Riot Games, Inc.",
      "Protocol RR, Riot Games tarafından desteklenmez; Riot Games veya Valorant'ın resmi görüşlerini yansıtmaz. Valorant ve Riot Games, Riot Games, Inc.'in ticari markalarıdır.",
    ],
    ['Frequently Asked Questions', 'Sıkça Sorulan Sorular'],
    [
      'How do I track my daily Valorant RR (Rank Rating)?',
      'Valorant KP (RR) günlük olarak nasıl takip edilir?',
    ],
    [
      'Enter your Riot ID and Tag in Protocol RR to see your recent competitive matches on a daily calendar. Connect your free personal HenrikDev API key to auto-sync every minute, even while the site is closed.',
      'Protocol RR üzerinden Riot ID ve Tag bilginle son dereceli maçlarını günlük takvimde anında görürsün. Ücretsiz kişisel HenrikDev API anahtarını bağladığında maçların site kapalıyken bile her dakika otomatik senkronize olur.',
    ],
    [
      'How does Stop-Loss help you rank up in Valorant?',
      'Valorant\'ta rank atlamak için Stop-Loss ne işe yarar?',
    ],
    [
      'Queueing tilted during a losing streak can wipe out a week of RR gains in one night. Setting your own daily Stop-Loss limit reminds you when to stop so you lose less RR on bad days.',
      'Kaybetme serisinde mental bozulduğunda oynanan ekstra maçlar haftalık KP kazancını tek gecede silebilir. Kendi günlük Stop-Loss sınırını belirleyerek sınırına ulaştığında durmanı hatırlatır ve kötü günlerde eskisi kadar KP kaybetmeni engeller.',
    ],
    [
      'Is it safe? Do I need to enter my Riot Games password?',
      'Riot şifremi vermem gerekiyor mu, güvenli mi?',
    ],
    [
      'No, your Riot password is never requested. Match history is read using only your public Riot ID and Tag, and optional account ownership verification works without a password via your in-game player card.',
      'Hayır, Riot şifren asla istenmez. Maç geçmişin yalnızca herkese açık Riot ID ve Tag bilginle okunur; isteğe bağlı hesap sahipliği doğrulaması da oyun içi oyuncu kartı ile şifresiz yapılır.',
    ],
    [
      'How does the 30-day rank up pace estimate work?',
      '30 günlük rank atlama tahmini nasıl hesaplanır?',
    ],
    [
      'Instead of unrealistic promises, the planner calculates your actual net RR average over the last 30 days and estimates how long your target rank would take at your real current pace.',
      'Gerçekçi olmayan vaatler yerine son 30 gündeki gerçek net KP ortalamanı hesaplar ve hedef rankına mevcut temponla tahmini ne kadar sürede ulaşabileceğini gösterir.',
    ],
    [
      'How can I see my best Valorant maps, agents, and playing hours?',
      'Valorant en iyi harita, ajan ve oynama saatlerimi nasıl görürüm?',
    ],
    [
      'Open the Analytics tab to view season-based map win rates, agent and role performance, time-of-day and weekday win breakdowns, and habit insights in your local time.',
      'Analitik sekmesinde sezon bazlı harita kazanma oranlarını, ajan ve rol performansını, kendi yerel saatine göre en verimli oynama saatlerini ve gün bazlı istatistiklerini inceleyebilirsin.',
    ],
    [
      'How do offline Discord match and Stop-Loss alerts work?',
      'Site kapalıyken Discord maç ve Stop-Loss bildirimi nasıl çalışır?',
    ],
    [
      'Add your Discord Webhook URL and free personal API key in Settings. The server checks for new competitive matches every minute and sends match recaps, daily goal completions, and Stop-Loss warnings to your Discord channel.',
      'Ayarlar bölümünden Discord Webhook bağlantını ve ücretsiz kişisel API anahtarını eklediğinde sunucu her dakika yeni dereceli maçlarını kontrol eder; maç özetini, günlük hedefini ve Stop-Loss uyarısını otomatik olarak Discord kanalına gönderir.',
    ],
    [
      'How does Player Card verification work? Is my Riot account safe?',
      'Oyuncu Kartı ile hesap doğrulaması nasıl çalışır, hesabım güvende mi?',
    ],
    [
      'Your Riot password, email, or login code is never requested. You temporarily equip a free default Valorant player card and finish 1 short match (Deathmatch, Swiftplay, or Ranked) so Riot\'s public API reflects the change. Once verified, you can switch back immediately — the site has zero access or control over your account.',
      'Hesap doğrulaması için Riot şifren, e-postan veya giriş kodun asla istenmez. Sistem senden Valorant\'taki ücretsiz temel kartlardan birini seçip 1 kısa maç (Ölüm Kalım, Tam Gaz veya Dereceli) tamamlamanı ister; ardından Riot\'un herkese açık API\'sinden yalnızca kartının değiştiği kontrol edilir. Doğrulama bittiği anda eski kartına dönebilirsin — site hesabına hiçbir erişim veya işlem yetkisi almaz.',
    ],
    [
      'What is the Monthly Discipline League and is it free to join?',
      'Aylık Disiplin Ligi nedir, katılım ücretli mi?',
    ],
    [
      'The Monthly Discipline League is a free-to-enter, rank-independent monthly leaderboard for verified accounts. Points come purely from hitting daily goals, respecting your Stop-Loss limit, and staying consistent; tied scores are decided by a draw.',
      'Aylık Disiplin Ligi, oyuncu kartıyla doğrulanmış hesapların tamamen ücretsiz katılabildiği rank bağımsız bir sıralamadır. Puanlar sadece günlük hedef, Stop-Loss disiplini ve düzenli oyun üzerinden hesaplanır; puan eşitliğinde kazananlar arasında kura çekilir.',
    ],
  ];
  for (const [enText, trText] of trReplacements) {
    html = html.split(enText).join(trText);
  }

  cachedTrHtml = html;
  return html;
}

export default function handler(req, res) {
  try {
    const html = buildTurkishHtml();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    return res.status(200).send(html);
  } catch (err) {
    console.error('Failed to render /tr page:', err);
    return res.redirect(302, '/');
  }
}
