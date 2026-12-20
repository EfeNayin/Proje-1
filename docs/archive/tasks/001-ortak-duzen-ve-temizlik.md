> **Arşiv notu (2026-12-20).** Kayıt `docs/ai/tasks/` altından buraya taşındı; aşağıdaki özgün metin değiştirilmedi. Tarihli kayıtlı durum:
>
> - **Kaynak:** `automation/001-shared-workflow-cleanup`, PR #5 HEAD `fc0d5ea6430d8db80e63e4aea4307093c3f6b1d1`.
> - **Birleşme:** PR #5, 2026-12-09'da birleşti (main'de `cc375d0`). Başlangıç onayı 2026-12-01 (aşağıda).
> - **Otomatik doğrulama:** PR #5 gövdesi arşiv dosyalarının blob özdeşliğini (üç dosya %100 yeniden adlandırma) ve silinen kullanılmayan şablon dosyaları için kullanım kanıtını kaydeder. Kaynak: PR gövdesi (yazar beyanı).
> - **Bağımsız inceleme:** Görev metni iki planlama incelemesinden geçti (aşağıdaki "İnceleme — ChatGPT" bölümü). Uygulama diff'inin ayrı bir bağımsız incelemesi bu repoda doğrulanamadı; GitHub'da PR #5 üzerinde review kaydı yok.
> - **Dağıtım:** yok; görev yalnız belge ve kullanılmayan dosyalarla sınırlıydı, uygulama davranışı değişmedi.
> - **Sahibin cihaz kabulü:** görev kendi metnine göre telefon kontrolü gerektirmedi. Kod kabulü Görev 002 kaydının başında (2026-12-02) "kod kabulü verildi, birleştirme bekliyordu" diye geçer; Birleşme 2026-12-09'da gerçekleşti.
> - **Metinde eskimiş ifade:** "Görev 001 uygulaması henüz kabul edilmiş değildir" ve işaretsiz kabul kutuları, birleşme öncesi durumu yansıtır. Güncel durum bu nottur.

# Görev 001 — Ortak çalışma düzeni ve sınırlı temizlik

Bakılan: main@`9ff55d5f81a61e5b1247bcff040480cec67651a6`; PR #4@`94f43aac7b92ffda1bd6c1ce9bb988c1aebbdf85`.
İnceleme tarihi: 2026-12-01. Yerel incelenen worktree temiz, HEAD PR #4 ile aynı.
İlk taslak: Claude. Düzenleme ve inceleme: ChatGPT. Efe tarafından aktarılan Claude incelemesi bu revizyonu onaya uygun buldu.
Kuyruk task ID: `001-shared-workflow-cleanup`.

## Hedef

Aynı doğrulanmış revizyonu temel alan kısa ortak belgeler oluşturmak, tarihsel kayıtları kaybetmeden arşivlemek ve yalnız kullanılmadığı doğrulanan sınırlı şablon dosyalarını kaldırmak.

## Ön koşul

PR #4 hakkında Efe'nin kabul/birleştirme kararı kaydedilir ve mevcut PR sürecinde gerçek entegrasyon tamamlanır. Mevcut controller'a confirm-merge yaptırılarak reviewed-main kapısı doğrulanır. Bu belge PR #4'ü birleştirme izni veya yeni başlangıç onayı değildir.

Uygulamaya başlarken GitHub yeniden kontrol edilir; bu tarihli SHA'lar değişmişse fark açıklanır. Temiz worktree güncel origin/main'den açılır. Eski masaüstü checkout'u main'e eşit varsayma; reset, stash veya başka işlerin taşınması bu görevin parçası değildir.

## Kapsam

- İncelenmiş beş dosyayı `docs/ai/README.md`, `STATUS.md`, `DECISIONS.md`, `tasks/_TEMPLATE.md` ve bu görev yoluna ekle. İndirilen `README_1.md` adı hedef isim değildir.
- STATUS'u uygulama başlangıcında doğrulanan gerçek taban, PR #4 entegrasyonu ve tarihli kontrol bilgisiyle yenile. Önerileri kabul edilmiş gibi yazma.
- `PROJE_1_CODEX_INCELEME.md`, `ADIM_34_CIHAZ_KONTROLU.md`, `ADIM_37_CIHAZ_KONTROLU.md` dosyalarını `docs/archive/` altına taşı; içeriklerini değiştirme. Geçmiş kabul/test kanıtlarını koru.
- Tam adı `peoject- 1- Ön Hazırlık.txt` olan dosyanın hâlâ sıfır bayt olduğunu doğrula; yalnız boşsa kaldır. Boş değilse koruyup raporla.
- Kullanılmama kanıtıyla sınırlı adaylar: `mobile/components/hello-wave.tsx`, `mobile/components/parallax-scroll-view.tsx`, `mobile/components/external-link.tsx`, `mobile/components/ui/collapsible.tsx`, yalnız adı `react-logo*.png` veya `partial-react-logo.png` olan `mobile/assets/images/` dosyaları, `mobile/scripts/reset-project.js` ve `mobile/package.json` içindeki ilgili script.
- Silmeden önce tam yol, import alias'ı, export/simge adı, require/dinamik kullanım, asset ve script/araç bağlantılarını `rg` ile kontrol et. Gerekirse kullanımın aktif giriş/rota/araçtan erişilebilirliğine bak. Sadece dosya adını aramak yeterli kanıt değildir. Kullanılanı koru; aday olmayan bağımlı bileşenlere yayılma.
- Kök `CLAUDE.md` içindeki yalnız DURUM bölümü kısa STATUS yönlendirmesine çevrilir. Mimari, güvenlik, veri modeli ve çalışma kuralları anlamı korunur. Gerekli arşiv-yolu düzeltmeleri dışında diğer bölümler yeniden yazılmaz.
- Kök `README.md`, `mobile/README.md`, kök `CLAUDE.md` ve yeni aktif belgelerde güncel durum/arşiv yönlendirmelerini düzelt. Aktif bir bağlantı veya araç eski dosya yoluna bağlı kalmasın. Tarihsel anlatıdaki eski isimler veya kaynak kodu yorumları tüm depoda toplu değiştirilmez.

## Kapsam dışı

- `mobile/CLAUDE.md`, `mobile/AGENTS.md`, diğer talimat dosyalarını silmek veya kurallarını gevşetmek.
- Controller, skill, kuyruk state/config, kilitler veya onay/main kapılarını değiştirmek; ikinci otomasyon oluşturmak.
- Coaching/Research görünürlüğü, ekran/davranış değişikliği, marka/env değişkeni dönüşümü.
- Test silme/zayıflatma, backend kodu/migration/bağımlılık değişikliği ve liste dışı temizlik.
- Yemek veri modeli, `source` alanı, FatSecret entegrasyonu, crash/analitik/dil/ödeme özellikleri.
- Merge, dağıtım, Expo Update ve cloud build.

## Kabul kriterleri

- [ ] Beş ortak belge doğru hedef yollarında; STATUS yaklaşık bir sayfa ve gerçek tarihli tabanı gösteriyor. Kendi commit'inin veya henüz oluşmamış merge'in SHA'sını içerme şartı yok.
- [ ] Markdown düzeni mevcut kuyrukla uyumlu; belgelerdeki onay alanı controller kapılarının yerine geçirilmiyor.
- [ ] Üç arşiv dosyası eksiksiz taşındı. Önce/sonra bayt hash'i veya yüzde 100 rename/diff kanıtıyla içerik korunumu gösterildi.
- [ ] Kaldırılan her aday ve boş dosya için kullanım/boşluk kanıtı PR'da kısaca mevcut; kullanılan aday korundu.
- [ ] Aktif kod/konfigürasyon/script ve belgelerde kaldırılan hedeflere bozuk bağlantı kalmadı. Arşiv ve tarihsel yorumlarda adın geçmesi tek başına hata sayılmıyor; bütün depoda sıfır metin eşleşmesi istenmiyor.
- [ ] Mobilde typecheck, lint, tam `node --test tests/*.test.cjs` ve `git diff --check` geçti. Başarısızlıklar saklanmadı.
- [ ] Silinen import/asset'leri doğrulamak için mevcut SDK/bağımlılıklarla yerel iOS export geçti. Mevcut herkese açık API yapılandırmasını kullan; gizli anahtar kopyalama, paket yükseltme veya yayın yapma. Çıktı commit edilmez.
- [ ] Backend kaynakları, korunacak talimat dosyaları ve ürün davranışı değişmedi. Diff buna göre incelendi.

## Doğrulama ve devir

Onaylanan bu görev metnini mevcut Aures kuyruğuna aktar; yeni bir bağımsız yürütme sistemi kurma. Controller'ın dal adlandırması esas; doğrudan elle çalıştırılması ayrıca seçilirse dal `chore/ai-workflow-cleanup` olabilir. Her iki yolu birden başlatma.

Yalnız kapsamı uygula, az sayıda mantıksal ve kendi başına geçerli commit hazırla. Mevcut kimlik, attribution trailer yok. Kontroller ve mevcut bağımsız inceleme sonrası normal push/PR düzeni uygulanır. PR'a korunmuş arşivler, kaldırılan adaylar, gerçek kontrol sonuçları ve bilinmeyenleri kısa yaz. Controller yeni koda kabul gelmeden sonraki göreve geçmez.

Bu görev yalnız belge ve kullanılmayan dosyalarla sınırlı kalırsa yeni telefon kontrolü gerekmiyor. Aktif kullanım veya görünür davranış değişikliği ortaya çıkarsa bu kapsamda sessizce uygulama; koru ve raporla. Önceki TestFlight kabulü yeni kodun kanıtı değildir.

## İnceleme — ChatGPT

2026-12-01, yukarıdaki tam SHA'lar ve temiz PR #4 worktree'si üzerinden doğrulandı:

- Klasör önerisi uygun; mevcut otomasyonun yerine ikinci bir onay/çalıştırma düzeni kurulması önlendi.
- Geçerli bir yerel checkout'u kaynak saymayan mutlak ifade düzeltildi: sorun yerel okuma değil, farklı/eski revizyonları aynı sanmaktı.
- Henüz oluşmamış SHA'yı bilme koşulu kaldırıldı; tarihli ve doğrulanmış taban/entegrasyon bilgisi istendi.
- Arşiv içeriği korunurken bütün depoda eski dosya adına sıfır eşleşme beklenmesi çelişkisi giderildi. Aktif bağlantılar ile tarihsel kayıtlar ayrıldı.
- Kök README ve mobile README'de gerçek eski günlük bağlantıları bulundu; bunların güncellenmesi açık kapsama eklendi. Backend yorumlarına dokunma gerekmiyor.
- Aday dosya taraması ve sıfır bayt dosya doğrulaması yapıldı. Bu inceleme temizlik uygulaması değildir; uygulayıcı silmeden önce kullanım kanıtını yeniden üretmelidir.
- Mevcut mobile/CLAUDE.md'nin talimat yönlendirmesi korundu. STATUS'ta İngilizce ağırlıklı arayüz/Türkçe Research ayrımı ve PR #4'ün yayın/kabul durumları netleştirildi.
- `source` önerisi makul bir sonraki veri modeli konusu olarak tutuldu; bu görevde şema değişikliği yok.

Sonuç: **Bu düzenlenmiş kapsam iki planlama incelemesinden geçti.** Efe, 2026-12-01 tarihinde PR #4 birleştirme ve ardından Görev 001 başlangıcını açıkça onayladı. Görev 001 uygulaması henüz kabul edilmiş değildir.

## Başlangıç onayı — Efe

Durum: **başlangıç onayı verildi**. Tarih: 2026-12-01. Efe, PR #4 (94f43aa) birleştirmesi ve incelenmiş Görev 001 başlangıcı için “evet onaylıyorum” dedi. Bu, görev sonunda kod kabulü veya yeni bir yayın onayı değildir.

## Ön koşul kaydı

PR #4, 2026-12-01 tarihinde squash merge ile main@`6f7b1531424ad1273f001f3e603caafc98932fbe` oldu; controller confirm-merge ve preflight geçti. Uygulama başlangıcında `origin/main` yeniden doğrulandı: aynı SHA. Windows yerel iOS export sonucu PR raporunda yalnızca JS paketleme olarak tanımlanır; native build denenmedi. Belgelerdeki tekrarları azaltma önerisi sonraki belge güncellemesine bırakıldı; bu görevde onaylanan kapsam genişletilmedi.
