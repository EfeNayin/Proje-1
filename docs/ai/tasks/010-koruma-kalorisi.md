# Görev 010 — İlk girişte tahmini koruma kalorisi

Bakılan: main@483b36c (PR #13 sonrası). Dal: `automation/010-koruma-kalorisi`. Yazan: Aures uygulama işçisi (Claude). Bağımsız inceleme, iPhone kontrolü ve sahip kabulü bekliyor.

## Ne değişti

- Backend: `POST /nutrition/maintenance-estimate` (korumalı, durumsuz, hiçbir şey yazmaz, hedef gerektirmez). Mevcut Mifflin–St Jeor (`_bmr`, goal hesabıyla ortak) × mevcut 5 aktivite çarpanı. Yetişkin (18–100), kadınlarda hamilelik/emzirme "evet" → sayı yok; eksik girdi `needs_input` + `missing` listesi (tahmin edilmez). Kayıtlı profil/hedefler okunmaz, yazılmaz.
- Aktivite önerisi = ürün sezgisi (fizyoloji değil), `suggest_activity_level`: gündelik hareket (oturarak 0 … fiziksel yorucu 3) + antrenman adımı (haftalık dk: <60→0, 60–239→1, 240–419→2, ≥420→3), toplam en fazla `very_active`. Her olgu bir kez sayılır. Kullanıcı düzeltebilir (`activity_level` istekte önceliklidir).
- Mobil: `maintenance-body` → `maintenance-activity` → `maintenance-result`. Her adımda "Şimdilik geç" ve geri. Gerçek yeni hesap (e-posta/Google/Apple) girişi doğrudan adım 1'e (`origin=setup`) gider; ana ekran/welcome menüsü önce gösterilmez (welcome ekranı kaldırıldı). Mevcut oturum, bağlama ve geri yükleme aynı eski yollarda. Diet > Hedefler'deki "Koruma kalorisini tahmin et" açar. Vücut yağı (isteğe bağlı, "Bilmiyorum") ve kaldırma deneyimi hesaba girmez; deneyim program bulucuda ön seçili gelir (günler bağımsız, hep sorulur).
- Yazma yalnız açık dokunuşla: "Bilgileri profilime kaydet" (yalnız farklı alanlar; aynı kilo/aynı gün için ikinci ölçüm yok, aynı gün yağ/not korunur) → mevcut `PATCH /users/me` + ölçüm; veya hedef seçip onay (kayıtlı hedefler değişir uyarısı) → TEK sunucu çağrısı `POST /nutrition/goals/apply-estimate` (düzeltme: eskiden istemci PATCH + generate'i sırayla çağırıyordu, generate düşerse hedef metadatası değişmiş kalıyordu). Sunucu önce uygunluk + girdi doğrulaması + hesabı yapar, sonra profil alanları, aktivite, hedef, kalori/makrolar ve kilo ölçümünü tek transaction'da yazar; hata/rollback'te önceki her şey korunur. İstemci tarafı telafi yok. Eski `generate`/`PATCH goals` uçları aynen duruyor.
- Test: sunucuda mevcut hedef/profil fixture'ı ile başarı (tam set) ve doğrulama/commit/yazma hatasında hepsinin korunması; mobilde gerçek ekran harness'i ile onaydan önce sıfır, onayda tek mutasyon, hatada yan etki yok; adım 2 davranış testleri (hareket/seans/dakika override'ı sıfırlar, deneyim korur, 0 seans süreyi gizler, Atla/Devam origin'i korur).
- Taslak yalnız bellekte, hesaba bağlı; sign-out/hesap değişiminde silinir. Ham aktivite/uygunluk cevapları saklanmaz, log/Sentry'ye gitmez.

- İlk giriş bitişi (düzeltme): sonuç ekranında "Kaydet ve uygulamayı aç" ("Şimdilik geç"ten ayrı) aynı atomik `apply-estimate` çağrısını hedefsiz yapar (`nutrition_goal` isteğe bağlı): doğum tarihi, cinsiyet, boy, kilo (+ varsa bilinen yağ) ve onaylı aktivite kategorisi yazılır; hedef ve makrolar olduğu gibi kalır. Hedef seçilirse aynı tek işlemde yazılır. Kayıt hatasında kurulumda kalınır; kayıt başarılıysa profil yenileme hatası ana ekranı engellemez. Uygunluk cevapları saklanmaz.

## Kapsam dışı

Apple Health (Görev 011), otomatik kilo-trend ayarı, yemek kaydı, şema/migrasyon, native paket, yayın.

## Sınırlar

- Doğum yaşı yalnız doğum tarihiyle girilir (API `age_years` de kabul eder, arayüzde yok).
- Sahibin "referans seviyeleri" repoda bulunamadı; mevcut Başlangıç/Orta/İleri kullanıldı.
- Expo v57 belgesinde (router `dismissTo`) yalnız kullanılan kalıp doğrulandı; yeni native/route kalıbı eklenmedi.
- Her sayfada tek soru, ilerleme çubuğu ve geri düğmesi var. Boy ve tarih kaydırılarak, kilo cetvelle veya yazarak seçilir. Yağ oranı kartları isteğe bağlı kısayollardır.
- iPhone'da denenmedi.

## iPhone kontrol listesi (bekliyor)

1. Yeni hesap (e-posta/Google/Apple) → doğrudan tek soruluk ekranlar + sonuç, sonra "Kaydet ve uygulamayı aç" → ana ekran; mevcut hesapla giriş ve uygulamayı yeniden açma bunu göstermez; her adımda geri ve "Şimdilik geç".
2. Diet > Hedefler > "Koruma kalorisini tahmin et"; atla → Hedefler'e döner.
3. Kadın + hamile/emziriyor "Evet" → sayı yok, elle yol. 17 yaş → yetişkin mesajı.
4. Sonuç kcal/gün + "başlangıç tahmini"; hiçbir şey kaydedilmemiş. Aktivite düzelt. Hedefler üzerinden açıldığında güncel kiloyla yeniden hesapla.
5. Hedef seç → onay → Hedefler ekranı yeni sayıları gösterir; lb hesabında kilo doğru. Uçak modunda onay → hata mesajı, hiçbir değer değişmemiş.
6. Deneyim seç → Program bul'da ön seçili.
7. E-posta ve sosyal kayıtta, profil düzenlerken Türkçe kullanıcı adını dene. Örnek olarak Çağrı_İzmir kullanılabilir.
