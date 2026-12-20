# Görev 012 — Elle, sunucu destekli yemek kaydı

Bakılan: main@`fa37d38de0a9c1d17344923a79f0c9ccb16ec8a4` (2026-12-20 doğrulaması). Kayıt `integration/shared-development-baseline@ae7852edd91bafaac699d30ca96da6507725285c` üzerinde yazıldı; dal `feat/food-logging`; PR #18 ve #19.
Yazan: Claude (uygulama).
Mevcut kuyruk task ID: yok (kuyruk dışı, elle yürütüldü).

## Durum (2026-12-20)

| Durum | Kayıt |
|---|---|
| Uygulama ve kaynak | İlk uygulama PR #18 HEAD `dacd294f8cff2878f0eb999382a3a45864688e2f`. İnceleme düzeltmeleri (aktarım makbuzları, telefon kopyasının korunması) PR #19 HEAD `b1407eb9f8227580ab10cf1e65312be15d373ae8` (3 commit: `2f86f41`, `7b7f4ce`, `b1407eb`). |
| Birleşme ve PR | PR #18 2026-12-20 11:44 UTC'de (`65d6aa8`), PR #19 12:50 UTC'de (`fa37d38`) birleşti. `fa37d38` ağacı `b1407eb` ile birebir aynıdır. Migration zinciri: `b5e1d0c7a942` (PR #18) → `c7d2a9f4e1b6` (PR #19); `b5e1d0c7a942` düzenlenmedi, ikinci migration yeni revizyondur. |
| Otomatik doğrulama | Aşağıdaki "Kabul ve doğrulama": `b1407eb` için 1295 mobil, 1613 backend test (varsayılan veritabanı oturumu), ruff, mypy strict, alembic, iOS JS export. Kaynak: oturum raporu ve PR #19 gövdesi. |
| Bağımsız inceleme kapsamı | PR #19 gövdesi "74 etkilenen mobil testin bağımsız yeniden koşusu"nu bildirir. Sonraki bağımsız incelemede İstanbul veritabanı oturumunda **bir zamana duyarlı test başarısız** raporlandı; bu, varsayılan oturumdaki 1613 sonucundan **ayrı bir ortamdır** ve çelişmez. Test adı kayda geçmedi, bu belge yeniden üretmedi (takip: `STATUS.md`). GitHub'da review kaydı yok. |
| Backend dağıtımı / TestFlight | Oturum raporuna göre: Render sağlık ucu tam `fa37d38…` commit'ini bildirdi, hazırlık HTTP 200; geçici hesapla canlı kontroller geçti (kayıtlı yemekler, favoriler, yemek oluşturma, istek tekrarı, silme, günlük okuma, aktarım tekrarı, çakışmalar, kurtarma arşivi, silinen aktarılmış kayıtlara saygı); hesap ve veri silindi. OTA `testflight-staging`, runtime `1.0.1`, build `1.0.1 (6)`, grup `ebc94e4f-fcc1-4e65-9a39-c694552ea88b`, iOS update `01a29394-0fc3-7a94-9017-07967a627762`; servis HTTP 200 ile beklenen güncellemeyi sundu. Bu kontrolleri bu belge çalışması yeniden yürütmedi. |
| Sahibin fiziksel cihaz kabulü | **BEKLİYOR.** Aşağıdaki telefon listesi yapılmadı; "telefonda denendi" denmez. |

## Hedef

Kullanıcı Diet sekmesinde yediği yemeği elle kaydedebilir, günün özetini ve öğün gruplarını görür; kayıtlar hesabına bağlı sunucuda saklanır.

## Neden

Diet ekranı hedef gösteriyordu ama ne yendiği kaydedilemiyordu (Görev 003 yalnız arayüzdü). Cihazda şifreli saklanan önceki günlük hesaba bağlı değildi ve cihaz değişiminde kayboluyordu.

## Ön koşullar

- Ürün yönü Efe tarafından onaylandı (bkz. `DECISIONS.md` Yemek kaydı).
- Backend + migration, bağımlı mobil sürümden ÖNCE canlıda hazır olmalıdır. Bu bir ön koşuldur, atlanamaz: eski backend'e karşı çalışan yeni OTA yemek uçlarını bulamaz. Oturum raporu hem backend doğrulamasını hem OTA yayınını kaydeder (Durum tablosu); iki olayın zaman sırası bu kayıtta ayrıca belgelenmedi. Gelecekteki her bağımlı OTA için aynı ön koşul geçerlidir.

## Kapsam

- Backend (`b5e1d0c7a942` ve `c7d2a9f4e1b6`, yalnız ekleme: `user_foods`, `food_log_entries`, `food_log_requests`, `food_day_goals`, `food_import_receipts`): gün/geçmiş okuma, kayıt, düzenleme, silme, kopyalama, atomik "önceki öğünü tekrarla", kayıtlı yemekler + favoriler + son yenenler, idempotency makbuzları (silinen kayıttan sonra da tutulur → 410), günlük hedef anlık görüntüsü, cihaz günlüğü aktarım ucu (`source_ref`, parçalı) ve aktarım makbuzları: silinen içe aktarılmış kayıt yeniden denemede geri gelmez; telefonun özgün değerleri `GET /nutrition/import/archive` ile okunur.
- Mobil: Diet sekmesinde günlük kayıt (önceki/sonraki gün, hafta şeridi, öğün grupları, Left/Eaten), Add food hub (Manual çalışır; Barcode/AI "Later", devre dışı), manuel form (Total / Etiketten 100 başına, protein önce, virgüllü ondalık, miktar çipleri, 4/4/9 otomatik kalori + elle üzerine yazma, yumuşak ipuçları, daralan Details, hedef etkisi çubukları, "Save to My foods"), düzenleme sayfası (düzenle/yarına kopyala/sil), yeniden kullanılabilir 5 sn Undo Toast, History > Diet sunucudan, cihaz günlüğü aktarımı ve bildirimi. Çakışma/temizlenen değer varsa telefondaki şifreli özgün kopya silinmez; kullanıcı "Delete phone copy" ile açıkça siler.
- TR + EN metinler; açık tema; outline Ionicons.

## Kapsam dışı

Barkod, AI/fotoğraf, ortak besin kataloğu araması (yaklaşan iş: Open Food Facts, USDA ve doğrulanmış yerel ürün/tarifler planı; FatSecret fiyat yanıtı sonrası değerlendirmede, bkz. `DECISIONS.md`), mikro besinler, halka çizimi, yakılan kalori, bildirimler, ödeme. `docs/archive/*` değişmez.

## Kabul ve doğrulama

Gerçek sonuçlar (otomatik; fiziksel cihaz DEĞİL). Kaynak revizyon `b1407eb9f8227580ab10cf1e65312be15d373ae8`, varsayılan veritabanı oturumu; sonuçlar sonraki commit'ler için yeniden doğrulanmadı:
- [x] Mobil: `npx tsc --noEmit` sıfır hata; `npm run lint` sıfır hata/uyarı; `node --test tests/*.test.cjs` 1295/1295 geçti.
- [x] iOS JS paketleme: `EXPO_PUBLIC_API_URL=https://proje-1-t6lh.onrender.com CI=1 npx expo export --platform ios` başarılı (yalnız paketleme).
- [x] Backend: ruff (app + tests) ve mypy strict temiz; `alembic check` fark yok; tek head `c7d2a9f4e1b6`; gidiş-dönüş ve geri doldurma elle denendi. Tam paket gerçek PostgreSQL'e karşı: 1613 geçti, 0 başarısız (aktarım makbuzu testleri dahil). (İlk koşuda hesap silme denetim testi yeni dört tabloyu listede bulamadığı için başarısız oldu; dört tablo CASCADE olarak denetim listesine eklendi.)
- [ ] Telefon kontrolü (yapılmadı; aşağıdaki liste). Yapılmadan "telefonda denendi" denmez.

## Telefon kontrol listesi (bekliyor)

1. Diet > Add food: yalnız üç kutu; Barcode ve AI soluk, "Later", dokunulmuyor.
2. Manuel: ad yazınca "Save to My foods" açılır, ad silinince kapanıp pasifleşir; virgüllü ondalık; kalori otomatik, üzerine yazılınca korunur.
3. Ekle → Toast 5 sn, Undo kaydı kaldırır; sil → Undo geri getirir; yarına kopyala.
4. Uçak modunda ekle → hata, form korunur; ağ gelince tekrar dene → TEK kayıt.
5. Önceki gün + sonraki gün, hafta dışına geçiş, gece yarısı sonrası gün.
6. Eski sürümden yükseltme: cihazdaki eski kayıtlar ve kayıtlı yemekler hesapta görünür, tekrar açınca çoğalmaz; yarım bağlantıda yerel veri kalır. Aktarımdan sonra bir kaydı sil, uygulamayı kapatıp aç: geri GELMEMELİ. Bir kaydı düzenle ve yeniden aktarım dene (çakışma): sunucu sürümü kalır, banner "Delete phone copy" gösterir, kopya sen silene kadar telefonda kalır.
7. Dil TR ↔ EN; büyük yazı tipi.
8. İkinci hesapla giriş: önceki hesabın kayıtları görünmez.

## Uygulama ve devir

Merge, Expo Update, cloud build ve dağıtım bu dosyanın onayından otomatik çıkmaz. Bağımlı bir TestFlight OTA yayımlanmadan önce gerekli backend sürümünün ve migration'ların dağıtıldığı ve hazır olduğu doğrulanır.

## İnceleme

Bağımsız inceleme kapsamı yukarıdaki Durum tablosundadır (74 etkilenen mobil testin yeniden koşusu; İstanbul oturumunda 1 test başarısızlığı). İnceleyenin kabulü Efe'nin onayı değildir.

## Başlangıç onayı — Efe

Durum: **verildi** (ürün yönü bildirimi, 2026-12-20, bu görevin konuşma metni). Kod/telefon kabulü ve dağıtım onayı ayrıdır: kod PR olarak birleştirildi; dağıtım ve OTA yukarıdaki oturum raporunda; sahibin fiziksel cihaz kabulü **hâlâ yok**.
