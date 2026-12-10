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
