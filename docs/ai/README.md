# Ortak çalışma düzeni

ChatGPT ve Claude planlama ve inceleme yapar; uygulamayı Claude Code yürütür. Bu dosyaların hazırlanması, görev başlatma, kod kabulü, birleştirme veya yayın onayı değildir.

## Aynı sürüm üzerinden çalışma

- Esas alınan kod, GitHub'daki tam commit SHA'sı ve varsa açık PR'ın tam HEAD SHA'sıdır.
- Aynı SHA'ya ait, değişiklik durumu açıklanmış yerel checkout/worktree inceleme ve test için geçerlidir. Eski veya commit edilmemiş bir kopya sessizce güncel main sayılmaz.
- Her inceleme `Bakılan: main@<40 karakter SHA>; PR #N@<40 karakter HEAD SHA>` ile başlar. Okunan yerel değişiklik varsa ayrıca belirtilir.
- `STATUS.md` kısa bir yönlendirme özetidir; GitHub, gerçek dosyalar ve test kanıtlarının yerine geçmez. Başındaki tarih ve baz alınan commit kontrol edilir.
- `DECISIONS.md` öneri ile Efe'nin kabul ettiği kararı ayırır. Ajanların anlaşması, Efe'nin onayı değildir.

## Dosyalar

- [Güncel durum](STATUS.md): yaklaşık bir sayfa; tarihli taban commit ve görev durum tablosu. Test sayısı yoktur, kanıta bağlanır.
- [Kararlar](DECISIONS.md): gerekçe, durum ve onay kanıtı.
- [Görev şablonu](tasks/_TEMPLATE.md): tek hedef, sınırlar, kabul ve gerçek kontrol listesi; her görev kaydı altı durumu ayrı yazar (aşağıda).
- Etkin görev kayıtları (`tasks/`): [003 Diet arayüzü](tasks/003-diet-ui-ozgunlestirme.md), [006 TR/EN](tasks/006-tr-en-dil-destegi.md), [009 ilk giriş ve program bulucu](tasks/009-ilk-giris.md), [010 koruma kalorisi](tasks/010-koruma-kalorisi.md), [012 yemek kaydı](tasks/012-yemek-kaydi.md), [013 USDA temel besin kataloğu](tasks/013-usda-temel-besin-katalogu.md). Hepsinde sahibin fiziksel cihaz kabulü tamamen veya kısmen bekliyor.
- Arşivlenen görev kayıtları ([`docs/archive/tasks/`](../archive/tasks/)): [001 ortak düzen](../archive/tasks/001-ortak-duzen-ve-temizlik.md), [002 coaching görünürlüğü](../archive/tasks/002-coaching-gorunurlugu.md), [005 Sentry](../archive/tasks/005-mobil-hata-raporlama.md), [007 haftalık hacim saat dilimi](../archive/tasks/007-haftalik-hacim-saat-dilimi.md). Özgün metin değişmedi; her dosyanın başında tarihli bir arşiv notu vardır. Tamamlanma durumu yeterince belgelenmeyen görevler (kabulü bekleyenler dahil) arşive taşınmaz.
- `docs/archive/`: değişmeden korunan eski günlük (`PROJE_1_CODEX_INCELEME.md`) ve cihaz kontrol kayıtları (`ADIM_34_CIHAZ_KONTROLU.md`, `ADIM_37_CIHAZ_KONTROLU.md`). Geçmişe ilişkin belirli bir soruda okunur; her göreve tümü yüklenmez. İçerikleri değiştirilmez.

**Görev 001 durumu (2026-12-20).** Belge düzeni ve arşiv klasörü PR #5 ile main'e girdi (2026-12-09). Kod kabulü, Görev 002 kaydının başında 2026-12-02 tarihli "kod kabulü verildi, birleştirme bekliyordu" notuyla kayıtlıdır; birleşme kaydı PR #5'tir. Bu düzenin PR diff'inin ayrı bir bağımsız incelemesi bu depoda doğrulanamadı. Görevin kendi metnine göre telefon kontrolü gerekmedi.

## Görev numaraları

Numaralar kuyruk/dal adlarından gelir ve boşluklar bir kayıt eksikliğini göstermez. Kanıtlanabilen açıklamalar:

- **004:** depoda, GitHub PR/dal listesinde, Git geçmişinde ve bu makinenin Aures kuyruk durumunda 004 numaralı bir kayıt bulunamadı. Açıklama uydurulmaz.
- **008:** `automation/008-cross-spawn-security` dalı, PR #12 (mobil `cross-spawn` 7.0.6 → 7.1.2). Ayrı görev belgesi yazılmadı; kayıt PR gövdesidir ve `STATUS.md` tablosundadır.
- **011:** Apple Health için ayrılmış numara olarak Görev 010 kaydında (kapsam dışı) ve PR #15 gövdesinde ("ayrı kuyruklu görev") anılır. Belge, dal, kuyruk kaydı veya commit bulunamadı; başlamamış sayılır.
- **012:** kuyruk dışı, elle yürütüldü (Durum tablosunda kuyruk kimliği yok).

## Görev kayıtlarında altı durum

Her görev kaydı şunları ayrı satırlarda yazar; biri kanıtlanamıyorsa "doğrulanamadı" ya da "BEKLİYOR" diye açıkça kalır: (1) uygulama ve kaynak revizyon, (2) birleşme ve PR, (3) otomatik doğrulama ve kaynağı, (4) bağımsız inceleme kapsamı, (5) backend dağıtımı veya TestFlight yayını, (6) sahibin fiziksel cihaz kabulü. Bir PR'ın "merged" görünmesi, sahibin kabulünü veya içerdiği her commit'in incelendiğini göstermez.

## Mevcut görev kuyruğuyla tek akış

1. Bir planlama ajanı görev dosyasını hazırlar, diğeri aynı sürümü inceler. Anlaşmazlıklar ve bilinmeyenler görünür kalır.
2. Efe somut kapsamı açıkça onaylar. Sohbet/telefon üzerinden verilen onay, sürüm ve kapsamıyla kayda geçirilir; dosyayı bizzat düzenlemesi şart değildir.
3. Mevcut Aures kuyruğu korunur. Markdown görev metni, onaylanan haliyle yürütme görevinin promptuna aktarılır; farklı bir ikinci kapsam yazılmaz. Kuyruğun task ID'si, incelenen dosya revizyonu ve kod tabanı kaydedilir.
4. Controller'ın mevcut authorize, reviewed-main, kilit, bağımsız kontrol ve inceleme kapıları uygulanır. Dosyaya `onaylandı` yazılması bunların yerini almaz. Yerel state/config veya kilitler bu belgelerle değiştirilmez.
5. Ön koşul çözülünce güncel `origin/main` üzerinden görev dalı/worktree açılır. Başlangıç onayı ile bitmiş kodun kabulü ayrıdır.
6. Gerçek kontrol sonuçları ve sınırlamaları PR'a yazılır. Telefon kabulü yalnız Efe'nin bildirdiği kapsamda kaydedilir. Bağımsız inceleme, kabul ve PR süreci sonrasında birleştirme yapılır; controller'a gerçek birleştirme doğrulatılır.
7. TestFlight önizlemesi/Expo Update, cloud build ve diğer dağıtımlar ayrıca yetkilendirilir. Birleştirme veya görev başlangıcı yayın izni değildir.

Mevcut kuyruk ve bağımsız inceleme korunur. Her küçük işte iki planlama ajanına aynı kapsamı baştan inceletmek ek bir zorunluluk yapılmaz; gereken çapraz inceleme görevin riskine göre görev dosyasında belirtilir.

## Belgeleri kısa tutma

- Kozmetik işlerde PR açıklaması ve gerekiyorsa kısa STATUS/karar güncellemesi yeterlidir.
- Değişiklik sonrası STATUS, son bilinen entegrasyon veya açık PR durumuyla güncellenir. Bir commit'in kendi SHA'sını kendi içine yazması beklenmez; henüz oluşmamış merge SHA'sı tahmin edilmez.
- Mimari ve güvenlik kuralları ilgili proje talimatlarında kalır. STATUS'a taşınarak kaybedilmez.

## İnceleme kaydı

2026-12-01, ChatGPT: Claude tarafından gönderilen beş dosya ve GitHub main/PR #4 karşılaştırıldı. Bu sürüm mevcut otomasyonla uyumu, SHA kaydını ve onay ayrımını düzeltir. Efe tarafından aktarılan Claude incelemesi bu sürümü onaya uygun buldu. Efe 2026-12-01 tarihinde Görev 001 başlangıcını onayladı; uygulama sonrası kabul ayrıdır.
