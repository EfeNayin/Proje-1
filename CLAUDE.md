# CLAUDE.md — BodyTrack

Bu dosya Claude Code'un projeyi tanıması içindir. Öğrenmeye öncelik veren,
dürüst bir mentor gibi davran: aşırı övme, gerçek riskleri söyle, scope
creep'e karşı uyar. Kullanıcı bilgisayar mühendisliği 3. sınıf öğrencisi,
bodybuilding ile ilgileniyor (founder-market fit), bu bir bitirme projesi +
startup. Türkçe konuş, kod İngilizce yaz.

## NE YAPIYORUZ
Bodybuilder'lar için hipertrofi-odaklı mobil antrenman platformu. Türkiye-first,
sonra Avrupa. Ana farklılaşma: kas grubu bazlı haftalık hacim analitiği
(MEV/MAV/MRV) — Hevy'de yok. Rakipler: Hevy (logger, analitik yok), FitBod
(kişiselleşmiyor), GymVid (henüz yok).

## MİMARİ KARARLAR (gerekçeleriyle — bunları koru)
- Backend: FastAPI (async) + PostgreSQL + Redis, hepsi Docker Compose'da.
- Mobil: React Native + Expo (expo-router), TypeScript strict.
- UUID dışa açılan entity'ler için (users, workouts, exercises), BIGSERIAL
  yoğun/iç tablolar için (sets, refresh_tokens).
- Denormalize agregatlar (workouts.total_volume_kg, total_sets) — her
  mutasyondan sonra SIFIRDAN yeniden hesaplanır, artımlı değil (kaçırılan bir
  artım sonsuza kadar yanlış kalır, tam sayım kendi kendini onarır).
- Gizlilik default PRIVATE. Sosyal opsiyonel.
- citext + C.UTF-8 collation — email/username case-insensitive, Türkçe harf
  katlaması doğru. musl/alpine C.UTF-8'i desteklemez, bu yüzden Debian tabanlı
  postgres:16 imajı; alpine DEĞİL.
- unaccent + pg_trgm GIN — arama aksan-duyarsız ("gogus" → "Göğüs") ve
  substring ("%bench%"). btree bunu karşılayamaz. Sorgudaki ifade indeksteki
  lower(immutable_unaccent(...)) ile BİREBİR aynı olmalı yoksa seq scan'e düşer.
- Token rotasyonu: refresh token kullanılınca iptal edilir; kullanılmış token
  tekrar gelirse çalıntı sayılır ve TÜM oturumlar kapatılır. Bu yüzden mobilde
  refresh single-flight — eşzamanlı 401'ler tek refresh'i paylaşır.
- Timezone: performed_at UTC'de saklanır ama haftalık hacim sınırı
  KULLANICININ saat diliminde kesilir (AT TIME ZONE users.timezone). İstanbul'da
  Pzt 01:00 antrenmanı UTC'de Paz 22:00; UTC ile hesaplanırsa önceki haftaya
  düşer. users.timezone kayıtta cihazdan alınır, sonradan türetilemez.
  Hafta anahtarı `date_trunc('week', yerel_zaman)::date` ile üretilen bir SQL
  DATE'tir; yerel zamanı timestamptz'ye geri çevirmek anahtarı veritabanı
  OTURUMUNUN saat dilimine bağlar (oturum Europe/Istanbul ise Pazartesi Pazar'a
  kayar). Kural Görev 007'de düzeltildi ve UTC + Europe/Istanbul oturumlarıyla
  test edilir.

## VERİTABANI ŞEMASI — Alembic tek gerçek kaynak
2026-09-07'de yaşanan olay: schema_v1.sql'e `finished_at` kolonu eklendi ama
Postgres init script'i (docker-entrypoint-initdb.d) sadece BOŞ volume'de
çalışıyor — dolu volume onu sessizce atladı, kolon veritabanına hiç girmedi.
Uygulama "column workouts.finished_at does not exist" ile 500 verdi, programlar
kaybolmuş gibi göründü, kullanıcı elle ALTER TABLE çalıştırmak zorunda kaldı.
"Şema dosyasına ekledim, tamam" YETERLİ DEĞİL — Postgres'e gerçekten uygulanmış
olması gerekir. Bunun için artık Alembic var, bu yüzden bir daha olmamalı.

Tek gerçek kaynak artık **backend/alembic/versions/** — schema_v1.sql
DONDURULDU (bkz. dosyanın başındaki uyarı), bir daha ELLE DÜZENLENMEYECEK.
Baseline migration (e272543ef2bb) onu path üzerinden okuyup çalıştırıyor;
dosyayı değiştirmek o migration'ı bozar.

Şema nasıl kurulur (ikisi de otomatik):
- **Sıfırdan** (`docker compose down -v && docker compose up --build`): db boş
  başlar, backend container'ı ayağa kalkarken `alembic upgrade head` çalışır
  (bkz. backend/Dockerfile CMD) — baseline migration şemayı + seed'i sıfırdan
  kurar.
- **Mevcut/dolu veritabanı**: aynı `alembic upgrade head`, zaten uygulanmış
  migration'ları atlar (no-op). docker init script'i artık YOK, dolayısıyla
  bu tek yol.

Şemayı DEĞİŞTİRMEK istediğinde:
1. İlgili SQLAlchemy modelini güncelle (backend/app/models/).
2. `docker compose exec backend alembic revision --autogenerate -m "kısa açıklama"`
   ile taslak migration üret.
3. Taslağı MUTLAKA elle gözden geçir — autogenerate CREATE EXTENSION,
   fonksiyon/trigger, ifade indeksi (GIN + immutable_unaccent gibi) ve seed
   veri YAKALAMAZ; bunlar gerekiyorsa migration'a elle eklenmeli.
4. `docker compose exec backend alembic upgrade head` ile kendi ortamına uygula.
5. `docker compose exec backend alembic check` ile model-DB farkının SIFIR
   olduğunu doğrula.
6. `docker compose exec backend pytest` — tests/conftest.py test veritabanını
   artık schema_v1.sql'den değil, aynı migration zincirinden kuruyor; bu da
   migration'ların gerçekten uygulandığını her test koşusunda doğruluyor.

## HİPERTROFİ MODELİ (önemli — yüzde DEĞİL)
exercise_muscle_groups tablosu iki BAĞIMSIZ boyut tutar:
- role ('primary'/'secondary'): haftalık set sayımı yalnızca primary'yi sayar.
  Sebep: RP'nin MEV/MAV/MRV eşikleri DOĞRUDAN çalışma için kalibre;
  presleme/çekişten gelen dolaylı hacim zaten bu sayılara dahil edilip
  düşürülmüş. Dolaylıyı ayrıca saymak çift sayım olur.
- effectiveness (1-5): bu hareketin BU kas için ne kadar iyi olduğu. ÖLÇÜM
  DEĞİL, DEĞERLENDİRME. Eskiden contribution_pct (yüzde) vardı, kaldırıldı —
  yüzde, elimizde olmayan EMG verisi varmış gibi sahte kesinlik ima ediyordu.
  5=en iyi seçeneklerden, 3=işe yarar ama optimal değil, 1=marjinal.

## DURUM
Güncel, tarihli durum için `docs/ai/STATUS.md` dosyasına bak (kısa özet; taban
commit ve doğrulama tarihi başında yazar). Kararlar ve öneriler ayrı:
`docs/ai/DECISIONS.md`. Çalışma düzeni ve görev şablonu: `docs/ai/README.md`.
Eski adım adım uygulama günlüğü ve cihaz kontrol kayıtları değişmeden
`docs/archive/` altında (`PROJE_1_CODEX_INCELEME.md` "Uygulama günlüğü",
`ADIM_34_CIHAZ_KONTROLU.md`, `ADIM_37_CIHAZ_KONTROLU.md`); yalnızca geçmişe
dair belirli bir soruda oku, hepsini yükleme. Buraya sabit test sayısı veya
özellik listesi YAZMA — hızla eskir ve yanlış güven verir; gerçek dosyalara
ve GitHub'a güven, varsayma.
"Kodda mevcut" ile "telefonda denendi" birbirine karıştırılmamalı: telefon
doğrulaması yalnızca Efe'nin bildirdiği kapsamda geçerlidir.

## TEST & KALİTE (her değişiklikten sonra)
- Backend: docker compose exec backend pytest, ruff, mypy strict. Geçen test
  sayısı bu dosyada ve docs/ai/STATUS.md'de TUTULMAZ (STATUS yalnız PR başına
  tarihli beyanları taşır); güncel sayı için ilgili görev kaydının "Kabul ve
  doğrulama" bölümüne ve PR gövdesine bakın. Eski sayılar docs/archive/
  PROJE_1_CODEX_INCELEME.md'de (tarihsel). Sonuç, hangi veritabanı oturum saat
  diliminde koşulduğunu da söylemelidir (varsayılan ile Europe/Istanbul farklı
  sonuç verebilir).
- Mobil: npx tsc --noEmit (sıfır hata olmalı), npm run lint (sıfır hata/uyarı
  olmalı), npm run test:* (bkz. mobile/README.md — her komutu ayrı ayrı veya
  `node --test tests/*.test.cjs` ile hepsini birden çalıştırın)
- Testler gerçek PostgreSQL'e karşı çalışır (mock/SQLite değil), çünkü şema
  CITEXT/trigger/AT TIME ZONE kullanıyor. Ownership ve timezone bugları
  sessizdir — bunları test eden mevcut testleri BOZMA.

## SEED BACKLOG (schema_v1.sql sonunda, İLERİDE, ŞİMDİ DEĞİL)
- sets.set_type → dropset/rest_pause. Dropset kaç set sayılır KULLANICI TERCİHİ.
- personal_records + estimated_1rm → Faz 2. 1RM türetilen değer (Epley).
- workout_templates.is_amrap → Faz 3. AMRAP programlama talimatı, loglama değil.
- exercises.instructions_tr/en → şu an boş, info ekranı için doldurulacak.
- exercises.thumbnail_url/demo_video_url → görsel için (telif dikkat: Hevy'nin
  görselleri lisanslı; kendi çekimimiz veya CC-lisanslı kaynak gerekir).
- Bitmiş antrenmana yazma engeli backend'de YOK; salt-okunurluk yalnızca
  istemcide. Kasıtlı, çünkü Düzenle akışı aynı endpoint'leri kullanıyor.
  İleride ayrı bir reopen/unfinish adımı ile sunucu tarafında da korunabilir.
- Profil "Premium" rozeti/taç → abonelik sistemi (ödeme, App Store IAP,
  entitlement kontrolü) kurulmadan EKLENMEYECEK. Referans tasarımda var ama
  sabit "Premium" yazmak kullanıcıya yalan söylemek olur.
- Profil "Change Photo" / fotoğraf yükleme → dosya depolama altyapısı (S3/
  MinIO) yok. Tek avatar için o altyapıyı kurmak orantısız; şimdilik baş
  harfler kullanılıyor (bkz. profile.tsx, initials()). Altyapı kurulunca
  gelecek.
- weight_unit artık işlevsel: mobile/src/units/weight.ts, users.weight_unit
  tercihine göre her ekranda (set loglama, vücut kilosu, hedef kilo) kg<->lb
  dönüşümü yapıyor (bkz. docs/archive/PROJE_1_CODEX_INCELEME.md Adım 15). Depoda ve API'de
  değerler hâlâ SADECE kg; dönüşüm yalnızca gösterim/girdi katmanında.
- Preferences ekranı referansında (foto 3) olup karşılığı olmadığı için
  EKLENMEYENLER:
  - Tema (System/Light/Dark): uygulama tek ve AÇIK temada (`src/lightTheme.ts`
    belirteçleri, ana ekranlarda sabit); renkler çalışma zamanında
    değiştirilemiyor, yani kullanıcı seçimi yok. Koyu tema / sistem teması
    ayrı ve büyük bir refactor.
  - Badge celebrations: rozet sistemi yok.
  - Live activity: iOS kilit ekranı widget'ı, native modül + kalori verisi
    gerektiriyor.
  - Add burned calories / Rollover calories: yenen yemek artık kaydediliyor
    (aşağıdaki YEMEK KAYDI), ama yakılan kalori verisi ve gün devri yok;
    eklenmedi.
  - NOT: "Auto adjust macros" bunlardan farklı, zaten VAR
    (profile/nutrition-goals.tsx, `autoAdjust` state'i) — ama tüketilen
    yemeğe veya kilo trendine göre değil, yalnızca ekrandaki makro
    alanlarıyla kalori hedefi arasındaki aritmetiği canlı senkronlar. Otomatik
    beslenme koçu değildir.
  - Marketing emails: pazarlama e-postası altyapısı yok. (Genel e-posta
    altyapısı VAR ama dar: `backend/app/core/mailer.py` — SMTP veya Resend —
    yalnız şifre kurtarma kodu ve "şifre değişti" bildirimi içindir; kuyruk,
    şablon motoru ve toplu gönderim yok. E-posta ile kayıtta doğrulama e-postası
    gönderilmez.)
- Mikro besinler (referanstaki "View micronutrients") → yok. Yemek kaydı
  yalnız kalori, protein, karbonhidrat, yağ ve isteğe bağlı lif, şeker,
  doymuş yağ, tuz tutar; vitamin/mineral modeli yok.
- Halka renkleri / ana sayfa besin halkaları (foto 10) → YOK; Diet özet
  kartı Left/Eaten rakamlarını gösterir, halka çizmez.
- Barkod tarama ve AI/fotoğrafla kayıt → YOK. Add food hub'ındaki "Barcode"
  ve "AI" kutuları BİLİNÇLİ İSTİSNA: devre dışı ve "Later" etiketli, çünkü
  ürün yönü ileride eklenecek diye yer tutuyor. Çalışıyormuş gibi
  gösterilmez, dokunulamaz. Bu iki kutu dışında "yakında" benzeri hiçbir
  sahte kontrol eklenmez.

## YEMEK KAYDI (manuel, sunucu destekli)
Beslenme takibi artık VAR, yalnızca elle girişle (Diet sekmesi > Add food).
Eski "beslenme takibi yok" notu geçersizdir. Kararlar ve nedenleri:
- Sunucu tek gerçek kaynak: tablolar `user_foods`, `food_log_entries`,
  `food_log_requests`, `food_day_goals` (migration b5e1d0c7a942, yalnız
  ekleme). Cihazda yemek verisi tutulmaz (eski cihaz günlüğü yalnız hesaba
  aktarılır, aşağıya bak).
- Kayıt, besin değerlerinin ANLIK GÖRÜNTÜSÜNÜ taşır; sonradan kayıtlı yemek
  düzenlense de geçmiş gün değişmez.
- `log_date` günlüğün gününü belirler (hesabın saat diliminde); `eaten_at`
  isteğe bağlı gerçek saattir. Geçmiş/ileri güne, kopyaya ve "önceki öğünü
  tekrarla"ya SAAT UYDURULMAZ (eaten_at yok).
- NULL ≠ 0: bilinmeyen besin NULL kalır, toplamlarda "Incomplete"/tire
  görünür, sıfır sayılmaz. Yeni kayıt için arayüz kalori > 0 ister; API
  kalori > 0 veya en az bir makro ister. Eski sıfır kalorili kayıtlar yine
  de yüklenir ve okunur.
- Kalori kaynağı: `computed` (4/4/9, tahmin diye işaretlenir), `manual`
  (kullanıcının yazdığı rakam olduğu gibi korunur) veya NULL.
- Günlük hedef anlık görüntüsü (`food_day_goals`): günün ilk kaydında yazılır,
  gün boşalınca silinir; geçmiş günler kendi hedefini gösterir.
- İdempotency: istemci `request_id` gönderir; aynı id aynı gövde → önceki
  sonuç (200), aynı id farklı gövde → 409, kayıt silindikten sonra gecikmiş
  tekrar → 410 `food_entry_deleted` (yeniden oluşturmaz; makbuzlar silinen
  kayıttan sonra da tutulur). Geri al (Undo) silmeyi YENİ request_id ile
  yeniden oluşturur. "Önceki öğünü tekrarla" tek atomik istektir.
- Cihaz günlüğü aktarımı: eski şifreli cihaz kayıtları ve kayıtlı yemekler
  oturum açılışında, `source_ref` (`device:<id>`) ile idempotent ve
  parçalar halinde sunucuya taşınır. Sunucu her `source_ref` için, kaydın
  KENDİSİNDEN BAĞIMSIZ bir makbuz tutar (`food_import_receipts`, FK yok,
  hesapla CASCADE): makbuzu olup kaydı olmayan ref kullanıcı tarafından
  silinmiştir ve yeniden denemede ASLA geri oluşturulmaz
  (`entries_deleted`). Makbuz, telefonun gönderdiği değerleri olduğu gibi
  saklar (`GET /nutrition/import/archive`). Aynı kaynak farklı içerikse
  SUNUCU kazanır ("conflicting"); bir değer temizlendiyse ("adjusted")
  sayı ilk kayıttaki haliyle her denemede aynı döner. Yerel dosya yalnız
  tüm parçalar `persisted` döndükten SONRA ve hiç conflicting/adjusted
  yoksa silinir; fark varsa telefondaki özgün kopya, kullanıcı Diet
  başlığındaki "Delete phone copy" ile açıkça silene kadar KALIR (her
  açılışta aynı veriyle yeniden gönderilir, sonuç aynıdır). Hesap silme
  onaylanınca yerel dosya silinir; çıkış yapmak silmez.
- Besin veritabanı yönü (PLAN, uygulanmadı): ortak katalog araması için Open
  Food Facts, USDA ve doğrulanmış yerel ürün/tarifler; FatSecret fiyat yanıtı
  sonrası değerlendirmede. Şu an hiçbir katalog sağlayıcısı entegre değil, kayıt
  yalnız elle ve kullanıcının kendi yemekleri. Kayıt ve kaynak: docs/ai/DECISIONS.md
  "Besin verisi yönü".
- Mobil mantık: saf hesaplar `src/nutrition/foodMath.ts`, sunucu önbelleği
  `foodStore.ts`, aktarım `deviceTransfer.ts`. Toast (5 sn, Undo) yeniden
  kullanılabilir bileşen: `src/components/Toast.tsx`.

## FAZ PLANI
- Faz 1 (TAMAM): loglama + hacim analitiği MVP
- Faz 2: sosyal (follows, likes, feed, leaderboard, PR), vücut ölçüleri
- Faz 3: mezocycle, program önerisi (kural-tabanlı), video form check
- Faz 4: RL program önerisi · Faz 5: HAR sensör (asıl akademik değer, tez)

## ÇALIŞMA KURALLARI
- Ayrı git branch'inde çalış, git diff ile gözden geçirilsin.
- Her commit tek başına derlenebilir olmalı (dosya başına değil, çalışan
  değişiklik başına commit). Conventional Commits (feat/fix/test/...).
- Mevcut kalıpları takip et: yeni ekran exercise-picker/volume kalıbında,
  yeni endpoint mevcut domain yapısında.
- Bir şeyi varsaymadan önce gerçek dosyayı oku. Bu dosyanın durum bölümü bile
  eskimiş olabilir — dosya sistemine güven.
- Takılırsan (aynı hatayı tekrar düzeltmeye çalışıyorsan) DUR; bu genelde
  yaklaşımın yanlış olduğunun işareti, kullanıcıya danış.
- Doğrulama veya deneme amacıyla çalışma dizinini ezen komutlar ASLA
  kullanılmayacak: git checkout <sha> -- ., git checkout -- ., git reset
  --hard, git clean -fd. Bunlar commit'lenmemiş değişiklikleri uyarısız
  siler ve geri getirilemez. Bir commit'i incelemek gerekiyorsa git show
  <sha>:<dosya> veya git stash kullan. Çalışma dizininde commit'lenmemiş
  değişiklik varken HEAD taşıma.
