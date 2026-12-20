# Güncel durum

Doğrulama tarihi: 2026-12-10.
Bakılan main: `b0d5b35aa48bfdce71305de2831a14eb40a745cc` (`origin/main`, PR #10 / Görev 006 birleştikten sonra, Görev 007 başlangıcında doğrulandı).
Bu bir tarihli özet; işe başlamadan GitHub durumu yeniden kontrol edilir. Bu dosya kendi commit'inin veya henüz oluşmamış merge'in SHA'sını içermez.

## Main ve önizleme

- PR #1–#10 birleşmiş (#10 Görev 006, TR/EN; #9 Görev 005, Sentry): #5 Görev 001 (ortak belgeler), #6 Aures becerileri, #7 Görev 002 (coaching bayrakla gizli), #8 Görev 003 (Diet günlük arayüzü + History > Diet). Görev 003 için sahibin kabulü yalnız görünen Diet arayüzünü kapsar.
- Main'de antrenman kaydı, programlar/şablonlar, geçmiş, haftalık kas hacmi ve değerlendirme akışları bulunuyor.
- Ana navigasyon: Volume · History · Workout · Exercises · Diet. Profile başlıktan açılıyor; Research, Create program altında. Yuvarlak alt bar main'de.
- Diet: gerçek gün seçimi ve mevcut beslenme hedefleri; yemek kaydı için aşağıdaki Görev 012 satırına bak (bu dalda, main'de DEĞİL).
- Görev 003 (main'de, PR #8): Diet boş Meal journal + altta Add food + Mon–Sun seçici + tek Calories özeti; History'de Workouts · Diet anahtarı. Yemek kaydı altyapısı hâlâ yok: Left/Eaten, porsiyon düzenleme ve silme yalnız test verisiyle doğrulandı, uygulamada kayıt üretilmez. Ayrıntı: `docs/ai/tasks/003-diet-ui-ozgunlestirme.md`.
- Coaching: bayrakla gizli, varsayılan kapalı (`EXPO_PUBLIC_FEATURE_COACHING=1` ile açılır; Görev 002, main'de, PR #7). Yalnız derleme zamanı bayrağı; sunucu verisi ve backend aynı.
- Görev 005 (main'de, PR #9): yapılandırılabilir Sentry hata raporlama. Önizleme TestFlight `1.0.1 (6)` + son temizlik OTA. Efe kontrollü JS Sentry olayının ve temizlik/yeniden başlatma adımının çalıştığını bildirdi; gerçek native çökme iletimi TEST EDİLMEDİ. Ayrıntı: `docs/ai/tasks/005-mobil-hata-raporlama.md`.
- Görev 006 (main'de, PR #10): ortak TR/EN dil altyapısı (`mobile/src/i18n/`), cihaz dili varsayılanı, Profile > Hesap altında Dil / Language seçici; beş ana sekme ve ortak bileşenler çevrildi. Efe Build 6'da yalnız dil değişiminin başarılı olduğunu bildirdi; daha geniş cihaz kabulü yok, antrenman taslağı korunması cihazda denenmedi. Ayrıntı: `docs/ai/tasks/006-tr-en-dil-destegi.md`.
- Görev 007 (2026-12-10, `automation/007-volume-week-timezone` dalında, bağımsız inceleme ve sahip kabulü bekliyor): haftalık hacim hafta anahtarı kullanıcı-yerel SQL DATE; DB oturum saat dilimi Pazartesi'yi Pazar'a kaydıramaz. Yalnız backend servis + regresyon testi. Ayrıntı: `docs/ai/tasks/007-haftalik-hacim-saat-dilimi.md`.
- Görev 009 (2026-12-11, `automation/009-program-onerisi` dalında, main@17e805d üzerinde; bağımsız inceleme, iPhone kontrolü ve sahip kabulü bekliyor): yalnız yeni oluşturulan hesap için bir kez, atlanabilir iki adımlı ilk giriş (bellekte tek seferlik sinyal) + kural tabanlı tek örnek program önerisi; Workout > Örnek programlar'dan tekrar açılabilir. Yalnız mobil; backend/şema değişmedi. Ayrıntı: `docs/ai/tasks/009-ilk-giris.md`.
- Görev 010 (2026-12-12, `automation/010-koruma-kalorisi` dalında, main@483b36c üzerinde; inceleme, iPhone kontrolü ve sahip kabulü bekliyor): yeni hesapta ilk ekran olarak isteğe bağlı iki adımlı tahmini koruma kalorisi (durumsuz sunucu önizlemesi, hedef/profil yalnız açık onayla yazılır); Diet > Hedefler'den tekrar açılır. Ayrıntı: `docs/ai/tasks/010-koruma-kalorisi.md`.
- Görev 012 (2026-12-20, `feat/food-logging` dalında, `integration/shared-development-baseline@ae7852e` üzerinde; inceleme, iPhone kontrolü ve sahip kabulü bekliyor): Diet sekmesinde elle, sunucu destekli yemek kaydı (Add food hub, manuel form, kayıtlı yemekler/favoriler, düzenle/kopyala/sil + 5 sn Undo, önceki öğünü tekrarla, günlük hedef anlık görüntüsü) ve eski cihaz günlüğünün hesaba tekrar denenebilir aktarımı. Backend: iki yalnız-ekleme migration, `b5e1d0c7a942` (4 tablo) ve `c7d2a9f4e1b6` (aktarım makbuzları: silinen kayıt geri gelmez, özgün değerler arşivde). Barcode ve AI kutuları devre dışı, "Later" etiketli. Telefonda denenmedi; backend ve mobil otomatik testlerle doğrulandı. Dağıtım sırası: backend + migration ÖNCE canlıda hazır olmalı, sonra bağımlı OTA. Ayrıntı: `docs/ai/tasks/012-yemek-kaydi.md`.
- PR #4 önizlemesi 23 Kasım'da TestFlight Aures `1.0.0 (5)` için yayımlandı (iOS update `01a2086d-55fe-78fd-a8cd-6214f0b5258a`, kanal `testflight-staging`, runtime `1.0.0`). Efe önizlemenin düzgün göründüğünü bildirdi. VoiceOver, gerçek Dynamic Type ve gece yarısı/arka plan dönüşü denenmiş sayılmaz. Bu önizleme sonraki kodun kanıtı değildir.
- PR #4 kodunda controller kontrolleri (typecheck, lint, 109 ilgili test, diff) ve bağımsız inceleme geçmişti; tarayıcı kontrolü 320/390 px'te yapıldı, fiziksel telefon kanıtı değildir.

## Notlar

- Yerel iOS export yalnız JavaScript paketlemedir; native build veya telefon kontrolü değildir.
- Ayrıntılı test sayıları ve eski adım kayıtları için `docs/archive/PROJE_1_CODEX_INCELEME.md` (tarihsel; güncel doğruluk için GitHub ve gerçek dosyalara bakılır).

## Son kontrol edilen eksikler

- Yemek ARAMA veritabanı ve FatSecret entegrasyonu yok (kayıt yalnız elle ve kullanıcının kendi yemekleri; Görev 012). Barkod ve AI/fotoğraf kaydı yok. FatSecret/Türkiye seçildi; API erişimi ve koşulları ayrıca doğrulanmalı.
- Crash raporlama main'de (Görev 005); ürün analitiği yok. i18n altyapısı main'de (Görev 006); detay/auth/program ekranları ve Profile'ın geri kalanı hâlâ İngilizce; Research içeriği Türkçe.
- Hedef/deneyim odaklı kişiselleştiren başlangıç akışı yok; sosyal giriş onboarding'i var.
- Ödeme/paywall ve bildirimler yok. Bunlar ücretsiz erken testin ön koşulu sayılmadı.
- Egzersiz medyası ve anatomik model işi ertelendi; tamamlanmış sayılmaz.
- Render repo tanımı `plan: free`; canlı hizmetin planı buradan kesinleşmez.

## Önerilen sıra — Efe onayına tabi

Crash raporlama (Görev 005) kabulü → ölçüm/dil → kişiselleştirme → gerçek yemek kaydı ve ortak özet. Ödeme ve fotoğrafla kayıt sonraki değerlendirmedir. Bu sıradaki işlerin başlaması onaylanmadı; her biri ayrı görev ve ayrı başlangıç onayı gerektirir.
