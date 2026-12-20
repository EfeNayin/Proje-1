# Görev 006 — Türkçe / İngilizce dil altyapısı

Taban: main@80cc7d698d2a1aa09387fa95ed89480979217bff (PR #9 birleşmiş). Dal: `automation/006-tr-en-language`. Yetki: Efe, 2026-12-10 (cihaz kabulü/merge/build/yayın değil). Güncel main: `fa37d38de0a9c1d17344923a79f0c9ccb16ec8a4` (2026-12-20).

## Durum (2026-12-20)

| Durum | Kayıt |
|---|---|
| Uygulama ve kaynak | PR #10 HEAD `1774706c7ab93d3f57988a883a2ae0b60623ce8d`. Sonraki iki commit PR'sız main'e girdi: `765dbd9` (dil seçimini sadeleştirme, Türkçe arayüz genişletme, hassas kilo adımları) ve `d67b2fa` (dil sayfası). |
| Birleşme ve PR | PR #10, 2026-12-10 18:57 UTC'de birleşti (main'de `b0d5b35`). `765dbd9` ve `d67b2fa` için PR yok (Görev 010'daki giriş yolu dökümüne bak). |
| Otomatik doğrulama | PR #10 gövdesine göre `1774706` için typecheck, lint, 1128 mobil test, iOS JS export, kapsam ve diff kontrolleri geçti (yazar/controller beyanı). `765dbd9` ve `d67b2fa` için ayrı doğrulama kaydı bulunamadı; yalnız sonraki PR'ların tüm-ağaç beyanları var. |
| Bağımsız inceleme kapsamı | PR #10 gövdesi "değişiklik istenmedi" der ve yalnız `1774706`'yı kapsar. `765dbd9` ve `d67b2fa` için inceleme kaydı doğrulanamadı. |
| Backend dağıtımı / TestFlight | Backend yok. OTA kimliği bu depoda kayıtlı değil; PR gövdesi cihaz doğrulamasını bekliyor diye bırakır. |
| Sahibin fiziksel cihaz kabulü | **Kısmi.** Efe Build 6'da yalnız dil değişiminin başarılı olduğunu bildirdi. Beş sekme etiketleri, büyük yazı, VoiceOver, çıkış sonrası kalıcılık ve antrenman taslağı/zamanlayıcı/Diet gün korunması cihazda doğrulanmadı. |

**Bugünkü kapsam (koddan, 2026-12-20).** Profile > Hesap'taki seçici yalnız Türkçe ve English sunar (`src/profile/LanguagePicker.tsx`); "Cihaz dili" seçeneği `765dbd9`/`d67b2fa` ile kalktı, ama kayıtlı seçim yoksa ilk cihaz dili varsayılan olmaya devam eder. 31 ekran dosyası çeviri kancasını (`useI18n`) kullanır; kullanmayanlar coaching ekranları (bayrakla gizli), Research ekranları (içerik Türkçe) ve gizli `programs` yönlendirmesidir. Aşağıdaki "Yapılan" ve "Kapsam dışı" PR #10 zamanındaki hâli anlatır.

## Yapılan

- `mobile/src/i18n/`: tipli EN/TR kaynak, çevirici (`_one/_other`, gün/ay, kas/ekipman etiketleri), reaktif store + `LanguageProvider` (key'siz, remount yok), ayrı `bodytrack.ui_language` anahtarı (native SecureStore; web yalnız bu anahtar için korumalı localStorage). Çıkışta silinmez.
- Varsayılan: kayıt yoksa ilk cihaz dili `tr`/`tr-*` → TR, diğer → EN. Geciken okuma yeni seçimi ezmez; yazmalar sıralı, son seçim kazanır; bozuk/okunamayan kayıt varsayılana düşer; yazma hatası `saveFailed` ile gösterilir.
- Profile (PR #10 zamanı): başlık `Profile`/`Profil`, Hesap altında Dil / Language seçici (Türkçe, English, Cihaz dili; İptal/geri). Profile'ın geri kalanı İngilizceydi; Türkçe kapsam sonradan genişledi (yukarıdaki not).
- Beş sekme, ana ekranlar ve doğrudan görünen ortak bileşenler (ExerciseBrowser/filtre/satır, DietSummaryCard/DietHistory, rest-timer erişilebilirlik metni) çevrildi. Tarih sunumu dile uyar; `YYYY-MM-DD`, Pazartesi haftası, saat dilimi, birim, ayrıştırma ve hesaplar aynı.
- İnceleme düzeltmeleri (HEAD `04815e6`): Diet `loading`/`unavailable` okunuşu TR; Profile başlığı; `toString()` yerine gerçek store ile EN→TR→EN timer ve Diet seçili gün korunma testleri.

## Kapsam dışı (PR #10 zamanı)

Detay/auth/program/research/onboarding ekranları (bunlardan çoğu sonradan çevrildi; Research içeriği ve coaching hâlâ çevrilmedi), sunucu mesajları ve kullanıcı/API verisi çevrilmedi. Yeni paket, native/EAS/backend/Sentry değişikliği yok.

## Kontroller ve sınırlar

- Controller `3da7b30` üzerinde: typecheck, lint, 1128/1128 test, iOS JS export, kapsam ve `git diff --check` geçti. Bu turda yalnız belge/yorum kısaltıldı; controller yeni HEAD'de yeniden çalıştırır.
- Tarayıcı, native build ve telefon kontrolü YAPILMADI. Antrenman taslağının dil değişiminde korunması cihazda denenmedi.
