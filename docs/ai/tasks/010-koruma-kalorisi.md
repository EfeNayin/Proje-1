# Görev 010 — İlk girişte tahmini koruma kalorisi

Bakılan: main@483b36c (PR #13 sonrası). Dal: `automation/010-koruma-kalorisi`. Yazan: Aures uygulama işçisi (Claude). Bağımsız inceleme, iPhone kontrolü ve sahip kabulü bekliyor.

## Ne değişti

- Backend: `POST /nutrition/maintenance-estimate` (korumalı, durumsuz, hiçbir şey yazmaz, hedef gerektirmez). Mevcut Mifflin–St Jeor (`_bmr`, goal hesabıyla ortak) × mevcut 5 aktivite çarpanı. Yetişkin (18–100), kadınlarda hamilelik/emzirme "evet" → sayı yok; eksik girdi `needs_input` + `missing` listesi (tahmin edilmez). Kayıtlı profil/hedefler okunmaz, yazılmaz.
- Aktivite önerisi = ürün sezgisi (fizyoloji değil), `suggest_activity_level`: gündelik hareket (oturarak 0 … fiziksel yorucu 3) + antrenman adımı (haftalık dk: <60→0, 60–239→1, 240–419→2, ≥420→3), toplam en fazla `very_active`. Her olgu bir kez sayılır. Kullanıcı düzeltebilir (`activity_level` istekte önceliklidir).
- Mobil: `maintenance-body` → `maintenance-activity` → `maintenance-result`. Her adımda "Şimdilik geç" ve geri. Welcome'daki beslenme seçimi ve Nutrition Goals başındaki "Koruma kalorisini tahmin et" açar. Vücut yağı (isteğe bağlı, "Bilmiyorum") ve kaldırma deneyimi hesaba girmez; deneyim program bulucuda ön seçili gelir (günler bağımsız, hep sorulur).
- Yazma yalnız açık dokunuşla: "Bilgileri profilime kaydet" (yalnız farklı alanlar; aynı kilo/aynı gün için ikinci ölçüm yok, aynı gün yağ/not korunur) veya hedef seçip onay (hafta içi kayıtlı hedefler değişir uyarısı) → mevcut `PATCH /users/me` + `generate`.
- Taslak yalnız bellekte, hesaba bağlı; sign-out/hesap değişiminde silinir. Ham aktivite/uygunluk cevapları saklanmaz, log/Sentry'ye gitmez.

## Kapsam dışı

Apple Health (Görev 011), otomatik kilo-trend ayarı, yemek kaydı, şema/migrasyon, native paket, yayın.

## Sınırlar

- Doğum yaşı yalnız doğum tarihiyle girilir (API `age_years` de kabul eder, arayüzde yok).
- Sahibin "referans seviyeleri" repoda bulunamadı; mevcut Başlangıç/Orta/İleri kullanıldı.
- Expo v57 çevrimiçi belgeleri bu oturumda açılmadı; yalnız depoda zaten kullanılan expo-router kalıpları kullanıldı.
- iPhone'da denenmedi.

## iPhone kontrol listesi (bekliyor)

1. Yeni hesap → Welcome > "Beslenme hedefi belirle" → iki adım; her adımda geri ve "Şimdilik geç".
2. Diet > Hedefler > "Koruma kalorisini tahmin et"; atla → Hedefler'e döner.
3. Kadın + hamile/emziriyor "Evet" → sayı yok, elle yol. 17 yaş → yetişkin mesajı.
4. Sonuç kcal/gün + "başlangıç tahmini"; hiçbir şey kaydedilmemiş. Aktivite düzelt, güncel kiloyla yeniden hesapla.
5. Hedef seç → onay → Hedefler ekranı yeni sayıları gösterir; lb hesabında kilo doğru.
6. Deneyim seç → Program bul'da ön seçili.
