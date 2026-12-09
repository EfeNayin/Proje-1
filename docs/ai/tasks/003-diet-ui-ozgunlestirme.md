# Görev 003 — Diet: doğrudan yemek günlüğü ve History ayrımı

Kaynak: main@`fc87f64aad099435ad9f6fbfb10ccd74cc20ee15`. Tarih: 2026-12-09. Kuyruk task ID: `003-diet-ui-ozgunlestirme`.
Bu bir uygulama kaydıdır; telefon kabulü, birleştirme veya yayın izni değildir. Kod commit'i ve bağımsız kontrol sonuçları PR/controller raporundadır.

## Ne yapıldı

- **Diet**: başlık + sağda `Targets` / `Set goals` (mevcut hedef formunu açar). Pazartesi–Pazar haftalık seçici (kullanıcı saat diliminde gerçek tarihler; seçili gün siyah dikey kapsül içinde beyaz gün adı + beyaz tarih dairesi). Seçicinin altında ayrı tarih satırı, sayaç, halka, streak yok.
- **Calories özeti** (`src/nutrition/DietSummaryCard.tsx`): kayıt yokken yalnız günlük hedefler ("Daily target"); tüketim modu açılmaz. Kayıt varsa kartın tamamı tek `Pressable`: kalori + protein + karbonhidrat + yağ birlikte **Left ↔ Eaten** (varsayılan Left, kalıcı değil). Hedef eksikse Left `—`; aşım etiketi yok, aritmetik düz eksi.
- **Meal journal**: boş beyaz alan, sabit öğün başlığı yok; **Add food** tam genişlik siyah düğme, günlüğün altında. Gerçek yemek kaydı yok → düğme "henüz hazır değil" uyarısı gösterir, bir şey eklemez.
- **Yemek satırı**: ad, porsiyon/saat, kendi kcal'i. Dokununca porsiyon alanı + Save portion + Delete + Close. Geçerli porsiyon (>0, sonlu, ≤100000) kaynak değerleri oranla ölçekler (kcal makrolardan türetilmez); silme yalnız o kaydı kaldırır.
- **History**: `Workouts · Diet` bölüm anahtarı (altıncı sekme yok). Odaklanınca her zaman Workouts; bölüm değiştirmek workout isteği yapmaz. Diet bölümü (`src/nutrition/DietHistory.tsx`) aynı kayıt kaynağından gün kartı + yiyecekler gösterir; gün hedef anlık görüntüsü yoksa Left `—` (bugünkü hedef ödünç alınmaz). Kayıt yokken dürüst boş durum.
- `src/nutrition/dietJournal.ts` (saf hesap), `dietJournalStore.ts` (hesap başına bellek içi kaynak; `hydrate` ileride gerçek yükleyicinin bağlanacağı yer; başlangıçta BOŞ).

## Düzeltme (2026-12-09, 108f256 iPhone önizlemesi sonrası)

- "Daily target" yazısı kalori yanında ve her makronun altında tekrarlanıyordu. Artık kartın **sağ üstünde tek kez** görünür (solda Calories). Hedef-yalnız durumda yalnız etiket (büyük sayı zaten hedef, tekrarlanmaz); tüketim durumunda etiketin altında hedef paydası (`2400 kcal`, hedef yoksa `Not set`). Makro altında Daily target yok; Left/Eaten başlıkları tüketim durumunda kalır. Hesap ve tüm-kart tek Pressable davranışı değişmedi; ekran okuyucu metinleri korundu.
- Doğrulama: render testleri iki durumda tam bir görünür "Daily target" etiketi arar (kart ve History kartı). Dar ekran/büyük yazı için başlık satırı `flexWrap` ile sarar; gerçek cihaz/tarayıcı render'ı yapılmadı, yeni revizyon telefonda denenmedi.

## Sınırlar (dürüstçe)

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
