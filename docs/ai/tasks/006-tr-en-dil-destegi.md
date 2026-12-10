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
- Profile > Account/Hesap: Dil / Language satırı (mevcut MenuRow) + Türkçe / English / Cihaz dili radyo seçicisi, İptal ve geri/arka plan ile kapanma. Profile'ın geri kalanı bu aşamada İngilizce.
- Çevrilen: beş sekme etiketi + iOS sekme erişilebilirlik metni; Volume, History (Workouts/Diet anahtarı dahil), Workout, Exercises, Diet ana ekranları; ExerciseBrowser/FilterPanel/ExerciseRow, DietSummaryCard, DietHistory, dinlenme sayacı erişilebilirlik metni; örnek program seviye rozetleri.
- Tarih sunumu dile göre (Intl `en-US`/`tr-TR` veya sabit tablolar); `YYYY-MM-DD`, Pazartesi haftası, `calendarDateIn` ve kullanıcı saat dilimi, birimler, ayrıştırma ve hesaplar değişmedi. Yardımcılar çeviriciyi opsiyonel parametre olarak alır, varsayılan İngilizce çıktı korunur.

## Kapsam dışı / bilinen sınırlar

- Detay, auth, program, research, diagnosis, onboarding ekranları ve Profile'ın geri kalanı çevrilmedi. Sunucu mesajları (`programsError`, `startError` vb.), kullanıcı/program/egzersiz adları ve API verisi olduğu gibi gösterilir.
- DietSummaryCard'a geçen `pending` ("loading"/"unavailable") ekran okuyucu kelimesi İngilizce kaldı.
- Yeni paket, native/app/EAS/Metro ayarı, backend, Sentry değişikliği yok.

## Kontroller (işçi, yerel)

- `npm run typecheck`, `npm run lint`: temiz. `node --test tests/*.test.cjs`: 1124/1124 geçti (yeni `tests/language.test.cjs`: cihaz varsayılanı, yeniden başlatma/çıkış, geciken okuma, hızlı yazma, bozuk kayıt/okuma-yazma hatası, web SSR, anahtar eşliği, tarih/saat dilimi değişmezliği, gerçek bağlamayla Profile seçicisi ve TR→EN sekme başlığı).
- iOS JS export başarılı (yalnız paketleme).
- Mevcut kaynak-metin testleri yeni çeviri çağrılarına uyarlandı; İngilizce ekran testleri harness'ın sabit İngilizce bağlamında çalışır.
- Gerçek tarayıcı, native build ve telefon kontrolü YAPILMADI. Taslak/timer korunması yalnız kaynak düzeyinde (provider key'siz, i18n kodu workout durumuna dokunmuyor) ve harness'ta hook durumunun korunmasıyla gösterildi.
