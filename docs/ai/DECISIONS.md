# Kararlar

Her kayıt: öneri/karar, gerekçe, öneren, durum ve onay kanıtını ayırır. Ajanların ortak görüşü tek başına sahip onayı değildir. Kabul veya ret, Efe'nin açık bildirimiyle kaydedilir; önceki onay yeni kapsama yayılmaz. Son gözden geçirme: 2026-12-20 (main `fa37d38de0a9c1d17344923a79f0c9ccb16ec8a4`).

## Mevcut tercihler ve kurallar

- Tek uygulama içinde antrenman ve Diet ile ilerlemek; ayrı beslenme ürünü gelecekte değerlendirilebilir. Durum: konuşmadaki mevcut ürün yönü. Ayrı uygulama kurulumu yetkilendirilmiş değil.
- İlk pazar Türkiye. Durum: Efe'nin önceki açık tercihi. Besin verisi sağlayıcıları için aşağıdaki "Besin verisi yönü" bölümüne bak.
- Özellik dalı → kontroller/bağımsız inceleme → gerekli telefon kabulü → PR üzerinden main → yeni görev güncel main. Durum: Efe'nin daha önce kabul ettiği iş akışı. Uygulamada GitHub'da review kaydı bırakılmıyor (PR #11–#19'da yok); inceleme beyanları PR gövdelerindedir ve STATUS tablosunda kapsamlarıyla yazılıdır.
- Başlangıç onayı, kod kabulü, birleştirme ve dağıtım ayrı kayıtlardır. Mevcut controller kapıları korunur.
- `mobile/CLAUDE.md` ve `mobile/AGENTS.md` korunur. Durum: mevcut talimatların korunması; yeni bir ürün kararı veya Görev 001 başlangıç onayı değildir.
- Haftalık hacim sınırı kullanıcının saat diliminde kesilir ve hafta anahtarı veritabanı oturumunun saat diliminden bağımsız bir SQL DATE'tir (kök `CLAUDE.md` Timezone kuralı; Görev 007 düzeltmesi, arşivde).

## Kabul edilmiş ve uygulanmış kararlar

Eskiden "öneri" olarak listelenen, sonradan uygulanan kayıtlar. "Uygulandı" kod birleşti demektir; fiziksel cihaz kabulü ayrıca belirtilir.

- 2026-11-30 · Coaching silinmeden ilk sürümde gizlensin · erken sporcu deneyimi · Claude + ChatGPT · **kabul edildi ve uygulandı** (Görev 002, PR #7, 2026-12-09). Efe'nin 2026-12-02 kararı: bayrak kapalıyken antrenör geri bildirimi de gizlenir (veri sunucuda kalır). Efe 2026-12-09'da uygulamayı yetkilendirdi. PR #7 gövdesine göre Efe 327f192 önizlemesinde iPhone kabulünü bildirdi; dört alt akış ayrı bildirilmedi ve bayrak açık yol cihazda denenmedi. Kayıt: `docs/archive/tasks/002-coaching-gorunurlugu.md`.
- 2026-11-30 / 2026-12-01 · Eski günlük/kontrol kayıtları değişmeden arşivlensin, kısa STATUS ve bu beş dosyalık ortak düzen kullanılsın · bağlam yükünü azaltma, aynı revizyondan çalışma · Claude + ChatGPT · **kabul edildi ve uygulandı** (Görev 001, PR #5, 2026-12-09). Efe başlangıcı 2026-12-01'de onayladı; kod kabulü Görev 002 kaydında 2026-12-02 tarihli not olarak geçer. PR diff'inin ayrı bağımsız incelemesi doğrulanamadı. Kayıt: `docs/archive/tasks/001-ortak-duzen-ve-temizlik.md`.
- 2026-11-30 · Crash raporlama erkene alınsın · gerçek kullanım kanıtı · Claude + ChatGPT · **kabul edildi ve uygulandı** (Görev 005, PR #9, 2026-12-10). Efe incelenen HEAD'i kabul etti ve birleştirmeyi yetkilendirdi; kontrollü JS olayının göründüğünü bildirdi. **Doğrulanmadı:** gerçek native çökme iletimi, Sentry sunucu tarafı IP/Data Scrubber ayarları. Kayıt: `docs/archive/tasks/005-mobil-hata-raporlama.md`.
- 2026-11-30 · Dil kararı erkene alınsın (TR/EN) · Claude + ChatGPT · **kabul edildi ve uygulandı** (Görev 006, PR #10, 2026-12-10; Efe yetkisi 2026-12-10). Cihaz kabulü kısmi: yalnız dil değişimi bildirildi. Sonraki iki dil commit'i (`765dbd9`, `d67b2fa`) PR'sızdır (bkz. `tasks/010-koruma-kalorisi.md`). Kayıt: `tasks/006-tr-en-dil-destegi.md`.

## Yemek kaydı (Görev 012)

- 2026-12-20 · Günlük yemek kaydı Diet sekmesinde; Profile başlıktan erişilebilir kalır · Efe'nin açık ürün yönü bildirimi · **kabul edildi ve uygulandı** (PR #18 + #19, main `fa37d38`). Fiziksel cihaz kabulü BEKLİYOR.
- 2026-12-20 · Birimler g, ml, porsiyon; favoriler dahil; TR + EN mevcut i18n ile; açık tema, outline Ionicons · Efe · **kabul edildi, uygulandı**.
- 2026-12-20 · Add food hub'ı tam üç kutu: Manual, Barcode, AI. Barcode ve AI devre dışı, "Later" etiketli; ayrı hızlı makro kutusu yok · Efe'nin özgün şartnamesi · **kabul edildi, uygulandı**. Çalışmayan kontrollere genel karşıtlık kuralının BİLİNÇLİ istisnasıdır (bkz. kök `CLAUDE.md` YEMEK KAYDI).
- 2026-12-20 · Veri sunucuda tutulur, cihazda değil; eski şifreli cihaz günlüğü ve kayıtlı yemekler hesaba, tekrar denenebilir ve `source_ref` ile idempotent aktarılır; yerel veri sunucu onayına kadar silinmez; aynı kaynak farklı içerikte sunucu kazanır · Claude önerisi, Efe'nin "retry-safe account-specific transfer" şartına uygun · **uygulandı**; canlı backend kontrolleri oturum raporunda (STATUS), cihazda eski sürümden yükseltme denenmedi.
- 2026-12-20 · Aktarımda silinen kayıt geri gelmez (kayıttan bağımsız makbuz) ve çakışma/temizlenen değer varsa telefondaki özgün kopya kullanıcı açıkça silene kadar saklanır; sunucu sürümü yetkili, telefonun değerleri sunucuda arşivlenir · Efe'nin inceleme isteği · **uygulandı** (PR #19, migration `c7d2a9f4e1b6`). Canlı kontrollerde "silinen aktarılmış kayıtlara saygı" ve kurtarma arşivi erişimi geçti (oturum raporu); cihazda denenmedi.
- 2026-12-20 · `log_date` günün sahibidir, `eaten_at` isteğe bağlıdır ve uydurulmaz; NULL ≠ 0; kaynak kalori korunur, otomatik tahmin işaretlenir · özgün şartname · **uygulandı**.

## Besin verisi yönü

- 2026-12-20 · İlk katalog kaynağı USDA FoodData Central SR Legacy (Nisan 2018, FDC yayın tarihi 2019-04-01), ilk 50 genel temel besin; kalori USDA'nın kendi kcal değeri (4/4/9 ile yeniden hesaplanmaz); karbonhidrat toplam (lif dahil), lif ayrı; hepsi 100 g; CC0, kaynak belirtilir · Efe'nin 2026-12-20 görev bildirimi (veri dosyası ve kurallar onun araştırmasından) · **uygulandı, birleşme bekliyor** (Görev 013). Her katalog kaydı ve günlüğe alınan her giriş sağlayıcı kayıt kimliğini, sürümü ve tarihleri kendi içinde dondurur. Fiziksel cihaz kabulü BEKLİYOR. Open Food Facts, barkod, OCR, AI, Türk tarifleri ve ev ölçüleri bu kararın kapsamı değildir.

- 2026-12-20 · Ortak besin kataloğu araması için kayıtlı plan: Open Food Facts, USDA ve doğrulanmış yerel ürün/tarifler (USDA'nın ilk 50 kaydı yukarıdaki kayıtla uygulandı; diğerleri uygulanmadı). FatSecret, fiyat yanıtı sonrası **değerlendirmede** kalır; seçilmiş sayılmaz · Efe'nin 2026-12-20 belge yenileme görevindeki bildirimi · **plan; başlangıç izni yok**. Önceki "FatSecret ve ilk pazar Türkiye" tercihi bu planla kısmen geride kaldı: FatSecret tek veya varsayılan sağlayıcı değildir. Open Food Facts ve FatSecret için fiyat yanıtının veya lisans/kullanım koşullarının kaydı depoda yoktur ve bu sağlayıcılar entegre değildir (yalnız USDA, Görev 013). Her yeni kaynak için lisans/kullanım koşulu doğrulaması ve ayrı görev gerekir.
- Giriş yöntemi ile besin verisinin sağlayıcısı farklı kavramlardır. Görev 013'te `source` (JSONB) içinde `provider` (kim yayımladı; `usda_fdc`) ve `capture` (hesaba nasıl ulaştı; `catalogue`) ayrı alanlardır. `source_ref` hâlâ yalnız eski cihaz günlüğü aktarım kimliğidir (`device:` ad alanı), `kcal_source` kalori kaynağıdır (`computed`/`manual`). Barkod, fotoğraf ve AI gelince yeni `capture` değerleri eklenir.

## Henüz başlangıç izni olmayan öneriler

- 2026-11-30 · Az sayıda kullanım ölçümü erkene alınsın · Claude + ChatGPT · **öneri**; ürün analitiği yoktur.
- 2026-11-30 · Beslenme takibi tamamlanmadan yeni büyük özelliklere yayılınmasın · odak · Claude + ChatGPT · **öneri**; kabul kaydı yok. Elle kayıt tamamlandı, ortak katalog araması yaklaşan iştir.
- 2026-11-30 · Kırılgan stil/metin testleri ayrıca incelensin; davranış testleri korunsun · bakım yükü · Claude + ChatGPT · **öneri; test silme kapsam dışı**.
- 2026-11-30 · İlk beslenme akışı: arama, porsiyon/gram, öğün, son yediklerim; fotoğraf daha sonra · önce kayıt güvenilirliği · ChatGPT, Claude katılıyor · **kısmen uygulandı**: porsiyon/g/ml, öğün grupları, son yenenler ve kayıtlı yemekler Görev 012'de var; arama ve fotoğraf yok.
- 2026-12-01 · Giriş yöntemini gelecekte kaydetmek (`search` / `manual` / `photo`) · genişleyebilme · Claude · **öneri**; yukarıdaki "Besin verisi yönü" notuna bak.

## Kayıt düzeltmesi: `aeff472` ve inceleme kapsamı

`aeff472` main'e doğrudan itilmedi; PR #18'in birleşme commit'inin ata zinciri üzerinden girdi (STATUS "Entegrasyon yolu"). Onunla gelen commit'lerin bir kısmı PR #15/#16/#17 başlarıdır, beşinin PR'ı yoktur. PR'a özgü bağımsız inceleme ve sahip kabulü PR #15'in `f7fdea5` kapsamı dışında **doğrulanamadı**; bu belge bunları kabul edilmiş saymaz. Ayrıntı: `tasks/010-koruma-kalorisi.md`.

Yeni bir karar kabul edilirse ilgili görev, tarih, kapsam ve Efe'nin onay bildirimi eklenir. Test/cihaz kanıtı karar kaydı yerine geçmez; karar da yapılmamış testin kanıtı değildir.
