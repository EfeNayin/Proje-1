# Güncel durum

Doğrulama tarihi: 2026-12-20.
Bakılan: `origin/main` = `fa37d38de0a9c1d17344923a79f0c9ccb16ec8a4` (PR #19 birleşme commit'i, 2026-12-20 12:50 UTC). Belge çalışmasının başında ve sonunda yeniden çekildi; ilerlememişti. `fa37d38` ağacı PR #19 HEAD'i `b1407eb9f8227580ab10cf1e65312be15d373ae8` ile birebir aynıdır (`git diff` boş).
Bu tarihli bir özettir; işe başlamadan GitHub durumu yeniden kontrol edilir. Bu dosya kendi commit'inin SHA'sını içermez. **Bu dosya güncel main'in test sayısını vermez.** Tablodaki sayılar, yanındaki PR'ın kendi kaynak revizyonu için yapılan beyandır; sonraki commit'lerin sonucu değildir. Tarihli kanıt için ilgili görev kaydındaki "Kabul ve doğrulama" bölümüne ve PR gövdesine bakılır.

## Ürün (main'de)

- Ana navigasyon: Volume · History · Workout · Exercises · Diet (yuvarlak alt bar). Profile başlıktan açılır; Research, Create program altında.
- **Diet: elle, sunucu destekli yemek kaydı** (Görev 012, PR #18 + #19). Add food hub'ında yalnız Manual çalışır; Barcode ve AI kutuları devre dışı, "Later" etiketli. Kayıtlı yemekler ve favoriler, düzenle/kopyala/sil + 5 sn Undo, önceki öğünü tekrarla, günlük hedef anlık görüntüsü; History > Diet sunucudan okur. Eski şifreli cihaz günlüğü hesaba tekrar denenebilir aktarılır: silinen kayıt geri gelmez, çakışma veya temizlenen değer varsa telefon kopyası "Delete phone copy" ile silinene kadar saklanır. Ayrıntı: `tasks/012-yemek-kaydi.md`.
- **Diet: USDA temel besin kataloğu** (Görev 013, dal `feat/usda-basic-food-catalogue`; **henüz main'de değil**, birleşince bu madde geçerli olur). Paylaşılan, salt okunur 50 kayıtlık USDA SR Legacy 2018-04 kataloğu (genel referans besinler, 100 g başına). Add food'da "Basic foods" sekmesi ve aramada ayrı USDA bölümü; porsiyon ekranından seçili gün ve öğüne eklenir; sayılar ve kaynak o güne dondurulur. Open Food Facts, barkod, OCR, AI, Türk tarifleri ve ev ölçüleri yoktur. Ayrıntı: `tasks/013-usda-temel-besin-katalogu.md`, kaynak notları `backend/app/data/catalogue/SOURCE.md`.
- İlk giriş: yeni hesap (e-posta/Google/Apple) doğrudan, sayfa başına tek soruluk, isteğe bağlı koruma kalorisi kurulumuna gider (Görev 010 + PR #16); kurulum bitince Workout'ta bir kerelik "program bul" daveti çıkar (Görev 009'un program bulucusu, Workout > Example programs'tan da açılır). `welcome.tsx` yoktur; Görev 010'da (`f7fdea5`) kaldırıldı.
- Dil: Profile > Hesap'ta Türkçe/English seçici (kayıtlı seçim yoksa ilk cihaz dili Türkçe ise TR, değilse EN); 31 ekran dosyası çeviri kancasını kullanır. Kapsam dışı: coaching ekranları (bayrakla gizli), Research içeriği (Türkçe) ve gizli `programs` yönlendirmesi. Sunucu mesajları ve kullanıcı verisi çevrilmez.
- Coaching bayrakla gizli, varsayılan kapalı (`EXPO_PUBLIC_FEATURE_COACHING=1` ile açılır). Yalnız derleme zamanı bayrağıdır; sunucu verisi ve backend aynıdır.
- Hata raporlama (Sentry) yapılandırılabilir; ürün analitiği yoktur.
- E-posta: backend `core/mailer.py` (SMTP veya Resend) şifre kurtarma kodu ve "şifre değişti" bildirimi içindir. E-posta ile kayıtta doğrulama e-postası ve pazarlama e-postası altyapısı yoktur (kodda bulunamadı).
- Yok: ödeme/paywall, bildirimler, Apple Health (Görev 011 planlı olarak anılıyor; kayıt, dal veya commit bulunamadı), egzersiz medyası ve anatomik model (ertelendi). Render repo tanımı `plan: free`; canlı plan buradan kesinleşmez.

## Yayın durumu (oturum raporuna göre; bu belgeyi yazarken yeniden çalıştırılmadı)

- Backend: Render sağlık ucu tam `fa37d38…` commit'ini bildirdi, hazırlık ucu HTTP 200 döndü. Geçici bir hesapla kimlik doğrulamalı canlı kontroller geçti (kayıtlı yemekler, favoriler, yemek oluşturma, istek tekrarı, silme, günlük okuma, aktarım tekrarı, çakışmalar, kurtarma arşivi erişimi, silinen aktarılmış kayıtlara saygı). Hesap ve verisi sonra silindi.
- iOS OTA: `testflight-staging`, runtime `1.0.1`, TestFlight build `1.0.1 (6)`; grup `ebc94e4f-fcc1-4e65-9a39-c694552ea88b`, iOS update `01a29394-0fc3-7a94-9017-07967a627762`. Güncelleme servisi HTTP 200 ile beklenen güncellemeyi sundu.
- Görev 012 için **sahibin fiziksel cihaz kabulü BEKLİYOR.**

## Görev durumu (kaynak ve kanıt ayrı; ayrıntı görev kayıtlarında)

Hücreler PR gövdelerindeki yazar/controller beyanlarını aktarır. GitHub API'si #11–#19 için kontrol edildi: hiçbirinde review kaydı yoktur ve hepsini `EfeNayin` hesabı açmıştır (birleşenleri yine o birleştirmiştir). #5–#10'un review kayıtları API sınırı yüzünden yeniden kontrol edilemedi; onlar için tablo yalnız PR gövdesi beyanını taşır. "İnceleme" sütunu PR'ın bildirdiği kapsamdır.

| Görev | Kaynak · PR · birleşme | Otomatik doğrulama (PR beyanı) | Bağımsız inceleme kapsamı | Dağıtım / OTA | Sahibin cihaz kabulü |
|---|---|---|---|---|---|
| 001 belgeler (arşiv) | #5 `fc0d5ea` · 12-09 | arşiv blob + silme kanıtı | plan incelemesi; diff incelemesi doğrulanamadı | yok | gerekmedi |
| 002 coaching (arşiv) | #7 `327f192` · 12-09 | 1084 (bayrak kapalı/açık) | salt okunur inceleme | OTA `01a25b93…`, Build 5 | bildirildi (alt akışlar ayrı değil) |
| 003 Diet arayüzü | #8 `c9ef63a` · 12-09 | 1103 | salt okunur inceleme | OTA `01a25c3d…`, Build 5 | PR "bekliyor" diyor; kabul kaydı belirsiz |
| 005 Sentry (arşiv) | #9 `16aca83` · 12-10 | 1113 | salt okunur inceleme | Build 1.0.1 (6) + OTA `01a25fb4…` | JS olayı görüldü; native çökme denenmedi |
| 006 TR/EN | #10 `1774706` · 12-10 | 1128 | "geçti" | OTA kimliği kayıtlı değil | yalnız dil değişimi bildirildi |
| 007 hacim saat dilimi (arşiv) | #11 `f6b283b` · 12-11 | 1484 backend | "geçti" | Render `fa37d38` içinde | gerekmedi (backend) |
| 008 cross-spawn | #12 `24c704a` · 12-11 | 1128 + `npm audit` | "geçti" | yok | yapılmadı |
| 009 program bulucu | #13 `aa7ab39` · 12-12 | 1148 | "geçti" | PR'a göre OTA yok | BEKLİYOR |
| 010 koruma kalorisi | #15 `f7fdea5` (otomatik "merged"); #16 `149d68e` ve #17 `ac3e0cd` AÇIK, içerikleri main'de | #15: 1508 backend / 1182 mobil; #16: 1510 / 1185; #17: 1189 mobil | yalnız #15 / `f7fdea5`; #16 ve #17 bekliyor | #15 build 1.0.1 (6) paketi hazırladığını söyler; yayın kaydı yok | BEKLİYOR |
| 012 yemek kaydı | #18 `dacd294`, #19 `b1407eb` · 12-20 | 1295 mobil, 1613 backend (varsayılan DB oturumu) | #19: 74 etkilenen mobil test yeniden koşuldu; İstanbul DB oturumunda 1 test başarısız | Render + OTA (yukarıda) | BEKLİYOR |
| 013 USDA temel besin kataloğu | dal `feat/usda-basic-food-catalogue`, kod `633a9b4` (mobil) ve `c1f642c` (backend testleri); birleşmedi | yazan oturumun yerel Docker sonucu: 1668 backend (UTC oturumu), 255 etkilenen backend testi (İstanbul oturumu), 1317 mobil; ayrıntı `tasks/013-usda-temel-besin-katalogu.md` | yok | yapılmadı; sıra: önce backend (migration 50 kaydı yükler), sonra OTA | BEKLİYOR |

**Entegrasyon yolu (010 ve 012 için önemli).** `aeff472` main'e doğrudan itilmedi: `origin/main`'in first-parent zincirinde yoktur. Main'e PR #18'in birleşme commit'i `65d6aa8`'in ata zinciri üzerinden girdi (`dacd294` ← `ae7852e` ← `aeff472`). `aeff472`, ikinci ebeveyni `d0f2021` ile 11 commit getirdi: 3'ü PR #15'in, 2'si PR #16'nın, 1'i PR #17'nin commit'i; kalan 5'inin (`309966d`, `765dbd9`, `d67b2fa`, `aaabb85`, `d0f2021`) kendi PR'ı yoktur. PR #15, #18'den iki saniye sonra GitHub tarafından "merged" işaretlendi; #16 ve #17 açık kaldı ama commit'leri main'dedir. Bu commit'lerin PR'a özgü bağımsız incelemesi ve sahip kabulü **doğrulanamadı**. Tam döküm: `tasks/010-koruma-kalorisi.md`.

## Açık doğrulamalar

- Fiziksel iPhone kabulü bekleyenler: 003 (belirsiz), 006 (dil değişimi dışı), 009, 010, 012, 013. VoiceOver, gerçek Dynamic Type, iki cihaz ve eski sürümden yükseltme (012 aktarımı) denenmedi.
- Sentry: gerçek native çökme iletimi ve Sentry proje gizlilik ayarları doğrulanmadı.
- Tabloda "otomatik doğrulama" fiziksel cihaz sonucu değildir. Yerel iOS export yalnız JavaScript paketlemedir.

## Bekleyen takipler (bu PR'da uygulanmadı)

1. ~~`backend/tests/test_weekly_volume.py` içindeki UTC hafta karşılaştırmasını açıkça UTC yapmak ve UTC ile Europe/Istanbul veritabanı oturumlarında doğrulamak.~~ **Yapıldı** (dal `test/weekly-volume-explicit-utc`, kaynak revizyon `3c8ce78`, taban `origin/main` `d0e1524`, 2026-12-20). Bildirilen başarısızlık `TestWeekBoundary::test_early_monday_in_istanbul_stays_in_that_week` olarak yeniden üretildi: Europe/Istanbul varsayılanlı veritabanında `utc_week` 2026-08-17 çıktı (beklenen 2026-08-10); sorun testin SQL'indeydi (`date_trunc('week', timestamptz)` oturum saat dilimini izler), uygulama sorgusunda değil. `utc_week` artık `performed_at AT TIME ZONE 'UTC'` üzerinden hesaplanır; `local_week` ve beklenen değerler aynı. İstanbul ve New York sınır testleri UTC ve Europe/Istanbul oturumlarında, `SHOW TimeZone` ile aynı bağlantıda (`pg_backend_pid`) doğrulanarak koşar. Doğrulama (yalıtılmış `bodytrack_test`, sunucu varsayılanı her koşu öncesi ve sonrası `SHOW timezone` ile doğrulandı): tam backend paketi UTC varsayılanında 1615 geçti, Europe/Istanbul varsayılanında 1615 geçti; `ruff check .` ve `mypy app` temiz. Eski test dosyası İstanbul varsayılanında 1 başarısız verdi; yeni test, `date_trunc` UTC dönüşümü kaldırılırsa UTC varsayılanında bile başarısız olur (mutasyon denemesi). Bu satır yalnız adı geçen revizyon için geçerlidir. Özgün görev kaydı `docs/archive/tasks/007-*` değiştirilmedi.
2. ~~Kullanılmayan temaları, şablon dosyalarını, fontları ve kullanılmayan Hercules görselini doğrulayıp silmek.~~ **Yapıldı** (dal `chore/remove-unused-mobile-assets`, kaynak revizyon `2187ed6`, taban `origin/main` `2f12615`, 2026-12-20). Kaldırılanlar: `src/theme.ts`, `src/romanTheme.ts`, Cinzel ve Plus Jakarta Sans aileleri (lisans dosyalarıyla), Expo şablonundan kalan `components/` ve `hooks/` ile `constants/theme.ts`, `login/hercules-bronze.jpg` (toplam 520.604 bayt, 18 dosya). `lightTheme.ts` ve Google Sans korundu. Kanıt: `app/` ve `src/` içinden hiçbiri içe aktarılmıyor/yüklenmiyor/yapılandırılmıyordu; kaldırma öncesi ve sonrası iOS JS export'u aynı 53 varlığı ve 1 bayt farkla aynı boyutta Hermes paketini üretti. Doğrulama: typecheck, lint ve 1294/1294 mobil test geçti (bir test, kaldırılan `use-color-scheme.web` kancasına aitti ve silindi). `app.json`, `eas.json`, paket dosyaları ve çözümlenmiş native yapılandırma değişmedi. Bu yalnız JS paketleme ve statik kontroldür; native derleme ve fiziksel cihaz denemesi yapılmadı. Ayrı bir inceleme konusu: `expo-haptics`, `expo-symbols`, `expo-linear-gradient` ve `@react-navigation/elements` için `app/`, `src/`, `tests/` veya `scripts/` içinde doğrudan içe aktarma yok; bağımlılık kaldırımı bu işte yapılmadı.
3. ~~Dağıtım ve Maestro rehberlerini (kök `README.md`) odaklı operasyon belgelerine bölmek.~~ Kısmen yapıldı (dal `docs/simplify-root-readme`, 2026-12-20): kök `README.md` kısaltıldı; yerel geliştirme, kimlik doğrulama, staging, iOS/TestFlight ve tarihsel Windows/WSL2 notları `docs/ops/` altına taşındı. Maestro/OTA rehberleri bilerek `mobile/README.md`'de bırakıldı (taşınmadı); `docs/ops/` kılavuzları 4–5 Kasım 2026 tarihli kayıtları aynen korur, güncel değildir.
4. Ortak besin kataloğu: **ilk 50 USDA kaydı Görev 013'te uygulandı (birleşme bekliyor).** Kalanlar yaklaşan iştir: Open Food Facts, doğrulanmış yerel ürün/tarifler, daha fazla USDA kaydı; FatSecret fiyat yanıtı sonrası değerlendirmede. Plan, Efe'nin 2026-12-20 görev bildirimine dayanır; Open Food Facts/FatSecret için lisans veya fiyat kaydı depoda yoktur (`DECISIONS.md`).

## Önerilen sıra: Efe onayına tabi

Son görüşülen bakım sırası: belge ve durum kayıtları → UTC karşılaştırması regresyon testinin düzeltilmesi → kullanılmayan dosyaların doğrulanıp temizlenmesi. README rehberlerinin bölünmesi ayrı belge işidir. Fiziksel cihaz kabulleri (özellikle 012 aktarımı) ayrıca beklenir; ortak besin kataloğunun ilk 50 USDA kaydı için PR bekliyor; diğer kaynaklar için araştırma sürüyor.
