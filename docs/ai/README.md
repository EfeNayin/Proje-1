# Ortak çalışma düzeni

ChatGPT ve Claude planlama ve inceleme yapar; uygulamayı Claude Code yürütür. Bu dosyaların hazırlanması, görev başlatma, kod kabulü, birleştirme veya yayın onayı değildir.

## Aynı sürüm üzerinden çalışma

- Esas alınan kod, GitHub'daki tam commit SHA'sı ve varsa açık PR'ın tam HEAD SHA'sıdır.
- Aynı SHA'ya ait, değişiklik durumu açıklanmış yerel checkout/worktree inceleme ve test için geçerlidir. Eski veya commit edilmemiş bir kopya sessizce güncel main sayılmaz.
- Her inceleme `Bakılan: main@<40 karakter SHA>; PR #N@<40 karakter HEAD SHA>` ile başlar. Okunan yerel değişiklik varsa ayrıca belirtilir.
- `STATUS.md` kısa bir yönlendirme özetidir; GitHub, gerçek dosyalar ve test kanıtlarının yerine geçmez. Başındaki tarih ve baz alınan commit kontrol edilir.
- `DECISIONS.md` öneri ile Efe'nin kabul ettiği kararı ayırır. Ajanların anlaşması, Efe'nin onayı değildir.

## Dosyalar

- [Güncel durum](STATUS.md): yaklaşık bir sayfa.
- [Kararlar](DECISIONS.md): gerekçe, durum ve onay kanıtı.
- [Görev şablonu](tasks/_TEMPLATE.md): tek hedef, sınırlar, kabul ve gerçek kontrol listesi.
- [Görev 001](tasks/001-ortak-duzen-ve-temizlik.md): bu düzeni kuran, onaylanmış görev metni.
- `docs/archive/`: değişmeden korunan eski günlük (`PROJE_1_CODEX_INCELEME.md`) ve cihaz kontrol kayıtları (`ADIM_34_CIHAZ_KONTROLU.md`, `ADIM_37_CIHAZ_KONTROLU.md`). Geçmişe ilişkin belirli bir soruda okunur; her göreve tümü yüklenmez. İçerikleri değiştirilmez.

Arşiv klasörü ve taşınmış dosyalar Görev 001 ile eklendi; görevin kodu henüz Efe tarafından kabul edilmedi.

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
