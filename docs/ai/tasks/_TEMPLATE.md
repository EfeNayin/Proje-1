# Görev NNN — <kısa ad>

Bakılan: main@<tam SHA>; ilgili PR: <#N@tam HEAD SHA veya yok>.
İnceleme tarihi: <tarih>. Yerel değişiklikler: <yok veya açıkça belirtilen diff>.
Yazan: <ajan>. İnceleyen: <ajan / mevcut bağımsız inceleme gereksinimi>.
Mevcut kuyruk task ID: <oluşturulunca kaydedilir; henüz yoksa yok>.

## Durum (<tarih>, main@<tam SHA>)

Her satır ayrı kanıtla doldurulur. Kanıt yoksa "doğrulanamadı" veya "BEKLİYOR" yazılır; bir satır diğerinin yerine geçmez.

| Durum | Kayıt |
|---|---|
| Uygulama ve kaynak | <dal, tam HEAD SHA, commit'ler> |
| Birleşme ve PR | <PR numarası, birleşme tarihi ve commit'i; PR dışı yoldan girdiyse yolu> |
| Otomatik doğrulama | <komutlar, sonuçlar ve kaynağı (kim, hangi revizyon, hangi ortam)> |
| Bağımsız inceleme kapsamı | <hangi SHA/dosyalar incelendi; kapsam dışı kalanlar> |
| Backend dağıtımı / TestFlight | <dağıtılan sürüm, sağlık/hazırlık kanıtı, OTA kimlikleri; yoksa "yok"> |
| Sahibin fiziksel cihaz kabulü | <Efe'nin bildirdiği kapsam; yoksa BEKLİYOR> |

## Hedef

<Tek cümle, gözlenebilir sonuç.>

## Neden

<Sorun ve beklenen fayda.>

## Ön koşullar

- <Gerçek entegrasyon/erişim ön koşulları. Çözülmediyse atlanmaz.>

## Kapsam

- <Somut değişiklikler.>

## Kapsam dışı

- <Dokunulmayacak alanlar.>

## Tahmini dosyalar

- <Liste tahmindir. Yeni bir dosya gerekiyorsa kapsam içinde gerekçelendirilir.>

## Kabul ve doğrulama

- [ ] <Ölçülebilir kabul kriteri.>
- [ ] <Gerekli typecheck/lint/ilgili testler/diff kontrolü; backend değişirse uygun backend kontrolleri.>
- [ ] <Derleme veya gerçek tarayıcı kontrolü gerekliyse burada. Test türü ve sınırı açıkça yazılır.>
- [ ] <Telefon kontrolü gerekir mi, neden? Yapılmadıysa yapılmış sayılmaz.>

## Uygulama ve devir

Mevcut controller iş akışını koru. Onaylanan Markdown metnini aynı kapsamla yürütme promptuna aktar; farklı bir ikinci görev tarifi oluşturma. Başlamadan GitHub durumu, temiz checkout ve gerekli main entegrasyonu doğrulanır. Güncel origin/main tabanından <tip>/<kısa-ad> dalı veya controller'ın karşılığı açılır.

Sadece bu kapsamı uygula. Diğer bulguları PR'a not et; kapsamı sessizce genişletme. Mantıksal, derlenebilir commit'ler; mevcut kimlik; attribution trailer yok. Gerçek kontrolleri ve sınırlarını raporla. Mevcut bağımsız inceleme/push/PR düzeni korunur. Tam kod SHA'sı ile kod kabulü istenir. Merge, Expo Update, cloud build ve dağıtım bu dosyanın başlangıç onayından otomatik çıkmaz.

STATUS tarihli gerçek durumu, bilinen taban/entegrasyon veya açık PR kaydıyla özetler. Gelecekteki merge SHA'sını veya kendi commit SHA'sını önceden içerme koşulu yoktur.

## İnceleme

<Bakılan SHA; bulgular; gerekiyorsa düzeltmeler; bilinmeyenler. İnceleyenin kabulü Efe'nin onayı değildir.>

## Başlangıç onayı — Efe

Durum: **bekliyor**. Tarih ve onay bildirimi: <henüz yok>.
Onaylanan kapsam/revizyon yürütme kaydına bağlanır. Bu alan, uygulama sonrası kod/telefon kabulünden ve dağıtım onayından ayrıdır.
