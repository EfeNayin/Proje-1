"""Provenance survives "Save to My foods" and Undo of a delete, and cannot be asserted by a client.

The phone only ever names where a food came from (a catalogue id, one of its own saved foods
or one of its own entries). The snapshot itself is copied by the server from its own rows.
Undo of a delete sends nothing but the id: the server puts back what it kept.
"""

import asyncio
import hashlib
import json
from collections.abc import AsyncGenerator
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.domains.nutrition.catalogue_loader import load_catalogue, read_records
from app.models import (
    CatalogFood,
    FoodDeletedEntry,
    FoodImportReceipt,
    FoodLogEntry,
    FoodLogRequest,
    UserFood,
)
from tests.test_food_catalogue import Headers, fdc, log_catalogue, today

BANANA = 173944
BREAD = 172688
FIGURES = (
    "calories",
    "protein_g",
    "carbs_g",
    "fat_g",
    "fiber_g",
    "sugar_g",
    "saturated_fat_g",
    "salt_g",
)


@pytest.fixture(autouse=True)
async def _restore_catalogue(db_engine: AsyncEngine) -> AsyncGenerator[None, None]:
    """The catalogue is not cleared between tests; undo what a test changed or removed."""
    yield
    async with db_engine.begin() as connection:
        await connection.run_sync(load_catalogue, read_records())


def figures(row: dict[str, Any]) -> dict[str, Any]:
    return {f: row[f] for f in FIGURES}


def form_body(entry: dict[str, Any], **extra: Any) -> dict[str, Any]:
    """What the phone's food form sends with "Save to My foods" on, filled from `entry`."""
    values = {**figures(entry), "kcal_source": entry["kcal_source"]}
    values.update({k: v for k, v in extra.items() if k in values})
    amount = extra.get("amount", entry["amount"])
    unit = extra.get("unit", entry["unit"])
    return {
        "request_id": str(uuid4()),
        "meal": "dinner",
        "log_date": today().isoformat(),
        "name": entry["name"],
        "amount": amount,
        "unit": unit,
        **values,
        "save_food": {"name": entry["name"], "ref_amount": amount, "ref_unit": unit, **values},
        **{k: v for k, v in extra.items() if k not in values and k not in ("amount", "unit")},
    }


async def post_log(client: AsyncClient, headers: Headers, body: dict[str, Any]) -> dict[str, Any]:
    response = await client.post("/nutrition/log", headers=headers, json=body)
    assert response.status_code == 201, response.text
    result: dict[str, Any] = response.json()
    return result


async def saved_foods(client: AsyncClient, headers: Headers) -> dict[str, dict[str, Any]]:
    response = await client.get("/nutrition/foods", headers=headers)
    return {row["id"]: row for row in response.json()}


async def save_from_catalogue(
    client: AsyncClient, headers: Headers, record_id: int
) -> dict[str, Any]:
    response = await client.post(
        f"/nutrition/catalogue/{fdc(record_id)}/save", headers=headers, json={}
    )
    assert response.status_code in (200, 201), response.text
    result: dict[str, Any] = response.json()
    return result


async def change_catalogue(db: AsyncSession, record_id: int) -> None:
    """A later dataset release: other figures, other description."""
    await db.execute(
        update(CatalogFood)
        .where(CatalogFood.id == fdc(record_id))
        .values(
            calories=Decimal("999"),
            protein_g=Decimal("99"),
            dataset_release="2099-01",
            name_en="Changed, later release",
        )
    )
    await db.commit()


async def remove_from_catalogue(db: AsyncSession, record_id: int) -> None:
    await db.execute(delete(CatalogFood).where(CatalogFood.id == fdc(record_id)))
    await db.commit()


class TestSaveToMyFoods:
    async def test_from_a_saved_basic_food_with_the_users_own_figures(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        original = await save_from_catalogue(client, auth_headers, BREAD)
        first = await log_catalogue(client, auth_headers, BREAD, amount=50)
        await change_catalogue(db, BREAD)

        entry = await post_log(
            client,
            auth_headers,
            form_body(first, protein_g=20, origin_food_id=original["id"]),
        )

        expected = {**original["source"], "edited": True}
        assert entry["source"] == expected
        assert entry["protein_g"] == 20
        saved = (await saved_foods(client, auth_headers))[entry["user_food_id"]]
        assert saved["id"] != original["id"]
        assert saved["source"] == expected
        assert saved["catalog_food_id"] == str(fdc(BREAD))

    async def test_from_a_recent_entry_after_the_catalogue_row_is_gone(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        first = await log_catalogue(client, auth_headers, BANANA, amount=50)
        await remove_from_catalogue(db, BANANA)
        recent = (await client.get("/nutrition/foods/recent", headers=auth_headers)).json()[0]
        assert recent["origin_entry_id"] == first["id"]
        assert recent["catalog_food_id"] is None

        entry = await post_log(
            client, auth_headers, form_body(first, origin_entry_id=first["id"])
        )

        assert entry["source"] == first["source"]
        assert entry["catalog_food_id"] is None
        saved = (await saved_foods(client, auth_headers))[entry["user_food_id"]]
        assert saved["source"] == first["source"]

    async def test_with_the_catalogue_id(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        first = await log_catalogue(client, auth_headers, BANANA, amount=100)

        entry = await post_log(
            client, auth_headers, form_body(first, catalog_food_id=str(fdc(BANANA)))
        )

        assert entry["source"] == first["source"]
        saved = (await saved_foods(client, auth_headers))[entry["user_food_id"]]
        assert saved["source"] == first["source"]
        assert saved["catalog_food_id"] == str(fdc(BANANA))

    async def test_an_identical_food_saved_without_a_source_receives_it(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        first = await log_catalogue(client, auth_headers, BANANA, amount=100)
        plain = form_body(first)["save_food"]
        created = await client.post("/nutrition/foods", headers=auth_headers, json=plain)
        assert created.json()["source"] is None

        entry = await post_log(
            client, auth_headers, form_body(first, catalog_food_id=str(fdc(BANANA)))
        )

        assert entry["user_food_id"] == created.json()["id"]
        saved = (await saved_foods(client, auth_headers))[entry["user_food_id"]]
        assert saved["source"] == first["source"]

    async def test_another_unit_keeps_the_reference_but_counts_as_edited(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        first = await log_catalogue(client, auth_headers, BANANA, amount=100)

        entry = await post_log(
            client,
            auth_headers,
            form_body(first, unit="serving", origin_entry_id=first["id"]),
        )

        assert entry["source"] == {**first["source"], "edited": True}
        saved = (await saved_foods(client, auth_headers))[entry["user_food_id"]]
        # 100 servings carrying the figures of 100 g is not "unchanged".
        logged = await post_log(
            client,
            auth_headers,
            {
                "request_id": str(uuid4()),
                "meal": "lunch",
                "log_date": today().isoformat(),
                "user_food_id": saved["id"],
                "amount": saved["ref_amount"],
                "unit": saved["ref_unit"],
                **figures(saved),
                "kcal_source": saved["kcal_source"],
            },
        )
        assert logged["source"]["edited"] is True

    async def test_somebody_elses_food_or_entry_cannot_be_the_origin(
        self,
        client: AsyncClient,
        auth_headers: Headers,
        other_auth_headers: Headers,
        db: AsyncSession,
    ) -> None:
        theirs = await save_from_catalogue(client, other_auth_headers, BANANA)
        entry = await log_catalogue(client, other_auth_headers, BANANA, amount=100)
        for origin in ({"origin_food_id": theirs["id"]}, {"origin_entry_id": entry["id"]}):
            response = await client.post(
                "/nutrition/log", headers=auth_headers, json=form_body(entry, **origin)
            )
            assert response.status_code == 404, response.text
        assert (await saved_foods(client, auth_headers)) == {}
        assert await db.scalar(select(func.count()).select_from(UserFood)) == 1

    async def test_a_client_cannot_write_provenance_of_its_own(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        first = await log_catalogue(client, auth_headers, BANANA, amount=100)
        forged = {**first["source"], "description": "Forged", "edited": False}
        body = form_body(first, source=forged)
        body["save_food"] = {**body["save_food"], "source": forged, "name": "Mine"}

        entry = await post_log(client, auth_headers, body)

        assert entry["source"] is None
        saved = (await saved_foods(client, auth_headers))[entry["user_food_id"]]
        assert saved["source"] is None

    @pytest.mark.parametrize(
        "extra",
        [
            {"origin_entry_id": str(uuid4()), "origin_food_id": str(uuid4())},
            {"origin_entry_id": str(uuid4()), "catalog_food_id": str(uuid4())},
        ],
    )
    async def test_only_one_origin(
        self, client: AsyncClient, auth_headers: Headers, extra: dict[str, str]
    ) -> None:
        first = await log_catalogue(client, auth_headers, BANANA, amount=100)
        response = await client.post(
            "/nutrition/log", headers=auth_headers, json=form_body(first, **extra)
        )
        assert response.status_code == 422, response.text

    async def test_an_origin_is_only_for_saving(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        first = await log_catalogue(client, auth_headers, BANANA, amount=100)
        body = form_body(first, origin_entry_id=first["id"])
        del body["save_food"]
        response = await client.post("/nutrition/log", headers=auth_headers, json=body)
        assert response.status_code == 422, response.text


async def remove(client: AsyncClient, headers: Headers, entry_id: str) -> None:
    response = await client.delete(f"/nutrition/log/{entry_id}", headers=headers)
    assert response.status_code == 204, response.text


async def restore(
    client: AsyncClient, headers: Headers, entry_id: str, request_id: str | None = None
) -> Any:
    return await client.post(
        f"/nutrition/log/{entry_id}/restore",
        headers=headers,
        json={"request_id": request_id or str(uuid4())},
    )


class TestUndoOfADelete:
    @pytest.mark.parametrize("change", [change_catalogue, remove_from_catalogue])
    @pytest.mark.parametrize("edited", [False, True])
    async def test_puts_back_the_frozen_entry(
        self,
        client: AsyncClient,
        auth_headers: Headers,
        db: AsyncSession,
        change: Any,
        edited: bool,
    ) -> None:
        extra: dict[str, Any] = {"calories": 77, "kcal_source": "manual"} if edited else {}
        before = await log_catalogue(client, auth_headers, BREAD, amount=37.5, **extra)
        assert before["source"]["edited"] is edited
        assert before["source"]["dataset_release"] == "2018-04"
        await remove(client, auth_headers, before["id"])
        await change(db, BREAD)

        response = await restore(client, auth_headers, before["id"])

        assert response.status_code == 201, response.text
        after = response.json()
        gone = change is remove_from_catalogue
        assert after == {**before, "catalog_food_id": None if gone else str(fdc(BREAD))}
        assert await db.scalar(select(func.count()).select_from(FoodDeletedEntry)) == 0

    async def test_the_link_to_a_saved_food_deleted_meanwhile_is_dropped(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        food = await save_from_catalogue(client, auth_headers, BANANA)
        before = await post_log(
            client,
            auth_headers,
            {
                "request_id": str(uuid4()),
                "meal": "lunch",
                "log_date": today().isoformat(),
                "user_food_id": food["id"],
                "name": food["name"],
                "amount": 100,
                "unit": "g",
                **figures(food),
                "kcal_source": food["kcal_source"],
            },
        )
        await remove(client, auth_headers, before["id"])
        await client.delete(f"/nutrition/foods/{food['id']}", headers=auth_headers)

        after = (await restore(client, auth_headers, before["id"])).json()

        assert after == {**before, "user_food_id": None}

    async def test_is_safe_to_retry_and_never_undoes_a_later_delete(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        entry = await log_catalogue(client, auth_headers, BANANA)
        await remove(client, auth_headers, entry["id"])
        request_id = str(uuid4())
        assert (await restore(client, auth_headers, entry["id"], request_id)).status_code == 201
        assert (await restore(client, auth_headers, entry["id"], request_id)).status_code == 200
        # A second press of Undo is a new request; the entry is already there.
        assert (await restore(client, auth_headers, entry["id"])).status_code == 200
        assert await db.scalar(select(func.count()).select_from(FoodLogEntry)) == 1

        await remove(client, auth_headers, entry["id"])
        late = await restore(client, auth_headers, entry["id"], request_id)
        assert late.status_code == 410, late.text
        assert await db.scalar(select(func.count()).select_from(FoodLogEntry)) == 0

    async def test_two_undos_at_once_make_one_entry(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        entry = await log_catalogue(client, auth_headers, BANANA)
        await remove(client, auth_headers, entry["id"])

        both = await asyncio.gather(
            restore(client, auth_headers, entry["id"]), restore(client, auth_headers, entry["id"])
        )

        assert sorted(r.status_code for r in both) == [200, 201], [r.text for r in both]
        assert await db.scalar(select(func.count()).select_from(FoodLogEntry)) == 1

    async def test_is_only_for_the_owner(
        self, client: AsyncClient, auth_headers: Headers, other_auth_headers: Headers
    ) -> None:
        entry = await log_catalogue(client, auth_headers, BANANA)
        assert (await restore(client, other_auth_headers, entry["id"])).status_code == 404
        await remove(client, auth_headers, entry["id"])
        assert (await restore(client, other_auth_headers, entry["id"])).status_code == 404
        assert (await restore(client, auth_headers, entry["id"])).status_code == 201

    async def test_an_unknown_id_is_not_found_and_uses_no_request_id(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        response = await restore(client, auth_headers, str(uuid4()))
        assert response.status_code == 404, response.text
        assert await db.scalar(select(func.count()).select_from(FoodLogRequest)) == 0

    async def test_an_entry_from_the_old_phone_journal_keeps_its_device_reference(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        item = {
            "source_ref": "device:abc",
            "log_date": today().isoformat(),
            "meal": "lunch",
            "name": "Old",
            "calories": 100,
            "kcal_source": "manual",
        }
        payload = {"entries": [item]}
        await client.post("/nutrition/import", headers=auth_headers, json=payload)
        entry_id = str(await db.scalar(select(FoodImportReceipt.entry_id)))
        await remove(client, auth_headers, entry_id)

        assert (await restore(client, auth_headers, entry_id)).status_code == 201
        assert await db.scalar(select(FoodLogEntry.source_ref)) == "device:abc"
        again = await client.post("/nutrition/import", headers=auth_headers, json=payload)
        assert again.json()["entries_unchanged"] == 1

    async def test_old_deleted_entries_are_cleared_at_the_next_delete(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        old = await log_catalogue(client, auth_headers, BANANA)
        new = await log_catalogue(client, auth_headers, BANANA)
        await remove(client, auth_headers, old["id"])
        await db.execute(
            update(FoodDeletedEntry).values(deleted_at=datetime.now(UTC) - timedelta(hours=25))
        )
        await db.commit()

        await remove(client, auth_headers, new["id"])

        kept = (await db.scalars(select(FoodDeletedEntry.entry_id))).all()
        assert [str(i) for i in kept] == [new["id"]]


async def test_a_request_without_the_new_fields_hashes_as_before_the_catalogue(
    client: AsyncClient, auth_headers: Headers, db: AsyncSession
) -> None:
    """A phone retrying across the deployment must get its entry back, not a 409."""
    body = {
        "request_id": str(uuid4()),
        "meal": "lunch",
        "log_date": today().isoformat(),
        "calories": 100.0,
        "kcal_source": "manual",
    }
    await post_log(client, auth_headers, body)
    nothing = dict.fromkeys(
        (*FIGURES[1:], "eaten_at", "name", "amount", "unit", "user_food_id", "save_food")
    )
    old_shape = {**nothing, **{k: v for k, v in body.items() if k != "request_id"}}
    expected = hashlib.sha256(
        json.dumps(old_shape, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
    assert await db.scalar(select(FoodLogRequest.request_hash)) == expected
