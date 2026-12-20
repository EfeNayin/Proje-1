# Kararlar

Her kayıt: öneri/karar, gerekçe, öneren, durum ve onay kanıtını ayırır. Ajanların ortak görüşü tek başına sahip onayı değildir. Kabul veya ret, Efe'nin açık bildirimiyle kaydedilir; önceki onay yeni kapsama yayılmaz.

## Mevcut tercihler ve kurallar

- Tek uygulama içinde antrenman ve Diet ile ilerlemek; ayrı beslenme ürünü gelecekte değerlendirilebilir. Durum: konuşmadaki mevcut ürün yönü. Ayrı uygulama kurulumu yetkilendirilmiş değil.
- FatSecret ve ilk pazar olarak Türkiye. Durum: Efe'nin önceki açık tercihi. API erişimi/lisans kapsamı doğrulandı anlamına gelmez; entegrasyon bu görevde yok.
- Özellik dalı → kontroller/bağımsız inceleme → gerekli telefon kabulü → PR üzerinden main → yeni görev güncel main. Durum: Efe'nin daha önce kabul ettiği iş akışı.
- Başlangıç onayı, kod kabulü, birleştirme ve dağıtım ayrı kayıtlardır. Mevcut controller kapıları korunur.
- `mobile/CLAUDE.md` ve `mobile/AGENTS.md` korunur. Durum: mevcut talimatların korunması; yeni bir ürün kararı veya Görev 001 başlangıç onayı değildir.

## Henüz başlangıç izni olmayan öneriler

- 2026-11-30 · Coaching silinmeden ilk sürümde gizlensin · erken sporcu deneyimine odak · Claude + ChatGPT · **öneri**.
- 2026-11-30 · Eski günlük/kontrol kayıtları değişmeden arşivlensin; kısa STATUS kullanılsın · bağlam yükünü azaltma · Claude + ChatGPT · **kapsam onaylandı; Görev 001 başlangıç izni 2026-12-01**. Uygulama Görev 001 dalında yapıldı; kod kabulü henüz yok.
- 2026-11-30 · Crash raporlama, az sayıda kullanım ölçümü ve dil kararı erkene alınsın · gerçek kullanım kanıtı · Claude + ChatGPT · **öneri**.
- 2026-11-30 · Beslenme takibi tamamlanmadan yeni büyük özelliklere yayılınmasın · odak · Claude + ChatGPT · **öneri**.
- 2026-11-30 · Kırılgan stil/metin testleri ayrıca incelensin; davranış testleri korunsun · bakım yükü · Claude + ChatGPT · **öneri; test silme Görev 001 dışında**.
- 2026-11-30 · İlk beslenme akışı: arama, porsiyon/gram, öğün, son yediklerim; fotoğraf daha sonra · önce kayıt güvenilirliği · ChatGPT, Claude katılıyor · **öneri; entegrasyon için ayrı görev gerekli**.
- 2026-12-01 · Giriş yöntemini gelecekte kaydetmek (`search` / `manual` / `photo`) · genişleyebilme · Claude · **öneri**. Alan adı/şeması henüz kararlaştırılmadı. Giriş yöntemi ile besin verisinin sağlayıcısı farklı kavramlardır; fotoğraf sonucu FatSecret ile doğrulanabilir. Bu ayrım veri modeli görevinde değerlendirilir.
- 2026-12-01 · Bu beş dosyayla ortak planlama düzeni kurulsun · aynı revizyondan çalışma · Claude + ChatGPT düzenleme/incelemesi · **kapsam onaylandı**; Efe tarafından aktarılan Claude incelemesi sonrası Efe 2026-12-01 tarihinde Görev 001 başlangıcını açıkça onayladı. Kod kabulü henüz verilmedi.

## Yemek kaydı (Görev 012)

- 2026-12-20 · Günlük yemek kaydı Diet sekmesinde; Profile başlıktan erişilebilir kalır · Efe'nin açık ürün yönü bildirimi · **kabul edildi** (kapsam: Görev 012 uygulaması; kod/telefon kabulü ve dağıtım ayrı, henüz yok).
- 2026-12-20 · Birimler g, ml, porsiyon; favoriler dahil; TR + EN mevcut i18n ile; açık tema, outline Ionicons · Efe · **kabul edildi**.
- 2026-12-20 · Add food hub'ı tam üç kutu: Manual, Barcode, AI. Barcode ve AI devre dışı, "Later" etiketli; ayrı hızlı makro kutusu yok · Efe'nin özgün şartnamesi · **kabul edildi**. Çalışmayan kontrollere genel karşıtlık kuralının BİLİNÇLİ istisnasıdır (bkz. kök `CLAUDE.md` YEMEK KAYDI).
- 2026-12-20 · Veri sunucuda tutulur, cihazda değil; eski şifreli cihaz günlüğü ve kayıtlı yemekler hesaba, tekrar denenebilir ve `source_ref` ile idempotent aktarılır; yerel veri sunucu onayına kadar silinmez; aynı kaynak farklı içerikte sunucu kazanır · Claude önerisi, Efe'nin "retry-safe account-specific transfer" şartına uygun · **uygulandı, telefonda denenmedi**.
- 2026-12-20 · Aktarımda silinen kayıt geri gelmez (kayıttan bağımsız makbuz) ve çakışma/temizlenen değer varsa telefondaki özgün kopya kullanıcı açıkça silene kadar saklanır; sunucu sürümü yetkili, telefonun değerleri sunucuda arşivlenir · Efe'nin inceleme isteği · **uygulandı, telefonda denenmedi**.
- 2026-12-20 · `log_date` günün sahibidir, `eaten_at` isteğe bağlıdır ve uydurulmaz; NULL ≠ 0; kaynak kalori korunur, otomatik tahmin işaretlenir · özgün şartname · **uygulandı**.

Yeni bir karar kabul edilirse ilgili görev, tarih, kapsam ve Efe'nin onay bildirimi eklenir. Test/cihaz kanıtı karar kaydı yerine geçmez; karar da yapılmamış testin kanıtı değildir.
