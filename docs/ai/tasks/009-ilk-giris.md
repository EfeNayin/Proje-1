# Görev 009 — Kısa ilk giriş ve isteğe bağlı program önerisi

Bakılan: main@`fa37d38de0a9c1d17344923a79f0c9ccb16ec8a4` (2026-12-20 doğrulaması). Kayıt ilk olarak main@17e805dbe5c2c78235c17804ca08c62225c70d0a üzerinde yazıldı (2026-12-11). Dal: `automation/009-program-onerisi`; PR #13.
Yazan: Aures uygulama işçisi (Claude).
Mevcut kuyruk task ID: `009-program-onerisi`.

## Durum (2026-12-20)

| Durum | Kayıt |
|---|---|
| Uygulama ve kaynak | PR #13 HEAD `aa7ab3992fa00cfb916cc99af20e7d8aa73b2f5b` (2 commit). |
| Birleşme ve PR | PR #13, 2026-12-12 08:30 UTC'de birleşti (main'de `483b36c`). |
| Otomatik doğrulama | PR #13 gövdesine göre `aa7ab39` için 1148 mobil test, typecheck, lint, iOS JS export, kapsam ve diff kontrolleri geçti (yazar/controller beyanı). Mutasyon denemesi aşağıda. |
| Bağımsız inceleme kapsamı | PR #13 gövdesi "bağımsız inceleme geçti" der. GitHub'da review kaydı yok. |
| Backend dağıtımı / TestFlight | Yok: backend değişmedi. PR gövdesi "EAS update yayımlanmadı" der. |
| Sahibin fiziksel cihaz kabulü | **BEKLİYOR** (PR gövdesine göre ilk giriş devri, Skip/geri ve büyük yazı denenmedi). |

**Sonradan değişen akış.** Görev 010 (`f7fdea5`) `app/(app)/welcome.tsx` ekranını kaldırdı. Yeni hesap artık doğrudan koruma kalorisi kurulumuna gider (`(auth)/_layout.tsx` bekleyen sinyali `/maintenance-body?origin=setup` rotasına yönlendirir; kurulumun ilk ekranı sinyali tüketir). Aşağıdaki "Kapsam" ve iPhone listesinde `welcome` anılan maddeler yalnız tarihsel anlatımdır. Bu görevden yaşayan parçalar: bellekte tek seferlik yeni-hesap sinyali (`src/auth/newAccountSignal.ts`), program bulucu ekranı, kural tabanlı öneri ve Workout > Example programs eylemi. Program bulucu ayrıca kurulum bitince Workout'ta bir kerelik davet olarak açılır.

## Hedef

Yalnızca gerçekten yeni oluşturulan hesap bir kez, iki kısa ve atlanabilir adım görür; program önerisi Workout'tan da sonradan açılabilir. (Tarihsel hedef: ilk adım ekranı sonradan kaldırıldı, bkz. Durum notu.)

## Kapsam (uygulanan; PR #13 zamanındaki hâl)

- `src/auth/newAccountSignal.ts`: yalnız bellekte, kullanıcıya bağlı tek seferlik sinyal. `sessionController` yalnız token yazımı + epoch kontrolleri geçtikten sonra ayarlar: e-posta kaydı (`signUp`) ve Google/Apple onboarding `create` (`establish(..., { created: true })`). Mevcut giriş, sosyal giriş, `link`, sign-out, süre dolumu, silme ve başka hesaba geçiş temizler. Restore dokunmaz; uygulama yeniden açılınca akış tekrar çalışmaz.
- `(auth)/_layout.tsx`: bekleyen sinyal o kullanıcıya aitse ilk giriş ekranına, yoksa `/`. (PR #13'te hedef `/welcome` idi; Görev 010'dan beri `/maintenance-body`.)
- `app/(app)/welcome.tsx` (adım 1; **Görev 010'da kaldırıldı**, bugün yok): Program bul → `/program-finder`; Antrenman kaydet ve Şimdilik geç → `dismissTo("/")` (antrenman oluşturulmaz); Beslenme → mevcut `/profile/nutrition-goals` (`replace`, geri döngü yok).
- `app/(app)/program-finder.tsx` (adım 2): deneyim (3 radyo) + haftalık gün 1–7 tek ekranda; ikisi seçilince satır içi tek öneri. Kural `src/programs/recommendation.ts`: seviye ≤ deneyim ve sessions_per_week ≤ gün; en yakın deneyim, sonra en yakın gün, eşitlikte katalog sırası. Uygun yok (ör. 1–2 gün) ile katalog yüklenemedi/yükleniyor ayrı; tekrar dene, göz at ve Şimdilik geç var. Önizleme yalnız kart dokunuşuyla; kopyalama mevcut önizleme ekranının açık eylemi olarak kalır.
- Workout > Example programs başlığı altında küçük "Program önerisi al" eylemi.
- Yeni metinler TR/EN (`src/i18n/messages.ts`).

## Kapsam dışı

Backend, API, şema, profil verisi, native/config, bağımlılık, Diet özelliği, aktif antrenman/taslak davranışı.

## Kabul ve doğrulama (işçi, 2026-12-11)

- [x] `npm run typecheck` — 0 hata.
- [x] `npm run lint` — 0 hata/uyarı.
- [x] `node --test tests/*.test.cjs` — 1148/1148 geçti (yeni `tests/first-entry.test.cjs` 19 test; `example-programs.test.cjs` yeni eylem için güncellendi + 1 test).
- [x] `expo export --platform ios` — başarılı (yalnız JS paketleme; native build/telefon değil).
- [x] Testlerin davranışı yakaladığı kısa mutasyonla denendi (yaratma bayrağı yok sayılınca 5, link yaratma sayılınca 1 test düştü; kaynak geri alındı).
- [ ] iPhone kontrolü — YAPILMADI, bekliyor.
- [ ] Bağımsız inceleme ve sahip kabulü — bekliyor.

## iPhone kontrol listesi (bekliyor)

Madde 1–4 kaldırılmış `welcome` akışını anlatır ve artık denenemez; yerine Görev 010'un listesi (`tasks/010-koruma-kalorisi.md`) geçerlidir. Madde 5–7 (program bulucu ve Workout eylemi) geçerlidir.

1. Yeni e-posta kaydı → "Nereden başlamak istersin?" bir kez açılır; uygulamayı kapatıp açınca normal Workout.
2. Yeni Google/Apple hesabı oluştur → aynı ekran bir kez; mevcut sosyal giriş ve "I already have an Aures account" bağlama → doğrudan Workout.
3. Mevcut hesapla giriş / restore → doğrudan Workout.
4. Antrenman kaydet ve Şimdilik geç → Workout sekmesi, antrenman başlamaz; Beslenme → Nutrition Goals, geri ok Workout'a döner.
5. Program bul → Başlangıç + 3 gün → Full Body A/B; 1–2 gün → "uygun program yok"; uçak modunda → yüklenemedi + Tekrar dene.
6. Öneri kartına dokun → önizleme; geri → bulucu; hiçbir program eklenmemiş olmalı.
7. Workout > Örnek programlar > "Program önerisi al" bulucuyu açar; kare kartlar bozulmamış. VoiceOver radyo etiketleri ve büyük yazı.
