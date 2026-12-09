# Güncel durum

Doğrulama tarihi: 2026-12-02.
Bakılan main: `6f7b1531424ad1273f001f3e603caafc98932fbe` (`origin/main`, Görev 001 başlangıcında doğrulandı).
Bu bir tarihli özet; işe başlamadan GitHub durumu yeniden kontrol edilir. Bu dosya kendi commit'inin veya henüz oluşmamış merge'in SHA'sını içermez.

## Main ve önizleme

- PR #1, #2, #3 ve #4 birleşmiş. PR #4 (`94f43aac7b92ffda1bd6c1ce9bb988c1aebbdf85`) 2026-12-01'de squash merge ile main'e girdi; sonucu yukarıdaki main SHA'sı. Controller confirm-merge ve preflight geçti.
- Main'de antrenman kaydı, programlar/şablonlar, geçmiş, haftalık kas hacmi ve değerlendirme akışları bulunuyor.
- Ana navigasyon: Volume · History · Workout · Exercises · Diet. Profile başlıktan açılıyor; Research, Create program altında. Yuvarlak alt bar main'de.
- Diet: gerçek gün seçimi ve mevcut beslenme hedefleri. Yemek kaydı yok, halkalar ilerleme göstermiyor.
- Görev 003 (2026-12-09, `automation/003-diet-ui-ozgunlestirme` dalında, birleştirme ve telefon kontrolü bekliyor): Diet boş Meal journal + altta Add food + Mon–Sun seçici + tek Calories özeti; History'de Workouts · Diet anahtarı. Yemek kaydı altyapısı hâlâ yok: Left/Eaten, porsiyon düzenleme ve silme yalnız test verisiyle doğrulandı, uygulamada kayıt üretilmez. Ayrıntı: `docs/ai/tasks/003-diet-ui-ozgunlestirme.md`.
- Coaching: bayrakla gizli, varsayılan kapalı (`EXPO_PUBLIC_FEATURE_COACHING=1` ile açılır; Görev 002, 2026-12-09, `automation/002-coaching-gorunurlugu` dalında, birleştirme ve telefon kontrolü bekliyor). Yalnız derleme zamanı bayrağı; sunucu verisi ve backend aynı. Bu, ana dalda ancak PR birleşince geçerli olur.
- PR #4 önizlemesi 23 Kasım'da TestFlight Aures `1.0.0 (5)` için yayımlandı (iOS update `01a2086d-55fe-78fd-a8cd-6214f0b5258a`, kanal `testflight-staging`, runtime `1.0.0`). Efe önizlemenin düzgün göründüğünü bildirdi. VoiceOver, gerçek Dynamic Type ve gece yarısı/arka plan dönüşü denenmiş sayılmaz. Bu önizleme sonraki kodun kanıtı değildir.
- PR #4 kodunda controller kontrolleri (typecheck, lint, 109 ilgili test, diff) ve bağımsız inceleme geçmişti; tarayıcı kontrolü 320/390 px'te yapıldı, fiziksel telefon kanıtı değildir.

## Görev 001 (uygulandı, kabul bekliyor)

- Ortak belgeler `docs/ai/` altında; eski günlük ve iki cihaz kontrol kaydı `docs/archive/` altına değişmeden taşındı; kullanılmayan Expo şablon dosyaları ve boş kök metin dosyası kaldırıldı.
- Başlangıç onayı 2026-12-01'de verildi. Kod kabulü, birleştirme ve dağıtım ayrı kayıtlardır; henüz verilmedi.
- Yerel iOS export yalnız JavaScript paketlemedir; native build veya telefon kontrolü değildir.
- Ayrıntılı test sayıları ve eski adım kayıtları için `docs/archive/PROJE_1_CODEX_INCELEME.md` (tarihsel; güncel doğruluk için GitHub ve gerçek dosyalara bakılır).

## Son kontrol edilen eksikler

- Yemek araması/kaydı, günlük tüketim toplamları ve FatSecret entegrasyonu yok. FatSecret/Türkiye seçildi; API erişimi ve koşulları ayrıca doğrulanmalı.
- Crash raporlama, ürün analitiği ve i18n altyapısı yok. Ekranların çoğu İngilizce; Research içeriği Türkçe.
- Hedef/deneyim odaklı kişiselleştiren başlangıç akışı yok; sosyal giriş onboarding'i var.
- Ödeme/paywall ve bildirimler yok. Bunlar ücretsiz erken testin ön koşulu sayılmadı.
- Egzersiz medyası ve anatomik model işi ertelendi; tamamlanmış sayılmaz.
- Render repo tanımı `plan: free`; canlı hizmetin planı buradan kesinleşmez.

## Önerilen sıra — Efe onayına tabi

Görev 001 kabulü → görünürlük sadeleştirmesi → crash/ölçüm/dil → kişiselleştirme → gerçek yemek kaydı ve ortak özet. Ödeme ve fotoğrafla kayıt sonraki değerlendirmedir. Bu sıradaki işlerin başlaması onaylanmadı; her biri ayrı görev ve ayrı başlangıç onayı gerektirir.
