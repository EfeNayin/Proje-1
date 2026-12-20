# Yerel geliştirme ve sorun giderme

Bu kılavuz kök [README](../../README.md)'deki kısa başlangıcın ayrıntısıdır. Mimari kararlar ve çalışma kuralları:
[`CLAUDE.md`](../../CLAUDE.md). Güncel durum: [`docs/ai/STATUS.md`](../ai/STATUS.md). Backend'e özel notlar:
[`backend/README.md`](../../backend/README.md); mobil komutlar ve testler: [`mobile/README.md`](../../mobile/README.md).
Yalnız **yerel geliştirmeyi** anlatır; barındırılan ortam için [staging-deployment.md](staging-deployment.md).

## Gereksinimler

- **Docker Desktop** (Compose v2): backend, PostgreSQL 16 ve Redis konteynerlerde çalışır; ana makinede Python gerekmez.
- **Node.js**: React Native 0.86.3 ve Metro 0.84.5 `^20.19.4 || ^22.13.0 || ^24.3.0 || >=25` ister
  (kurulu paketlerin `engines` alanı); geliştirme 24.x ile yapılıyor. `npm` Node ile gelir.
- iOS Simülatörü yalnız macOS'ta vardır. Windows'ta Expo Go ile fiziksel telefon veya tarayıcı önizlemesi
  ([`mobile/README.md`](../../mobile/README.md), "Tarayıcı önizlemesi") kullanılır; Maestro E2E betikleri macOS'a özgüdür.

## Backend

Depo kökünden. Komutlar ayrı satırlardır, böylece macOS/Linux kabuğunda ve Windows PowerShell'de aynen çalışır
(`cp`, PowerShell'de `Copy-Item` takma adıdır):

```bash
cd backend
cp .env.example .env      # backend/.env zorunlu: docker-compose.yml onu env_file olarak okur
cd ..
docker compose up --build # db + redis + backend; başlarken alembic upgrade head çalışır
```

- `backend/.env` Git'e girmez (`.gitignore`). Geliştirme için örnek değerler yeterlidir; `JWT_SECRET_KEY`'i yine de
  kendi değerinle değiştir (aşağıda).
- Kontrol: tarayıcıda http://localhost:8000/health (`{"status":"ok",...}`), API belgeleri http://localhost:8000/docs.
  Komut satırından macOS/Linux'ta `curl`, PowerShell'de `curl.exe`.
- Şema yalnız Alembic'ten gelir; değiştirme prosedürü [`CLAUDE.md`](../../CLAUDE.md) "VERİTABANI ŞEMASI" bölümündedir.
  Elle kontrol: `docker compose exec backend alembic check`.
- Testler gerçek PostgreSQL'e karşı konteynerde çalışır: `docker compose exec backend pytest`;
  ayrıca `ruff check .` ve `mypy app` (ayrıntı: [`backend/README.md`](../../backend/README.md)). Docker'sız venv seçeneği de orada.

## Mobil

```bash
cd mobile
npm install               # kilit dosyasına sadık kurulum için: npm ci
cp .env.example .env      # EXPO_PUBLIC_API_URL değerini düzenle
npx expo start            # "npm start" aynı komuttur
```

- `EXPO_PUBLIC_API_URL`: iOS Simülatörü ve bu makinedeki tarayıcı için `http://localhost:8000` (örnek dosyadaki
  varsayılan). İstemci `/api/v1` ekini kendisi ekler; URL'ye yazılmaz. Barındırılan staging'e bağlanmak için değer
  [staging-deployment.md](staging-deployment.md)'deki adrestir; fiziksel telefon yerel backend'e **ulaşamaz** (aşağıda).
- `EXPO_PUBLIC_*` değerleri uygulama paketine **düz metin** girer: sırlar (JWT anahtarı, veritabanı adresi, e-posta
  anahtarı) asla mobil yapılandırmaya yazılmaz.
- `.env` değiştirdikten sonra Metro önbelleği eski değeri tutarsa: `npx expo start --clear`.
- Komutlar: `npm run typecheck`, `npm run lint`, `node --test tests/*.test.cjs` (ayrıntı: [`mobile/README.md`](../../mobile/README.md)).

## Ağ erişimi ve JWT anahtarı (yerel geliştirme)

Bu bölüm **yerel geliştirme** içindir; üretim yapılandırması değildir.

- **JWT anahtarı:** `backend/.env.example` içindeki `JWT_SECRET_KEY` repoda herkese açıktır.
  `.env`'i kopyaladıktan hemen sonra kendi anahtarınla değiştir (en az 32 bayt):
  `python3 -c "import secrets; print(secrets.token_urlsafe(48))"`. Anahtarı değiştirmek
  **mevcut tüm access/refresh token'ları geçersiz kılar**: uygulamada oturum açık olanlar
  bir sonraki istekte çıkış yapılmış olur ve yeniden giriş yapmaları gerekir (hesaplar ve
  veriler silinmez). Değer `env_file` ile konteynere girdiği için `--reload` onu görmez;
  uygula: `docker compose up -d --no-deps backend`.
- **Host portları:** backend yalnızca `127.0.0.1:8000`'de yayınlanır (geliştirme sunucusu:
  `--reload`, `/docs`, geliştirme anahtarı); aynı ağdaki başka cihazlar ona ulaşamaz.
  Redis host'a hiç yayınlanmaz (backend ona compose ağında `redis:6379` olarak erişir ve
  parolasızdır); bakmak için `docker compose exec redis redis-cli`.
- **Telefon:** iOS Simülatörü ve bu makinedeki tarayıcı `http://localhost:8000` ile çalışır
  (`mobile/.env` → `EXPO_PUBLIC_API_URL=http://localhost:8000`). **Fiziksel bir telefon
  LAN üzerinden backend'e ulaşamaz** — loopback bağlaması bunun için bilerek yapıldı.
  Fiziksel cihazla denemek, geliştirme sunucusunu ağa açmak demektir; bu depo bunun için
  hazır bir ayar sunmaz.
- E2E smoke testi (`mobile/README.md`) bunlardan bağımsızdır: kendi veritabanı, Redis,
  backend'i (`127.0.0.1:8100`) ve her koşuda üretilen kendi JWT anahtarı vardır; bu
  `.env`'i ve 8000 portunu kullanmaz.

## Sorun giderme

| Belirti | Neden / yapılacak |
|---|---|
| `docker compose up` "env file ... backend/.env not found" der | `backend/.env` yok; `backend/.env.example`'ı kopyala (yukarıda). |
| Mobil uygulama `localhost:8000`'e bağlanamıyor | Simülatör/tarayıcıda backend'in çalıştığını `/health` ile doğrula. Fiziksel telefonda `localhost` telefonun kendisidir ve backend yalnız `127.0.0.1`'e açıktır; bilinçli bir kısıttır (yukarıdaki "Telefon" maddesi). |
| Giriş/kayıt `429` ("Try again in N minutes") | Yerelde bu makineden gelen tüm istekler tek adres sayılır (Docker Desktop NAT'ı), adres kovası paylaşılır. Sayaçlara bakmak ve tek anahtar silmek için [authentication.md](authentication.md) ("Hız sınırları", "Operasyonel notlar"); `FLUSHALL`/`FLUSHDB` kullanma. |
| Giriş sonrası oturumlar düştü | `JWT_SECRET_KEY` değişmiş olabilir; bu bütün token'ları geçersiz kılar, hesaplar silinmez. |
| Şema/veri sıfırdan kurulsun | **Yerel verileri siler:** `docker compose down -v` sonra `docker compose up --build`. Migration'lar baştan uygulanır. |
| `.sh` betiği "permission denied" | İzlenen `.sh` dosyaları Git'te çalıştırma biti taşımaz; `bash dosya.sh` ile çalıştır. |
| Backend ayarı değişti ama etkisiz | Değerler `env_file` ile konteynere girer, `--reload` onları görmez: `docker compose up -d --no-deps backend`. |
