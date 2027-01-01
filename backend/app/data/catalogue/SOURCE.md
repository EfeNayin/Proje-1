# Temel besin kataloğu: USDA SR Legacy (ilk 50 kayıt)

Bu klasör uygulamanın yüklediği, salt okunur **paylaşılan besin kataloğunun** kaynak verisidir.
Kullanıcıya ait besinlerden (`user_foods`) ayrıdır ve ona yazmaz.

| Dosya | İçerik |
|---|---|
| `usda-sr-legacy-2018-04-basic-foods.csv` | Yüklenen 50 kayıt (migration ve `catalogue_loader.py` bunu okur). |
| `usda-sr-legacy-2018-04-extract.json` | Aynı 50 kaydın USDA arşivinden alınmış ham alanları (açıklama, NDB no, yayın tarihi, kategori, 5 besin için miktar/birim/USDA türetim kodu). Testler CSV'yi buna karşı doğrular. |
| `../../../tools/usda_catalogue.py` | `extract` ve `verify` komutları (yalnız standart kütüphane). |

Tam USDA arşivi (13 MB sıkıştırılmış, 210 MB açılmış) **Git'e girmez**.

## Kaynak ve üç ayrı tarih

- **Veri seti:** USDA FoodData Central, **SR Legacy**, sürüm **Nisan 2018** (`dataset_release = 2018-04`).
  Arşiv: <https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_json_2018-04.zip>
  (indirme sayfası: <https://fdc.nal.usda.gov/download-datasets/>; belge: <https://www.ars.usda.gov/ARSUserFiles/80400525/Data/SR-Legacy/SR-Legacy_Doc.pdf>).
- **FDC yayın tarihi:** kaynak JSON'daki `publicationDate` = `4/1/2019` (ABD biçimi A/G/Y), yani **2019-04-01** (`published_on`). 50 kaydın hepsinde aynı.
- **Doğrulama tarihi:** **2026-12-20** (`verified_on`): bu tarihte kayıtlar resmî arşive karşı kontrol edildi. Verinin üretim tarihi değildir.
- Arşiv SHA-256: `0fe8ae486a2c8eb42cb96413f058deb51863a46c8fb8eeb4b1fb45006dd338ef` (13.456.312 bayt; resmî URL'den indirilen dosyayla yerel kopya aynı çıktı).

## Doğrulama (2026-12-20)

`python tools/usda_catalogue.py verify <arşiv.zip>`: 50 kayıt, **0 fark**. Karşılaştırılanlar: FDC kimliği, tam USDA açıklaması, NDB numarası, `dataType = SR Legacy`, `publicationDate`, ve her kayıt için 5 besin değerinin (kcal 1008, protein 1003, toplam karbonhidrat 1005, yağ 1004, lif 1079) tam sayısal eşitliği ile birimleri (kcal / g). 50 kaydın hiçbirinde 5 besinden biri eksik değil. Çözülmemiş eşleme farkı yok; satır notları (`mapping_note`) araştırma dosyasından aynen alındı.

## Veri kuralları

- Hepsi **yenebilir 100 g** içindir (`ref_amount = 100`, `ref_unit = g`). Süt/yoğurt kayıtları da 100 g'dır; **ml sunulmaz** (doğrulanmış yoğunluk/kaynak dönüşümü yok).
- **Kalori USDA'nın kcal alanıdır (1008); asla 4/4/9 ile yeniden hesaplanmaz.** Atwater karşılaştırması yalnız tanılayıcı uyarıdır (`catalogue_loader.atwater_warnings`): örneğin domates, salatalık, brokoli, ıspanak, muz gibi lifli/sulu yiyeceklerde 4/4/9 değeri USDA enerjisinden %10–28 yüksek çıkar; kayıt bu yüzden reddedilmez veya değiştirilmez.
- **Karbonhidrat = USDA toplam karbonhidrat (lif dahil)**, `carb_basis = total`. Lif ayrı saklanır.
- Kaynak sıfırı `0` olarak, yokluk `NULL` olarak saklanır. Bu 50 kayıtta beş alanın hepsi kaynakta var; bazı sıfırlar USDA'da "varsayılan sıfır" (kod `Z`: örn. etteki lif, 6 kayıtta karbonhidrat, 11 kayıtta lif) türetimdedir ve ham özet dosyasında türetim koduyla görünür.
- Kaynak hassasiyeti korunur (en çok 2 ondalık; sütunlar 3'e kadar kaydeder).
- Çiğ/pişmiş/kuru/süzülmüş/derisiz nitelikleri Türkçe ve İngilizce adlarda durur; `preparation` alanı (`raw`, `dry`, `cooked`, `canned`, `as_sold`) bunu ayrıca kodlar. Sade pişmiş pirinç ve bulgur, yağlı pilav tarifleri **değildir**.
- Bunlar **genel referans besinlerdir**; belirli bir Türk markasının veya tarifinin doğrulanmış bileşimi olarak sunulmamalıdır (zenginleştirilmiş makarna, "light" ton balığı, genel ekmek, çeşidi belirtilmemiş mercimek vb. için `mapping_note`).

## Lisans ve atıf

USDA FoodData Central verisi kamu malıdır, telifsizdir ve **CC0 1.0 Universal** altında yayımlanır; izin gerekmez ancak kaynak olarak FoodData Central'ın belirtilmesi istenir (<https://fdc.nal.usda.gov/>, "Licensing" bölümü, 2026-12-20'de okundu). Önerilen atıf: *U.S. Department of Agriculture, Agricultural Research Service, Beltsville Human Nutrition Research Center. FoodData Central. https://fdc.nal.usda.gov/*. Uygulamada her katalog kaydı kaynağını (USDA FoodData Central, SR Legacy 2018-04, FDC kimliği) gösterir.

Kök `COPYRIGHT` dosyası yalnız projenin **özgün** kodu, belgeleri ve varlıkları içindir; üçüncü taraf veriler (bu USDA kayıtları dahil) kendi koşullarına tabidir. Bu veriler özgün eser olarak sahiplenilmez.

## Yükleme ve güncelleme

- Şema ve ilk yükleme Alembic migration'ı `a4c7e91d3b58` ile gelir; migration bu CSV'yi **yoldan okur** (internete çıkmaz) ve `ON CONFLICT (provider, provider_record_id) DO NOTHING` ile ekler: aynı kayıt iki kez eklenmez, `user_foods`/`food_log_entries` satırlarına yazılmaz. Migration yalnız şemayı kuran sürümde bir kez çalışır; sonraki içerik düzeltmeleri aşağıdaki yükleyiciyle (upsert) yapılır. Katalog kimliği `uuid5(sabit ad alanı, "usda_fdc:<FDC kimliği>")` olduğundan her ortamda aynıdır.
- `python -m app.domains.nutrition.catalogue_loader [--file DOSYA]` aynı dosyayı **upsert** eder: yeni kaydı ekler, değişeni günceller, değişmeyen satıra yazmaz (yalnız `catalog_foods`; `user_foods` ve günlük kayıtlarına dokunmaz). Yeniden çalıştırmak güvenlidir. Sonuç: `inserted N, updated N, unchanged N`.
- **Veri güncelleme prosedürü:** (1) yeni arşivi resmî URL'den indir, SHA-256'yı kaydet; (2) CSV'yi güncelle (yeni sürümse dosya adındaki sürümü değiştir, eskisini silme); (3) `tools/usda_catalogue.py extract` ve `verify` çalıştır, fark yoksa SOURCE.md'deki tarih/sürüm/SHA bilgilerini güncelle; (4) **yeni bir Alembic migration** ekle (eski migration dosyasını düzenleme) ve yeni CSV'yi yükle; (5) testleri çalıştır. Güncellenen katalog satırları, daha önce kaydedilmiş öğünleri **değiştirmez**: her kayıt, o günkü değerleri ve kaynak bilgisini kendi içinde dondurur.
- Barındırılan dağıtımda adım sırası: önce backend'i migration'la dağıt (50 kayıt ve uç noktalar hazır olur), sonra bağımlı mobil OTA'yı yayınla.
