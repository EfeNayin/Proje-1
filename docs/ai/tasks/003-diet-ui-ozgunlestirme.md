# Görev 003 — Diet: doğrudan yemek günlüğü ve History ayrımı

Kaynak: main@`fc87f64aad099435ad9f6fbfb10ccd74cc20ee15`. Tarih: 2026-12-09. Kuyruk task ID: `003-diet-ui-ozgunlestirme`.
Bu bir uygulama kaydıdır; telefon kabulü, birleştirme veya yayın izni değildir. Kod commit'i ve bağımsız kontrol sonuçları PR/controller raporundadır. Aşağıdaki "Ne yapıldı" ve "Sınırlar" PR #8 zamanındaki hâli anlatır; **yemek kaydıyla ilgili maddeleri Görev 012 değiştirdi** (aşağıdaki not).

## Durum (2026-12-20, main@`fa37d38de0a9c1d17344923a79f0c9ccb16ec8a4`)

| Durum | Kayıt |
|---|---|
| Uygulama ve kaynak | PR #8 HEAD `c9ef63a48253869d1a93ec704a2e63c46142e38a` (iPhone geri bildirimi sonrası "Daily target" düzeltmesi dahil; ilk önizleme kaynağı `108f256`). |
| Birleşme ve PR | PR #8, 2026-12-09 19:40 UTC'de birleşti (main'de `ee07f82`). |
| Otomatik doğrulama | PR #8 gövdesine göre controller `c9ef63a` üzerinde typecheck, lint, 1103/1103 mobil test ve `git diff --check` çalıştırdı. Tarayıcı, VoiceOver, gerçek Dynamic Type ve native build denenmedi. |
| Bağımsız inceleme kapsamı | PR gövdesi ayrı bir salt okunur incelemenin "bulgu yok" döndürdüğünü söyler. GitHub'da review kaydı yok. |
| Backend dağıtımı / TestFlight | Backend değişmedi. Önizleme OTA'ları `testflight-staging`, runtime 1.0.0 / Build 5: `01a25bb5-ec6e-7c94-9d8e-39abdcb23c83` (`108f256`) ve düzeltme `01a25c3d-70fc-7683-8923-92eeee8e7f02` (`c9ef63a`); doğrudan manifest istekleri bu kimlikleri HTTP 200 ile döndürdü (PR gövdesi). |
| Sahibin fiziksel cihaz kabulü | **Doğrulanamadı / BEKLİYOR.** PR #8 gövdesi düzeltilmiş revizyonun "sahip telefon kabulünü beklediğini" söyler ve bunu kapatan bir kayıt bulunamadı. Önceki STATUS'taki "kabul yalnız görünen Diet arayüzünü kapsar" ifadesi kabulün kapsam sınırıydı, kabulün kendisinin kanıtı değil. |

**Görev 012 ile değişenler.** Add food artık "henüz hazır değil" demez; hub'ı açar (Manual çalışır, Barcode/AI "Later" ve devre dışı). Yemek kaydı sunucuda tutulur, Left/Eaten, porsiyon düzenleme ve silme gerçek kayıtlarla ulaşılabilir ve Meal journal öğün gruplarıyla dolar; History > Diet sunucudan okur. Bu kayıttaki "yemek kayıt altyapısı yok" ve "bu yüzden telefonda görünmez" ifadeleri yalnız PR #8 zamanı için doğrudur. Telefon listesindeki 3. madde artık geçerli değildir; Diet'in güncel cihaz listesi `tasks/012-yemek-kaydi.md` içindedir.

## Ne yapıldı

- **Diet**: başlık + sağda `Targets` / `Set goals` (mevcut hedef formunu açar). Pazartesi–Pazar haftalık seçici (kullanıcı saat diliminde gerçek tarihler; seçili gün siyah dikey kapsül içinde beyaz gün adı + beyaz tarih dairesi). Seçicinin altında ayrı tarih satırı, sayaç, halka, streak yok.
- **Calories özeti** (`src/nutrition/DietSummaryCard.tsx`): kayıt yokken yalnız günlük hedefler ("Daily target"); tüketim modu açılmaz. Kayıt varsa kartın tamamı tek `Pressable`: kalori + protein + karbonhidrat + yağ birlikte **Left ↔ Eaten** (varsayılan Left, kalıcı değil). Hedef eksikse Left `—`; aşım etiketi yok, aritmetik düz eksi.
- **Meal journal** (PR #8 zamanı; bugün 012'nin öğün grupları ve Add food hub'ı geçerli): boş beyaz alan, sabit öğün başlığı yok; **Add food** tam genişlik siyah düğme, günlüğün altında. Gerçek yemek kaydı yok → düğme "henüz hazır değil" uyarısı gösterir, bir şey eklemez.
- **Yemek satırı**: ad, porsiyon/saat, kendi kcal'i. Dokununca porsiyon alanı + Save portion + Delete + Close. Geçerli porsiyon (>0, sonlu, ≤100000) kaynak değerleri oranla ölçekler (kcal makrolardan türetilmez); silme yalnız o kaydı kaldırır.
- **History**: `Workouts · Diet` bölüm anahtarı (altıncı sekme yok). Odaklanınca her zaman Workouts; bölüm değiştirmek workout isteği yapmaz. Diet bölümü (`src/nutrition/DietHistory.tsx`) aynı kayıt kaynağından gün kartı + yiyecekler gösterir; gün hedef anlık görüntüsü yoksa Left `—` (bugünkü hedef ödünç alınmaz). Kayıt yokken dürüst boş durum.
- `src/nutrition/dietJournal.ts` (saf hesap), `dietJournalStore.ts` (hesap başına bellek içi kaynak; `hydrate` ileride gerçek yükleyicinin bağlanacağı yer; başlangıçta BOŞ).

## Düzeltme (2026-12-09, 108f256 iPhone önizlemesi sonrası)

- "Daily target" yazısı kalori yanında ve her makronun altında tekrarlanıyordu. Artık kartın **sağ üstünde tek kez** görünür (solda Calories). Hedef-yalnız durumda yalnız etiket (büyük sayı zaten hedef, tekrarlanmaz); tüketim durumunda etiketin altında hedef paydası (`2400 kcal`, hedef yoksa `Not set`). Makro altında Daily target yok; Left/Eaten başlıkları tüketim durumunda kalır. Hesap ve tüm-kart tek Pressable davranışı değişmedi; ekran okuyucu metinleri korundu.
- Doğrulama: render testleri iki durumda tam bir görünür "Daily target" etiketi arar (kart ve History kartı). Dar ekran/büyük yazı için başlık satırı `flexWrap` ile sarar; gerçek cihaz/tarayıcı render'ı yapılmadı, yeni revizyon telefonda denenmedi.

## Sınırlar (dürüstçe; PR #8 zamanı, yemek kaydı maddeleri 012 ile eskidi)

- Yemek kayıt altyapısı yok: uygulamada hiçbir kod kayıt üretmez, depo boş kalır. Left/Eaten, porsiyon düzenleme ve silme bu yüzden telefonda **görünmez**; yalnızca test verisiyle (gerçek ekran dosyası + harness) doğrulandı. Sunucuya kaydedilmiş sayılmaz.
- Diet ekranında seçilen geçmiş günün Left paydası güncel hedeflerdir (hedef geçmişi yok); History > Diet ise yalnız günün kendi anlık görüntüsünü kullanır.
- Left/Eaten kalıcı tercih değil; ayrı aşım rozeti eklenmedi (kapsam dışı).
- Backend, migration, FatSecret, yeni bağımlılık, tema/navbar değişmedi.
- Doğrulanmadı: gerçek tarayıcı/dar ekran render, VoiceOver, Dynamic Type, iPhone.

## Telefon listesi

1. Diet: Mon–Sun seçici, seçili gün siyah kapsül; bugün doğru; gün seçince hedefler değişmez.
2. Tarih satırı yok; "Calories" kartı Daily target gösteriyor; kart dokununca bir şey olmuyor (tüketim yok).
3. Meal journal boş; Add food günlüğün altında, tam genişlik siyah; dokununca "henüz hazır değil".
4. Targets/Set goals hedef formunu açar, dönünce güncel hedef.
5. History: Workouts varsayılan, sayfalama/detay eski gibi; Diet bölümü boş durum.
6. 320 pt genişlik + büyük yazı: seçici ve kart kırpılmıyor, menü içeriği örtmüyor.
