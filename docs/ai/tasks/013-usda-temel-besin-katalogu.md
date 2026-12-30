# Görev 013 — USDA temel besin kataloğu (ilk 50 kayıt)

Bakılan: `origin/main` = `796ddcc7639f9961f039f601adae910187fd1370` (PR #24 birleşme commit'i; dal bu commit'ten açıldı). PR: `feat/usda-basic-food-catalogue` (numara PR açılınca eklenir).
Yazan: Claude (uygulama). İnceleyen: bağımsız inceleme henüz yok.
Mevcut kuyruk task ID: yok (kuyruk dışı, elle yürütüldü).

## Durum (2026-12-30)

| Durum | Kayıt |
|---|---|
| Uygulama ve kaynak | Dal `feat/usda-basic-food-catalogue`. 20 Aralık commit'leri: veri `e605f62`, backend `298a83e`, mobil `633a9b4`, hesap silme testi `c1f642c`. 30 Aralık: güncel main (`d958ac2`) birleştirildi (`0588323`) ve kaynak bilgisini koruyan düzeltme `f1798a2`. Belge commit'i bunlardan sonradır ve kendi SHA'sını içermez. |
| Birleşme ve PR | Birleşmedi. PR numarası açılınca eklenir. PR #23 main'dedir ve dala birleştirme ile alındı. |
| Otomatik doğrulama | Aşağıda "Kabul ve doğrulama". Sonuçlar kaynak revizyon `f1798a2` içindir. Docker + PostgreSQL 16 yerel ortamı, 2026-12-30. |
| Bağımsız inceleme kapsamı | Yok. Yazan dışında kimse incelemedi. |
| Backend dağıtımı / TestFlight | **Yapılmadı.** Bu iş dağıtım veya OTA yayını içermez. Sıra: önce backend (migration 50 kaydı yükler), sonra bağımlı OTA. |
| Sahibin fiziksel cihaz kabulü | **BEKLİYOR.** Aşağıdaki iPhone listesi yapılmadı. |

## Hedef

Kullanıcı Add food ekranında USDA SR Legacy'den 50 temel besini (Türkçe veya İngilizce) arar, miktarı girip ekler; sayılar ve kaynak bilgisi o güne dondurulur.

## Neden

Elle kayıt vardı ama aranabilir bir besin kataloğu yoktu (Görev 012 kapsam dışı). Ücretsiz, lisansı açık (CC0) ve doğrulanabilir tek bir kaynakla küçük, güvenilir bir başlangıç kümesi.

## Kapsam

- `catalog_foods`: paylaşılan, salt okunur katalog; `user_foods` ve günlükten ayrı. Sağlayıcı + sağlayıcı kayıt kimliği tekildir; sürüm/yayın/doğrulama tarihleri ayrı; Türkçe ad + özgün USDA tanımı; hazırlık biçimi; referans miktar/birim; 5 besin; `carb_basis`; kaynak URL ve lisans.
- 50 kayıt, resmî arşive karşı doğrulandı (0 fark). Veri `backend/app/data/catalogue/`, kaynak notları `SOURCE.md`.
- Alembic `a4c7e91d3b58`: tablo, kısıtlar, trigram dizinleri, 50 satır (dosyadan, ağ yok), `user_foods` ve `food_log_entries` üzerinde `catalog_food_id` + `source` (JSONB).
- `catalogue_loader`: yinelenebilir upsert (değişmeyene yazmaz), Atwater yalnız uyarı.
- API: `GET /nutrition/catalogue`, `GET /nutrition/catalogue/{id}`, `POST /nutrition/catalogue/{id}/save`; `POST /nutrition/log` artık `catalog_food_id` + `amount` (g) kabul eder.
- Mobil: Add food'da "Basic foods" sekmesi, aramada ayrı "Basic foods (USDA)" bölümü, porsiyon ekranı, favori.

## Kapsam dışı

Open Food Facts, barkod, OCR, AI, Türk tarifleri, ev ölçüleri, doğrulanmamış g→ml dönüşümü, OTA/dağıtım, PR birleştirme.

## Tasarım kararları

- **Kalori USDA'nın kcal'ıdır, 4/4/9 değil.** Günlükte `kcal_source = manual` ("kaynağın verdiği değer, tahmin değil"); yeni bir `kcal_source` değeri eklenmedi. Atwater farkı yalnız `atwater_warnings` tanısıdır.
- **NULL ≠ 0.** Katalogda kaynak sıfırı 0, yokluğu NULL; ölçeklemede NULL NULL kalır. Katalogda olmayan şeker/tuz/doymuş yağ günlükte NULL'dır.
- **Sunucu ölçekler.** İstemci yalnız `catalog_food_id` ve `amount` yollar; sunucu Decimal ile yarıdan yukarı 2 hane yuvarlar. Telefon aynı tam sayı aritmetiğiyle yalnız önizler.
- **Yeniden eklemede kaynak korunur (30 Aralık düzeltmesi, `f1798a2`).** Silmeyi geri alma, Recent'ten ekleme ve kayıtlı besinin miktarını formda değiştirme kaynak bilgisini düşürüyordu; kayıtlı besinin tek dokunuşla eklenmesi de kayan noktalı ölçekleme yüzünden dokunulmamış USDA değerini `edited` işaretleyebiliyordu (50 kayıt, 1–1000 g: 297 miktarda en az bir değer 0,01 farklı). Telefon artık bu yollarda katalog veya kayıtlı besin kimliğini gönderir ve sunucunun yuvarlamasını kullanır.
- **Bilinen sınır:** silmeyi geri alma ve Recent, kaynak anlık görüntüsünü güncel katalogdan yeniden kurar. İleride bir veri güncellemesi olursa eski değerlerle yeniden eklenen kayıt yeni referansa göre `edited` görünür.
- **Bilinen sınır:** İngilizce arayüzde de liste ve kayıt adı Türkçedir; İngilizce USDA açıklaması porsiyon ekranında görünür ve aranabilir.
- **Dondurulmuş kaynak.** Her günlük kaydı ve kayıtlı besin `source` içinde sağlayıcı, kayıt kimliği, veri seti/sürüm, yayın ve doğrulama tarihi, URL, lisans, özgün tanım ve referans değerleri taşır. Katalog sonradan değişse de silinse de geçmiş aynı kalır.
- **Sağlayıcı ≠ yakalama yöntemi.** `provider` = değerleri kimin yayımladığı (`usda_fdc`); `capture` = hesaba nasıl ulaştığı (`catalogue`). Barkod/AI sonradan yeni `capture` değeri olur. `source_ref` (`device:` aktarım kimliği) ayrı kalır ve dokunulmadı.
- **Düzenlenmiş değer ayrı işaretlenir.** Kullanıcı değer girerse kayıt `edited = true` olur, özgün USDA değerleri `source.reference` içinde durur. Miktar değişince orantılı ölçeklenen değer düzenleme sayılmaz.
- **Kullanıcının besinleri hesaba özel.** Katalogdan kaydetmek `user_foods`'a kendi kopyasını yazar (mevcut `content_key` tekilleştirmesi). Katalogda yazma uç noktası yoktur.
- **Türkçe I/ı.** Veritabanı `C.UTF-8` olduğundan `lower(immutable_unaccent(...))` "ISPANAK", "ıspanak", "İSPANAK", "ispanak" için aynı sonucu verir; gerçek veritabanında ve testte doğrulandı. Mevcut normalleştirme değiştirilmedi.
- **Birimler:** yalnız gram. ml/ev ölçüsü yok (doğrulanmış yoğunluk kaynağı yok); süt ve yoğurt da 100 g'dır.
- **Bilinen sınır:** migration dosyayı yoldan okur; yeni bir veri sürümü **yeni dosya adı ve yeni migration** gerektirir, eski migration ve dosya düzenlenmez (SOURCE.md).
- **Bilinen sınır:** katalogdan kaydedilmiş bir besin düzenlendikten sonra aynı katalog besini yeniden kaydedilirse ikinci bir kopya oluşur (içerik anahtarı farklı).
- **Bilinen sınır:** günlük satırı ve düzenleme ekranı `source` bilgisini göstermez; sağlayıcı, kayıt kimliği, tarihler ve özgün değerler yalnız API/veritabanında saklıdır. Porsiyon ekranı bunları ekleme anında gösterir.
- **Bilinen sınır:** yıldız durumu yalnız o ziyaret içinde bilinir (arama yanıtı hesabın kayıtlı besinlerini taşımaz); yeniden açılınca yıldız boş görünür, kaydetmek var olan kopyayı yıldızlar.

## Kabul ve doğrulama

Sonuçlar yazan oturumun yerel Docker ortamındandır, bağımsız yeniden üretim değildir ve fiziksel cihaz sonucu değildir. Backend: revizyon `c1f642c`; mobil: `633a9b4`.

- [x] 50 benzersiz kayıt. 30 Aralık'ta resmî URL'den yeniden indirilen arşiv (SHA-256 SOURCE.md ile aynı) ile 0 fark; committe duran CSV, araştırma CSV'siyle kimlik, Türkçe ad, USDA açıklaması, kalori ve eşleme notunda birebir aynı.
- [x] Katalog yinelenebilir yüklenir, çoğaltmaz, kişisel verilere dokunmaz.
- [x] NULL/0, kaynak kcal, TR/EN/aksan/I-ı arama, çiğ/pişmiş/pilav ayrımı, ondalık ölçekleme, dondurulmuş kayıt, salt okunur katalog, sahiplik, istek tekrarı, `device:` aktarımı testleri.
- [x] Backend: ruff temiz; mypy strict 98 dosya temiz; `alembic upgrade head`, `downgrade c7d2a9f4e1b6`, yeniden `upgrade head`, `alembic check` ("No new upgrade operations detected"); yükleyici iki kez `inserted 0, updated 0, unchanged 50`. Tam PostgreSQL paketi UTC oturumunda **1672 geçti, 0 atlandı** (arşiv testi dahil). `test_food_catalogue`, `test_food_log`, `test_nutrition`, `test_account_deletion`, `test_weekly_volume` Europe/Istanbul oturumunda **271 geçti, 1 atlandı** (arşiv testi; bu koşuda arşiv verilmedi). Üretim imajı boş veritabanında açıldı: migration 50 kaydı yükledi, katalog ucu 50 kayıt döndürdü, "ISPANAK" araması "Ispanak, çiğ" buldu, kimliksiz istek 401.
- [x] Mobil: `tsc --noEmit` 0 hata, `expo lint` 0 hata/uyarı, `node --test tests/*.test.cjs` **1324/1324**, `EXPO_PUBLIC_API_URL=… CI=1 npx expo export --platform ios` başarılı (Hermes paketi 5,8 MB). Bu yalnız JavaScript paketlemedir.
- [ ] Fiziksel iPhone kabulü (aşağıdaki liste).

### iPhone kontrol listesi (BEKLİYOR)

1. Backend dağıtılmış ve 50 kayıt yüklü olmalı (önce `alembic upgrade head`); sonra OTA.
2. Diet → Add food → "Basic foods" sekmesi 50 besini kategori sırasıyla listeler; her satırda USDA etiketi var.
3. Aramada "ıspanak", "ISPANAK", "ispanak" aynı sonucu verir; "tavuk" çiğ ve fırında pişmişi ayrı gösterir; "pirinç" kuru ve pişmiş ayrı.
4. Bir besine dokununca porsiyon açılır; miktar `37,5` (virgül) kabul edilir, değerler orantılı değişir; 0 ve boş reddedilir.
5. "Add to {meal}" ile seçili gün ve öğüne eklenir, geri al çalışır; uçak modunda gönder → hata → tekrar dene tek kayıt bırakır.
6. Yıldız besini Favoriler'e kopyalar; Favoriler'de "USDA" etiketiyle görünür.
7. "Değerleri düzenle" ile kalori değiştirilip eklenen kayıt günlükte değiştirilmiş değerle görünür. Ekranda yalnız kayıtlı besinlerde "USDA / USDA, edited" etiketi vardır; günlük satırı kaynak bilgisini göstermez (özgün değerler ve kaynak sunucuda `source` içinde durur).
8. Elle ekleme, Barcode/AI "Later" kutuları, Recent/Favorites/My foods bozulmamış.
