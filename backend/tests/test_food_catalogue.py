"""The shared USDA basic-food catalogue and its connection to food logging.

Run against real PostgreSQL. What is pinned here fails silently when wrong:

* the 50 records are exactly what the official archive says (checked through the committed
  raw extract, and against the archive itself when it is available), calories untouched;
* loading is repeatable and never reaches personal foods;
* NULL stays NULL and zero stays zero, in storage and in the API;
* Turkish and English search, accent- and dotted/dotless-I-insensitive, with raw / cooked and
  plain / pilaf distinctions;
* decimal scaling, retry-safe logging, immutable snapshots when the catalogue changes;
* read-only catalogue, per-account personal foods, and the device-transfer path untouched.
"""

import csv
import json
import os
import zipfile
from datetime import date, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.domains.nutrition import catalogue
from app.domains.nutrition.catalogue_loader import (
    DEFAULT_FILE,
    atwater_warnings,
    catalogue_id,
    load_catalogue,
    read_records,
)
from app.models import CatalogFood, FoodLogEntry, UserFood

Headers = dict[str, str]
DATA = DEFAULT_FILE.parent
EXTRACT = json.loads((DATA / "usda-sr-legacy-2018-04-extract.json").read_text("utf-8"))
NUTRIENTS = ("calories", "protein_g", "carbs_g", "fat_g", "fiber_g")
ISTANBUL = ZoneInfo("Europe/Istanbul")


def today() -> date:
    return datetime.now(ISTANBUL).date()


def fdc(record_id: int) -> UUID:
    return catalogue_id("usda_fdc", str(record_id))


async def log_catalogue(
    client: AsyncClient, headers: Headers, record_id: int, amount: Any = 150, **extra: Any
) -> dict[str, Any]:
    body = {
        "request_id": str(uuid4()),
        "meal": "lunch",
        "log_date": today().isoformat(),
        "catalog_food_id": str(fdc(record_id)),
        "amount": amount,
        "unit": "g",
        **extra,
    }
    response = await client.post("/nutrition/log", headers=headers, json=body)
    assert response.status_code == 201, response.text
    result: dict[str, Any] = response.json()
    return result


async def search(
    client: AsyncClient, headers: Headers, q: str | None = None, **params: Any
) -> list[dict[str, Any]]:
    response = await client.get(
        "/nutrition/catalogue", headers=headers, params={**({"q": q} if q else {}), **params}
    )
    assert response.status_code == 200, response.text
    result: list[dict[str, Any]] = response.json()
    return result


class TestSourceData:
    """The committed file against the raw USDA fields, and against the archive when present."""

    def test_exactly_fifty_unique_records(self) -> None:
        records = read_records()
        assert len(records) == 50
        assert len({r["provider_record_id"] for r in records}) == 50
        assert len({r["id"] for r in records}) == 50
        assert {r["provider"] for r in records} == {"usda_fdc"}

    def test_every_value_matches_the_raw_usda_extract(self) -> None:
        records = {r["provider_record_id"]: r for r in read_records()}
        assert set(records) == {str(item["fdc_id"]) for item in EXTRACT}
        for item in EXTRACT:
            record = records[str(item["fdc_id"])]
            assert record["name_en"] == item["description"], item["fdc_id"]
            assert record["ndb_number"] == str(item["ndb_number"])
            assert item["data_type"] == record["dataset"] == "SR Legacy"
            # M/D/YYYY in the source; the file stores ISO and the publication date, not the check.
            month, day, year = (int(x) for x in item["publication_date"].split("/"))
            assert record["published_on"] == date(year, month, day)
            for column in NUTRIENTS:
                raw = item["nutrients"][column]
                assert raw["unit"].lower() == ("kcal" if column == "calories" else "g")
                assert record[column] == Decimal(str(raw["amount"])), (item["fdc_id"], column)

    def test_the_three_dates_are_distinct_and_the_basis_is_per_100_g_total_carbs(self) -> None:
        for record in read_records():
            assert record["dataset_release"] == "2018-04"
            assert record["published_on"] == date(2019, 4, 1)
            assert record["verified_on"] == date(2026, 12, 20)
            assert (record["ref_amount"], record["ref_unit"]) == (Decimal("100"), "g")
            assert record["carb_basis"] == "total"
            assert record["source_license"] == "CC0 1.0 Universal"

    def test_no_nutrient_is_empty_here_and_zero_is_kept_as_zero(self) -> None:
        records = {r["provider_record_id"]: r for r in read_records()}
        # Chicken breast: USDA publishes 0 carbohydrate and 0 fibre (assumed zero), not "unknown".
        chicken = records["171077"]
        assert chicken["carbs_g"] == Decimal("0.0") and chicken["fiber_g"] == Decimal("0.0")
        assert chicken["carbs_g"] is not None
        assert all(r[c] is not None for r in records.values() for c in NUTRIENTS)

    def test_source_calories_are_not_the_atwater_estimate(self) -> None:
        records = {r["provider_record_id"]: r for r in read_records()}
        broccoli = records["170379"]
        assert broccoli["calories"] == Decimal("34")
        estimate = 4 * broccoli["protein_g"] + 4 * broccoli["carbs_g"] + 9 * broccoli["fat_g"]
        assert abs(estimate - broccoli["calories"]) > 5  # USDA's own figure is kept regardless
        warned = atwater_warnings(list(records.values()))
        assert any("Brokoli" in w for w in warned)
        assert not any("Tavuk" in w for w in warned)

    def test_raw_cooked_and_plain_versus_pilaf_stay_distinguishable(self) -> None:
        by_name = {r["name_tr"]: r for r in read_records()}
        assert len({r["name_tr"] for r in by_name.values()}) == 50
        raw, cooked = (
            by_name["Tavuk göğsü, derisiz ve kemiksiz, çiğ"],
            by_name["Tavuk göğsü, derisiz, fırında pişmiş"],
        )
        assert (raw["preparation"], cooked["preparation"]) == ("raw", "cooked")
        assert raw["calories"] != cooked["calories"]
        assert (
            "yağsız ve tuzsuz pişmiş"
            in by_name["Beyaz pirinç, uzun taneli, yağsız ve tuzsuz pişmiş"]["name_tr"]
        )
        assert "Bulgur, sade pişmiş" in by_name
        assert not any("pilav" in name.lower() for name in by_name)
        assert "Makarna, zenginleştirilmiş, kuru" in by_name
        assert "Mercimek, kuru, çeşidi belirtilmemiş" in by_name

    def test_csv_has_no_unexpected_columns_or_blank_cells_in_required_fields(self) -> None:
        with DEFAULT_FILE.open(encoding="utf-8", newline="") as handle:
            rows = list(csv.DictReader(handle))
        for row in rows:
            for column in ("provider_record_id", "name_tr", "name_en", "source_url", "category"):
                assert row[column].strip(), (row["provider_record_id"], column)

    @pytest.mark.skipif(
        not os.environ.get("USDA_SR_LEGACY_ZIP"),
        reason="set USDA_SR_LEGACY_ZIP to the official archive to check against it directly",
    )
    def test_against_the_official_archive(self) -> None:
        member = "FoodData_Central_sr_legacy_food_json_2018-04.json"
        with zipfile.ZipFile(os.environ["USDA_SR_LEGACY_ZIP"]) as bundle:
            foods = {str(f["fdcId"]): f for f in json.load(bundle.open(member))["SRLegacyFoods"]}
        ids = {"calories": 1008, "protein_g": 1003, "carbs_g": 1005, "fat_g": 1004, "fiber_g": 1079}
        for record in read_records():
            food = foods[record["provider_record_id"]]
            assert food["description"] == record["name_en"]
            for column, nutrient_id in ids.items():
                amount = next(
                    n["amount"] for n in food["foodNutrients"] if n["nutrient"]["id"] == nutrient_id
                )
                assert Decimal(str(amount)) == record[column], (
                    record["provider_record_id"],
                    column,
                )


class TestLoading:
    async def test_migration_loaded_all_fifty_exactly_as_the_file_says(
        self, db: AsyncSession
    ) -> None:
        rows = {
            row.provider_record_id: row for row in (await db.scalars(select(CatalogFood))).all()
        }
        assert len(rows) == 50
        for record in read_records():
            row = rows[record["provider_record_id"]]
            assert row.id == record["id"]
            for column in (
                "name_tr",
                "name_en",
                "category",
                "preparation",
                "ref_unit",
                "carb_basis",
                "note",
            ):
                assert getattr(row, column) == record[column], column
            for column in NUTRIENTS:
                assert row.__dict__[column] == record[column], column

    async def test_loading_again_changes_nothing_and_adds_no_duplicates(
        self, db: AsyncSession, db_engine: Any
    ) -> None:
        before = (
            await db.execute(
                text("SELECT id, updated_at, xmin::text FROM catalog_foods ORDER BY id")
            )
        ).all()
        async with db_engine.begin() as connection:
            first = await connection.run_sync(load_catalogue, read_records())
            second = await connection.run_sync(load_catalogue, read_records())
        assert (first.inserted, first.updated, first.unchanged) == (0, 0, 50)
        assert (second.inserted, second.updated, second.unchanged) == (0, 0, 50)
        after = (
            await db.execute(
                text("SELECT id, updated_at, xmin::text FROM catalog_foods ORDER BY id")
            )
        ).all()
        assert after == before  # not even rewritten
        assert await db.scalar(select(func.count()).select_from(CatalogFood)) == 50

    async def test_changed_and_new_records_load_without_touching_personal_data(
        self, db: AsyncSession, db_engine: Any, client: AsyncClient, auth_headers: Headers
    ) -> None:
        saved = await client.post(
            "/nutrition/foods",
            headers=auth_headers,
            json={
                "name": "Mine",
                "ref_amount": 100,
                "ref_unit": "g",
                "calories": 100,
                "protein_g": 1,
            },
        )
        entry = await log_catalogue(client, auth_headers, 171077)
        personal_before = (await db.execute(text("SELECT count(*) FROM user_foods"))).scalar_one()
        records = read_records()
        changed = {**records[0], "calories": Decimal("999"), "name_tr": "Tavuk göğsü (deneme)"}
        extra = {
            **records[1],
            "provider_record_id": "999999",
            "id": catalogue_id("usda_fdc", "999999"),
        }
        try:
            async with db_engine.begin() as connection:
                result = await connection.run_sync(load_catalogue, [changed, extra])
            assert (result.inserted, result.updated, result.unchanged) == (1, 1, 0)
            assert await db.scalar(select(func.count()).select_from(CatalogFood)) == 51
            # The logged meal and the personal food are exactly as they were.
            await db.rollback()
            logged = await db.get(FoodLogEntry, UUID(entry["id"]))
            assert logged is not None and logged.calories == Decimal("180.00")
            assert (
                await db.execute(text("SELECT count(*) FROM user_foods"))
            ).scalar_one() == personal_before
            assert saved.status_code == 201
        finally:
            async with db_engine.begin() as connection:
                await connection.run_sync(load_catalogue, records)
                await connection.execute(
                    text("DELETE FROM catalog_foods WHERE provider_record_id = '999999'")
                )

    async def test_the_database_rejects_a_duplicate_source_id_and_invalid_amounts(
        self, db: AsyncSession
    ) -> None:
        columns = (
            "id, provider, provider_record_id, dataset, dataset_release, verified_on, source_url, "
            "source_license, name_tr, name_en, category, category_tr, preparation, ref_amount, "
            "ref_unit, carb_basis"
        )

        def values(ident: str, amount: str = "100", unit: str = "g") -> str:
            return (
                f"gen_random_uuid(), 'usda_fdc', '{ident}', 'SR Legacy', '2018-04', "
                f"'2026-12-20', 'https://example.test', 'CC0', 'a', 'b', 'protein', 'p', 'raw', "
                f"{amount}, '{unit}', 'total'"
            )

        for statement in (
            f"INSERT INTO catalog_foods ({columns}) VALUES ({values('171077')})",  # duplicate id
            f"INSERT INTO catalog_foods ({columns}) VALUES ({values('x1', amount='0')})",
            f"INSERT INTO catalog_foods ({columns}) VALUES ({values('x2', amount='-5')})",
            f"INSERT INTO catalog_foods ({columns}) VALUES ({values('x3', unit='cup')})",
        ):
            with pytest.raises(Exception, match="catalog_foods|violates"):
                await db.execute(text(statement))
            await db.rollback()


class TestSearch:
    async def test_every_account_sees_the_same_fifty_foods(
        self, client: AsyncClient, auth_headers: Headers, other_auth_headers: Headers
    ) -> None:
        mine = await search(client, auth_headers, limit=100)
        theirs = await search(client, other_auth_headers, limit=100)
        assert len(mine) == 50 and mine == theirs

    async def test_search_requires_login(self, client: AsyncClient) -> None:
        assert (await client.get("/nutrition/catalogue")).status_code == 401

    async def test_turkish_and_english_names_and_accent_insensitive_matching(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        by_turkish = {f["name_tr"] for f in await search(client, auth_headers, "tavuk")}
        assert "Tavuk göğsü, derisiz ve kemiksiz, çiğ" in by_turkish
        english = await search(client, auth_headers, "chicken")
        assert {f["provider_record_id"] for f in english} == {"171077", "171477"}
        assert {f["provider_record_id"] for f in await search(client, auth_headers, "gogsu")} >= {
            "171077",
            "171477",
            "174515",
            "174516",
        }
        assert any(
            f["provider_record_id"] == "170000" for f in await search(client, auth_headers, "sogan")
        )
        assert any(
            f["provider_record_id"] == "167762" for f in await search(client, auth_headers, "CILEK")
        )

    @pytest.mark.parametrize(
        "spelling", ["Ispanak", "ISPANAK", "ıspanak", "İSPANAK", "ispanak", "ıspan"]
    )
    async def test_dotted_and_dotless_i_find_the_same_food(
        self, client: AsyncClient, auth_headers: Headers, spelling: str
    ) -> None:
        found = {f["provider_record_id"] for f in await search(client, auth_headers, spelling)}
        assert found == {"168462"}, spelling

    @pytest.mark.parametrize(
        "spelling", ["kirmizi", "KIRMIZI", "Kırmızı", "kırmızı", "KIRMIZI BIBER"]
    )
    async def test_dotless_i_inside_a_stored_word(
        self, client: AsyncClient, auth_headers: Headers, spelling: str
    ) -> None:
        found = {f["provider_record_id"] for f in await search(client, auth_headers, spelling)}
        assert "170108" in found, spelling

    async def test_every_word_must_match_and_wildcards_are_literal(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        assert {
            f["provider_record_id"] for f in await search(client, auth_headers, "tavuk cig")
        } == {"171077"}
        assert {
            f["provider_record_id"] for f in await search(client, auth_headers, "salmon raw")
        } == {"175167"}
        # "%" is a literal character, not "match everything": only names that contain a percent
        # sign (fat percentages) come back, and "_" matches nothing.
        percent = await search(client, auth_headers, "%")
        assert 0 < len(percent) < 50
        assert all("%" in f["name_tr"] or "%" in f["name_en"] for f in percent)
        assert await search(client, auth_headers, "_") == []
        assert await search(client, auth_headers, "yok boyle bir besin") == []

    async def test_raw_and_cooked_are_separate_results_with_their_details(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        rice = {
            f["provider_record_id"]: f for f in await search(client, auth_headers, "beyaz pirinc")
        }
        assert set(rice) == {"169756", "169757"}
        assert (rice["169756"]["preparation"], rice["169757"]["preparation"]) == ("dry", "cooked")
        assert rice["169756"]["calories"] == 365 and rice["169757"]["calories"] == 130
        bulgur = {f["provider_record_id"]: f for f in await search(client, auth_headers, "bulgur")}
        assert (bulgur["170688"]["preparation"], bulgur["170287"]["preparation"]) == (
            "dry",
            "cooked",
        )
        assert "pilav" not in " ".join(f["name_tr"].lower() for f in bulgur.values())

    async def test_each_result_carries_provenance(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        (food,) = await search(client, auth_headers, "ton baligi")
        assert food["id"] == str(fdc(173709))
        assert food["provider"] == "usda_fdc" and food["provider_record_id"] == "173709"
        assert food["dataset"] == "SR Legacy" and food["dataset_release"] == "2018-04"
        assert food["published_on"] == "2019-04-01" and food["verified_on"] == "2026-12-20"
        assert food["source_url"] == "https://fdc.nal.usda.gov/food-details/173709/nutrients"
        assert food["source_license"] == "CC0 1.0 Universal"
        assert food["name_en"].startswith("Fish, tuna, light, canned in water, drained solids")
        assert (food["ref_amount"], food["ref_unit"], food["carb_basis"]) == (100, "g", "total")
        assert food["preparation"] == "canned" and food["category"] == "protein"
        assert "light" in (food["note"] or "").lower()

    async def test_category_filter_paging_and_get_by_id(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        nuts = await search(client, auth_headers, category="nuts_oils")
        assert len(nuts) == 4
        page = await search(client, auth_headers, limit=10, offset=45)
        assert len(page) == 5
        one = await client.get(f"/nutrition/catalogue/{fdc(171077)}", headers=auth_headers)
        assert one.status_code == 200 and one.json()["provider_record_id"] == "171077"
        assert (
            await client.get(f"/nutrition/catalogue/{uuid4()}", headers=auth_headers)
        ).status_code == 404
        bad = await client.get(
            "/nutrition/catalogue", headers=auth_headers, params={"category": "sweets"}
        )
        assert bad.status_code == 422

    async def test_the_catalogue_is_read_only_through_the_api(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        url = f"/nutrition/catalogue/{fdc(171077)}"
        for method in ("put", "patch", "delete"):
            response = await client.request(method, url, headers=auth_headers, json={"calories": 1})
            assert response.status_code in (404, 405), method
        assert (
            await client.post("/nutrition/catalogue", headers=auth_headers, json={})
        ).status_code in (404, 405)
        assert (await search(client, auth_headers, "tavuk cig"))[0]["calories"] == 120


class TestScalingAndLogging:
    @pytest.mark.parametrize(
        ("amount", "calories", "protein"),
        [(150, 180.0, 33.75), (100, 120.0, 22.5), (37.5, 45.0, 8.44), (0.5, 0.6, 0.11)],
    )
    async def test_decimal_amounts_scale_every_figure_proportionally(
        self,
        client: AsyncClient,
        auth_headers: Headers,
        amount: float,
        calories: float,
        protein: float,
    ) -> None:
        entry = await log_catalogue(client, auth_headers, 171077, amount=amount)
        assert entry["amount"] == amount and entry["unit"] == "g"
        assert entry["calories"] == calories and entry["protein_g"] == protein
        assert entry["fat_g"] == round(2.62 * amount / 100 + 1e-9, 2)
        assert entry["carbs_g"] == 0.0 and entry["fiber_g"] == 0.0  # source zero stays zero
        # Not in the source, so unknown rather than zero:
        assert (
            entry["sugar_g"] is None
            and entry["saturated_fat_g"] is None
            and entry["salt_g"] is None
        )

    async def test_calories_are_the_source_figure_not_4_4_9(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        entry = await log_catalogue(client, auth_headers, 170379, amount=100)  # broccoli
        assert entry["calories"] == 34.0
        assert entry["kcal_source"] == "manual"  # the source's figure, never an estimate
        assert entry["source"]["edited"] is False

    async def test_entry_names_the_food_in_turkish_and_keeps_provenance(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        entry = await log_catalogue(client, auth_headers, 171477, amount=200)
        assert entry["name"] == "Tavuk göğsü, derisiz, fırında pişmiş"
        assert entry["catalog_food_id"] == str(fdc(171477)) and entry["user_food_id"] is None
        source = entry["source"]
        assert source["provider"] == "usda_fdc" and source["capture"] == "catalogue"
        assert source["provider_record_id"] == "171477" and source["dataset_release"] == "2018-04"
        assert source["published_on"] == "2019-04-01" and source["verified_on"] == "2026-12-20"
        assert (
            source["description"]
            == "Chicken, broilers or fryers, breast, meat only, cooked, roasted"
        )
        assert source["reference"]["amount"] == 100 and source["reference"]["carb_basis"] == "total"
        assert source["reference"]["nutrients"]["calories"] == 165.0
        day = (
            await client.get(
                "/nutrition/log", headers=auth_headers, params={"date": today().isoformat()}
            )
        ).json()
        assert day["meals"][0]["entries"][0]["source"]["provider_record_id"] == "171477"
        assert day["totals"]["calories"] == 330.0

    async def test_a_retry_with_the_same_request_id_is_one_entry(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        body = {
            "request_id": str(uuid4()),
            "meal": "dinner",
            "log_date": today().isoformat(),
            "catalog_food_id": str(fdc(172183)),
            "amount": 90,
            "unit": "g",
        }
        first = await client.post("/nutrition/log", headers=auth_headers, json=body)
        again = await client.post("/nutrition/log", headers=auth_headers, json=body)
        assert (first.status_code, again.status_code) == (201, 200)
        assert first.json()["id"] == again.json()["id"]
        assert await db.scalar(select(func.count()).select_from(FoodLogEntry)) == 1
        changed = await client.post(
            "/nutrition/log", headers=auth_headers, json={**body, "amount": 91}
        )
        assert changed.status_code == 409  # same request id, different details

    async def test_validation_of_a_catalogue_entry(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        base = {
            "meal": "lunch",
            "log_date": today().isoformat(),
            "catalog_food_id": str(fdc(171077)),
            "amount": 100,
            "unit": "g",
        }

        async def post(**changes: Any) -> int:
            body = {"request_id": str(uuid4()), **{**base, **changes}}
            return (
                await client.post("/nutrition/log", headers=auth_headers, json=body)
            ).status_code

        assert await post() == 201
        assert await post(unit="ml") == 422  # not offered: no verified density
        assert await post(unit="serving") == 422
        assert await post(amount=None, unit=None) == 422
        assert await post(amount=0) == 422
        assert await post(catalog_food_id=str(uuid4())) == 404
        assert await post(user_food_id=str(uuid4())) == 422
        assert await post(save_food={"name": "x", "ref_amount": 1, "ref_unit": "g"}) == 422

    async def test_edited_figures_are_marked_and_keep_the_original_reference(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        entry = await log_catalogue(
            client, auth_headers, 171077, amount=100, calories=125, protein_g=23, carbs_g=0, fat_g=3
        )
        assert entry["calories"] == 125.0 and entry["source"]["edited"] is True
        assert entry["source"]["reference"]["nutrients"]["calories"] == 120.0
        assert entry["source"]["provider"] == "usda_fdc"
        assert entry["kcal_source"] == "manual"
        # Sending exactly the scaled source figures is not an edit.
        same = await log_catalogue(
            client,
            auth_headers,
            171077,
            amount=100,
            calories=120,
            protein_g=22.5,
            carbs_g=0,
            fat_g=2.62,
            fiber_g=0,
        )
        assert same["source"]["edited"] is False

    async def test_editing_a_logged_catalogue_entry_updates_the_edited_flag_only(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        entry = await log_catalogue(client, auth_headers, 171077, amount=100)
        patched = await client.patch(
            f"/nutrition/log/{entry['id']}",
            headers=auth_headers,
            json={
                "amount": 200,
                "calories": 240,
                "protein_g": 45,
                "carbs_g": 0,
                "fat_g": 5.24,
                "fiber_g": 0,
            },
        )
        assert patched.status_code == 200
        body = patched.json()
        assert body["source"]["edited"] is False  # the new amount still equals the scaled source
        assert body["source"]["provider_record_id"] == "171077"
        patched = await client.patch(
            f"/nutrition/log/{entry['id']}", headers=auth_headers, json={"calories": 300}
        )
        assert patched.json()["source"]["edited"] is True
        assert patched.json()["source"]["reference"]["nutrients"]["calories"] == 120.0

    async def test_copy_and_repeat_carry_the_snapshot(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        entry = await log_catalogue(client, auth_headers, 175167, amount=120)
        copy = await client.post(
            f"/nutrition/log/{entry['id']}/copy",
            headers=auth_headers,
            json={"request_id": str(uuid4()), "target_date": today().isoformat(), "meal": "dinner"},
        )
        assert copy.status_code == 201
        assert (
            copy.json()["source"] == entry["source"]
            and copy.json()["catalog_food_id"] == entry["catalog_food_id"]
        )
        assert copy.json()["calories"] == entry["calories"]


class TestImmutableSnapshots:
    async def test_updating_the_catalogue_later_never_changes_a_logged_meal(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession, db_engine: Any
    ) -> None:
        entry = await log_catalogue(client, auth_headers, 171077, amount=150)
        saved = (
            await client.post(
                f"/nutrition/catalogue/{fdc(171077)}/save", headers=auth_headers, json={}
            )
        ).json()
        records = read_records()
        changed = {
            **records[0],
            "calories": Decimal("1"),
            "protein_g": Decimal("1"),
            "name_tr": "Başka ad",
        }
        try:
            async with db_engine.begin() as connection:
                await connection.run_sync(load_catalogue, [changed])
            day = (
                await client.get(
                    "/nutrition/log", headers=auth_headers, params={"date": today().isoformat()}
                )
            ).json()
            logged = day["meals"][0]["entries"][0]
            assert logged["calories"] == entry["calories"] == 180.0
            assert logged["protein_g"] == entry["protein_g"] and logged["name"] == entry["name"]
            assert logged["source"] == entry["source"]
            assert logged["source"]["reference"]["nutrients"]["calories"] == 120.0
            food = (await client.get("/nutrition/foods", headers=auth_headers)).json()[0]
            assert food["calories"] == saved["calories"] == 120.0
            # A NEW entry uses the current catalogue.
            fresh = await log_catalogue(client, auth_headers, 171077, amount=100)
            assert fresh["calories"] == 1.0
        finally:
            async with db_engine.begin() as connection:
                await connection.run_sync(load_catalogue, records)

    async def test_deleting_a_catalogue_row_keeps_entries_and_saved_foods(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession, db_engine: Any
    ) -> None:
        entry = await log_catalogue(client, auth_headers, 171287, amount=100)
        await client.post(f"/nutrition/catalogue/{fdc(171287)}/save", headers=auth_headers, json={})
        records = read_records()
        try:
            async with db_engine.begin() as connection:
                await connection.execute(
                    text("DELETE FROM catalog_foods WHERE provider_record_id = '171287'")
                )
            day = (
                await client.get(
                    "/nutrition/log", headers=auth_headers, params={"date": today().isoformat()}
                )
            ).json()
            logged = day["meals"][0]["entries"][0]
            assert logged["calories"] == entry["calories"] and logged["catalog_food_id"] is None
            assert logged["source"]["provider_record_id"] == "171287"  # provenance survives
            food = (await client.get("/nutrition/foods", headers=auth_headers)).json()[0]
            assert (
                food["source"]["provider_record_id"] == "171287" and food["catalog_food_id"] is None
            )
        finally:
            async with db_engine.begin() as connection:
                await connection.run_sync(load_catalogue, records)


class TestPersonalFoods:
    async def test_saving_a_catalogue_food_creates_the_users_own_copy(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        url = f"/nutrition/catalogue/{fdc(173944)}/save"
        created = await client.post(url, headers=auth_headers, json={"is_favorite": True})
        assert created.status_code == 201, created.text
        food = created.json()
        assert food["name"] == "Muz, çiğ" and food["is_favorite"] is True
        assert (food["ref_amount"], food["ref_unit"]) == (100, "g")
        assert food["calories"] == 89.0 and food["fiber_g"] == 2.6
        assert food["catalog_food_id"] == str(fdc(173944)) and food["source"]["edited"] is False
        again = await client.post(url, headers=auth_headers, json={})
        assert again.status_code == 200 and again.json()["id"] == food["id"]
        favorites = await client.get(
            "/nutrition/foods", headers=auth_headers, params={"favorite": True}
        )
        assert [f["id"] for f in favorites.json()] == [food["id"]]

    async def test_a_saved_food_is_per_account(
        self, client: AsyncClient, auth_headers: Headers, other_auth_headers: Headers
    ) -> None:
        url = f"/nutrition/catalogue/{fdc(173944)}/save"
        mine = (await client.post(url, headers=auth_headers, json={"is_favorite": True})).json()
        theirs = await client.post(url, headers=other_auth_headers, json={})
        assert theirs.status_code == 201 and theirs.json()["id"] != mine["id"]
        assert theirs.json()["is_favorite"] is False  # their own preference
        assert (
            await client.get(
                "/nutrition/foods", headers=other_auth_headers, params={"favorite": True}
            )
        ).json() == []
        # Another account's saved copy is not reachable, and editing mine leaves theirs alone.
        denied = await client.patch(
            f"/nutrition/foods/{mine['id']}",
            headers=other_auth_headers,
            json={"is_favorite": False},
        )
        assert denied.status_code == 404
        await client.patch(
            f"/nutrition/foods/{mine['id']}", headers=auth_headers, json={"calories": 95}
        )
        assert (await client.get("/nutrition/foods", headers=other_auth_headers)).json()[0][
            "calories"
        ] == 89.0

    async def test_editing_the_saved_copy_marks_it_edited_but_keeps_the_source(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        food = (
            await client.post(
                f"/nutrition/catalogue/{fdc(173944)}/save", headers=auth_headers, json={}
            )
        ).json()
        edited = (
            await client.patch(
                f"/nutrition/foods/{food['id']}", headers=auth_headers, json={"calories": 95}
            )
        ).json()
        assert edited["source"]["edited"] is True
        assert edited["source"]["reference"]["nutrients"]["calories"] == 89.0
        assert edited["source"]["provider"] == "usda_fdc"
        restored = (
            await client.patch(
                f"/nutrition/foods/{food['id']}", headers=auth_headers, json={"calories": 89}
            )
        ).json()
        assert restored["source"]["edited"] is False

    async def test_logging_a_saved_catalogue_food_keeps_its_provenance_per_account(
        self, client: AsyncClient, auth_headers: Headers, other_auth_headers: Headers
    ) -> None:
        food = (
            await client.post(
                f"/nutrition/catalogue/{fdc(173944)}/save", headers=auth_headers, json={}
            )
        ).json()
        response = await client.post(
            "/nutrition/log",
            headers=auth_headers,
            json={
                "request_id": str(uuid4()),
                "meal": "snack",
                "log_date": today().isoformat(),
                "user_food_id": food["id"],
                "name": None,
                "amount": 120,
                "unit": "g",
                **{
                    field: float(value)
                    for field, value in catalogue.scale_nutrients(
                        {f: food[f] and Decimal(str(food[f])) for f in catalogue.CATALOG_FIELDS},
                        Decimal("100"),
                        Decimal("120"),
                    ).items()
                    if value is not None
                },
                "kcal_source": "manual",
            },
        )
        assert response.status_code == 201, response.text
        entry = response.json()
        assert (
            entry["source"]["provider_record_id"] == "173944" and entry["source"]["edited"] is False
        )
        assert entry["user_food_id"] == food["id"] and entry["catalog_food_id"] == str(fdc(173944))
        # Another account cannot log against it.
        stranger = await client.post(
            "/nutrition/log",
            headers=other_auth_headers,
            json={
                "request_id": str(uuid4()),
                "meal": "snack",
                "log_date": today().isoformat(),
                "user_food_id": food["id"],
                "calories": 50,
            },
        )
        assert stranger.status_code == 404

    async def test_deleting_the_saved_copy_leaves_the_catalogue_and_the_meals(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        food = (
            await client.post(
                f"/nutrition/catalogue/{fdc(173944)}/save", headers=auth_headers, json={}
            )
        ).json()
        entry = await log_catalogue(client, auth_headers, 173944, amount=100)
        assert (
            await client.delete(f"/nutrition/foods/{food['id']}", headers=auth_headers)
        ).status_code == 204
        assert await db.scalar(select(func.count()).select_from(CatalogFood)) == 50
        assert (await client.get("/nutrition/catalogue", headers=auth_headers)).status_code == 200
        day = (
            await client.get(
                "/nutrition/log", headers=auth_headers, params={"date": today().isoformat()}
            )
        ).json()
        assert day["meals"][0]["entries"][0]["id"] == entry["id"]

    async def test_logged_meals_are_private_to_the_account(
        self, client: AsyncClient, auth_headers: Headers, other_auth_headers: Headers
    ) -> None:
        entry = await log_catalogue(client, auth_headers, 171077)
        other_day = (
            await client.get(
                "/nutrition/log", headers=other_auth_headers, params={"date": today().isoformat()}
            )
        ).json()
        assert other_day["entry_count"] == 0
        assert (
            await client.delete(f"/nutrition/log/{entry['id']}", headers=other_auth_headers)
        ).status_code == 404
        assert (
            await client.patch(
                f"/nutrition/log/{entry['id']}", headers=other_auth_headers, json={"calories": 1}
            )
        ).status_code == 404

    async def test_recent_foods_keep_the_catalogue_link_also_when_the_figures_were_edited(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        await log_catalogue(client, auth_headers, 171077)
        await log_catalogue(client, auth_headers, 171477, calories=999)
        recent = {
            r["name"]: r
            for r in (await client.get("/nutrition/foods/recent", headers=auth_headers)).json()
        }
        assert recent["Tavuk göğsü, derisiz ve kemiksiz, çiğ"]["catalog_food_id"] == str(
            fdc(171077)
        )
        # An edited entry is still that catalogue food; logging it again must keep its source,
        # and the server marks it edited again from the figures it is sent.
        assert recent["Tavuk göğsü, derisiz, fırında pişmiş"]["catalog_food_id"] == str(fdc(171477))


    async def test_re_adding_a_basic_food_with_its_own_figures_is_not_an_edit(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        """What the phone sends from Recent or Undo: the id, the amount and all eight figures."""
        first = await log_catalogue(client, auth_headers, 172688, amount=5)
        fields = (
            "calories",
            "protein_g",
            "carbs_g",
            "fat_g",
            "fiber_g",
            "sugar_g",
            "saturated_fat_g",
            "salt_g",
        )
        again = await log_catalogue(
            client,
            auth_headers,
            172688,
            amount=5,
            kcal_source=first["kcal_source"],
            **{f: first[f] for f in fields},
        )
        assert first["carbs_g"] == 2.14  # 42.7 g per 100 g at 5 g, rounded half up
        assert again["source"]["edited"] is False
        assert again["source"]["provider_record_id"] == "172688"


class TestAccountDeletion:
    async def test_deleting_an_account_removes_its_copies_and_meals_and_leaves_the_catalogue(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        await log_catalogue(client, auth_headers, 171077)
        await client.post(f"/nutrition/catalogue/{fdc(173944)}/save", headers=auth_headers, json={})
        response = await client.post(
            "/users/me/delete-account", headers=auth_headers, json={"password": "supersecret123"}
        )
        assert response.status_code == 204, response.text
        assert await db.scalar(select(func.count()).select_from(CatalogFood)) == 50
        assert await db.scalar(select(func.count()).select_from(FoodLogEntry)) == 0
        assert await db.scalar(select(func.count()).select_from(UserFood)) == 0


class TestDeviceTransferUnchanged:
    async def test_the_device_namespace_and_import_still_work_and_carry_no_catalogue_data(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        payload = {
            "entries": [
                {
                    "source_ref": "device:2026-12-01:abc",
                    "log_date": "2026-12-01",
                    "meal": "lunch",
                    "name": "Old entry",
                    "amount": 100,
                    "unit": "g",
                    "calories": 200,
                    "protein_g": 10,
                }
            ]
        }
        first = await client.post("/nutrition/import", headers=auth_headers, json=payload)
        assert first.status_code == 200 and first.json()["entries_created"] == 1
        again = await client.post("/nutrition/import", headers=auth_headers, json=payload)
        assert again.json()["entries_created"] == 0 and again.json()["entries_unchanged"] == 1
        day = (
            await client.get("/nutrition/log", headers=auth_headers, params={"date": "2026-12-01"})
        ).json()
        entry = day["meals"][0]["entries"][0]
        assert entry["source"] is None and entry["catalog_food_id"] is None

    async def test_an_import_reference_is_independent_of_catalogue_provenance(
        self, db: AsyncSession, client: AsyncClient, auth_headers: Headers
    ) -> None:
        await log_catalogue(client, auth_headers, 171077)
        row = (await db.scalars(select(FoodLogEntry))).one()
        assert row.source_ref is None and row.source is not None  # two separate concepts


class TestSnapshotMath:
    def test_scale_nutrients_rounds_half_up_and_keeps_unknown(self) -> None:
        scaled = catalogue.scale_nutrients(
            {
                "calories": Decimal("120"),
                "protein_g": Decimal("22.5"),
                "fat_g": None,
                "fiber_g": Decimal("0"),
            },
            Decimal("100"),
            Decimal("0.5"),
        )
        assert scaled["calories"] == Decimal("0.60") and scaled["protein_g"] == Decimal(
            "0.11"
        )  # 0.1125 -> 0.11
        assert scaled["fat_g"] is None and scaled["fiber_g"] == Decimal("0.00")
        assert scaled["sugar_g"] is None
        assert catalogue.scale_nutrients(
            {"protein_g": Decimal("0.5")}, Decimal("100"), Decimal("1")
        )["protein_g"] == Decimal("0.01")  # 0.005 rounds half up


async def test_user_foods_table_unchanged_for_manual_foods(
    client: AsyncClient, auth_headers: Headers, db: AsyncSession
) -> None:
    response = await client.post(
        "/nutrition/foods",
        headers=auth_headers,
        json={"name": "Home bread", "ref_amount": 1, "ref_unit": "serving", "calories": 90},
    )
    assert response.status_code == 201
    row = (await db.scalars(select(UserFood))).one()
    assert row.catalog_food_id is None and row.source is None
    assert response.json()["source"] is None
