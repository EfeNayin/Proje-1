> **Arşiv notu (2026-12-20).** Kayıt `docs/ai/tasks/` altından buraya taşındı; aşağıdaki özgün metin değiştirilmedi. Tarihli kayıtlı durum:
>
> - **Kaynak:** `automation/002-coaching-gorunurlugu`, PR #7 HEAD `327f192893fb36ce0af49400cd2f8e4bd4449d2e`.
> - **Birleşme:** PR #7, 2026-12-09'da birleştirildi (main'de `fc87f64`).
> - **Otomatik doğrulama (PR #7 gövdesi, controller beyanı):** typecheck, lint, bayrak kapalı ve açıkken tam node testleri (her biri 1084), iOS JS export, korunan yol karşılaştırması, `git diff --check`. Testler gerçek yönlendirici veya cihaz değil, sahte bağımlılıklarla çalışır.
> - **Bağımsız inceleme:** PR gövdesine göre ayrı, salt okunur bir inceleme "bulgu yok" döndürdü; telefon işletmedi, komutları yeniden çalıştırmadı. GitHub'da review kaydı yok.
> - **Dağıtım:** önizleme update `01a25b93-9c72-7413-857f-5639db19a3a7`, `testflight-staging`, runtime 1.0.0 / Build 5, ayrı sahip izniyle yayımlandı (PR gövdesi).
> - **Sahibin cihaz kabulü:** PR gövdesine göre Efe 327f192 önizlemesinde başarılı iPhone kabulünü bildirdi ve entegrasyonu açıkça yetkilendirdi. Dört telefon alt akışı (profilde Coaching girişi yok, bitmiş antrenmanda geri bildirim yok, program düzenleme, çıkış/giriş) ayrı ayrı bildirilmedi.
> - **Metinde eskimiş ifade:** "İnceleme — ChatGPT: <bekliyor>" ve kabul kutuları birleşme öncesidir. Bayrak açık yol cihazda denenmedi.
> - **Karar kaydı:** `docs/ai/DECISIONS.md` "Kabul edilmiş ve uygulanmış kararlar".

# Görev 002 — Coaching'i feature flag ile gizleme

Bakılan: main@`6f7b1531424ad1273f001f3e603caafc98932fbe`; PR #5@`fc0d5ea6430d8db80e63e4aea4307093c3f6b1d1` (kod kabulü verildi, birleştirme bekliyordu).
İnceleme tarihi: 2026-12-02. Yerel değişiklik: yok (PR #5 HEAD'inde salt okuma).
Yazan: Claude. İnceleyen: ChatGPT.
Mevcut kuyruk task ID: `002-coaching-gorunurlugu`.

## Hedef

Tek bir derleme zamanı bayrağı kapalıyken (varsayılan) mobil uygulamada coaching'e ait hiçbir giriş noktası, ekran veya istek görünmez/çalışmaz; bayrak açıkken davranış bugünküyle aynıdır.

## Neden

İlk sürümde odak sporcu deneyimi. Coaching modülü korunur ama yeni kullanıcıya gösterilmez (DECISIONS: 2026-11-30 öneri).

## Ön koşullar

- PR #5 main'e birleşmiş ve kuyrukta kabul/entegrasyon kaydı tamamlanmış olmalı. Görev güncel `origin/main`'den başlar; yukarıdaki SHA'lar değiştiyse fark açıklanır.
- Açık karar cevaplandı (aşağıda).

## Karar (Efe, 2026-12-02)

Bayrak kapalıyken mevcut coaching verisi olan bir sporcu (TestFlight test hesapları) bitmiş antrenmanında antrenör geri bildirimini görmeye devam etsin mi?
- **Karar: Hayır.** Bayrak kapalıyken `ReceivedFeedbackSection` da render edilmez. Veri sunucuda kalır, bayrak açılınca geri gelir.

## Mevcut giriş noktaları (PR #5 HEAD'inde tespit edildi; uygulayıcı yeniden doğrular)

- `app/(app)/(tabs)/profile.tsx`: "Coaching" başlığı + "My Coaches" ve "My Athletes / Coach Tools" satırları.
- `app/(app)/workout/[id].tsx`: bitmiş antrenmanda `ReceivedFeedbackSection` (coaching API'sine istek atar).
- `app/(app)/program/[id].tsx` ve `program/template/[id].tsx`: `RecipientBanner` ("Draft prepared for"), yalnız antrenörün hazırladığı taslakta.
- `app/(app)/coaching/**` rotaları (11 ekran) ve bunların `app/(app)/_layout.tsx` içindeki `Stack.Screen` kayıtları. Derin bağlantı veya elle yazılan URL ile açılabilirler.
- Program teklifi akışı (`coaching/program-offer/[offerId]`, `programs-received`) yalnız coaching ekranlarından açılıyor. Uygulayıcı başka bir giriş (bildirim, banner, onboarding) bulursa onu da kapsama alır ve PR'da listeler.

## Kapsam

- Tek bir bayrak tanımla. Öneri: `EXPO_PUBLIC_FEATURE_COACHING`, sadece `"1"` değeri açık sayılır, tanımsız veya başka bir değer kapalıdır. Okuma tek bir modülde yapılır (ör. `src/config.ts` veya `src/features.ts`); ekranlar `process.env`'i doğrudan okumaz.
- Bayrak kapalıyken:
  - Profildeki Coaching bölümü (başlık + iki satır) render edilmez.
  - `ReceivedFeedbackSection` render edilmez ve coaching isteği atılmaz.
  - `RecipientBanner` kullanılan iki program ekranında coaching'e özgü afiş görünmez. Programın kendisi normal açılır ve düzenlenir.
  - `/coaching/**` rotalarından herhangi birine doğrudan gidilirse coaching ekranı render edilmeden ve coaching API çağrısı yapılmadan coaching dışı bir ekrana (ör. Workout ana sekmesi) yönlendirilir. Çökme veya boş ekran olmaz. Yöntem uygulayıcının seçimidir (ör. bir `coaching/_layout.tsx` içinde `Redirect`); seçilen yöntem PR'da gerekçelendirilir ve mevcut `Stack.Screen` başlıklarını bayrak açıkken bozmaz.
- Bayrak açıkken bütün coaching davranışı birebir bugünkü gibidir.
- Çıkış (sign-out) sırasında coaching store'larının temizlenmesi bayraktan bağımsız aynen çalışmaya devam eder.
- `.env.example`'a bayrağı ve varsayılanını açıklayan bir satır eklenir.
- Yeni davranış testleri yazılır (mevcut `node --test` düzeninde): bayrak kapalı/açık profil bölümü, geri bildirim bölümü, banner ve rota yönlendirmesi.

## Kapsam dışı

- Backend kodu, endpoint'ler, yetkilendirme, migration'lar ve `coach_enabled` alanı. Sunucu tarafında hiçbir şey değişmez; mevcut bağlantılar, davetler, teklifler ve geri bildirimler veritabanında kalır.
- Coaching modül dosyalarını (`src/coaching/**`, `app/(app)/coaching/**`, `src/api/coaching.ts`) silmek veya içeriklerini yeniden yazmak. Gerekiyorsa yalnız yönlendirme/guard eklenir.
- Mevcut coaching testlerini silmek veya zayıflatmak. Bayrak açıkken çalışacak şekilde kalmaları gerekir.
- Uzaktan konfigürasyon / remote feature flag sistemi.
- `eas.json` profillerine bayrak eklemek, Expo Update, cloud build, dağıtım ve merge.
- Research görünürlüğü, kod haritası, yetim şablon temizliği (ayrı takip maddeleri).

## Tahmini dosyalar

`src/config.ts` (veya yeni `src/features.ts`), `app/(app)/(tabs)/profile.tsx`, `app/(app)/workout/[id].tsx`, `app/(app)/program/[id].tsx`, `app/(app)/program/template/[id].tsx`, `app/(app)/_layout.tsx` ve/veya yeni `app/(app)/coaching/_layout.tsx`, `.env.example`, yeni/güncellenen testler.

## Kabul ve doğrulama

- [ ] Bayrak tanımsızken profilde "Coaching", "My Coaches", "My Athletes" ve "Coach Tools" metinleri yok (test).
- [ ] Bayrak tanımsızken bitmiş antrenman ekranı ve iki program ekranı coaching bileşeni render etmiyor ve `/api/v1/coaching` altına istek atmıyor (test, istek kaydı ile).
- [ ] Bayrak tanımsızken `/coaching/**` rotalarının her biri coaching dışı bir ekrana yönleniyor, coaching isteği atılmıyor (test; en az `athletes`, `coaches`, `athlete/[linkId]` ve `program-offer/[offerId]` için).
- [ ] `EXPO_PUBLIC_FEATURE_COACHING=1` ile mevcut coaching testlerinin tamamı değişmeden geçiyor; profil bölümü ve banner'lar bugünkü gibi görünüyor.
- [ ] Çıkışta coaching store'larının temizlendiğini doğrulayan mevcut test(ler) geçiyor.
- [ ] `git diff origin/main -- backend/` boş.
- [ ] Mobilde `npm run typecheck`, `npm run lint`, tam `node --test tests/*.test.cjs` ve `git diff --check` geçti; başarısızlıklar saklanmadı.
- [ ] Yerel iOS JS export (bayrak kapalı) geçti. Bu native build veya telefon kanıtı değildir; PR'da böyle yazılır.
- [ ] Telefon kontrolü: Efe, bu kod bir önizlemeye yayımlanırsa profilde Coaching bölümünün olmadığını ve bir antrenman + program akışının normal çalıştığını kontrol eder. Yayım bu görevin parçası değildir; yapılmadıysa yapılmış sayılmaz.

## Uygulama ve devir

Mevcut controller iş akışını koru. Onaylanan Markdown metnini aynı kapsamla yürütme promptuna aktar; ikinci bir görev tarifi oluşturma. Başlamadan GitHub durumunu, temiz checkout'u ve PR #5 entegrasyonunu doğrula. Güncel `origin/main` tabanından controller'ın dalını aç; controller dalı `automation/002-coaching-gorunurlugu`, elle yürütülürse `feat/coaching-feature-flag`.

Sadece bu kapsamı uygula. Kapsam dışı bulguları PR'da "Fark edilenler" altında listele. Mantıksal, derlenebilir commit'ler; mevcut kimlik; attribution trailer yok. Gerçek kontrolleri ve sınırlarını raporla. Merge, Expo Update, cloud build ve dağıtım bu görevin başlangıç onayından otomatik çıkmaz. STATUS.md'yi tarihli gerçek durumla güncelle (Coaching: "bayrakla gizli, varsayılan kapalı").

## İnceleme — ChatGPT

<bekliyor>

## Başlangıç onayı — Efe

Durum: **başlangıç onayı verildi**. Efe, bu görevin uygulanmasını 2026-12-09 oturumunda yetkilendirdi. Açık karar: **Hayır, geri bildirim gizlenir** (Efe, 2026-12-02, sohbette). Bu, kod, telefon veya birleştirme kabulü değildir.

## Ön koşul kaydı ve uygulama notları (2026-12-09)

- Taban: `origin/main` = `cc375d0fc2b6a2a11d882ff02d33b997b39ae22b` (PR #5 squash merge). Yukarıdaki metin `6f7b153` / PR #5 head `fc0d5ea` üzerine yazılmıştı; fark PR #5'in paylaşılan belgeleri ve kullanılmayan Expo şablon dosyalarının kaldırılmasıdır (`git diff 6f7b153 cc375d0 --stat`); coaching kodu ve backend aynı.
- Bayrak: `src/features.ts` içinde `COACHING_ENABLED`, tek okuma yeri; yalnız `"1"` açık.
- Yönlendirme yöntemi: `app/(app)/_layout.tsx` içinde `useSegments()` ile `coaching` segmenti ve bayrak kapalıysa `<Redirect href="/" />` (Workout sekmesi). `coaching/_layout.tsx` seçilmedi: iç içe layout, üst Stack'teki `coaching/...` `Stack.Screen` adlarını tek bir `coaching` ekranına çevirir; başlıklar ve geri okları bayrak açıkken bozulur. Redirect dönerken yığın hiç render edilmediği için coaching ekranı mount olmaz ve istek atılmaz.
- Geri bildirim bölümü: `src/coaching/ReceivedFeedbackGate.tsx` bayrak kapalıyken `null` döner, iç bileşeni mount etmez (hook'ları koşulsuz kalır); `workout/[id].tsx` yalnız import yolunu değiştirdi, `isFinished ? <ReceivedFeedbackSection` satırı aynı (mevcut test o satırı arıyor).
- Program ekranları: `preparedFor && COACHING_ENABLED` / `template.prepared_for && COACHING_ENABLED`; afişle birlikte onun altındaki coaching'e özgü açıklama metni de gizlenir. Taslağın silme/etkinleştirme kuralları değişmedi.
- Ek giriş noktası: bildirim, onboarding veya başka afiş bulunmadı (`rg` ile `coach`, `athlete`, `/coaching`, `prepared_for`).
- Fark edilenler: (1) `profile/delete-account.tsx` hesap silme metni coach/athlete bağlantılarından bahsediyor; veri sunucuda kaldığı için doğru, dokunulmadı. (2) Bayrak kapalıyken coach'un hazırladığı taslak programlar program listelerinde yine görünebilir (`prepared_for` filtresi bu görevin dışında). (3) `Stack.Screen` coaching kayıtları bayrak kapalıyken de duruyor; erişim yönlendirmeyle kapalı.
- Sınır: testler gerçek yönlendiriciyi veya cihazı değil, vm içinde gerçek dosyaları sahte bağımlılıklarla çalıştırır. iOS export yalnız JavaScript paketlemedir; native build veya telefon testi değildir.
