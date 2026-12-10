# Görev 006 — Türkçe / İngilizce dil altyapısı

Taban: main@80cc7d698d2a1aa09387fa95ed89480979217bff (PR #9 birleşmiş). Dal: `automation/006-tr-en-language`. Yetki: Efe, 2026-12-10 (cihaz kabulü/merge/build/yayın değil).

## Yapılan

- `mobile/src/i18n/`: tipli EN/TR kaynak, çevirici (`_one/_other`, gün/ay, kas/ekipman etiketleri), reaktif store + `LanguageProvider` (key'siz, remount yok), ayrı `bodytrack.ui_language` anahtarı (native SecureStore; web yalnız bu anahtar için korumalı localStorage). Çıkışta silinmez.
- Varsayılan: kayıt yoksa ilk cihaz dili `tr`/`tr-*` → TR, diğer → EN. Geciken okuma yeni seçimi ezmez; yazmalar sıralı, son seçim kazanır; bozuk/okunamayan kayıt varsayılana düşer; yazma hatası `saveFailed` ile gösterilir.
- Profile: başlık `Profile`/`Profil`, Hesap altında Dil / Language seçici (Türkçe, English, Cihaz dili; İptal/geri). Profile'ın geri kalanı İngilizce.
- Beş sekme, ana ekranlar ve doğrudan görünen ortak bileşenler (ExerciseBrowser/filtre/satır, DietSummaryCard/DietHistory, rest-timer erişilebilirlik metni) çevrildi. Tarih sunumu dile uyar; `YYYY-MM-DD`, Pazartesi haftası, saat dilimi, birim, ayrıştırma ve hesaplar aynı.
- İnceleme düzeltmeleri (HEAD `04815e6`): Diet `loading`/`unavailable` okunuşu TR; Profile başlığı; `toString()` yerine gerçek store ile EN→TR→EN timer ve Diet seçili gün korunma testleri.

## Kapsam dışı

Detay/auth/program/research/onboarding ekranları, sunucu mesajları ve kullanıcı/API verisi çevrilmedi. Yeni paket, native/EAS/backend/Sentry değişikliği yok.

## Kontroller ve sınırlar

- Controller `3da7b30` üzerinde: typecheck, lint, 1128/1128 test, iOS JS export, kapsam ve `git diff --check` geçti. Bu turda yalnız belge/yorum kısaltıldı; controller yeni HEAD'de yeniden çalıştırır.
- Tarayıcı, native build ve telefon kontrolü YAPILMADI. Antrenman taslağının dil değişiminde korunması cihazda denenmedi.
