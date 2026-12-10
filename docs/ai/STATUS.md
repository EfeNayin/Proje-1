# Güncel durum

Doğrulama tarihi: 2026-12-10.
Bakılan main: `ee07f82e44134e30d80a42521214027a57d461a4` (`origin/main`, Görev 005 başlangıcında doğrulandı).
Bu bir tarihli özet; işe başlamadan GitHub durumu yeniden kontrol edilir. Bu dosya kendi commit'inin veya henüz oluşmamış merge'in SHA'sını içermez.

## Main ve önizleme

- PR #1–#8 birleşmiş: #5 Görev 001 (ortak belgeler), #6 Aures becerileri, #7 Görev 002 (coaching bayrakla gizli), #8 Görev 003 (Diet günlük arayüzü + History > Diet). Görev 003 için sahibin kabulü yalnız görünen Diet arayüzünü kapsar.
- Main'de antrenman kaydı, programlar/şablonlar, geçmiş, haftalık kas hacmi ve değerlendirme akışları bulunuyor.
- Ana navigasyon: Volume · History · Workout · Exercises · Diet. Profile başlıktan açılıyor; Research, Create program altında. Yuvarlak alt bar main'de.
- Diet: gerçek gün seçimi ve mevcut beslenme hedefleri. Yemek kaydı yok, halkalar ilerleme göstermiyor.
- Görev 003 (main'de, PR #8): Diet boş Meal journal + altta Add food + Mon–Sun seçici + tek Calories özeti; History'de Workouts · Diet anahtarı. Yemek kaydı altyapısı hâlâ yok: Left/Eaten, porsiyon düzenleme ve silme yalnız test verisiyle doğrulandı, uygulamada kayıt üretilmez. Ayrıntı: `docs/ai/tasks/003-diet-ui-ozgunlestirme.md`.
- Coaching: bayrakla gizli, varsayılan kapalı (`EXPO_PUBLIC_FEATURE_COACHING=1` ile açılır; Görev 002, main'de, PR #7). Yalnız derleme zamanı bayrağı; sunucu verisi ve backend aynı.
- Görev 005 (2026-12-10, `automation/005-mobil-hata-raporlama` dalında, bağımsız inceleme ve sahip kabulü bekliyor): yapılandırılabilir Sentry hata raporlama (`@sentry/react-native`). DSN yokken kapalı; DSN ve upload token henüz tanımlı değil, yani canlı raporlama etkin değil. Native SDK eklendiği için uygulama sürümü 1.0.1 (runtime 1.0.1): TestFlight Build 5 (runtime 1.0.0) bu kodu update olarak alamaz, yeni native build gerekir. Ayrıntı: `docs/ai/tasks/005-mobil-hata-raporlama.md`.
- PR #4 önizlemesi 23 Kasım'da TestFlight Aures `1.0.0 (5)` için yayımlandı (iOS update `01a2086d-55fe-78fd-a8cd-6214f0b5258a`, kanal `testflight-staging`, runtime `1.0.0`). Efe önizlemenin düzgün göründüğünü bildirdi. VoiceOver, gerçek Dynamic Type ve gece yarısı/arka plan dönüşü denenmiş sayılmaz. Bu önizleme sonraki kodun kanıtı değildir.
- PR #4 kodunda controller kontrolleri (typecheck, lint, 109 ilgili test, diff) ve bağımsız inceleme geçmişti; tarayıcı kontrolü 320/390 px'te yapıldı, fiziksel telefon kanıtı değildir.

## Notlar

- Yerel iOS export yalnız JavaScript paketlemedir; native build veya telefon kontrolü değildir.
- Ayrıntılı test sayıları ve eski adım kayıtları için `docs/archive/PROJE_1_CODEX_INCELEME.md` (tarihsel; güncel doğruluk için GitHub ve gerçek dosyalara bakılır).

## Son kontrol edilen eksikler

- Yemek araması/kaydı, günlük tüketim toplamları ve FatSecret entegrasyonu yok. FatSecret/Türkiye seçildi; API erişimi ve koşulları ayrıca doğrulanmalı.
- Crash raporlama kodda var (Görev 005, birleşmedi, etkin değil); ürün analitiği ve i18n altyapısı yok. Ekranların çoğu İngilizce; Research içeriği Türkçe.
- Hedef/deneyim odaklı kişiselleştiren başlangıç akışı yok; sosyal giriş onboarding'i var.
- Ödeme/paywall ve bildirimler yok. Bunlar ücretsiz erken testin ön koşulu sayılmadı.
- Egzersiz medyası ve anatomik model işi ertelendi; tamamlanmış sayılmaz.
- Render repo tanımı `plan: free`; canlı hizmetin planı buradan kesinleşmez.

## Önerilen sıra — Efe onayına tabi

Crash raporlama (Görev 005) kabulü → ölçüm/dil → kişiselleştirme → gerçek yemek kaydı ve ortak özet. Ödeme ve fotoğrafla kayıt sonraki değerlendirmedir. Bu sıradaki işlerin başlaması onaylanmadı; her biri ayrı görev ve ayrı başlangıç onayı gerektirir.
