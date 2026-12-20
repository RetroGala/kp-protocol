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
    '<title>PROTOCOL // RR — Valorant Günlük KP &amp; Stop-Loss Takipçisi</title>'
  );
  html = html.replace(
    /<meta name="description" content="[^"]*" \/>/,
    '<meta name="description" content="Kötü günlerde eskisi kadar KP kaybetme. Valorant günlük dereceli takvimi, Stop-Loss uyarısı, 30 günlük gerçek tempo, Harita &amp; Ajan analitiği ve 1 dk çevrimdışı Discord özeti." />'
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
    '<meta property="og:title" content="PROTOCOL // RR — Valorant Günlük KP &amp; Stop-Loss Takipçisi" />'
  );
  html = html.replace(
    /<meta property="og:description" content="[^"]*" \/>/,
    '<meta property="og:description" content="Kötü günlerde eskisi kadar KP kaybetme. Günlük dereceli takvimi, Stop-Loss uyarısı, 30 günlük gerçek tempo, Harita &amp; Ajan analitiği ve 1 dk Discord özeti." />'
  );
  html = html.replace(
    /<meta name="twitter:title" content="[^"]*" \/>/,
    '<meta name="twitter:title" content="PROTOCOL // RR — Valorant Günlük KP &amp; Stop-Loss Takipçisi" />'
  );
  html = html.replace(
    /<meta name="twitter:description" content="[^"]*" \/>/,
    '<meta name="twitter:description" content="Kötü günlerde eskisi kadar KP kaybetme. Günlük dereceli takvimi, Stop-Loss uyarısı, 30 günlük gerçek tempo ve Discord özeti." />'
  );
  html = html.replace(
    'Lose less RR on bad days.',
    'Kötü günlerde eskisi kadar KP kaybetme.'
  );
  html = html.replace(
    'Enter your Riot ID to see your daily calendar, Stop-Loss limit, and real 30-day pace.',
    'Riot ID’ni gir; günlük takvimini, Stop-Loss sınırını ve son 30 günlük gerçek temponu gör.'
  );
  html = html.replace(
    'Fetch My Matches',
    'Maçlarımı Getir'
  );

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
