> **Arşiv notu (2026-12-20).** Kayıt `docs/ai/tasks/` altından buraya taşındı; aşağıdaki özgün metin değiştirilmedi. `mobile/.env.example`, `mobile/src/monitoring/errorReporting.ts` ve `mobile/tests/error-reporting.test.cjs` bu yeni yola bağlanır. Tarihli kayıtlı durum:
>
> - **Kaynak:** `automation/005-mobil-hata-raporlama`, PR #9 HEAD `16aca83782157830b8db92b4249e3af63f2d1936`.
> - **Birleşme:** PR #9, 2026-12-10'da birleştirildi (main'de `80cc7d6`).
> - **Otomatik doğrulama (PR #9 gövdesi, controller beyanı):** typecheck, lint, 1113/1113 mobil test, iOS JS export, kapsam ve diff kontrolleri.
> - **Bağımsız inceleme:** PR gövdesine göre ayrı, salt okunur bir Claude Code incelemesi "bulgu yok" döndürdü; telefon işletmedi, komutları yeniden çalıştırmadı. GitHub'da review kaydı yok.
> - **Dağıtım:** TestFlight build 1.0.1 (6) incelenen HEAD'den alındı ve gönderildi; temizlik OTA `01a25fb4-89a9-73c3-be9e-360c361344d3`, grup `ea98154e-19a9-49a7-8b74-054a37092086`, `testflight-staging`, runtime 1.0.1 (PR gövdesi).
> - **Sahibin cihaz kabulü:** Efe build'i kurup açtığını, kontrollü JS olayının (`IRONHERO-MOBILE-1`) göründüğünü ve temizlik/yeniden başlatma adımını yaptığını bildirdi, birleştirmeyi yetkilendirdi. Gerçek native çökme iletimi, olay yükünün satır satır incelenmesi ve Sentry sunucu tarafı IP/Data Scrubber ayarları DOĞRULANMADI; bu sınırlar PR gövdesinde kabul sınırı olarak yazılı.
> - **Metinde eskimiş ifade:** "canlı raporlama etkin değildir: DSN ve upload token henüz yok" ve "Bekleyen (sahip/hesap)" bölümü. PR #9'a göre genel DSN ve hassas `SENTRY_AUTH_TOKEN` EAS ortamında doğrulandı (değer istenmedi, yazdırılmadı), build 1.0.1 (6) kaynak harita yüklemesiyle alındı. Açık kalanlar: native çökme iletimi ve Sentry proje gizlilik ayarları (`docs/ai/STATUS.md` "Açık doğrulamalar").
> - **Karar kaydı:** `docs/ai/DECISIONS.md` "Kabul edilmiş ve uygulanmış kararlar".

# Görev 005 — Mobil hata raporlama (Sentry)

Kaynak: main@`ee07f82e44134e30d80a42521214027a57d461a4`. Tarih: 2026-12-10. Kuyruk task ID: `005-mobil-hata-raporlama`.
Bu bir uygulama kaydıdır. Telefon kabulü, birleştirme veya yayın izni değildir. Kod hazır olsa da canlı raporlama **etkin değildir**: DSN ve upload token henüz yok.

## Ne yapıldı

- SDK: `@sentry/react-native` ~7.11.0. `npx expo install` ile SDK 57 uyumlu sürüm kuruldu. Eski `sentry-expo` kullanılmadı. Expo ve React Native sürümleri değişmedi.
- Tek başlangıç noktası: `mobile/src/monitoring/errorReporting.ts`. SDK'yı yalnız bu dosya import eder. `app/_layout.tsx` modül yüklenirken bir kez `initErrorReporting()` çağırır ve kök bileşeni `wrapRoot()` ile dışa aktarır. Init tek seferliktir.
- Metro: `getSentryExpoConfig` kullanılıyor; bundle ve source map'lere Debug ID ekler. Web'deki SecureStore yönlendirmesi aynen korundu.
- Config plugin (`app.json`): `@sentry/react-native/expo`, değerleri `url https://sentry.io/`, `organization ironhero`, `project ironhero-mobile`.

## Yapılandırma

Değişkenlerin hepsi build sırasında gömülür. `.env.example` içinde boş örnekleri var.

| Değişken | Nerede | Not |
|---|---|---|
| `EXPO_PUBLIC_SENTRY_DSN` | `.env` / EAS `production` ortamı (plaintext) | Gizli değil. Boş veya geçersizse raporlama kapalı kalır, uygulama normal açılır. |
| `EXPO_PUBLIC_SENTRY_ENVIRONMENT` | aynı yerler | Küçük harfli bir ad, örneğin `staging`. Boşsa dev build'de `development`, diğerlerinde `release` olur. |
| `EXPO_PUBLIC_SENTRY_VERIFY` | yalnız doğrulama build/update'i | `1` olursa açılışta tek bir sentetik, yakalanmış hata gönderir. Ortam `production` ise yok sayılır. |
| `SENTRY_AUTH_TOKEN` | YALNIZ EAS ortamı (`--visibility sensitive`) veya upload yapılan kabuk | Gizli. Asla `EXPO_PUBLIC_` olmaz, uygulamaya ve git'e girmez. |

EAS Update yalnız EAS ortamındaki değişkenleri okur; `eas.json` `env` alanını okumaz. Bu yüzden DSN, build'in kullandığı EAS ortamında da tanımlı olmalı. Tanımlı değilse update raporlamayı kapatır (çökme olmaz).

## Gizlilik

Kapsam yalnız hata ve çökme raporlamasıdır. Kapalı olanlar: replay, ekran görüntüsü, view hierarchy, tracing, profiling, log/konsol yakalama, oturum (release health), app-hang, breadcrumb, başarısız istek yakalama, `sendDefaultPii`. `Breadcrumbs`, `HttpContext` ve `ModulesLoader` entegrasyonları çıkarıldı.

**JS olayları:** `beforeSend` (`scrubEvent`) olayı bir izin listesine indirir. Kalanlar: hata türü, maskelenmiş mesaj, yerel değişkenleri çıkarılmış stack, release/dist/environment, os/device/app/ota_updates bağlamı ve Debug ID. Silinenler: user, request, breadcrumbs, extra ve izin listesinde olmayan bağlam ve tag'ler. Mesajlarda e-posta, JWT/Bearer, URL query ve JSON gövde maskelenir; metin 300 karakterle sınırlanır. Bu düzen, bir mesajın içine yazılmış rastgele bir sayının (örneğin kilo değerinin) gönderilmeyeceğini garanti etmez.

**Native olaylar:** `beforeSend` ve `beforeBreadcrumb` yalnız JS tarafında çalışır. SDK bunları native SDK'ya iletmez (`wrapper.js` `initNativeSdk`). Dolayısıyla bir native iOS çökme raporu `scrubEvent` filtresinden **geçmez**. Native tarafı yalnız iletilen seçenekler sınırlar: `sendDefaultPii:false`, `maxBreadcrumbs:0`, ekran görüntüsü ve view hierarchy kapalı, oturum ve app-hang kapalı. Native rapor yine de cihaz modeli, iOS sürümü, thread stack'leri ve SDK'nın rastgele kurulum kimliğini içerebilir. Sentry projesinde sahibin açması önerilen iki ayar: "Prevent storing of IP addresses" ve sunucu tarafı veri temizleme (Data Scrubber). Bu ayarlar koddan doğrulanamaz.

## Native uyumluluk kararı

Yeni bir native modül ve config plugin eklendi. TestFlight'taki Aures **1.0.0 (5)** / runtime `1.0.0` bunları içermiyor.

- `app.json` sürümü `1.0.0` → **`1.0.1`** yapıldı. `appVersion` politikası korundu; yeni runtime `1.0.1`.
- Bu kodu taşıyan bir update yalnız runtime `1.0.1` build'lerine gider. Build 5 bu update'i **alamaz**, yeni native build gerekir. Bu engeli EAS runtime eşleşmesi sağlıyor.
- `npm run update:staging` ön kontrolü, hedef build'in runtime'ı `1.0.0` iken yayını durdurur ("Runtime mismatch"). Bunu test etmek için `tests/expo-updates-config.test.cjs` dosyasına yeni bir test eklendi. Ön kontrol zayıflatılmadı.
- Uygulama adı, slug, bundle ID, scheme, EAS projesi ve kanalı değişmedi. Build veya update başlatılmadı.

## Source map yükleme (kimlik bilgisi yokken çalışmaz)

- **EAS Build:** Xcode build adımı (`sentry-xcode.sh`) source map ve dSYM'leri `SENTRY_AUTH_TOKEN` ile yükler. Betiğe göre token tanımlı değilse sentry-cli başarısız olur ve build **hata vererek durur**; yükleme olmadan başarılı görünen bir build çıkmaz. Bu, betik okunarak çıkarıldı; gerçek bir build'de gözlenmedi. Sahibin seçenekleri:
  - Token'ı tanımla: `npx eas-cli@latest env:set --name SENTRY_AUTH_TOKEN --environment production --visibility sensitive`.
  - Ya da sembol yüklemesinden bilerek vazgeç: EAS ortamına `SENTRY_DISABLE_AUTO_UPLOAD=true` ekle. Bu durumda stack trace'ler okunabilir olmaz.
- **EAS Update:** `eas update` komutu `dist/` üretir. Ardından `npm run sentry:upload-update-sourcemaps` (`sentry-expo-upload-sourcemaps dist`) çalıştırılır. Token yoksa betik çıkış kodu 1 ile durur. Komutu token'ın bulunduğu ortamda çalıştırmak için: `npx eas-cli@latest env:exec production "npm run sentry:upload-update-sourcemaps"`.
- **Eşleme:** release ve dist değerlerini SDK native taraftan alır (`bundleId@version+build`, build numarası). Update kimliği `ota_updates` bağlamında yer alır ve ayrıca `expo-update-id` / `expo-is-embedded-update` tag'leri olarak eklenir. Haritalar Debug ID ile eşleşir; yerel `expo export --source-maps` çıktısında `debugId` bulunduğu doğrulandı.

## Kontrollü test

Gerçek event testi doğru build'de yapılır:

1. Sahip bir doğrulama build'i veya update'i için EAS ortamına şunları koyar: `EXPO_PUBLIC_SENTRY_DSN`, `EXPO_PUBLIC_SENTRY_ENVIRONMENT=staging` ve `EXPO_PUBLIC_SENTRY_VERIFY=1`.
2. Uygulama açılınca, uygulamayı çökertmeden tek bir "Aures Sentry verification event (synthetic …)" hatası gönderilir.
3. Doğrulamadan sonra `EXPO_PUBLIC_SENTRY_VERIFY` kaldırılır.

Herkese açık bir crash düğmesi yok. Native çökme teslimi henüz doğrulanmadı; bunun için ayrı ve bilinçli bir test build'i gerekir.

## Gerçek kontroller (worker, 2026-12-10)

`npm run typecheck` ve `npm run lint` hatasız geçti. `node --test tests/*.test.cjs` 1113/1113 geçti; yeni `error-reporting` testleri sahte bir SDK ile çalışır, ağ kullanmaz. `expo export --platform ios` başarılı. JS export native build değildir; gerçek Sentry teslimi de değildir.

## Bekleyen (sahip/hesap)

DSN ve `SENTRY_AUTH_TOKEN` tanımlanmalı. Ardından yeni bir 1.0.1 native build alınmalı, gerçek event ve native çökme teslimi doğrulanmalı, okunabilir stack trace (build ve update) ve Sentry proje gizlilik ayarları kontrol edilmeli. iPhone'da hiçbir şey denenmedi.
