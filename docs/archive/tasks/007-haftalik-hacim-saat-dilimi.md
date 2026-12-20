> **Arşiv notu (2026-12-20).** Kayıt `docs/ai/tasks/` altından buraya taşındı; aşağıdaki özgün metin değiştirilmedi. Tarihli kayıtlı durum:
>
> - **Kaynak:** `automation/007-volume-week-timezone`, PR #11 HEAD `f6b283b94c3f9838a42e1d8a34a16efbec46cf05`.
> - **Birleşme:** PR #11, 2026-12-11'de birleştirildi (main'de `1c80e81`). Metindeki "dal ... bekliyor" durumu birleşme öncesidir.
> - **Otomatik doğrulama (PR #11 gövdesi):** 23 odaklı analytics testi, 1484 backend testi, ruff, mypy, kapsam ve diff kontrolleri; izole PostgreSQL 16 + Redis. Yeni regresyon testi eski kodda Istanbul oturumunda başarısız, düzeltmeyle geçer. Bu sayılar 007 kaynağına aittir, güncel sayı değildir.
> - **Bağımsız inceleme:** PR gövdesine göre "değişiklik istenmedi". GitHub'da review kaydı yok.
> - **Dağıtım:** ayrı bir dağıtım kaydı yok; düzeltme, oturum raporuna göre 2026-12-20'de Render sağlık ucunun bildirdiği `fa37d38` sürümünün atalarındadır. PR #11 gövdesi canlı Render/Neon davranışının kontrol edilmediğini söyler ve sonradan yapıldığına dair kayıt bulunamadı.
> - **Sahibin cihaz kabulü:** gerekmedi (yalnız backend); telefon kontrolü yapılmadı.
> - **Açık takip:** `backend/tests/test_weekly_volume.py` içindeki `utc_week` sorgusu `date_trunc('week', w.performed_at)` ifadesini oturum saat diliminde yorumlar; bağımsız bir incelemede Istanbul veritabanı oturumunda zaman dilimine duyarlı bir test başarısızlığı raporlandı. Düzeltme ayrı görevdir (`docs/ai/STATUS.md` "Bekleyen takipler").

# Görev 007 — Haftalık hacimde kullanıcı-yerel hafta tarihi

Taban: main@b0d5b35aa48bfdce71305de2831a14eb40a745cc (PR #10 birleşmiş). Dal: `automation/007-volume-week-timezone`. Yetki: Efe, 2026-12-10 (cihaz kabulü/merge/dağıtım değil).

## Sorun

`_week_muscle_aggregates` kullanıcının yerel Pazartesi 00:00'ını (`timestamp without time zone`) `timestamptz`'ye çeviriyordu. PostgreSQL bunu oturum saat diliminde yorumlar; oturum `Europe/Istanbul` ise asyncpg UTC Pazar 21:00 döndürür, `.date()` Pazar olur ve Pazartesi anahtarlı haftalar sayımları kaçırır. `weekly_volume` ve `diagnosis` aynı yardımcıyı kullanır.

## Yapılan

- Hafta anahtarı artık `date_trunc('week', yerel_zaman)::date` — oturum diliminden bağımsız SQL DATE; Python `date` doğrudan sözlük anahtarı. Filtreler, gruplama, sınırlar, API ve set/tonaj kuralları aynı.
- `tests/test_analytics.py`: kapalı tarihsel haftalarda (2025-03-03 / 2025-03-10) Istanbul Pazar 23:30 ve Pazartesi 01:00 seansları; UTC ve `Europe/Istanbul` oturumları `set_config(..., true)` (yalnız işlem içi) ile, aynı bağlantı (`pg_backend_pid`) ve `SHOW TimeZone` doğrulanarak. Tam anahtarlar, direct set ve tonaj sayıları beklenir.

## Kontroller ve sınırlar

- Düzeltme öncesi: yeni test Istanbul oturumunda başarısız (anahtarlar 2025-03-02/09), UTC'de geçti. Düzeltme sonrası `007-volume-qa.cjs focused` 23/23 geçti. Worker (commit öncesi ağaç): suite 1484/1484, ruff ve mypy (`app`) temiz. Controller commit'lenmiş HEAD'de yeniden çalıştırır.
- Şema/migration, veri, bağımlılık, bağlantı ayarı değişikliği yok. Telefon kontrolü YAPILMADI.
