# IronHero

IronHero, bodybuilder'lar için hipertrofi odaklı bir mobil antrenman platformudur (Türkiye-first, sonra Avrupa).
Ana farklılaşma: kas grubu bazlı haftalık hacim analitiği (MEV/MAV/MRV). Ürün ve strateji bağlamı, mimari kararlar ve
çalışma kuralları [`CLAUDE.md`](CLAUDE.md) içindedir.

**İsimler.** *IronHero* ürün adıdır. *BodyTrack* eski çalışma adıdır ve kodda hâlâ iç ad olarak durur (backend, veritabanı,
`bodytrack.*` depolama anahtarları, bazı belgeler); değiştirilmesi kayıtlı oturumları düşürürdü. *Aures*, mobil uygulamanın
Expo/TestFlight kimliğinde hâlâ kullanılan iç addır (`mobile/app.json`: ad ve `slug` `aures`, iOS paket kimliği
`com.efenayin.aures`). Üçü aynı projedir; BodyTrack ve Aures tarihsel/iç adlardır.

## Neler var

Güncel durum, yayın bilgisi ve kabul ayrıntıları burada tutulmaz: [`docs/ai/STATUS.md`](docs/ai/STATUS.md). Çekirdek yetenekler:

- Antrenman kaydı (set set, dinlenme sayacı, şablondan başlatma), program ve şablonlar, geçmiş.
- Kas grubu bazlı haftalık hacim (renkli MEV/MAV/MRV) ve dönemsel değerlendirme ("Neden gelişemiyorum?").
- Egzersiz kataloğu (aksan duyarsız arama), araştırma (PubMed) kayıtları.
- Diet: beslenme hedefleri ve elle, sunucu destekli yemek kaydı. Barkod, AI ve ortak besin kataloğu araması henüz yok.
- Türkçe/İngilizce arayüz; e-posta ile giriş ve parola kurtarma, iOS'ta Google/Apple girişi (derleme zamanı anahtarlarıyla açılır, yapılandırılmadıkça kapalıdır).
- Antrenör–sporcu (coaching) modülü kodda duruyor ama derleme bayrağıyla gizli ve varsayılan kapalıdır.

## Depo haritası

| Yol | İçerik |
|---|---|
| `backend/` | FastAPI (async) + PostgreSQL + Redis API'si; `alembic/versions/` şemanın tek gerçek kaynağı; `deploy/` üretim imajı girişi ve yerel staging provası |
| `mobile/` | React Native + Expo (expo-router, TypeScript strict) uygulaması; `app/` ekranlar, `src/` mantık, `tests/` node testleri, `e2e/` macOS Maestro betikleri |
| `docs/ai/` | Güncel durum (`STATUS.md`), kararlar (`DECISIONS.md`), çalışma düzeni ve etkin görev kayıtları |
| `docs/ops/` | Operasyon kılavuzları (aşağıda) |
| `docs/archive/` | Değişmeden korunan eski günlük, cihaz kontrol kayıtları ve tamamlanmış görev kayıtları |
| `docker-compose.yml` | Yerel geliştirme: `db`, `redis`, `backend` |
| `render.yaml` | Staging için isteğe bağlı Render Blueprint (Render'a karşı doğrulanmadı) |
| `.easignore`, `COPYRIGHT`, `CLAUDE.md` | EAS yükleme dışlamaları, telif bildirimi, proje talimatları |

`ml/` (PyTorch: CV/RL/HAR) ileriki fazlar için planlıdır; depoda henüz yok.

## Hızlı başlangıç (yerel)

**Gereksinimler:** Docker Desktop (Compose v2) ve Node.js `^20.19.4`, `^22.13` veya `^24.3`+ (React Native 0.86 ve Metro 0.84
bunu ister; geliştirme 24.x ile yapılıyor). Ana makinede Python gerekmez. Komutlar macOS/Linux kabuğunda ve Windows PowerShell'de
aynen çalışır (`cp`, PowerShell'de `Copy-Item` takma adıdır); bu yüzden `&&` ile zincirlenmedi.

**Backend** (depo kökünden):

```bash
cd backend
cp .env.example .env      # zorunlu: docker-compose.yml bu dosyayı okur; geliştirme için örnek değerler yeterli
cd ..
docker compose up --build # db + redis + backend; başlarken alembic upgrade head çalışır
```

Backend http://localhost:8000 adresindedir (yalnız `127.0.0.1`'e açık); kontrol: http://localhost:8000/health, API belgeleri:
http://localhost:8000/docs.

**Mobil** (ayrı terminalde):

```bash
cd mobile
npm install
cp .env.example .env      # EXPO_PUBLIC_API_URL: iOS Simülatörü ve tarayıcı için http://localhost:8000
npx expo start
```

Önemli kurulum notları:

- `backend/.env` ve `mobile/.env` Git'e girmez; sırları mobil `EXPO_PUBLIC_*` değerlerine **asla** yazma (pakete düz metin girer).
- `JWT_SECRET_KEY`'i kendi değerinle değiştir (en az 32 bayt önerilir). Değiştirmek açık oturumları düşürür.
- **Fiziksel telefon yerel backend'e ulaşamaz** (backend bilerek yalnız loopback'te). Telefonla denemek için
  barındırılan staging adresi kullanılır; ayrıntı ve sorun giderme: [Yerel geliştirme](docs/ops/local-development.md).
- iOS Simülatörü ve Maestro E2E betikleri yalnız macOS'tadır.
- Doğrulama komutları: backend `docker compose exec backend pytest` (+ `ruff check .`, `mypy app`); mobil `npm run typecheck`,
  `npm run lint`, `node --test tests/*.test.cjs`. Güncel sonuçlar burada değil, görev kayıtlarındaki "Kabul ve doğrulama" bölümlerindedir.

## Dokümantasyon rehberi

| Konu | Belge |
|---|---|
| Güncel durum, yayın ve kabul bilgisi | [`docs/ai/STATUS.md`](docs/ai/STATUS.md) |
| Kararlar ve onay kanıtı | [`docs/ai/DECISIONS.md`](docs/ai/DECISIONS.md) |
| Çalışma düzeni, görev kayıtları | [`docs/ai/README.md`](docs/ai/README.md) |
| Mimari, veri modeli, şema prosedürü, kurallar | [`CLAUDE.md`](CLAUDE.md) |
| Yerel geliştirme ve sorun giderme | [`docs/ops/local-development.md`](docs/ops/local-development.md) |
| Kimlik doğrulama: hız sınırları, oturum, parola kurtarma, Google/Apple | [`docs/ops/authentication.md`](docs/ops/authentication.md) |
| Staging: Render + Neon + Upstash + Resend, migration, kurtarma | [`docs/ops/staging-deployment.md`](docs/ops/staging-deployment.md) |
| iOS, TestFlight ve OTA | [`docs/ops/ios-testflight.md`](docs/ops/ios-testflight.md) (OTA komutları: [`mobile/README.md`](mobile/README.md)) |
| Windows/WSL2 hazırlık notları (tarihsel, 5 Kasım 2026) | [`docs/ops/windows-wsl2-notes-historical.md`](docs/ops/windows-wsl2-notes-historical.md) |
| Backend ve mobil klasör referansları | [`backend/README.md`](backend/README.md), [`mobile/README.md`](mobile/README.md) |

Eski bölüm başlıklarının yeni yeri (bu dosyadaki eski başlıklara yapılan başvurular için): "Hız sınırları", "Oturum yaşam
döngüsü", "Parola kurtarma", "Google ve Apple ile giriş" → `authentication.md`; "Yerel geliştirme: ağ erişimi ve JWT anahtarı" →
`local-development.md`; "Staging'e dağıtım" ve alt başlıkları → `staging-deployment.md`; "Mobil istemci ↔ staging", "İlk iPhone
test yapısı", "iPhone'da test etmenin dört yolu" → `ios-testflight.md`; "Windows 11 + WSL2 geliştirme ortamına taşıma" →
`windows-wsl2-notes-historical.md`; "Faz planı" → `CLAUDE.md` "FAZ PLANI".

## Telif ve lisans kapsamı

IronHero'nun özgün kodu, belgeleri ve görsel varlıkları üzerindeki tüm haklar saklıdır.
Ayrıntılar için [telif bildirimine](COPYRIGHT) bakın.

Üçüncü taraf bağımlılıklar, yazı tipleri ve diğer içerikler kendi lisans ve bildirimlerine tabidir.
