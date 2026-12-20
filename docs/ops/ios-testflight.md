# iOS: geliştirme, TestFlight ve OTA

> Bu kılavuz 2026-12-20'de kök `README.md`'den taşındı. Aşağıdaki bölümler **5 Kasım 2026 tarihli kayıtlardır** (simülatör doğrulaması,
> ilk TestFlight yapısı hazırlığı, iPhone test yolları). O günkü cümleler ("hiçbir yapı yüklenmedi",
> "ilk numarayı EAS belirler", fiyatlar) bugünkü durumu anlatmaz. Güncel yapı, OTA ve kabul bilgisi:
> [`docs/ai/STATUS.md`](../ai/STATUS.md) ve görev kayıtları.

## Güncel işaretçiler (dosyalardan, bu belge yazılırken okundu)

- **OTA iş akışı** (`testflight-staging` kanalı, `npm run update:check` / `npm run update:staging`, çalışma zamanı
  eşleşmesi, geri alma): zaten [`mobile/README.md`](../../mobile/README.md) içinde, "TestFlight güncellemeleri" bölümünde;
  burada yinelenmez. Backend ve migration'lar, bağımlı bir OTA'dan **önce** dağıtılmış ve hazır olmalıdır
  ([staging-deployment.md](staging-deployment.md)).
- **Yapı profili:** [`mobile/eas.json`](../../mobile/eas.json) (`testflight-staging`: `distribution: store`, `autoIncrement`,
  `channel: testflight-staging`, `environment: production`, `EXPO_PUBLIC_API_URL`).
- **Kimlik ve sürüm:** [`mobile/app.json`](../../mobile/app.json) (görünen ad `Aures`, `slug`/şema `aures`, iOS paket kimliği
  `com.efenayin.aures`, `runtimeVersion.policy: appVersion`). Yerel API adresi: `mobile/.env` →
  `EXPO_PUBLIC_API_URL` ([local-development.md](local-development.md)).
- **Hata raporlama (Sentry) yapılandırması:** [`docs/archive/tasks/005-mobil-hata-raporlama.md`](../archive/tasks/005-mobil-hata-raporlama.md).
- **Yerel/simülatör kontrolü ile fiziksel cihaz kontrolü aynı şey değildir:** simülatör ve `node --test` sonuçları
  telefon kabulü sayılmaz; kabul yalnız Efe'nin bildirdiği kapsamda geçerlidir (`STATUS.md`).

## iPhone'da test etmenin dört yolu (5 Kasım 2026; hangisi Windows'ta ne yapar)

| Yol | Windows'ta | Durum |
|---|---|---|
| **Expo Go, fiziksel iPhone** | Metro WSL2'de çalışır; telefon aynı ağdan ona bağlanır | WSL2 NAT'ı telefonu engelleyebilir: `%UserProfile%\.wslconfig` içinde `[wsl2] networkingMode=mirrored` (Win 11 22H2+) veya `npx expo start --tunnel` (ek paket ister). **Hedefte denenmedi.** Hosted staging'e bağlanmak için `mobile/.env`'e URL yeter |
| **EAS development build (fiziksel iPhone)** | `eas build` bulutta çalışır, Mac gerekmez | **Bugün yok:** `eas.json`'da yalnız `testflight-staging` profili var; `development` profili ve `expo-dev-client` bağımlılığı eklenmedi (bu görevde bağımlılık değiştirilmedi). Apple Developer hesabı, cihaz kaydı ve telefonda Developer Mode gerekir |
| **TestFlight** | `eas build --profile testflight-staging` bulutta; `eas submit` | Profil var. 5 Kasım itibarıyla imzalama **sahibin etkileşimli Apple girişi** yüzünden bekliyor. `ITSAppUsesNonExemptEncryption` kararı sahipte (yerel `app.json` değişikliği) |
| **Uzak iOS simülatörü** | tarayıcı/CLI üzerinden | 5 Kasım 2026'da doğrulandı: Expo **EAS Simulator = sınırlı erişimli ön izleme**, planlara dahil değil, bekleme listesi ([docs](https://docs.expo.dev/preview/simulators/introduction.md)), fiyat yayımlanmamış, Maestro desteği doğrulanmadı (agent-device/Argent/Appium belgelenmiş). **Appetize** (3. taraf): Free $0 (30 dk/ay, 3 dk oturum), Starter $59/ay yıllık faturalı (500 dk), Premium $319/ay ([fiyat sayfası](https://appetize.io/pricing)); simülatör derlemesi için `eas.json`'da `ios.simulator: true` profili gerekir (bugün yok). **Hiçbir abonelik satın alınmadı ve önerilmiyor**; önce bekleme listesi/ücretsiz katman denenebilir |

**Önemli sınır:** Maestro ile yapılan yerel iOS Simülatörü klavye/dokunma doğrulaması Windows'ta yeniden üretilemez; yarım kalan klavye görevi için bir Mac, fiziksel iPhone veya yukarıdaki uzak simülatörlerden biri gerekir (bkz. `docs/archive/PROJE_1_CODEX_INCELEME.md` Adım 78 kontrol noktası).

## Mobil istemci ↔ staging (5 Kasım 2026, iOS simülatörü; fiziksel cihaz DEĞİL)

**Yapılandırma.** Yalnız yerel, Git dışı `mobile/.env` içinde `EXPO_PUBLIC_API_URL=https://proje-1-t6lh.onrender.com`
(istemci `/api/v1`'i kendisi ekler; URL'ye yazılmaz; kaynakta sabit adres yok; `.env.example`'ın amacı —
yerel geliştirme — değişmedi). Önceki yerel değer `.env`'de yorum satırı olarak durur. `EXPO_PUBLIC_*` değerleri
pakete **düz metin** girer: backend sırları, JWT anahtarı, veritabanı adresi ve Resend anahtarı mobil
yapılandırmaya **asla** yazılmaz. Expo belgesine göre `.env` düzenlemesi için CLI'yi yeniden başlatmak gerekmez,
çalışan uygulamada **tam yeniden yükleme** (Expo Go'da sallayıp *Reload*) gerekir; bu bilgi *canlı* belge
sayfasından okundu (v57'ye özel sayfa değil) ve kabuk ortam değişkeninin `.env`'e önceliğini belge söylemiyor.
Deneysel doğrulama: yalnız `.env` ile başlatılan Metro'nun ürettiği iOS paketinde `EXPO_PUBLIC_API_URL`
hosted adrese sabitlendi, `localhost:8000` yalnızca yorum ve hata metninde geçiyor. Yeniden yükleme işe
yaramazsa Metro'yu `npx expo start --clear` ile yeniden başlat.

**Dışarıdan sağlık (bağımsız):** `/health` 200 `{"status":"ok","environment":"staging"}` (≈ 0,41 sn),
`/health/ready` 200 `{"status":"ready"}` (≈ 0,31 sn), `/docs` 404. Servis o anda **uyanıktı**; **soğuk başlangıç
ölçülmedi**.

**Yöntem ve sınır.** Mevcut `e2e/scripts/up.sh|run.sh|down.sh` kasıtlı olarak **yerel Docker yığınına** bağlı
(hesabı `127.0.0.1`'e kaydeder, `down -v` ile hacim siler); hosted staging'e **yönlendirilmedi** ve korumaları
gevşetilmedi. Yalnız özel `BodyTrack-E2E` simülatörü (Expo Go SDK 57, temiz Keychain), mevcut adım dosyaları
(`open-app`, `sign-out`, `sign-in`) ve depo dışında yazılan, tek kullanımlık Maestro akışları kullanıldı;
bu akışlar depoya **eklenmedi**. Maestro `--udid` ile yalnız özel simülatöre bağlandı; sahibin cihazına/
Keychain'ine dokunulmadı.

**Geçici hesap:** `bt-staging-test-9a5500@example.com` / `bt_stg_9a5500` (`example.com`'a posta gitmez; kurtarma
e-postası **gönderilmedi**). Hız sınırları açık bırakıldı: 1 kayıt, 1 arayüz girişi (çıkıştan sonra), 1 API giriş
denemesi (silme sonrası, 401); başarısızlık döngüsü yok, yazma isteklerine otomatik yeniden deneme eklenmedi.

| # | Doğrulama (simülatör, native UI) | Sonuç |
|---|---|---|
| 1 | Kayıt (arayüzden) ve giriş | geçti — kayıt sonrası doğrudan Training ekranı; ayrıca çıkıştan sonra yeniden giriş geçti |
| 2 | Training ekranı katalogu yüklüyor | geçti — seçici filtresiz liste ve "Barbell Bench" araması (Barbell/Decline Barbell/Incline Barbell Bench…) geldi |
| 3 | Antrenman başlat, egzersiz ekle | geçti (check-in "Skip" ile atlandı) |
| 4 | **Tam bir** çalışma seti, 80 kg × 8 | geçti — "Set 1, 80 … 8 reps", "1 working sets", "Set 2" yok |
| 5 | Antrenmanı bitir | geçti (onay iletişim kutusu "Finish") |
| 6 | Geçmişten aç, seti doğrula | geçti — "…, 1 sets" → "Edit workout", "Barbell Bench Press", "1 working sets", "80 kg", "× 8" |
| 7 | Uygulamayı kapatıp aç: oturum + veri | geçti — giriş ekranı **görünmedi**, "Profile" sekmesi geldi, geçmiş ve set aynı |
| 8 | Çıkış → özel veri temizliği | geçti — çıkış sonrası "Recent workouts", "…, 1 sets", "Barbell Bench Press" yok; kapatıp açınca hâlâ çıkış durumunda; yeniden girişte veri **sunucudan** geri geldi |
| 9 | Hesap silme (temizlik) | geçti — uygulamadan silme, "Your account has been deleted" bildirimi, yeniden açılışta oturum kapalı; API'de silinen bilgilerle giriş **401** |

Kanıt: Maestro komut kayıtları (`commands.json`) — yolculuk 83 komut (81 tamamlandı, 2 atlandı), çıkış/yeniden
giriş 37 (35 tamamlandı, 2 atlandı), silme onayı + yeniden açılış 16 (15 tamamlandı, 1 atlandı); **hiçbiri
başarısız değil**. Atlananların hepsi koşullu `runFlow`: iOS'un "Open in Expo Go?" iletişim kutusu bu açılışlarda
görünmediği için "Open" dokunuşu atlandı (yolculuk akışının 2 yeniden açılışı, çıkış akışının 2'si, silme
akışının 1'i); Expo Go ilk kurulum tanıtması ise çalıştı. Ekran görüntüleri depo dışındaki geçici dizinde.

**Dürüstçe sınırlar ve bulgular:**
- Bu bir **simülatör**; fiziksel iPhone, VoiceOver, Dynamic Type, hücresel ağ ve gerçek Keychain davranışı denenmedi.
  Uygulama Expo Go içinde (geliştirme sunucusu) çalıştı; **imzalı/TestFlight yapısı denenmedi**.
- "Özel veri temizlendi" yalnızca **ekrandan** doğrulandı; SecureStore/Keychain ve cihaz depolama içeriği
  doğrudan incelenmedi. Silinen hesabın veritabanı satırlarının gittiği sunucu veritabanında **incelenmedi**
  (uygulama bildirimi + giriş 401); katalog seed'ine dokunulmadı.
- **Uygulama kusuru bulunmadı; kaynak değişmedi.** Üç sorun **araç/ortam** kaynaklıydı: (a) kayıt formunda
  `tapOn: "Email"` etiketi giriş alanı yerine etiket metnine denk geldi (yalnız "First name" doluydu); sunucuya
  göndermeden placeholder metinleriyle düzeltildi; (b) **makinenin diski doldu** (ENOSPC): Maestro'nun terminal
  çıktısı kayboldu ve komutlar çalışmadı — sonuçlar `commands.json`'dan çıkarıldı, silme akışı disk açılana
  kadar bekledi; (c) silme akışında `scrollUntilVisible: id delete-account-confirm` 15 sn'de zaman aşımına
  uğradı, oysa düğme ekranda görünürdü — nedeni **açıklanamadı** (yerel yığındaki aynı akış önceden geçmişti);
  onay "Yes, delete my account" metniyle verildi. Erişilebilirlik kimliğinin bu panelde ağaçta olup olmadığı
  ayrıca incelenmeli.
- Docker Desktop disk dolunca başlamaz hale geldi (`Docker Desktop is unable to start`); geliştirme servisleri
  (backend/db/redis) bu yüzden durmuş olabilir. Docker'a, hacimlere ve imajlara **dokunulmadı**.
- Yeni dağıtımın doğruladıkları bu yolculukla **sınırlı**. Birkaç başarılı istek ve sağlıklı `/health` genel yayın
  hazırlığını göstermez.

## İlk iPhone test yapısı: Aures, TestFlight, staging (5 Kasım 2026)

**Durum: yapılandırma doğrulandı; bulutta derleme ve imzalama için sahibin Apple oturumu gerekir. Hiçbir yapı
henüz yüklenmedi, hiçbir tester'a dağıtılmadı, gerçek iPhone'da hiçbir şey denenmedi.** Bu bölüm üç şeyi ayırır:
*yapılandırma doğrulaması* (aşağıda yapıldı), *bulut derlemesinin tamamlanması* (yapı durumu için proje günlüğüne,
Adım 76'ya bak) ve *gerçek iPhone davranışı* (hiç yapılmadı).

**Kimlik.** Görünen ad **Aures**, `slug` ve URL şeması `aures`, iOS paket kimliği `com.efenayin.aures`
(`mobile/app.json`). *Aures* sahibin bilinçli seçimidir; aynı adı kullanan ilgisiz uygulamalar olduğu bilinerek
korundu. **App Store adı uygunluğu ve marka taraması YAPILMADI.** `CFBundleDisplayName` (telefonda görünen ad)
App Store Connect'teki *liste adından* bağımsızdır; Apple liste adını reddederse başka bir ad **sessizce
seçilmeyecek**, karar sahibe döner. Dahili adlar (backend, veritabanı, migration, `bodytrack.*` depolama anahtarları,
`package.json` adı `mobile`) bilerek değişmedi: depolama anahtarlarını değiştirmek kayıtlı oturumları düşürürdü.
`mobile://` şemasına kodda, testlerde ve E2E akışlarında hiçbir başvuru yoktu (yalnız `app.json`).

**Expo sahipliği.** Önceden `owner`/`projectId`/`eas.json` yoktu; korunacak bir ilişki bulunmadı. `eas init` ile
kişisel hesapta **`@efe_nayn/aures`** (ID `751aebe3-68ef-4617-ac03-9060ce2d0d81`) oluşturuldu; `owner: efe_nayn` ve
`extra.eas.projectId` `app.json`'a yazıldı. Sahibin ikinci bir Expo hesabı (`efenayns-team`) de var; **kullanılmadı** —
projeyi ekibe taşımak istenirse ayrı bir karar. `eas init` ayrıca EAS panelindeki proje ikonunu uygulamanın
**şablon** ikonundan ayarladı (aşağıya bak).

**Derleme profili `testflight-staging`** (`mobile/eas.json`): `distribution: "store"`, `autoIncrement: true`,
`cli.appVersionSource: "remote"` (derleme numarasını EAS tutar ve her derlemede artırır; `version` `1.0.0`; ilk numarayı EAS belirler, **bu işte henüz bir derleme olmadı**) ve
`env.EXPO_PUBLIC_API_URL=https://proje-1-t6lh.onrender.com` **açıkça verilir** (yerel, Git dışı `.env` buluta gitmez
ve gerekmez). `EXPO_PUBLIC_*` değerleri pakete düz metin girer ve `eas.json` depoda durur: yalnız herkese açık
adres vardır, **sır yoktur**. Bu profil App Store Connect'e **yüklemez** (yükleme ayrı `eas submit` adımıdır;
bu işte yapılmadı); OTA güncelleme, abonelik, bildirim, analitik SDK'sı eklenmedi.

**Buluta ne gider (kanıtlandı).** EAS, `.easignore` varsa **tüm `.gitignore` dosyalarının yerine** onu okur ve
yalnız Git deposu kökünden. Bu yüzden kökteki `.easignore` mevcut kuralları aynen tekrarlar ve ayrıca `backend/`,
`render.yaml`, `docker-compose.yml`, `mobile/e2e/`, `mobile/tests/`, kökteki `*.md`/`*.txt`, tüm `.env*`,
`.claude/` ve `.git`'i dışlar (kabuk bir klonun `.git`'i dışlanan backend kaynağını ve notları da taşırdı).
`eas build:inspect --platform ios --stage archive --profile testflight-staging --output <boş dizin>` ile arşiv
**yerelde** üretilip incelendi: 192 dosya, **hepsi Git'te izlenen dosya**; `backend/`, `e2e`, `tests` yalnız **boş
dizin iskeleti**; `.env`, dump, `*.sql`, anahtar/sertifika, `AGENTS.md`, Unicode hazırlık metni, kanıt dosyası
**yok**. `cli.requireCommit` **kullanılmadı**: kirli çalışma ağacında (sizin commit'lenmesini istemediğiniz
`docker-compose.yml` değişikliği ve izlenmeyen iki dosya) derlemeyi tümden engeller; bu dosyalar zaten
`.easignore` ile dışlanır. Derlemenin kaynağı, EAS'in kaydettiği Git commit'i ve temiz `mobile/` ile
tanımlanır. Her derlemeden önce yeniden denetle: `git status --short mobile .easignore` boş olmalı.

**ATS (App Transport Security).** Çözümlenen yapılandırmada `NSAllowsArbitraryLoads: true` (+ `localhost`
istisnası) çıktı; bu açık metin HTTP'ye izin verir. API HTTPS olduğundan `app.json`'da `ios.infoPlist.
NSAppTransportSecurity = {NSAllowsArbitraryLoads: false}` açıkça verildi ve yeniden çözümlenerek doğrulandı.
Expo Go bundan etkilenmez; ileride bir *geliştirme istemcisi* yapısı yerel HTTP'ye bağlanacaksa ayrıca istisna ister.

**Cihaz desteği.** Yalnız iPhone (`supportsTablet: false`, dikey yön). iPad'de uygulama yüklenebilir ama iPhone
uyumluluk modunda çalışır; **tasarlanmadı ve denenmedi**. Android bu yapıda yok. Minimum iOS sürümü ve gerçek
cihaz uyumluluğu SDK 57 varsayılanına bırakıldı; **doğrulanmadı**.

**İzinler.** Kamera, mikrofon, konum, kişiler, fotoğraf, bildirim, arka plan modu **yok** (ilgili paketler
bağımlılıklarda yok). Tek `NS*UsageDescription`: `NSFaceIDUsageDescription` — `expo-secure-store` eklentisinin
varsayılanı; kodda biyometrik/`requireAuthentication` kullanımı **yok** (0 eşleşme), yani yalnız bir izin metni.
Gerekirse yapılandırmadan çıkarılabilir; **şimdi değiştirilmedi** (App Store incelemesi sorabilir).

**Görseller (şablon, onaylı DEĞİL).** `icon.png` (1024×1024, alfa yok) Expo'nun **varsayılan şablon ikonudur**
(mavi "A" şekli), `splash-icon.png` şablon açılış ızgarasıdır; Android ikonları şablondan kalmadır; kullanılmayan `react-logo*` ve `partial-react-logo` dosyaları kaldırıldı, `login/hercules-bronze.jpg`'in (2026-12-20'de kullanılmadığı doğrulanarak silindi) **kaynağı/lisansı
doğrulanmadı** (kodda yalnız bir testte geçiyor). Marka görseli **uydurulmadı**; Aures ikonu, açılış ekranı ve
mağaza görselleri sahibin işidir. Şablon ikon TestFlight'ta görünür; mağaza incelemesine gitmeden değişmelidir.

**Kontroller (yalnız yapılandırma/kaynak; native derleme değil):** `tsc --noEmit` 0 hata, `npm run lint` 0 uyarı,
`node --test tests/*.test.cjs` **712/712 geçti**, `expo config` (public + introspect) beklenen kimliği verdi,
`expo-doctor` **20/21** geçti. Başarısız tek kontrol: SDK 57 paketlerinde **yama sürümü kayması** (örn. `expo`
57.0.20, beklenen 57.0.31; 15 paket). Simülatörde doğrulanan kilit dosyasını değiştirmemek için **yükseltilmedi**;
mağaza yapısı öncesi ayrı bir iş olarak (`npx expo install --check`) ele alınmalı. Plan: ücretsiz Expo planı;
ücretli yükseltme gerekmedi. `eas-cli` 27.4.1 `npx` ile (kalıcı kurulum yok).

**Mağaza/gizlilik için YAPILMAYANLAR:** gizlilik politikası ve destek URL'si; App Privacy ("nutrition label")
beyanı (e-posta, kullanıcı kimliği, kilo/antrenman/sağlık-fitness verisi toplanıyor); **ihracat uyumluluğu**
(`ITSAppUsesNonExemptEncryption` ayarlanmadı: bu sahibin hukuki beyanıdır, App Store Connect her yapıda soracaktır);
yaş derecelendirmesi; mağaza adı/marka taraması; gerçek ikon ve görseller. Uygulama içi **hesap silme** vardır
(Apple şartı) ve simülatörde doğrulandı.

**Hâlâ açık yayın engelleri (bu yapı bunları KAPATMAZ):** Render güvenilir istemci IP'si/proxy doğrulaması;
doğrulanmış gönderen alan adı ve gerçek kurtarma e-postası teslimi (`onboarding@resend.dev` yalnız Resend hesap
sahibine gönderir); ücretsiz katmanda soğuk başlangıç (≈ 1 dk + Neon uyanması; mobil bunu ağ zaman aşımı gibi
görebilir); fiziksel cihaz testi (Keychain, VoiceOver, Dynamic Type, hücresel ağ); mağaza/gizlilik gereksinimleri.
