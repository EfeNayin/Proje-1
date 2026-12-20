# Görev 012 — Elle, sunucu destekli yemek kaydı

Bakılan: integration/shared-development-baseline@ae7852edd91bafaac699d30ca96da6507725285c; ilgili PR: henüz açılmadı (dal `feat/food-logging`).
İnceleme tarihi: 2026-12-20. Yerel değişiklikler: yok (commit'li dal).
Yazan: Claude (uygulama). İnceleyen: bağımsız inceleme bekliyor.
Mevcut kuyruk task ID: yok.

## Hedef

Kullanıcı Diet sekmesinde yediği yemeği elle kaydedebilir, günün özetini ve öğün gruplarını görür; kayıtlar hesabına bağlı sunucuda saklanır.

## Neden

Diet ekranı hedef gösteriyordu ama ne yendiği kaydedilemiyordu (Görev 003 yalnız arayüzdü). Cihazda şifreli saklanan önceki günlük hesaba bağlı değildi ve cihaz değişiminde kayboluyordu.

## Ön koşullar

- Ürün yönü Efe tarafından onaylandı (bkz. `DECISIONS.md` Yemek kaydı).
- Backend + migration, bağımlı mobil sürümden ÖNCE canlıda hazır olmalıdır. Bu bir ön koşuldur, atlanamaz: eski backend'e karşı çalışan yeni OTA yemek uçlarını bulamaz.

## Kapsam

- Backend (`b5e1d0c7a942` ve `c7d2a9f4e1b6`, yalnız ekleme: `user_foods`, `food_log_entries`, `food_log_requests`, `food_day_goals`, `food_import_receipts`): gün/geçmiş okuma, kayıt, düzenleme, silme, kopyalama, atomik "önceki öğünü tekrarla", kayıtlı yemekler + favoriler + son yenenler, idempotency makbuzları (silinen kayıttan sonra da tutulur → 410), günlük hedef anlık görüntüsü, cihaz günlüğü aktarım ucu (`source_ref`, parçalı) ve aktarım makbuzları: silinen içe aktarılmış kayıt yeniden denemede geri gelmez; telefonun özgün değerleri `GET /nutrition/import/archive` ile okunur.
- Mobil: Diet sekmesinde günlük kayıt (önceki/sonraki gün, hafta şeridi, öğün grupları, Left/Eaten), Add food hub (Manual çalışır; Barcode/AI "Later", devre dışı), manuel form (Total / Etiketten 100 başına, protein önce, virgüllü ondalık, miktar çipleri, 4/4/9 otomatik kalori + elle üzerine yazma, yumuşak ipuçları, daralan Details, hedef etkisi çubukları, "Save to My foods"), düzenleme sayfası (düzenle/yarına kopyala/sil), yeniden kullanılabilir 5 sn Undo Toast, History > Diet sunucudan, cihaz günlüğü aktarımı ve bildirimi. Çakışma/temizlenen değer varsa telefondaki şifreli özgün kopya silinmez; kullanıcı "Delete phone copy" ile açıkça siler.
- TR + EN metinler; açık tema; outline Ionicons.

## Kapsam dışı

Barkod, AI/fotoğraf, yemek arama veritabanı (FatSecret), mikro besinler, halka çizimi, yakılan kalori, bildirimler, ödeme. `docs/archive/*` değişmez.

## Kabul ve doğrulama

Gerçek sonuçlar (otomatik; fiziksel cihaz DEĞİL):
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

Bekliyor. İnceleyenin kabulü Efe'nin onayı değildir.

## Başlangıç onayı — Efe

Durum: **verildi** (ürün yönü bildirimi, 2026-12-20, bu görevin konuşma metni). Kod/telefon kabulü ve dağıtım onayı ayrıdır ve henüz yok.
