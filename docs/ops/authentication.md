# Kimlik doğrulama: hız sınırları, oturum, parola kurtarma, Google/Apple

> Bu kılavuz 2026-12-20'de kök `README.md`'den taşındı; ayrıntı düzeyi ve tarihli ifadeler aynen korundu, yalnız çapraz bağlantılar
> yeni dosya adlarına çevrildi. Kodun kendisi bu belgeden önceliklidir: `backend/app/domains/auth/`,
> `backend/app/core/` ve `mobile/src/auth/`. Güncel durum ve kabul bilgisi: [`docs/ai/STATUS.md`](../ai/STATUS.md).
> Yerel geliştirme kurulumu: [local-development.md](local-development.md). Barındırılan ortam: [staging-deployment.md](staging-deployment.md).

## Hız sınırları (giriş, kayıt, yenileme, davet kodu)

Sayaçlar **Redis'te** tutulur; bu yüzden tüm backend süreçleri arasında ortaktır ve backend
yeniden başlayınca sıfırlanmaz (`backend/app/core/ratelimit.py`). Her sınır "pencere başına
N izinli istek"tir: pencere ilk izinli istekle açılır, süre dolunca Redis anahtarı siler
(sabit pencere; pencere sınırında iki hak art arda harcanabilir, bu ölçekte kabul edildi).
Karar tek bir Lua betiğidir: okuma, karşılaştırma ve artırma bölünemez, paralel bir yığın
limiti aşamaz. Bir istek birden çok kovaya sayılıyorsa ya hepsinden geçer ya hiçbirinden;
reddedilen istek hiçbir sayacı artırmaz. Anahtarlara e-posta, adres ya da kullanıcı kimliği
açık yazılmaz: konu, sunucu gizlisinden türetilmiş anahtarlı bir özetle (HMAC-SHA256)
anahtara dönüşür; her anahtarın ömrü penceresiyle sınırlıdır. (JWT anahtarı değişirse özet
anahtarı da değişir ve sayaçlar bir kez sıfırlanır.) Aşılınca `429` döner:
`{"detail": "... Try again in 12 minutes."}` ve saniye cinsinden `Retry-After` başlığı.

| İşlem | Kova (kimin sayacı) | Varsayılan | Ne sayılır |
|---|---|---|---|
| Giriş | istemci adresi | 40 / 10 dk | her deneme, bcrypt'ten önce |
| Giriş | hesap + adres | 5 / 15 dk | yalnız **başarısız** denemeler |
| Giriş | hesap (her yerden) | 50 / 1 saat | yalnız başarısız denemeler |
| Kayıt | istemci adresi | 20 / 1 saat | her deneme (409 "zaten kayıtlı" da) |
| Yenileme | istemci adresi | 60 / 10 dk | her deneme |
| Yenileme | hesap | 30 / 10 dk | yalnız **imzası doğrulanmış** refresh token'dan |
| Davet kodu (önizleme+kabul) | giriş yapmış hesap | 10 / 10 dk | yalnız hiçbir koda uymayan denemeler |
| Davet kodu | istemci adresi | 30 / 10 dk | yalnız hiçbir koda uymayan denemeler |
| Parola kurtarma: kod isteği | istemci adresi | 15 / 1 saat | her istek |
| Parola kurtarma: kod isteği | yazılan e-posta | 5 / 1 saat + 60 sn bekleme | her istek (hesap var mı bakılmaz) |
| Parola kurtarma: kod girişi | istemci adresi | 30 / 15 dk | her deneme |
| Parola kurtarma: kod girişi | yazılan e-posta | 10 / 15 dk | her deneme; başarılı sıfırlamada iade |

Gerekçeler:
- **Yalnız adrese güvenilmez:** ortak NAT/CGNAT arkasındaki herkes tek adrestir, saldırgan
  adres değiştirir. Bu yüzden tahmin sınırı hesap bazlıdır; adres sınırı kaba bir ön
  barajdır (bcrypt CPU'sunu ve bir adresin kaç hesap deneyebileceğini kısıtlar).
- **Başkasını dışarıda bırakmak kolay değil:** 5'lik sınır "hesap + adres" çiftine aittir;
  bir yabancı kurbanın e-postasını bin kez yanlış girse yalnız kendi adresinin kovasını
  doldurur, kurban başka adresten girebilir. Adresler arası dağıtık tahmini durduran tavan
  (50/saat) ise ancak birkaç farklı adresten süren bir çabayla dolar ve **bir pencere**
  sürer, kalıcı kilit olmaz. Bilinen takas: böyle bir saldırgan o saat kurbanın girişini
  engelleyebilir; MFA/CAPTCHA bu kilometre taşında yok.
- **Var olan/olmayan hesap aynı:** hesap kovası, yazılan e-postadan (küçük harfe çevrilmiş)
  türetilir, hesabın var olup olmadığından değil; ikisi de aynı sayılır ve aynı yanıtı alır.
- **Sayaç şifre denenmeden önce artırılır**, doğru şifrede geri verilir; paralel istekler
  limiti aşamaz. Reddedilen giriş şifreyi doğrulamaz (doğru şifre bile `429` alır).
- **Yenileme:** hesap kovası yalnız `decode_token` imza/süre/tür doğrulamasından sonra, token
  içindeki `sub` ile sayılır. Sahte, süresi dolmuş ya da access türündeki token hesabın
  hakkını harcamaz. `429`, token satırına dokunmadan döner: token iptal/rotasyon edilmez ve
  yeniden kullanım (çalıntı) olarak yorumlanmaz.
- Kapsam dışı (bilerek): `/auth/logout` (sahip olunan token'ı siler), davet **oluşturma**,
  `/health` ve diğer tüm rotalar sınırlanmaz.

Ayarlar `backend/.env.example` içinde (yorum satırı olarak) `RATE_LIMIT_*` adlarıyla durur;
`backend/.env`'e eklenmedikçe varsayılan geçerlidir.

**İstemci adresi kim belirler?** Bu depoda önde bir proxy yoktur: uvicorn doğrudan dinler ve
adres, TCP bağlantısının karşı ucudur (`request.client`). `X-Forwarded-For`, `X-Real-IP`,
`Forwarded` gibi başlıkları uygulama **hiç okumaz**; uvicorn da bunları yalnız
`FORWARDED_ALLOW_IPS`'te (varsayılan `127.0.0.1`) listelenen eşten gelirse uygular.
Compose'ta eş, Docker köprüsünün geçididir (canlıda `172.20.0.1` görüldü); bu yüzden başlık
sahteciliği kova değiştirmez (canlı denendi) ve **bu makineden gelen tüm istekler tek adres
sayılır** (Docker Desktop NAT'ı): yerel geliştirmede adres kovası (örn. 40 giriş/10 dk) tek
paylaşılan kovadır. Bir ters proxy arkasına geçilirse: proxy backend'e ulaşan tek yol olmalı,
gelen `X-Forwarded-For`'u ezmeli ve `FORWARDED_ALLOW_IPS` yalnız proxy'nin adresi olmalıdır;
aksi halde ya tüm kullanıcılar proxy'nin adresinde birleşir ya da başlık sahte olabilir.
IPv6 istemciler /64 bloğuna göre gruplanır. Bu bölüm bir proxy kurmaz, ağ açılımını
değiştirmez. Render arkasında ne olduğu, `FORWARDED_ALLOW_IPS`'in neden `*` olamayacağı ve uvicorn'un
başlığı nasıl okuduğu [Staging'e dağıtım](staging-deployment.md) kılavuzunda ("Ağ, istemci adresi ve sağlık").

**Redis çalışmazsa:** karar verilemediğinde istek **geçirilmez** ve işlem-başına sayaç gibi
bir yedeğe de düşülmez: `503` + `Retry-After: 10` döner ("The service is temporarily
unavailable..."). Bağlantı ve okuma zaman aşımı 0,5 sn'dir (`RATE_LIMIT_REDIS_TIMEOUT_SECONDS`),
yeniden deneme yoktur; bir hatadan sonra süreç 2 sn boyunca Redis'e hiç sormadan anında `503`
verir (hata başına bir zaman aşımı, istek başına değil) ve sonra tekrar dener. Günlüğe yalnız
hata sınıfı yazılır. Etkilenen yalnız kayıt, giriş, yenileme ve davet kodu rotalarıdır;
`/health`, mevcut access token'la yapılan istekler ve çıkış çalışmaya devam eder. Mobil
uygulama `429`/`503`'ü oturum geçersizliği saymaz: yalnız `401` oturumu bitirir.

Operasyonel notlar: sayaçlar Redis belleğindedir; Redis konteyneri yeniden *oluşturulursa*
sayaçlar kaybolur (durdur/başlat'ta Redis'in kendi RDB'si yüzünden kalabildiği gözlendi, buna
güvenme). Anahtar sayısı, penceresi içinde saldırganın üretebildiği kadardır (giriş için
adres başına ≤ 40 deneme/10 dk); üretimde Redis'e `maxmemory` ve `volatile-ttl` tanımla.
Yerel sayaçlara bakmak için `docker compose exec redis redis-cli --scan --pattern 'bt:rl:*'`;
tek bir anahtarı `DEL` ile silebilirsin, `FLUSHALL`/`FLUSHDB` kullanma (testler `bt:rl:test:…`
önekini ve Redis veritabanı 15'i kullanır; E2E yığınının kendi Redis'i var).

## Oturum yaşam döngüsü: çıkış, yenileme, hesap değiştirme

Bir **oturum**, bir girişin ürettiği refresh token zinciridir: her `refresh` token'ı iptal eder
(`revoked_at`) ve bir halef üretir; halef aynı `refresh_tokens.family_id`'yi taşır.

- **`POST /auth/logout`** sunulan token'ın **ailesinin** hâlâ geçerli tüm token'larını ve sunulan
  token'ın kendisini **siler**; hesabın diğer cihazlarının oturumları (başka aileler) etkilenmez.
  Daha önce rotasyonla iptal edilmiş eski token kayıtları **kalır** (yeniden kullanım tespiti
  onlara dayanır); silinen token'ın geç gelen yenilemesi düz `401`'dir ve çalıntı sinyali sayılmaz.
  Her zaman `204`, token'ın gerçek olup olmadığını söylemez.
- **Yarış:** logout ile aynı anda sürmekte olan bir yenileme, logout'un göremediği (henüz
  commit edilmemiş) bir halef token ekleyebilirdi; önceden de yenileme logout'tan önce commit
  olduysa halef geçerli kalıyordu (Adım 63'te kanıtlandı). Yenileme ve logout artık aynı oturumun
  `pg_advisory_xact_lock`'unu sırayla alır (aile kilidi; başka oturumu bloklamaz), böylece hangisi
  ikinci gelirse ilkinin commit ettiği her şeyi görür.
- **Access token'lar** durumsuzdur: çıkıştan sonra **süresi dolana kadar** (`ACCESS_TOKEN_EXPIRE_MINUTES`,
  30 dk) geçerli kalır; anında sunucu tarafı access iptali **yoktur**. Çıkış yenileme yeteneğini bitirir.
- **Mobil:** her kimlik doğrulamalı istek ve yenileme, başladığı oturumun "dönemine" (`authEpoch`)
  bağlıdır. Çıkış, oturum süresinin dolması ve yeni bir giriş denemesi dönemi ilerletir; önceki
  dönemden havada kalan istek token yazamaz/silemez, oturum sonu bildiremez ve cevabını çağırana
  vermez (`SessionChangedError`). Token yazma/silme işlemleri tek sırada (kuyrukta) çalışır;
  çıkışta yerel durum ve özel store'lar **hemen** sıfırlanır, sunucuya çıkış isteği yalnız bir kez
  ve beklenmeden gönderilir. Yerel temizlik (`localClear`) ile sunucu iptalinin onayı (`revocation`:
  `confirmed`/`unconfirmed`/`none`) ayrı şeylerdir: istek başarısız olursa token cihazdan silinmiş
  olur ama sunucuda süresi dolana kadar (14 gün) geçerli kalır; arka planda yeniden deneme yoktur.

## Parola kurtarma

Giriş ekranındaki **Forgot password?** → e-posta adresi → genel bir "istek alındı" yanıtı →
e-postayla gelen tek kullanımlık kod → yeni parola + tekrarı → "Password updated" → normal
giriş. Sıfırlama **otomatik giriş yapmaz**. Kod yalnız bu işe yarar: hiçbir API ucuna erişim
yetkisi vermez. Kod: `app/domains/auth/recovery.py`, e-posta: `app/core/mailer.py`.

**Uç noktalar** (kimlik doğrulaması yok, `extra="forbid"`):
- `POST /auth/password-recovery/request` `{email}` → **her zaman aynı `202` gövdesi** (hesap
  var, yok, silinmiş, geçersiz biçimde bile). E-posta, yanıt döndükten **sonra** arka planda
  gönderilir; bu yüzden ne durum kodu ne süre hesabın varlığını ele verir (olmayan adres de
  eşdeğer HMAC işini yapar).
- `POST /auth/password-recovery/confirm` `{email, code, new_password}` → `204`. Yanlış, süresi
  dolmuş, kullanılmış, yenisiyle değiştirilmiş, bilinmeyen adres, bozuk biçim: hepsi **aynı
  sabit `400`** gövdesi ("That code is not valid, or it has expired or was already used..."). Parola kuralları
  kayıttakiyle aynıdır (72 bayt bcrypt sınırı dahil, sessizce kesilmez, `422`); `422` yanıtlarında
  girdi geri yansıtılmaz.

**Kod:** 8 rakam, `secrets` ile üretilir (≈ 26,6 bit); ömrü **15 dk** (`PASSWORD_RESET_CODE_TTL_SECONDS`);
bir koda en fazla **5 yanlış deneme** (`PASSWORD_RESET_MAX_ATTEMPTS`) — deneme hakkı karşılaştırmadan
**önce, veritabanında atomik** harcanır, yani paralel işçiler de limiti aşamaz. Hesap başına **tek bekleyen
kod** vardır: yeni istek eskisini geçersiz kılar (yeniden gönderim = yeni kod isteği; her zaman
"son gelen kod geçerli"); başarılı sıfırlama kodu siler (tek kullanım). Veritabanında kodun
kendisi tutulmaz: `HMAC-SHA256(JWT_SECRET_KEY'den türetilmiş alt anahtar, amaç ‖ challenge_id ‖
user_id ‖ kod)` saklanır. 8 hanelik kod için salt'sız hızlı özet çevrimdışı saniyeler içinde
kırılırdı; anahtar sunucuda olduğundan veritabanı sızıntısı tek başına kodu vermez. **Bilinen
sonuç:** JWT anahtarı döndürülürse bekleyen kodlar da geçersizleşir (kullanıcı yeni kod ister).
Kod; yanıtlarda, URL'de, doğrulama hatalarında, günlükte, ya da depoda **yer almaz**.

**Sınırlar** (paylaşılan Redis; tablo yukarıda): kova anahtarı **yazılan e-postadır** (küçük
harf), hesabın varlığı değil; bu yüzden olmayan adres de aynı `429`'u alır. Giriş kovalarından
ayrıdır: kurtarma istekleri **normal girişi kilitlemez**. Redis çalışmazsa `503` (kod
üretilmez/denenmez). Bilinen takas: biri bir adres için saatte 5 istek harcayıp o adrese kod
isteyen asıl sahibi bir süre bekletebilir (kod gelmiş olsa da kullanılabilir); IP başına
15/saat bunu sınırlar.

**Oturumlar ve token'lar:** `users.credential_version` (varsayılan 0). Access ve refresh token'lar
`cv` claim'ini taşır (yoksa 0 sayılır → mevcut hesaplar ve token'lar **ilk sıfırlamaya kadar**
çalışır). Sıfırlama tek işlemde: parolayı değiştirir, `credential_version`'ı artırır, hesabın
**tüm** refresh token'larını ve bekleyen kodu siler. Eski access token'lar, süreleri dolmadan,
bir sonraki istekte `401` alır (zaman damgası değil sürüm karşılaştırılır, aynı saniye sınır
hatası olmaz). Giriş ve yenileme kullanıcı satırını `FOR SHARE` kilitler; sıfırlama oturum
ailelerini (sıralı) → kullanıcı satırını → kod satırını kilitler (hesap silmeyle aynı sıra);
çakışmalarda en fazla 3 yeniden deneme, olmazsa `503` "Nothing was changed". Hesap silme
kilit altında `credential_version`'ı yeniden doğrular. Silinmiş hesap için istek/onay
hesabı **yeniden oluşturmaz**; başka hesaplar etkilenmez. Parola değişti bildirimi e-postası
parolayı içermez; gönderilemese de tamamlanmış sıfırlama geri alınmaz.

**E-posta teslimatı (yapılandırma):** iki küçük taşıyıcı, `MAIL_TRANSPORT` ile **açıkça** seçilir (`smtp`
varsayılan | `resend`); biri diğerine otomatik geçmez. Resend (HTTPS) için bkz. [Staging'e dağıtım](staging-deployment.md). Aşağıdaki SMTP ayrıntıları `smtp` içindir: standart
kütüphane `smtplib` (yeni bağımlılık yok). Sağlayıcı **seçilmedi**; `backend/.env.example` yalnızca yer tutucu içerir.
`SMTP_SECURITY=starttls` (varsayılan; TLS **sunulmalı ve sertifika doğrulanmalı**, yoksa
gönderilmez) | `implicit` | `none` (yalnız development, yerel test kutusu). `staging`/`production`
`SMTP_HOST` olmadan ya da `none` ile **açılmaz**. Gerçek değerler yalnızca kendi
`backend/.env`'ine girer. Zaman aşımı soket işlemi başınadır (en kötü durum ≈ 5 × `SMTP_TIMEOUT_SECONDS`);
eşzamanlı gönderim (`SMTP_MAX_CONCURRENT`) ve bekleyen iş (`SMTP_MAX_PENDING`) sınırlıdır. `SMTP_HOST`
boşsa kod üretilmez ve **hiçbir yerde** (yanıt, günlük) gösterilmez: üretim için geri düşüş yoktur.
Günlüğe yalnız hata sınıfı yazılır. **Dayanıklılık yok:** gönderim süreç içi arka plan işidir;
süreç yanıttan hemen sonra ölürse e-posta gitmez, yeniden deneme/outbox yoktur. Güvenli yol:
kullanıcı "Send a new code" ile yeni kod ister (eskisini geçersiz kılar). E-postalar yalnız
İngilizcedir. **Yayın öncesi yapılması gerekenler (yapılmadı):** bir SMTP sağlayıcısı ve gönderen
alan adı seçmek, SPF/DKIM/DMARC kurmak, gerçek bir alıcıyla teslimatı doğrulamak.

**Mobil:** `app/(auth)/forgot-password.tsx` (+ `src/auth/recovery*.ts`). Kod için yapıştırma/
otomatik doldurma (`one-time-code`), parola göster/gizle, tekrar eşleşmesi, klavyeye duyarlı
yerleşim, 60 sn yeniden gönderim sayacı, süresi dolmuş/geçersiz kod, deneme hakkı bitti, limit
ve geçici hata durumları. Kod ve parolalar **yalnızca bileşen durumundadır** (depoda, SecureStore'da,
günlükte yok; adım ekrandan gidince silinir); e-posta adresi tek paylaşılan değerdir. "Parola
değişti" yalnızca `204` sonrası söylenir; ağ/5xx'te dürüstçe "onaylanamadı" denir. Hesap
değişirse (oturum dönemi) gecikmiş yanıt atılır; kurtarma hiçbir oturum açmaz/kapatmaz.

**Test:** gerçek PostgreSQL + Redis ve ayrı bir test SMTP kutusu (`backend/tests/support/smtp_sink.py`).
Native doğrulama ve e2e kutusu: [`mobile/README.md`](../../mobile/README.md).

## Google ve Apple ile giriş (yalnız iOS; 8 Kasım 2026)

> **Durum:** kod ve yerel testler hazır; **gerçek Google/Apple hesabıyla, gerçek cihazda hiç denenmedi**
> ve sağlayıcı konsolları kurulmadı. İki bayrak da kapalı gelir (`SOCIAL_GOOGLE_ENABLED`,
> `SOCIAL_APPLE_ENABLED`); kapalıyken uygulama düğmeleri göstermez, e-posta/parola her
> platformda aynen çalışır. Kod: `app/domains/auth/social*.py`, modeller `app/models/identity.py`.

**Kimlik modeli.** Bir kimlik `(sağlayıcı, subject)` çiftidir; e-posta yalnızca **iletişim bilgisidir,
anahtar değil**. E-posta eşleşmesi hiçbir zaman bir kimliği hesaba bağlamaz ve oturum vermez. Tablo
`user_identities`: `UNIQUE(provider, subject)` (bir sağlayıcı hesabı en fazla bir Aures hesabına ait),
`UNIQUE(user_id, provider)` (bir hesapta sağlayıcı başına bir kimlik), `ON DELETE CASCADE`.
Parolasız hesap için sahte parola **yoktur**: `users.password_hash` artık `NULL` olabilir
(`User.has_password`). Giriş, kurtarma ve silme `NULL`'u "parolası yok" sayar; kurtarma bilinmeyen
adresle aynı yanıtı verir (hesabın parolasız olduğu sızmaz).

**Akış.**
1. `GET /auth/social/providers` hangi sağlayıcının **gerçekten çalıştığını** söyler (uygulama düğmeyi
   buna göre gösterir; genel istemci kimlikleri dışında sır dönmez).
2. `POST /auth/social/login` `{provider, …kimlik bilgisi}`. Kimlik tanınıyorsa `status: signed_in` + token'lar.
   Tanınmıyorsa **hesap açılmaz**: `status: onboarding` ve 15 dk süreli, tek kullanımlık bir jeton
   (veritabanında yalnızca SHA-256 özeti) döner.
3. `POST /auth/social/complete` kullanıcı adı (kayıttaki kurallar), cihaz saat dilimi, gerekirse e-posta ile
   hesabı **tek işlemde** kimlikle birlikte açar ve jetonu harcar. Eşzamanlı iki tamamlama: biri kazanır,
   diğeri `400/409` alır, **yetim kullanıcı kalmaz** (`UNIQUE` kısıtı hakemdir).
4. `POST /auth/social/link-existing` zaten Aures hesabı olan kişi için: **o hesabın e-postası ve
   parolası** + taze sağlayıcı kimlik bilgisi. Parola kanıtı giriş kovasını paylaşır (aynı 5 deneme limiti).
   Hesap, sağlayıcının bildirdiği e-posta ile değil **yazılan** e-posta ile bulunur. Apple relay adresi
   (`@privaterelay.appleid.com`) da bu yoldan mevcut hesaba bağlanabilir.
5. `POST /auth/social/link` (oturum açık) sağlayıcı eklemek için: taze kimlik bilgisi + **kanıt** (parola, ya da
   parolasız hesapta hesabın zaten sahip olduğu sağlayıcıyla yeniden giriş). Başka hesapta bağlı bir kimlik
   `409` alır; hiçbir şey taşınmaz/birleşmez. Oturum açıkken başarısızlıklar **403**'tür (istemci 401'i
   "oturum öldü" sayıp çıkış yapar).
6. `GET /users/me/sign-in-methods` hesabın parola/sağlayıcı durumu.

**Doğrulama (sunucuda, HTTPS, kimlik bilgisi istemciden doğrudan kabul edilmez).**
- *Google:* uygulama tek kullanımlık **server auth code** yollar; sunucu bunu Google'ın token ucunda web
  istemci sırrıyla bozdurur, gelen ID token'ın imza (yalnız RS256), `iss`, `aud` (= web istemci kimliği),
  `exp`/`iat`, `sub` kontrolünü yapar. Yeniden oynatma koruması **kodun tek kullanımlık olmasıdır**
  (ücretsiz `@react-native-google-signin` kütüphanesi nonce taşıyamaz).
- *Apple:* uygulama `POST /auth/social/nonce` ile sunucudan **tek kullanımlık nonce** (5 dk, veritabanında
  yalnız özet, `DELETE … RETURNING` ile atomik harcanır) alır, Apple'a verir, dönen identity token'ı
  nonce'uyla yollar. İmza/`iss`/`aud`/`exp`/`sub` ve `nonce` claim'i (ham ya da SHA-256 hex) kontrol edilir.
  Nonce, token doğrulandıktan **sonra** harcanır (böylece yabancı biri başkasının nonce'unu yakamaz); harcandıktan
  sonra sonraki adım başarısız olsa bile aynı kimlik bilgisi bir daha geçmez.
- JWKS anahtarları önbelleklenir; bilinmeyen `kid` en fazla 30 sn'de bir yeniden çekilir; sağlayıcı
  çökerse eldeki anahtarlar çalışmaya devam eder. Sağlayıcı kesintisi `503` + `Retry-After` +
  `social_provider_unavailable` (e-posta ile girişin hâlâ çalıştığını söyler); geçersiz bilgi `401`.
- **Hangi e-posta kabul edilir:** Google'da yalnız `email_verified: true` adres yeni hesabın e-postası olur
  (`hd` aranmaz; adres sadece iletişim bilgisidir). Doğrulanmamış/eksik adres için kullanıcıdan e-posta
  istenir ve bu adres mevcut bir hesaba aitse `409`. Apple adresi yalnız kişi paylaştıysa gelir.
- Günlüğe kod/jeton/claim **yazılmaz**; `422` doğrulama hataları gönderilen değeri geri yansıtmaz.
- Sınırlar (IP başına, `RATE_LIMIT_SOCIAL_*`): nonce, login, complete, Apple bildirimi.

**Apple özelliği: yetki geri alma.** Giriş sırasında `authorization_code` varsa sunucu bunu Apple'a bozdurup
**yenileme jetonunu Fernet ile şifreli** saklar (`SOCIAL_TOKEN_ENCRYPTION_KEY`). Hesap silinirken, silme
**yanıtından sonra** arka planda `revoke` çağrılır; Apple çökükse silme **engellenmez ve geri alınmaz**
(yalnız yetki iptali kaçar; kullanıcı Ayarlar → Apple Kimliği'nden elle kaldırabilir). Apple'ın sunucu
bildirimleri (`consent-revoked`, `account-delete`) `POST /auth/social/apple/notifications` ucuna gelir:
kimlik işaretlenir, saklı jeton silinir; **hesabın başka giriş yolu (parola) yoksa** oturumlar da kapatılır
(`credential_version` artar, refresh token'lar silinir), varsa oturumlar korunur.

**Hesap silme.** `POST /users/me/delete-account` gövdesi **tam olarak birini** ister:
`password` ya da `provider_credential` (parolasız hesap için aynı sağlayıcıyla taze giriş; başka kişinin
sağlayıcı hesabı `403 reauth_failed`). Sağlayıcı çökerse `503` ve deneme hakkı **harcanmaz**.

**Dağıtım / geri alma kısıtları.**
- Migration `c7d9f3a2b6e1`: `users.password_hash`'i `NULL`'a açar + 3 tablo ekler (`user_identities`,
  `social_signup_challenges`, `social_nonces`). Mevcut satırlar değişmez; **eklemeli** bir göçtür, eski kod
  yeni şemada çalışmaya devam eder **parolasız hesap yokken**.
- **Geri alma (downgrade) parolasız hesap varsa BİLEREK reddedilir** (`RuntimeError`): `NOT NULL`'a dönmek
  için sahte parola uydurmak yerine önce o hesaplar silinmeli/parola almalıdır. Bu yüzden sıra: (1) bayrakları
  kapat, (2) uygulama sürümünü geri al, (3) gerekirse parolasız hesapları ele al, (4) en son `alembic downgrade`.
- Bayrakları kapatmak yeni girişleri durdurur; var olan sağlayıcı hesapları parola belirleme akışı olmadan
  giriş yapamaz (kurtarma parolasız hesapta bilerek çalışmaz). **Çalışan mobil sürümde bir hesap sağlayıcı
  bayrağı kapatılınca kilitli kalır**; bayrağı kapatmadan önce bunu hesaba katın.
- Paylaşılan (staging) veritabanına migration sahibin kararıdır; bu dalda uygulanmadı.

**Sahip adımları** (sağlayıcı konsolu/imzalama bu depoda yapılmaz):
1. *Google Cloud:* bir OAuth izin ekranı (yalnız `openid email profile`), **iki** OAuth istemcisi: **Web
   application** (kimlik + sır → `GOOGLE_WEB_CLIENT_ID/SECRET`) ve **iOS** (bundle id `com.efenayin.aures` →
   `GOOGLE_IOS_CLIENT_ID`). iOS istemcisinin **ters istemci kimliği** (`com.googleusercontent.apps.…`)
   uygulamanın URL şemasıdır: derleme ortamına `AURES_GOOGLE_IOS_URL_SCHEME` olarak verilir (`mobile/app.config.js`).
2. *Apple Developer:* App ID'de **Sign in with Apple** yeteneği; **Keys** altında Sign in with Apple anahtarı
   (`.p8` bir kez indirilir → `APPLE_PRIVATE_KEY`, `APPLE_KEY_ID`, `APPLE_TEAM_ID`, `APPLE_CLIENT_ID` = bundle id).
   Sunucu bildirimi adresi olarak `https://<backend>/auth/social/apple/notifications` kaydedilir.
3. *Backend ortamı (staging):* yukarıdaki değişkenler + `SOCIAL_TOKEN_ENCRYPTION_KEY`, ardından bayrak(lar).
4. *Mobil:* imzalı geliştirme/TestFlight yapısı (Expo Go **olmaz**, Google kütüphanesi native modül ister). EAS derleme profilinin
   `env`'ine (ya da EAS ortam değişkenlerine) `AURES_APPLE_SIGN_IN=1` ve `AURES_GOOGLE_IOS_URL_SCHEME=com.googleusercontent.apps.…`
   eklenir; ikisi yoksa uygulama bu özellikler olmadan, yalnız e-postayla derlenir. `mobile/eas.json` bilerek değiştirilmedi.

**Doğrulanmadı / kaynağı hafıza:** Apple'ın `auth/token`, `auth/revoke` ve bildirim yük biçimleri ile Google'ın
`serverAuthCode` bozdurma ayrıntıları (`redirect_uri` gerektirmemesi) resmî dokümandan **bu oturumda
okunamadı**; kod bu biçimlere göre yazıldı ve yalnız taklit sunucuya karşı test edildi. Apple nonce
claim'inin ham mı özet mi geldiği gerçek cihazda bakılmalı (ikisi de kabul edilir). Gerçek sağlayıcı sonucu
için `docs/archive/PROJE_1_CODEX_INCELEME.md` Adım 82.
