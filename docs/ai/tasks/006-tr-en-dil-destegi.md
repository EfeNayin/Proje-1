# Görev 006 — Türkçe / İngilizce dil altyapısı

Bakılan: main@80cc7d698d2a1aa09387fa95ed89480979217bff (PR #9 / Görev 005 birleşmiş); ilgili PR: yok (push/PR controller'da).
İnceleme tarihi: 2026-12-10. Dal: `automation/006-tr-en-language`.
Yazan: Aures uygulama işçisi (Claude). İnceleyen: controller'ın bağımsız incelemesi.
Mevcut kuyruk task ID: `006-tr-en-language`. Yetki: Efe, 2026-12-10 (cihaz kabulü/merge/build/yayın izni değildir).

## Yapılan

- `mobile/src/i18n/`: `messages.ts` (EN kaynak, TR aynı anahtar tipine bağlı), `core.ts` (çevirici, `_one/_other` çoğul, gün/ay adları, kas/ekipman etiketleri, tercih deposu), `storage.ts` (native: expo-secure-store; web: yalnız bu anahtar için SSR/hata korumalı localStorage), `index.ts` (`useI18n`, `useLanguageState`, `LanguageProvider`).
- Varsayılan: kayıtlı seçim yoksa ilk cihaz dili `tr`/`tr-*` → Türkçe, diğer/eksik → İngilizce (`expo-localization` `getLocales`/`useLocales`). Manuel seçim `bodytrack.ui_language` anahtarında; çıkışta silinmez. "Cihaz dili" anahtarı siler.
- Yarışlar: okuma sürerken yapılan seçim okunan eski değerle ezilmez; yazmalar sırayla kuyruklanır, son seçim hem ekranda hem kayıtta kazanır; bozuk/okunamayan kayıt cihaz varsayılanına düşer; yazma hatası `saveFailed` ile gösterilir, seçici kapanmaz.
- Sağlayıcı kök layout'u key olmadan sarar; dil değişince ekranlar yerinde yeniden çizilir (remount yok).
- Profile üst başlığı `Profile` / `Profil`; Account/Hesap altında Dil / Language satırı (mevcut MenuRow) + Türkçe / English / Cihaz dili radyo seçicisi, İptal ve geri/arka plan ile kapanma. Profile'ın geri kalanı bu aşamada İngilizce.
- Çevrilen: beş sekme etiketi + iOS sekme erişilebilirlik metni; Volume, History (Workouts/Diet anahtarı dahil), Workout, Exercises, Diet ana ekranları; ExerciseBrowser/FilterPanel/ExerciseRow, DietSummaryCard, DietHistory, dinlenme sayacı erişilebilirlik metni; örnek program seviye rozetleri.
- Tarih sunumu dile göre (Intl `en-US`/`tr-TR` veya sabit tablolar); `YYYY-MM-DD`, Pazartesi haftası, `calendarDateIn` ve kullanıcı saat dilimi, birimler, ayrıştırma ve hesaplar değişmedi. Yardımcılar çeviriciyi opsiyonel parametre olarak alır, varsayılan İngilizce çıktı korunur.

## Kapsam dışı / bilinen sınırlar

- Detay, auth, program, research, diagnosis, onboarding ekranları ve Profile'ın geri kalanı çevrilmedi. Sunucu mesajları (`programsError`, `startError` vb.), kullanıcı/program/egzersiz adları ve API verisi olduğu gibi gösterilir.
- Yeni paket, native/app/EAS/Metro ayarı, backend, Sentry değişikliği yok.

## Kontroller (işçi, yerel)

- `npm run typecheck`, `npm run lint`: temiz. `node --test tests/*.test.cjs`: 1124/1124 geçti (yeni `tests/language.test.cjs`: cihaz varsayılanı, yeniden başlatma/çıkış, geciken okuma, hızlı yazma, bozuk kayıt/okuma-yazma hatası, web SSR, anahtar eşliği, tarih/saat dilimi değişmezliği, gerçek bağlamayla Profile seçicisi ve TR→EN sekme başlığı).
- iOS JS export başarılı (yalnız paketleme).
- Mevcut kaynak-metin testleri yeni çeviri çağrılarına uyarlandı; İngilizce ekran testleri harness'ın sabit İngilizce bağlamında çalışır.
- Gerçek tarayıcı, native build ve telefon kontrolü YAPILMADI. Antrenman taslağının (yarım set formu) dil değişiminde korunması gerçek cihazda denenmedi; yalnız harness testleri ve kaynak kontrolü (provider key'siz) var.

## İlk inceleme düzeltmeleri (2026-12-10, incelenen HEAD `04815e678c8f23603a85c828bb758221da375436`)

1. Diet: DietSummaryCard'a giden `loading`/`unavailable` ekran okuyucu kelimeleri ortak kaynağa taşındı (`diet.pendingLoading`/`diet.pendingUnavailable`; TR: "yükleniyor"/"kullanılamıyor"). `tests/diet-home.test.cjs`: kayıtlı TR seçimiyle gerçek dil store'u üzerinden yükleniyor ve hata durumlarında kart okunuşunda İngilizce durum kelimesi kalmadığı doğrulanır.
2. Profile üst başlığı `profile.title` ile çevrildi; `tests/language.test.cjs` gerçek dil store'uyla TR "Profil"/"Hesap" ve EN "Profile"/"Account" başlıklarını doğrular. Profile'ın geri kalanı (ör. "Sign out") bilerek İngilizce.
3. `onRowPress.toString()` eşitliği kaldırıldı. Yerine davranış testleri: gerçek rest-timer store + `useRestTimer` + `RestTimerStrip`/pill ile EN → TR → EN geçişinde erişilebilirlik metni değişirken timer nesnesi (aynı referans, `startedAt`, 90 sn süre), görünen `1:12` ve sonraki tik (`1:10`) korunur; Diet'te seçili gün (Salı 24 Kasım), Left/Eaten modu, sayılar ve hedef yükleme sayısı geçişte aynı kalır, TR'de gün kısaltmaları/uzun tarih Türkçe olur.

Düzeltme turu kontrolleri (işçi, yerel): `npm run typecheck` ve `npm run lint` temiz; `node --test tests/*.test.cjs` 1128/1128 geçti. Expo v57 Localization belgesi bu turda yeniden okundu (getLocales/useLocales; Expo API kullanımı değişmedi). Tarayıcı, native build ve telefon kontrolü yapılmadı.
