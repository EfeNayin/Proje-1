# Görev 010 — İlk girişte tahmini koruma kalorisi

Bakılan: main@`fa37d38de0a9c1d17344923a79f0c9ccb16ec8a4` (2026-12-20 doğrulaması). Kayıt ilk olarak main@483b36c üzerinde yazıldı. Dal: `automation/010-koruma-kalorisi`. Yazan: Aures uygulama işçisi (Claude).

## Durum (2026-12-20)

| Durum | Kayıt |
|---|---|
| Uygulama ve kaynak | `d6f5d04`, `25c3ddd`, `f7fdea5` (PR #15 HEAD `f7fdea5e1595b9d5648fc27c7a6dc813aef5c7fd`). Sonraki iPhone geri bildirimi düzeltmeleri: `5906959`, `149d68e` (PR #16), `ac3e0cd` (PR #17). Bu kayıtta anlatılan "her sayfada tek soru" davranışı PR #16'dan gelir. |
| Birleşme ve PR | PR #15 GitHub'da 2026-12-20 11:44:33 UTC "merged" görünür, ama `f7fdea5` main'e ayrı bir birleşme commit'iyle değil, PR #18'in ata zinciriyle girdi (aşağıdaki döküm). PR #16 (taban `automation/010-koruma-kalorisi`) ve PR #17 (taban `feat/first-entry-questions-tr`) hâlâ AÇIK; commit'leri main'dedir. |
| Otomatik doğrulama | PR #15 gövdesi `f7fdea5` için: backend 1508, mobil 1182 test, iOS JS export, lint, tip ve diff geçti. PR #16 gövdesi `149d68e` için: 1510 backend, 1185 mobil. PR #17 gövdesi `ac3e0cd` için: 1189 mobil. Hepsi yazar/controller beyanıdır. |
| Bağımsız inceleme kapsamı | Yalnız PR #15 / `f7fdea5` için "bağımsız inceleme geçti" beyanı var. PR #16 ve #17 gövdeleri incelemeyi bekliyor diye bırakır. Aşağıdaki PR'sız 5 commit için inceleme kaydı bulunamadı. GitHub'da bu PR'larda review kaydı yok. |
| Backend dağıtımı / TestFlight | PR #15 gövdesi build 1.0.1 (6) için revize paketin hazır olduğunu ve Render staging'in tam bu commit'i gerektirdiğini söyler. Bu görev için ayrı bir yayın kaydı bulunamadı. Güncel Render/OTA durumu `STATUS.md`'de (main `fa37d38`). |
| Sahibin fiziksel cihaz kabulü | **BEKLİYOR.** PR #16 gövdesi, sahibin iPhone geri bildirimini ayırdığını söyler; bir kabul bildirimi kayıtlı değildir. |

## Main'e giriş yolu ve inceleme kapsamı (2026-12-20'de doğrulandı)

`aeff472` ("publish the TestFlight diet journal source (`feat/manual-diet-journal` @ `d0f2021`) into the shared baseline") main'e doğrudan itilmedi. `origin/main`'in first-parent zincirinde yoktur. `integration/shared-development-baseline` içinde `ae7852e` ile birleşti ve PR #18'in birleşme commit'i `65d6aa8` (2026-12-20 11:44:31 UTC) bu zinciri main'e getirdi (`dacd294` ← `ae7852e` ← `aeff472`; `aeff472`'nin ebeveynleri `483b36c` ve `d0f2021`). PR #15, #18'den iki saniye sonra otomatik "merged" olarak işaretlendi.

`aeff472` ile main'e giren 11 commit (`483b36c..d0f2021`):

| Commit | Tarih | Konu | PR | PR'daki inceleme beyanı |
|---|---|---|---|---|
| `d6f5d04`, `25c3ddd`, `f7fdea5` | 12-12 | koruma kalorisi tahmini, atomik tahmin + hedef, hesap açılışında kurulum | #15 | `f7fdea5` için bağımsız inceleme ve sekiz kontrol geçti |
| `5906959`, `149d68e` | 12-13 | Türkçe kullanıcı adı, sayfa başına tek soru | #16 (açık) | bağımsız inceleme ve iPhone kontrolleri bekliyor |
| `ac3e0cd` | 12-15 | iOS giriş seçeneklerinin yavaş sunucudan sonra kurtarılması | #17 (açık) | iPhone kabulü yok; inceleme kaydı yok |
| `309966d` | 12-15 | ilk giriş beslenme hedef önizlemesi, kalori kartı sadeleştirme | yok | doğrulanamadı |
| `765dbd9`, `d67b2fa` | 12-16 | dil seçimi sadeleştirme, Türkçe arayüz genişletme, dil sayfası | yok | doğrulanamadı |
| `aaabb85`, `d0f2021` | 12-19 | cihazda şifreli günlük, öğün seçici, kişisel yemekler (sonra Görev 012 ile sunucuya taşındı) | yok | doğrulanamadı |

PR #18 ve #19 gövdeleri bildirilen otomatik test sonuçlarını tüm ağaç için verir; bu commit'lerin diff'lerinin bağımsız incelemesini veya sahip kabulünü kanıtlamaz. Bu kayıt bir inceleme veya kabul uydurmaz: eksik olanlar **doğrulanamadı** olarak kalır.

## Ne değişti

- Backend: `POST /nutrition/maintenance-estimate` (korumalı, durumsuz, hiçbir şey yazmaz, hedef gerektirmez). Mevcut Mifflin–St Jeor (`_bmr`, goal hesabıyla ortak) × mevcut 5 aktivite çarpanı. Yetişkin (18–100), kadınlarda hamilelik/emzirme "evet" → sayı yok; eksik girdi `needs_input` + `missing` listesi (tahmin edilmez). Kayıtlı profil/hedefler okunmaz, yazılmaz.
- Aktivite önerisi = ürün sezgisi (fizyoloji değil), `suggest_activity_level`: gündelik hareket (oturarak 0 … fiziksel yorucu 3) + antrenman adımı (haftalık dk: <60→0, 60–239→1, 240–419→2, ≥420→3), toplam en fazla `very_active`. Her olgu bir kez sayılır. Kullanıcı düzeltebilir (`activity_level` istekte önceliklidir).
- Mobil: `maintenance-body` → `maintenance-activity` → `maintenance-result`. Her adımda "Şimdilik geç" ve geri. Gerçek yeni hesap (e-posta/Google/Apple) girişi doğrudan adım 1'e (`origin=setup`) gider; ana ekran/welcome menüsü önce gösterilmez (welcome ekranı kaldırıldı). Mevcut oturum, bağlama ve geri yükleme aynı eski yollarda. Diet > Hedefler'deki "Koruma kalorisini tahmin et" açar. Vücut yağı (isteğe bağlı, "Bilmiyorum") ve kaldırma deneyimi hesaba girmez; deneyim program bulucuda ön seçili gelir (günler bağımsız, hep sorulur).
- Yazma yalnız açık dokunuşla: "Bilgileri profilime kaydet" (yalnız farklı alanlar; aynı kilo/aynı gün için ikinci ölçüm yok, aynı gün yağ/not korunur) → mevcut `PATCH /users/me` + ölçüm; veya hedef seçip onay (kayıtlı hedefler değişir uyarısı) → TEK sunucu çağrısı `POST /nutrition/goals/apply-estimate` (düzeltme: eskiden istemci PATCH + generate'i sırayla çağırıyordu, generate düşerse hedef metadatası değişmiş kalıyordu). Sunucu önce uygunluk + girdi doğrulaması + hesabı yapar, sonra profil alanları, aktivite, hedef, kalori/makrolar ve kilo ölçümünü tek transaction'da yazar; hata/rollback'te önceki her şey korunur. İstemci tarafı telafi yok. Eski `generate`/`PATCH goals` uçları aynen duruyor.
- Test: sunucuda mevcut hedef/profil fixture'ı ile başarı (tam set) ve doğrulama/commit/yazma hatasında hepsinin korunması; mobilde gerçek ekran harness'i ile onaydan önce sıfır, onayda tek mutasyon, hatada yan etki yok; adım 2 davranış testleri (hareket/seans/dakika override'ı sıfırlar, deneyim korur, 0 seans süreyi gizler, Atla/Devam origin'i korur).
- Taslak yalnız bellekte, hesaba bağlı; sign-out/hesap değişiminde silinir. Ham aktivite/uygunluk cevapları saklanmaz, log/Sentry'ye gitmez.

- İlk giriş bitişi (düzeltme): sonuç ekranında "Kaydet ve uygulamayı aç" ("Şimdilik geç"ten ayrı) aynı atomik `apply-estimate` çağrısını hedefsiz yapar (`nutrition_goal` isteğe bağlı): doğum tarihi, cinsiyet, boy, kilo (+ varsa bilinen yağ) ve onaylı aktivite kategorisi yazılır; hedef ve makrolar olduğu gibi kalır. Hedef seçilirse aynı tek işlemde yazılır. Kayıt hatasında kurulumda kalınır; kayıt başarılıysa profil yenileme hatası ana ekranı engellemez. Uygunluk cevapları saklanmaz.

## Kapsam dışı

Apple Health (Görev 011), otomatik kilo-trend ayarı, yemek kaydı, şema/migrasyon, native paket, yayın.

## Sınırlar

- Doğum yaşı yalnız doğum tarihiyle girilir (API `age_years` de kabul eder, arayüzde yok).
- Sahibin "referans seviyeleri" repoda bulunamadı; mevcut Başlangıç/Orta/İleri kullanıldı.
- Expo v57 belgesinde (router `dismissTo`) yalnız kullanılan kalıp doğrulandı; yeni native/route kalıbı eklenmedi.
- Her sayfada tek soru, ilerleme çubuğu ve geri düğmesi var. Boy ve tarih kaydırılarak, kilo cetvelle veya yazarak seçilir. Yağ oranı kartları isteğe bağlı kısayollardır.
- iPhone'da denenmedi.

## iPhone kontrol listesi (bekliyor)

1. Yeni hesap (e-posta/Google/Apple) → doğrudan tek soruluk ekranlar + sonuç, sonra "Kaydet ve uygulamayı aç" → ana ekran; mevcut hesapla giriş ve uygulamayı yeniden açma bunu göstermez; her adımda geri ve "Şimdilik geç".
2. Diet > Hedefler > "Koruma kalorisini tahmin et"; atla → Hedefler'e döner.
3. Kadın + hamile/emziriyor "Evet" → sayı yok, elle yol. 17 yaş → yetişkin mesajı.
4. Sonuç kcal/gün + "başlangıç tahmini"; hiçbir şey kaydedilmemiş. Aktivite düzelt. Hedefler üzerinden açıldığında güncel kiloyla yeniden hesapla.
5. Hedef seç → onay → Hedefler ekranı yeni sayıları gösterir; lb hesabında kilo doğru. Uçak modunda onay → hata mesajı, hiçbir değer değişmemiş.
6. Deneyim seç → Program bul'da ön seçili.
7. E-posta ve sosyal kayıtta, profil düzenlerken Türkçe kullanıcı adını dene. Örnek olarak Çağrı_İzmir kullanılabilir.
