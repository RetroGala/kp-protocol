# KP // PROTOCOL — Valorant Daily KP & Rank Tracker

Valorant dereceli maçlarında günlük **+25 KP (RR)** hedefini takvim üzerinde takip eden, hibrit (HenrikDev API + Manuel) çalışan açık kaynaklı web uygulaması.  
*Track your daily Valorant +25 RR goal on an interactive calendar with HenrikDev API sync, tilt protection, target rank planner, smart coaching insights, and shareable PNG reports.*

---

## Özellikler / Features

- **Aylık KP Takvimi (Monthly KP Calendar):** Günlük net KP değişimi, hedef durumu (🟢 ≥ +25 KP, 🟡 pozitif, 🔴 eksi, ⚠️ Stop-Loss) ve gelecek gün kilidi.
- **Hibrit API & Arşiv Senkronizasyonu:** HenrikDev API (`mmr-history`, `stored-mmr-history`, `stored-matches`, `v2/v4 match`) ile otomatik senkronizasyon, `404` işaretleme ve `429` rate-limit geri sayımlı otomatik devam.
- **Hedef Rank Planlayıcı (Target Rank Planner):** Mevcut KP'den hedef ranka kaç KP kaldığını ve günlük hedef / son 30 gün temposuyla tahmini aktif gün sayısını hesaplar.
- **Akıllı Koçluk İçgörüleri, Saat & Etiket Analizi:** Günün saat dilimlerine, haftanın günlerine ve maç etiketlerine (`Solo`, `Duo`, `5-Stack`, `Aim Sıcak`, `Odaklı`, `Yorgun`, `Tilt`) göre otomatik performans önerileri.
- **Paylaşılabilir Rapor Kartı (1200×675 PNG):** Discord / X'te paylaşmak için tek tıkla görsel özet kartı indirir.
- **Çoklu Hesap Profili (Main / Alt):** Üst bardan tek tıkla farklı Riot hesapları arasında geçiş.
- **Arka Plan Otomatik Kontrol + Bildirim + Discord Webhook:** Periyodik senkronizasyon, tarayıcı bildirimleri ve hedef tutunca Discord sunucusuna otomatik özet gönderimi.
- **TR / EN Dil Desteği:** Üst bardan anında Türkçe / İngilizce geçiş.

---

## Yerel Kurulum / Local Run

Harici paket gerekmez — yalnızca Python 3 yeterlidir (*no npm/build step required*).

```bash
python server.py
```
Tarayıcıda aç / Open: `http://localhost:5173` (veya Windows'ta `start.bat` dosyasına çift tıkla).

---

## Canlı Web Yayını / Cloud Deployment

Proje hem **Vercel** hem **Cloudflare Pages** için hazır serverless proxy dosyalarını içerir:

### Vercel
1. Repoyu GitHub'a yükle ve Vercel'de **Import Project** seç.
2. Root dizini bırak (`vercel.json` otomatik olarak `public/` klasörünü ve `/api/henrik/*` + `/api/discord-webhook` fonksiyonlarını eşler).
3. **Deploy** butonuna bas.

### Cloudflare Pages
1. Cloudflare Pages'te projeyi bağla.
2. **Build output directory** olarak `public` seç (build command boş bırakılabilir).
3. `functions/api/` altındaki Edge Functions otomatik olarak aktif olur.

---

## SaaS Bulut Altyapısı (Supabase PostgreSQL + RLS + Riot Sign-On)

- **Veritabanı & Kimlik Doğrulama (Supabase Auth + PostgreSQL):**
  - Şema ve Row Level Security (RLS) politikaları [0001_initial_saas_schema.sql](supabase/migrations/0001_initial_saas_schema.sql) içinde yer alır (`user_profiles`, `valorant_accounts`, `matches`).
  - `.env` veya Vercel/Cloudflare ortam değişkenlerine `SUPABASE_URL` ve `SUPABASE_PUBLISHABLE_KEY` tanımlandığında, kullanıcılar E-posta/Şifre veya Magic Link ile giriş yapıp tüm sezonlardaki maç geçmişini cihazlar arasında senkronize edebilir.
- **Riot Sign-On (RSO) OAuth2:**
  - `/api/auth/rso/login` ve `/api/auth/rso/callback` uç noktaları Python sunucusunda (`server.py`), Vercel'de (`api/rso.js`) ve Cloudflare Pages'te (`functions/api/auth/rso/*`) hazırdır.
  - [Riot Developer Portal](https://developer.riotgames.com/) üzerinden Production RSO onayı alındığında `RIOT_RSO_CLIENT_ID`, `RIOT_RSO_CLIENT_SECRET`, `RIOT_RSO_REDIRECT_URI` ve `RIOT_RSO_ACCOUNT_REGION` değerlerini eklemen yeterlidir.
