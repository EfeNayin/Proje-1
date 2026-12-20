"""Food logging: saved foods, the daily log, copy/repeat, goals per day and the device transfer.

Run against real PostgreSQL like the rest of the suite. The behaviours worth
pinning are the ones that fail silently when wrong:

* ownership (another account's id is "not found", never readable or writable);
* NULL ("unknown") versus 0, in storage, in day totals and in the API;
* the diary day: stored `log_date` versus `eaten_at`, in the account's timezone;
* idempotency receipts that outlive deleted entries;
* the one-time transfer of an older on-device journal.
"""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import FoodDayGoals, FoodLogEntry, FoodLogRequest, User, UserFood

ISTANBUL = ZoneInfo("Europe/Istanbul")
Headers = dict[str, str]


def today() -> date:
    return datetime.now(ISTANBUL).date()


def entry_body(**overrides: Any) -> dict[str, Any]:
    """A valid new entry: 410 kcal from 30 P / 50 C / 10 F (4/4/9), filed under today."""
    body: dict[str, Any] = {
        "request_id": str(uuid4()),
        "meal": "lunch",
        "log_date": today().isoformat(),
        "name": "Chicken and rice",
        "protein_g": 30,
        "carbs_g": 50,
        "fat_g": 10,
        "calories": 410,
        "kcal_source": "computed",
    }
    body.update(overrides)
    return body


def food_body(**overrides: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "name": "Greek yoghurt",
        "ref_amount": 100,
        "ref_unit": "g",
        "calories": 97,
        "protein_g": 9,
        "carbs_g": 4,
        "fat_g": 5,
        "kcal_source": "manual",
    }
    body.update(overrides)
    return body


async def log(client: AsyncClient, headers: Headers, **overrides: Any) -> dict[str, Any]:
    response = await client.post("/nutrition/log", headers=headers, json=entry_body(**overrides))
    assert response.status_code == 201, response.text
    result: dict[str, Any] = response.json()
    return result


async def day(client: AsyncClient, headers: Headers, on: date | None = None) -> dict[str, Any]:
    response = await client.get(
        "/nutrition/log", headers=headers, params={"date": (on or today()).isoformat()}
    )
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()
    return result


async def set_goals(client: AsyncClient, headers: Headers, calories: int, protein: int) -> None:
    response = await client.patch(
        "/nutrition/goals",
        headers=headers,
        json={"calorie_goal": calories, "protein_goal_g": protein},
    )
    assert response.status_code == 200, response.text


# ───────────────────────── saved foods ─────────────────────────


class TestSavedFoods:
    async def test_saving_the_same_food_twice_returns_the_first(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        first = await client.post("/nutrition/foods", headers=auth_headers, json=food_body())
        again = await client.post("/nutrition/foods", headers=auth_headers, json=food_body())

        assert first.status_code == 201
        assert again.status_code == 200
        assert again.json()["id"] == first.json()["id"]
        listing = await client.get("/nutrition/foods", headers=auth_headers)
        assert len(listing.json()) == 1

    async def test_search_ignores_accents_case_and_matches_substrings(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        for name in ("Göğüs fileto", "Greek yoghurt", "Pirinç pilavı"):
            await client.post("/nutrition/foods", headers=auth_headers, json=food_body(name=name))

        async def search(q: str) -> list[str]:
            response = await client.get("/nutrition/foods", headers=auth_headers, params={"q": q})
            return [food["name"] for food in response.json()]

        assert await search("gogus") == ["Göğüs fileto"]
        assert await search("YOGHURT") == ["Greek yoghurt"]
        assert await search("pirinc") == ["Pirinç pilavı"]
        assert await search("ilav") == ["Pirinç pilavı"]
        assert await search("zzz") == []

    async def test_search_does_not_treat_percent_or_underscore_as_wildcards(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        await client.post("/nutrition/foods", headers=auth_headers, json=food_body(name="Oat milk"))

        for needle in ("%", "_", "o%k"):
            response = await client.get(
                "/nutrition/foods", headers=auth_headers, params={"q": needle}
            )
            assert response.json() == [], needle

    async def test_favorites_filter_and_toggle(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        plain = await client.post("/nutrition/foods", headers=auth_headers, json=food_body())
        star = await client.post(
            "/nutrition/foods", headers=auth_headers, json=food_body(name="Oats", is_favorite=True)
        )

        only = await client.get("/nutrition/foods", headers=auth_headers, params={"favorite": True})
        assert [f["id"] for f in only.json()] == [star.json()["id"]]

        flipped = await client.patch(
            f"/nutrition/foods/{plain.json()['id']}",
            headers=auth_headers,
            json={"is_favorite": True},
        )
        assert flipped.json()["is_favorite"] is True
        only = await client.get("/nutrition/foods", headers=auth_headers, params={"favorite": True})
        assert len(only.json()) == 2

    async def test_unknown_nutrients_stay_null_and_zero_stays_zero(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        response = await client.post(
            "/nutrition/foods",
            headers=auth_headers,
            json={"name": "Water", "ref_amount": 100, "ref_unit": "ml", "calories": 0, "salt_g": 0},
        )

        food = response.json()
        assert food["calories"] == 0 and food["salt_g"] == 0
        assert food["fiber_g"] is None and food["protein_g"] is None

    async def test_editing_a_food_to_match_another_is_refused(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        await client.post("/nutrition/foods", headers=auth_headers, json=food_body())
        other = await client.post(
            "/nutrition/foods", headers=auth_headers, json=food_body(name="Skyr")
        )

        response = await client.patch(
            f"/nutrition/foods/{other.json()['id']}",
            headers=auth_headers,
            json={"name": "Greek yoghurt"},
        )

        assert response.status_code == 409

    async def test_deleting_a_food_leaves_logged_entries_untouched(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        food = (
            await client.post("/nutrition/foods", headers=auth_headers, json=food_body())
        ).json()
        entry = await log(
            client,
            auth_headers,
            user_food_id=food["id"],
            name=None,
            amount=200,
            unit="g",
            calories=194,
            protein_g=18,
            carbs_g=8,
            fat_g=10,
            kcal_source="manual",
        )
        assert entry["user_food_id"] == food["id"] and entry["name"] == "Greek yoghurt"

        deleted = await client.delete(f"/nutrition/foods/{food['id']}", headers=auth_headers)

        assert deleted.status_code == 204
        after = (await day(client, auth_headers))["meals"][0]["entries"][0]
        assert after["user_food_id"] is None
        assert (
            after["calories"] == 194
            and after["protein_g"] == 18
            and after["name"] == "Greek yoghurt"
        )

    async def test_editing_a_food_does_not_rewrite_past_entries(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        food = (
            await client.post("/nutrition/foods", headers=auth_headers, json=food_body())
        ).json()
        await log(
            client,
            auth_headers,
            user_food_id=food["id"],
            name=None,
            amount=100,
            unit="g",
            calories=97,
            protein_g=9,
            carbs_g=4,
            fat_g=5,
            kcal_source="manual",
        )

        await client.patch(
            f"/nutrition/foods/{food['id']}",
            headers=auth_headers,
            json={"calories": 500, "protein_g": 50},
        )

        entry = (await day(client, auth_headers))["meals"][0]["entries"][0]
        assert entry["calories"] == 97 and entry["protein_g"] == 9

    async def test_another_account_cannot_see_edit_or_delete_a_food(
        self, client: AsyncClient, auth_headers: Headers, other_auth_headers: Headers
    ) -> None:
        food = (
            await client.post("/nutrition/foods", headers=auth_headers, json=food_body())
        ).json()

        listing = await client.get("/nutrition/foods", headers=other_auth_headers)
        patch = await client.patch(
            f"/nutrition/foods/{food['id']}", headers=other_auth_headers, json={"name": "Mine now"}
        )
        delete = await client.delete(f"/nutrition/foods/{food['id']}", headers=other_auth_headers)

        assert listing.json() == []
        assert patch.status_code == 404 and delete.status_code == 404
        still = await client.get("/nutrition/foods", headers=auth_headers)
        assert still.json()[0]["name"] == "Greek yoghurt"

    async def test_requires_authentication(self, client: AsyncClient) -> None:
        assert (await client.get("/nutrition/foods")).status_code == 401
        assert (
            await client.get("/nutrition/log", params={"date": "2026-01-01"})
        ).status_code == 401


# ───────────────────────── logging an entry ─────────────────────────


class TestCreateEntry:
    async def test_stores_a_snapshot_and_reports_it_back(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        entry = await log(client, auth_headers, amount=250, unit="g")

        assert entry["calories"] == 410 and entry["kcal_source"] == "computed"
        assert entry["amount"] == 250 and entry["unit"] == "g"
        assert entry["meal"] == "lunch" and entry["eaten_at"] is None

    async def test_unknown_is_not_zero(self, client: AsyncClient, auth_headers: Headers) -> None:
        entry = await log(client, auth_headers, salt_g=0)

        assert entry["salt_g"] == 0
        assert (
            entry["fiber_g"] is None
            and entry["sugar_g"] is None
            and entry["saturated_fat_g"] is None
        )

    @pytest.mark.parametrize(
        ("overrides", "accepted"),
        [
            (
                {
                    "calories": None,
                    "kcal_source": None,
                    "protein_g": None,
                    "carbs_g": None,
                    "fat_g": None,
                },
                False,
            ),
            (
                {
                    "calories": 0,
                    "kcal_source": "manual",
                    "protein_g": None,
                    "carbs_g": None,
                    "fat_g": None,
                },
                False,
            ),
            (
                {
                    "calories": 120,
                    "kcal_source": "manual",
                    "protein_g": None,
                    "carbs_g": None,
                    "fat_g": None,
                },
                True,
            ),
            (
                {
                    "calories": None,
                    "kcal_source": None,
                    "protein_g": 12,
                    "carbs_g": None,
                    "fat_g": None,
                },
                True,
            ),
            # A known zero macro is still "at least one macro": water, black coffee.
            (
                {
                    "calories": 0,
                    "kcal_source": "manual",
                    "protein_g": 0,
                    "carbs_g": None,
                    "fat_g": None,
                },
                True,
            ),
        ],
    )
    async def test_calorie_eligibility_for_a_new_submission(
        self, client: AsyncClient, auth_headers: Headers, overrides: dict[str, Any], accepted: bool
    ) -> None:
        response = await client.post(
            "/nutrition/log", headers=auth_headers, json=entry_body(**overrides)
        )

        assert response.status_code == (201 if accepted else 422), response.text

    @pytest.mark.parametrize(
        "overrides",
        [
            {"saturated_fat_g": 11},  # more than the 10 g of fat
            {"sugar_g": 51},  # more than the 50 g of carbohydrate
            {"protein_g": -1},
            {"calories": 100_001},
            {"amount": 100},  # amount without unit
            {"unit": "g"},  # unit without amount
            {"amount": 0, "unit": "g"},
            {"kcal_source": "computed", "calories": 300},  # not what 4/4/9 gives
            # With fat unknown the estimate is 320, so 410 is not a computed figure.
            {"kcal_source": "computed", "fat_g": None, "calories": 410},
            {"kcal_source": "computed", "protein_g": None, "carbs_g": None, "fat_g": None},
            {"name": "two\nlines"},
            {"name": "x" * 81},
            {"meal": "brunch"},
            {"unit": "cup", "amount": 1},
        ],
    )
    async def test_rejects_inconsistent_input(
        self, client: AsyncClient, auth_headers: Headers, overrides: dict[str, Any]
    ) -> None:
        response = await client.post(
            "/nutrition/log", headers=auth_headers, json=entry_body(**overrides)
        )

        assert response.status_code == 422, response.text

    async def test_a_typed_calorie_figure_is_kept_as_manual(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        entry = await log(client, auth_headers, calories=520, kcal_source="manual")

        assert entry["calories"] == 520 and entry["kcal_source"] == "manual"

    async def test_an_estimate_from_some_macros_keeps_the_others_unknown(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        entry = await log(client, auth_headers, fat_g=None, calories=320)

        assert entry["kcal_source"] == "computed" and entry["calories"] == 320
        assert entry["fat_g"] is None and entry["protein_g"] == 30

    async def test_saves_the_food_in_the_same_request(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        saved = food_body(
            name="Granola",
            ref_unit="serving",
            ref_amount=1,
            calories=410,
            protein_g=30,
            carbs_g=50,
            fat_g=10,
            kcal_source="computed",
        )

        first = await log(
            client, auth_headers, save_food=saved, name="Granola", amount=1, unit="serving"
        )
        again = await log(
            client,
            auth_headers,
            save_food=saved,
            name="Granola",
            amount=2,
            unit="serving",
            calories=820,
            protein_g=60,
            carbs_g=100,
            fat_g=20,
        )

        foods = (await client.get("/nutrition/foods", headers=auth_headers)).json()
        assert len(foods) == 1
        assert first["user_food_id"] == again["user_food_id"] == foods[0]["id"]
        assert foods[0]["last_amount"] == 2

    async def test_cannot_link_another_accounts_food(
        self, client: AsyncClient, auth_headers: Headers, other_auth_headers: Headers
    ) -> None:
        foreign = (
            await client.post("/nutrition/foods", headers=other_auth_headers, json=food_body())
        ).json()

        response = await client.post(
            "/nutrition/log", headers=auth_headers, json=entry_body(user_food_id=foreign["id"])
        )

        assert response.status_code == 404
        assert (await day(client, auth_headers))["entry_count"] == 0


class TestDiaryDay:
    async def test_log_date_alone_never_invents_a_time(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        backfilled = today() - timedelta(days=9)

        entry = await log(client, auth_headers, log_date=backfilled.isoformat())

        assert entry["log_date"] == backfilled.isoformat()
        assert entry["eaten_at"] is None

    async def test_eaten_at_is_read_in_the_account_timezone(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        # 01:00 Monday in Istanbul (UTC+3) is 22:00 Sunday UTC.
        monday = today() - timedelta(days=today().weekday())
        local = datetime(monday.year, monday.month, monday.day, 1, 0, tzinfo=ISTANBUL)
        utc_instant = local.astimezone(UTC)
        assert utc_instant.date() == monday - timedelta(days=1)

        entry = await log(client, auth_headers, log_date=None, eaten_at=utc_instant.isoformat())

        assert entry["log_date"] == monday.isoformat()
        assert datetime.fromisoformat(entry["eaten_at"]) == utc_instant

    async def test_log_date_and_eaten_at_must_agree(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        instant = datetime(2026, 3, 2, 22, 30, tzinfo=UTC)  # 01:30 on 3 March in Istanbul

        agree = await client.post(
            "/nutrition/log",
            headers=auth_headers,
            json=entry_body(log_date="2026-03-03", eaten_at=instant.isoformat()),
        )
        clash = await client.post(
            "/nutrition/log",
            headers=auth_headers,
            json=entry_body(log_date="2026-03-02", eaten_at=instant.isoformat()),
        )

        assert agree.status_code == 201
        assert clash.status_code == 422 and "2026-03-03" in clash.text

    async def test_needs_a_day_and_a_timezone_aware_time(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        none = await client.post(
            "/nutrition/log", headers=auth_headers, json=entry_body(log_date=None)
        )
        naive = await client.post(
            "/nutrition/log",
            headers=auth_headers,
            json=entry_body(log_date=None, eaten_at="2026-03-03T01:30:00"),
        )

        assert none.status_code == 422 and naive.status_code == 422

    async def test_refuses_days_far_from_today(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        for offset in (-4000, 800):
            far = (today() + timedelta(days=offset)).isoformat()
            response = await client.post(
                "/nutrition/log", headers=auth_headers, json=entry_body(log_date=far)
            )
            assert response.status_code == 422, offset

    async def test_changing_the_account_timezone_does_not_move_logged_days(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        monday = today() - timedelta(days=today().weekday())
        local = datetime(monday.year, monday.month, monday.day, 1, 0, tzinfo=ISTANBUL)
        entry = await log(client, auth_headers, log_date=None, eaten_at=local.isoformat())

        await client.patch(
            "/users/me", headers=auth_headers, json={"timezone": "America/Los_Angeles"}
        )

        assert (await day(client, auth_headers, monday))["entry_count"] == 1
        assert (await day(client, auth_headers, monday - timedelta(days=1)))["entry_count"] == 0
        assert entry["log_date"] == monday.isoformat()


class TestReadingADay:
    async def test_groups_by_meal_in_order_with_totals(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        await log(
            client,
            auth_headers,
            meal="dinner",
            name="Soup",
            calories=100,
            protein_g=5,
            carbs_g=10,
            fat_g=4.44,
            kcal_source="manual",
        )
        await log(client, auth_headers, meal="breakfast", name="Oats")
        await log(
            client,
            auth_headers,
            meal="breakfast",
            name="Egg",
            calories=70,
            protein_g=6,
            carbs_g=0.5,
            fat_g=5,
            kcal_source="manual",
        )

        result = await day(client, auth_headers)

        assert [g["meal"] for g in result["meals"]] == ["breakfast", "dinner"]
        breakfast = result["meals"][0]
        assert [e["name"] for e in breakfast["entries"]] == ["Oats", "Egg"]
        assert breakfast["totals"]["calories"] == 480
        assert breakfast["totals"]["carbs_g"] == 50.5
        assert result["totals"]["calories"] == 580 and result["entry_count"] == 3

    async def test_a_nutrient_unknown_in_any_entry_makes_that_total_unknown(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        await log(client, auth_headers)
        await log(
            client,
            auth_headers,
            calories=120,
            kcal_source="manual",
            protein_g=None,
            carbs_g=None,
            fat_g=None,
            name="Label only",
        )

        totals = (await day(client, auth_headers))["totals"]

        assert totals["calories"] == 530
        assert totals["protein_g"] is None and totals["carbs_g"] is None

    async def test_an_empty_day_has_zero_totals_not_unknown(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        result = await day(client, auth_headers)

        assert result["meals"] == [] and result["entry_count"] == 0
        assert result["totals"] == {"calories": 0, "protein_g": 0, "carbs_g": 0, "fat_g": 0}

    async def test_other_accounts_entries_are_invisible(
        self, client: AsyncClient, auth_headers: Headers, other_auth_headers: Headers
    ) -> None:
        await log(client, auth_headers)

        assert (await day(client, other_auth_headers))["entry_count"] == 0


class TestDayGoals:
    async def test_the_first_entry_of_today_freezes_todays_goals(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        await set_goals(client, auth_headers, 2400, 180)
        await log(client, auth_headers)
        await set_goals(client, auth_headers, 2000, 150)

        result = await day(client, auth_headers)

        assert result["goals"] == {
            "calorie_goal": 2400,
            "protein_goal_g": 180,
            "carb_goal_g": None,
            "fat_goal_g": None,
            "source": "snapshot",
        }

    async def test_a_day_without_a_snapshot_reads_the_current_goals(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        await set_goals(client, auth_headers, 2200, 160)
        past = today() - timedelta(days=5)
        await log(client, auth_headers, log_date=past.isoformat())

        goals = (await day(client, auth_headers, past))["goals"]

        assert goals["source"] == "current" and goals["calorie_goal"] == 2200

    async def test_no_goals_anywhere_is_none(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        await log(client, auth_headers)

        assert (await day(client, auth_headers))["goals"]["source"] == "none"

    async def test_the_snapshot_goes_when_the_last_entry_of_the_day_does(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        await set_goals(client, auth_headers, 2400, 180)
        first = await log(client, auth_headers)
        second = await log(client, auth_headers)
        assert await db.scalar(select(func.count()).select_from(FoodDayGoals)) == 1

        await client.delete(f"/nutrition/log/{first['id']}", headers=auth_headers)
        assert await db.scalar(select(func.count()).select_from(FoodDayGoals)) == 1
        await client.delete(f"/nutrition/log/{second['id']}", headers=auth_headers)

        assert await db.scalar(select(func.count()).select_from(FoodDayGoals)) == 0

    async def test_history_lists_days_newest_first_with_only_recorded_goals(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        await set_goals(client, auth_headers, 2400, 180)
        await log(client, auth_headers)
        await log(client, auth_headers, log_date=(today() - timedelta(days=3)).isoformat())
        await log(client, auth_headers, log_date=(today() - timedelta(days=8)).isoformat())

        page = (
            await client.get("/nutrition/log/history", headers=auth_headers, params={"limit": 2})
        ).json()

        assert [d["date"] for d in page["days"]] == [
            today().isoformat(),
            (today() - timedelta(days=3)).isoformat(),
        ]
        assert page["days"][0]["goals"]["source"] == "snapshot"
        assert page["days"][1]["goals"]["source"] == "none"  # never borrows today's goals
        rest = (
            await client.get(
                "/nutrition/log/history",
                headers=auth_headers,
                params={"before": page["next_before"]},
            )
        ).json()
        assert [d["date"] for d in rest["days"]] == [(today() - timedelta(days=8)).isoformat()]
        assert rest["next_before"] is None


# ───────────────────────── idempotency ─────────────────────────


class TestIdempotentCreate:
    async def test_a_retried_request_returns_the_same_entry_once(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        body = entry_body()

        first = await client.post("/nutrition/log", headers=auth_headers, json=body)
        retry = await client.post("/nutrition/log", headers=auth_headers, json=body)

        assert first.status_code == 201 and retry.status_code == 200
        assert retry.json()["id"] == first.json()["id"]
        assert await db.scalar(select(func.count()).select_from(FoodLogEntry)) == 1

    async def test_the_same_request_id_with_other_details_is_a_conflict(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        body = entry_body()
        await client.post("/nutrition/log", headers=auth_headers, json=body)

        changed = await client.post(
            "/nutrition/log", headers=auth_headers, json={**body, "meal": "dinner"}
        )

        assert changed.status_code == 409

    async def test_a_delayed_retry_after_delete_does_not_bring_the_entry_back(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        body = entry_body()
        created = (await client.post("/nutrition/log", headers=auth_headers, json=body)).json()
        await client.delete(f"/nutrition/log/{created['id']}", headers=auth_headers)

        retry = await client.post("/nutrition/log", headers=auth_headers, json=body)

        assert retry.status_code == 410
        assert retry.json()["code"] == "food_entry_deleted"
        assert await db.scalar(select(func.count()).select_from(FoodLogEntry)) == 0
        assert await db.scalar(select(func.count()).select_from(FoodLogRequest)) == 1

    async def test_a_rejected_request_does_not_burn_its_request_id(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        request_id = str(uuid4())
        bad = await client.post(
            "/nutrition/log",
            headers=auth_headers,
            json=entry_body(request_id=request_id, user_food_id=str(uuid4())),
        )
        good = await client.post(
            "/nutrition/log", headers=auth_headers, json=entry_body(request_id=request_id)
        )

        assert bad.status_code == 404 and good.status_code == 201
        assert await db.scalar(select(func.count()).select_from(FoodLogRequest)) == 1

    async def test_request_ids_are_per_account(
        self, client: AsyncClient, auth_headers: Headers, other_auth_headers: Headers
    ) -> None:
        body = entry_body()

        mine = await client.post("/nutrition/log", headers=auth_headers, json=body)
        theirs = await client.post("/nutrition/log", headers=other_auth_headers, json=body)

        assert mine.status_code == 201 and theirs.status_code == 201
        assert mine.json()["id"] != theirs.json()["id"]


# ───────────────────────── editing and deleting ─────────────────────────


class TestEditEntry:
    async def test_edits_name_meal_macros_and_calories_together(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        entry = await log(client, auth_headers)

        response = await client.patch(
            f"/nutrition/log/{entry['id']}",
            headers=auth_headers,
            json={
                "name": "Chicken, no rice",
                "meal": "dinner",
                "protein_g": 45,
                "carbs_g": 2,
                "fat_g": 8,
                "calories": 260,
                "kcal_source": "computed",
            },
        )

        assert response.status_code == 200, response.text
        edited = response.json()
        assert edited["meal"] == "dinner" and edited["name"] == "Chicken, no rice"
        assert edited["protein_g"] == 45 and edited["calories"] == 260
        assert edited["user_food_id"] == entry["user_food_id"]

    async def test_a_typed_calorie_figure_becomes_manual(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        entry = await log(client, auth_headers)

        edited = (
            await client.patch(
                f"/nutrition/log/{entry['id']}", headers=auth_headers, json={"calories": 500}
            )
        ).json()

        assert edited["calories"] == 500 and edited["kcal_source"] == "manual"

    async def test_changing_macros_alone_cannot_leave_a_stale_computed_figure(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        entry = await log(client, auth_headers)

        response = await client.patch(
            f"/nutrition/log/{entry['id']}", headers=auth_headers, json={"protein_g": 99}
        )

        assert response.status_code == 422

    async def test_clearing_a_nutrient_makes_it_unknown_not_zero(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        entry = await log(client, auth_headers, fiber_g=4)

        edited = (
            await client.patch(
                f"/nutrition/log/{entry['id']}", headers=auth_headers, json={"fiber_g": None}
            )
        ).json()

        assert edited["fiber_g"] is None

    async def test_an_older_zero_calorie_entry_can_still_be_moved_but_not_re_submitted_empty(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        user_id = await db.scalar(select(User.id))
        legacy = FoodLogEntry(
            user_id=user_id, log_date=today(), meal="snack", name="Old", calories=Decimal(0)
        )
        db.add(legacy)
        await db.commit()

        listed = await day(client, auth_headers)
        moved = await client.patch(
            f"/nutrition/log/{legacy.id}", headers=auth_headers, json={"meal": "lunch"}
        )
        emptied = await client.patch(
            f"/nutrition/log/{legacy.id}", headers=auth_headers, json={"calories": 0}
        )
        refilled = await client.patch(
            f"/nutrition/log/{legacy.id}", headers=auth_headers, json={"calories": 90}
        )

        assert listed["meals"][0]["entries"][0]["calories"] == 0
        assert moved.status_code == 200 and moved.json()["meal"] == "lunch"
        assert emptied.status_code == 422
        assert refilled.status_code == 200

    async def test_moving_to_another_day_drops_the_time_and_moves_the_snapshot(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        await set_goals(client, auth_headers, 2400, 180)
        entry = await log(
            client, auth_headers, log_date=None, eaten_at=datetime.now(UTC).isoformat()
        )
        assert entry["eaten_at"] is not None
        tomorrow = (today() + timedelta(days=1)).isoformat()

        moved = (
            await client.patch(
                f"/nutrition/log/{entry['id']}", headers=auth_headers, json={"log_date": tomorrow}
            )
        ).json()

        assert moved["log_date"] == tomorrow and moved["eaten_at"] is None
        assert await db.scalar(select(func.count()).select_from(FoodDayGoals)) == 0

    @pytest.mark.parametrize(
        "patch",
        [
            {"meal": None},
            {"log_date": None},
            {"saturated_fat_g": 99},
            {"amount": 5},
            {"unit": "ml"},
        ],
    )
    async def test_rejects_bad_edits(
        self, client: AsyncClient, auth_headers: Headers, patch: dict[str, Any]
    ) -> None:
        entry = await log(client, auth_headers)

        response = await client.patch(
            f"/nutrition/log/{entry['id']}", headers=auth_headers, json=patch
        )

        assert response.status_code == 422, response.text

    async def test_another_account_cannot_edit_delete_or_copy_an_entry(
        self, client: AsyncClient, auth_headers: Headers, other_auth_headers: Headers
    ) -> None:
        entry = await log(client, auth_headers)
        url = f"/nutrition/log/{entry['id']}"

        patch = await client.patch(url, headers=other_auth_headers, json={"meal": "snack"})
        delete = await client.delete(url, headers=other_auth_headers)
        copy = await client.post(
            f"{url}/copy",
            headers=other_auth_headers,
            json={"request_id": str(uuid4()), "target_date": today().isoformat()},
        )

        assert (patch.status_code, delete.status_code, copy.status_code) == (404, 404, 404)
        assert (await day(client, auth_headers))["meals"][0]["entries"][0]["meal"] == "lunch"

    async def test_deleting_twice_is_not_found_the_second_time(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        entry = await log(client, auth_headers)

        first = await client.delete(f"/nutrition/log/{entry['id']}", headers=auth_headers)
        second = await client.delete(f"/nutrition/log/{entry['id']}", headers=auth_headers)

        assert first.status_code == 204 and second.status_code == 404


# ───────────────────────── copy and repeat ─────────────────────────


class TestCopyAndRepeat:
    async def test_copy_to_tomorrow_keeps_the_numbers_and_invents_no_time(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        entry = await log(
            client,
            auth_headers,
            log_date=None,
            eaten_at=datetime.now(UTC).isoformat(),
            amount=300,
            unit="g",
            fiber_g=3,
        )
        tomorrow = (today() + timedelta(days=1)).isoformat()

        response = await client.post(
            f"/nutrition/log/{entry['id']}/copy",
            headers=auth_headers,
            json={"request_id": str(uuid4()), "target_date": tomorrow},
        )

        assert response.status_code == 201, response.text
        copy = response.json()
        assert copy["id"] != entry["id"] and copy["log_date"] == tomorrow
        assert copy["eaten_at"] is None and copy["meal"] == "lunch"
        for field in ("calories", "protein_g", "fiber_g", "amount", "unit", "name", "kcal_source"):
            assert copy[field] == entry[field], field
        assert (await day(client, auth_headers))["entry_count"] == 1

    async def test_copy_is_idempotent_and_a_retry_after_delete_stays_deleted(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        entry = await log(client, auth_headers)
        body = {
            "request_id": str(uuid4()),
            "target_date": (today() + timedelta(days=1)).isoformat(),
        }
        url = f"/nutrition/log/{entry['id']}/copy"

        first = await client.post(url, headers=auth_headers, json=body)
        retry = await client.post(url, headers=auth_headers, json=body)
        await client.delete(f"/nutrition/log/{first.json()['id']}", headers=auth_headers)
        late = await client.post(url, headers=auth_headers, json=body)

        assert (first.status_code, retry.status_code, late.status_code) == (201, 200, 410)
        assert retry.json()["id"] == first.json()["id"]
        assert (await day(client, auth_headers, today() + timedelta(days=1)))["entry_count"] == 0

    async def test_repeat_copies_a_whole_meal_in_order_or_nothing(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        yesterday = (today() - timedelta(days=1)).isoformat()
        for name in ("Oats", "Banana", "Coffee"):
            await log(client, auth_headers, log_date=yesterday, meal="breakfast", name=name)
        await log(client, auth_headers, log_date=yesterday, meal="dinner", name="Soup")
        body = {
            "request_id": str(uuid4()),
            "source_date": yesterday,
            "source_meal": "breakfast",
            "target_date": today().isoformat(),
        }

        response = await client.post("/nutrition/log/repeat", headers=auth_headers, json=body)

        assert response.status_code == 201, response.text
        assert [e["name"] for e in response.json()] == ["Oats", "Banana", "Coffee"]
        meals = (await day(client, auth_headers))["meals"]
        assert [g["meal"] for g in meals] == ["breakfast"]
        assert [e["name"] for e in meals[0]["entries"]] == ["Oats", "Banana", "Coffee"]
        assert all(e["eaten_at"] is None for e in meals[0]["entries"])

        retry = await client.post("/nutrition/log/repeat", headers=auth_headers, json=body)
        assert retry.status_code == 200
        assert [e["id"] for e in retry.json()] == [e["id"] for e in response.json()]
        assert (await day(client, auth_headers))["entry_count"] == 3

    async def test_repeat_can_target_another_meal(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        yesterday = (today() - timedelta(days=1)).isoformat()
        await log(client, auth_headers, log_date=yesterday, meal="lunch", name="Wrap")

        response = await client.post(
            "/nutrition/log/repeat",
            headers=auth_headers,
            json={
                "request_id": str(uuid4()),
                "source_date": yesterday,
                "source_meal": "lunch",
                "target_date": today().isoformat(),
                "target_meal": "dinner",
            },
        )

        assert [e["meal"] for e in response.json()] == ["dinner"]

    async def test_repeat_of_an_empty_meal_is_not_found_and_leaves_no_receipt(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        body = {
            "request_id": str(uuid4()),
            "source_date": today().isoformat(),
            "source_meal": "snack",
            "target_date": today().isoformat(),
        }

        first = await client.post("/nutrition/log/repeat", headers=auth_headers, json=body)
        await log(client, auth_headers, meal="snack")
        second = await client.post("/nutrition/log/repeat", headers=auth_headers, json=body)

        assert first.status_code == 404 and second.status_code == 201
        # Only the successful attempt left a receipt; the refused one rolled back with it.
        repeats = select(func.count()).select_from(FoodLogRequest)
        assert await db.scalar(repeats.where(FoodLogRequest.kind == "repeat")) == 1

    async def test_repeat_that_cannot_be_applied_creates_nothing(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        await log(client, auth_headers, meal="snack")

        response = await client.post(
            "/nutrition/log/repeat",
            headers=auth_headers,
            json={
                "request_id": str(uuid4()),
                "source_date": today().isoformat(),
                "source_meal": "snack",
                "target_date": "2999-01-01",
            },
        )

        assert response.status_code == 422
        assert await db.scalar(select(func.count()).select_from(FoodLogEntry)) == 1
        assert await db.scalar(select(func.count()).select_from(FoodLogRequest)) == 1

    async def test_repeat_never_reads_another_accounts_meal(
        self, client: AsyncClient, auth_headers: Headers, other_auth_headers: Headers
    ) -> None:
        await log(client, auth_headers, meal="lunch")

        response = await client.post(
            "/nutrition/log/repeat",
            headers=other_auth_headers,
            json={
                "request_id": str(uuid4()),
                "source_date": today().isoformat(),
                "source_meal": "lunch",
                "target_date": today().isoformat(),
            },
        )

        assert response.status_code == 404


class TestRecentFoods:
    async def test_lists_each_food_once_with_the_amount_of_its_last_use(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        food = (
            await client.post(
                "/nutrition/foods", headers=auth_headers, json=food_body(is_favorite=True)
            )
        ).json()
        base = {"user_food_id": food["id"], "name": None, "unit": "g", "kcal_source": "manual"}
        await log(
            client,
            auth_headers,
            **base,
            amount=100,
            calories=97,
            protein_g=9,
            carbs_g=4,
            fat_g=5,
            log_date=(today() - timedelta(days=2)).isoformat(),
        )
        await log(
            client,
            auth_headers,
            **base,
            amount=250,
            calories=243,
            protein_g=23,
            carbs_g=10,
            fat_g=13,
        )
        await log(
            client,
            auth_headers,
            name="Toast",
            amount=1,
            unit="serving",
            calories=80,
            protein_g=3,
            carbs_g=14,
            fat_g=1,
            kcal_source="manual",
        )

        recent = (await client.get("/nutrition/foods/recent", headers=auth_headers)).json()

        by_name = {r["name"]: r for r in recent}
        assert len(recent) == 2
        assert (
            by_name["Greek yoghurt"]["amount"] == 250
            and by_name["Greek yoghurt"]["calories"] == 243
        )
        assert by_name["Greek yoghurt"]["is_favorite"] is True
        assert by_name["Toast"]["is_favorite"] is False

    async def test_is_scoped_to_the_account(
        self, client: AsyncClient, auth_headers: Headers, other_auth_headers: Headers
    ) -> None:
        await log(client, auth_headers)

        assert (
            await client.get("/nutrition/foods/recent", headers=other_auth_headers)
        ).json() == []


# ───────────────────────── device transfer ─────────────────────────


def device_entry(ref: str, **overrides: Any) -> dict[str, Any]:
    entry: dict[str, Any] = {
        "source_ref": ref,
        "log_date": "2026-12-01",
        "time": "08:30",
        "meal": "breakfast",
        "name": "Oats",
        "amount": 1,
        "unit": "serving",
        "calories": 300,
        "protein_g": 10,
        "carbs_g": 50,
        "fat_g": 6,
        "kcal_source": None,
    }
    entry.update(overrides)
    return entry


class TestDeviceTransfer:
    async def test_stores_everything_and_reports_it(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        response = await client.post(
            "/nutrition/import",
            headers=auth_headers,
            json={
                "foods": [food_body(is_favorite=True)],
                "entries": [
                    device_entry("a"),
                    device_entry("b", time=None, name="Rice", meal=None),
                ],
                "day_goals": [
                    {"log_date": "2026-12-01", "calorie_goal": 2400, "protein_goal_g": 180}
                ],
            },
        )

        assert response.status_code == 200, response.text
        result = response.json()
        assert result["persisted"] is True
        assert (
            result["entries_created"],
            result["foods_created"],
            result["day_goals_created"],
        ) == (2, 1, 1)
        stored = await day(client, auth_headers, date(2026, 12, 1))
        assert stored["entry_count"] == 2
        assert [g["meal"] for g in stored["meals"]] == ["breakfast", None]
        assert stored["goals"]["source"] == "snapshot" and stored["goals"]["calorie_goal"] == 2400
        foods = (
            await client.get("/nutrition/foods", headers=auth_headers, params={"favorite": True})
        ).json()
        assert len(foods) == 1

    async def test_running_it_twice_changes_nothing(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        payload = {
            "foods": [food_body()],
            "entries": [device_entry("a"), device_entry("b", name="Rice")],
            "day_goals": [{"log_date": "2026-12-01", "calorie_goal": 2400}],
        }
        await client.post("/nutrition/import", headers=auth_headers, json=payload)

        again = (await client.post("/nutrition/import", headers=auth_headers, json=payload)).json()

        assert again["persisted"] is True
        assert (again["entries_created"], again["entries_unchanged"]) == (0, 2)
        assert (again["foods_created"], again["foods_matched"]) == (0, 1)
        assert (again["day_goals_created"], again["day_goals_kept"]) == (0, 1)
        assert await db.scalar(select(func.count()).select_from(FoodLogEntry)) == 2

    async def test_the_server_keeps_its_own_version_when_content_differs(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        await client.post(
            "/nutrition/import", headers=auth_headers, json={"entries": [device_entry("a")]}
        )
        stored = (await day(client, auth_headers, date(2026, 12, 1)))["meals"][0]["entries"][0]
        await client.patch(
            f"/nutrition/log/{stored['id']}", headers=auth_headers, json={"name": "Porridge"}
        )

        result = (
            await client.post(
                "/nutrition/import",
                headers=auth_headers,
                json={"entries": [device_entry("a", calories=999, carbs_g=150)]},
            )
        ).json()

        assert result["entries_conflicting"] == ["a"] and result["entries_created"] == 0
        kept = (await day(client, auth_headers, date(2026, 12, 1)))["meals"][0]["entries"][0]
        assert kept["name"] == "Porridge" and kept["calories"] == 300

    async def test_an_old_zero_calorie_entry_arrives(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        result = (
            await client.post(
                "/nutrition/import",
                headers=auth_headers,
                json={
                    "entries": [
                        device_entry(
                            "z", calories=0, protein_g=None, carbs_g=None, fat_g=None, name="Water"
                        )
                    ]
                },
            )
        ).json()

        assert result["entries_created"] == 1
        stored = (await day(client, auth_headers, date(2026, 12, 1)))["meals"][0]["entries"][0]
        assert stored["calories"] == 0 and stored["protein_g"] is None

    async def test_figures_the_old_journal_never_checked_are_cleared_not_fatal(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        result = (
            await client.post(
                "/nutrition/import",
                headers=auth_headers,
                json={
                    "entries": [
                        device_entry(
                            "odd",
                            saturated_fat_g=20,
                            sugar_g=80,
                            kcal_source="computed",
                            calories=999,
                        )
                    ]
                },
            )
        ).json()

        assert result["entries_created"] == 1 and result["entries_adjusted"] == 1
        stored = (await day(client, auth_headers, date(2026, 12, 1)))["meals"][0]["entries"][0]
        assert stored["saturated_fat_g"] is None and stored["sugar_g"] is None
        assert stored["calories"] == 999 and stored["kcal_source"] == "manual"

    async def test_a_recorded_clock_time_becomes_an_instant_in_the_account_timezone(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        await client.post(
            "/nutrition/import",
            headers=auth_headers,
            json={"entries": [device_entry("t"), device_entry("n", time=None, name="No time")]},
        )

        entries = (await day(client, auth_headers, date(2026, 12, 1)))["meals"][0]["entries"]

        timed = next(e for e in entries if e["name"] == "Oats")
        untimed = next(e for e in entries if e["name"] == "No time")
        assert datetime.fromisoformat(timed["eaten_at"]) == datetime(2026, 12, 1, 5, 30, tzinfo=UTC)
        assert untimed["eaten_at"] is None

    async def test_an_existing_day_snapshot_is_never_replaced(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        first = {
            "day_goals": [{"log_date": "2026-12-01", "calorie_goal": 2400}],
            "entries": [device_entry("a")],
        }
        await client.post("/nutrition/import", headers=auth_headers, json=first)

        again = (
            await client.post(
                "/nutrition/import",
                headers=auth_headers,
                json={"day_goals": [{"log_date": "2026-12-01", "calorie_goal": 1800}]},
            )
        ).json()

        assert again["day_goals_kept"] == 1
        goals = (await day(client, auth_headers, date(2026, 12, 1)))["goals"]
        assert goals["calorie_goal"] == 2400

    async def test_a_favorite_stays_a_favorite_when_the_food_already_exists(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        await client.post("/nutrition/foods", headers=auth_headers, json=food_body())

        result = (
            await client.post(
                "/nutrition/import",
                headers=auth_headers,
                json={"foods": [food_body(is_favorite=True)]},
            )
        ).json()

        assert (result["foods_created"], result["foods_matched"]) == (0, 1)
        foods = (await client.get("/nutrition/foods", headers=auth_headers)).json()
        assert len(foods) == 1 and foods[0]["is_favorite"] is True

    async def test_a_food_with_the_same_name_but_other_numbers_is_kept_separately(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        await client.post("/nutrition/foods", headers=auth_headers, json=food_body())

        await client.post(
            "/nutrition/import", headers=auth_headers, json={"foods": [food_body(calories=120)]}
        )

        assert len((await client.get("/nutrition/foods", headers=auth_headers)).json()) == 2

    async def test_one_invalid_item_rejects_the_whole_chunk(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        response = await client.post(
            "/nutrition/import",
            headers=auth_headers,
            json={"entries": [device_entry("good"), device_entry("bad", protein_g=-5)]},
        )

        assert response.status_code == 422
        assert await db.scalar(select(func.count()).select_from(FoodLogEntry)) == 0

    async def test_the_same_source_ref_on_two_accounts_is_two_entries(
        self, client: AsyncClient, auth_headers: Headers, other_auth_headers: Headers
    ) -> None:
        payload = {"entries": [device_entry("shared-id")]}

        mine = (await client.post("/nutrition/import", headers=auth_headers, json=payload)).json()
        theirs = (
            await client.post("/nutrition/import", headers=other_auth_headers, json=payload)
        ).json()

        assert mine["entries_created"] == 1 and theirs["entries_created"] == 1
        assert (await day(client, auth_headers, date(2026, 12, 1)))["entry_count"] == 1
        assert (await day(client, other_auth_headers, date(2026, 12, 1)))["entry_count"] == 1

    async def test_chunks_are_limited(self, client: AsyncClient, auth_headers: Headers) -> None:
        entries = [device_entry(f"e{i}") for i in range(301)]

        response = await client.post(
            "/nutrition/import", headers=auth_headers, json={"entries": entries}
        )

        assert response.status_code == 422


class TestImportReceipts:
    """A device transfer is retried until the phone is sure; a retry must not undo the user."""

    async def _stored(self, client: AsyncClient, headers: Headers) -> list[dict[str, Any]]:
        meals = (await day(client, headers, date(2026, 12, 1)))["meals"]
        return [e for group in meals for e in group["entries"]]

    async def test_a_deleted_imported_entry_is_not_created_again_by_a_retry(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        payload = {"entries": [device_entry("a"), device_entry("b", name="Rice")]}
        first = (await client.post("/nutrition/import", headers=auth_headers, json=payload)).json()
        assert first["entries_created"] == 2
        oats = next(e for e in await self._stored(client, auth_headers) if e["name"] == "Oats")

        # The user deletes it; the phone never heard the answer and sends the chunk again.
        assert (
            await client.delete(f"/nutrition/log/{oats['id']}", headers=auth_headers)
        ).status_code == 204
        retry = (await client.post("/nutrition/import", headers=auth_headers, json=payload)).json()

        assert retry["persisted"] is True
        assert (retry["entries_created"], retry["entries_deleted"]) == (0, 1)
        assert retry["entries_unchanged"] == 1
        assert [e["name"] for e in await self._stored(client, auth_headers)] == ["Rice"]
        assert await db.scalar(select(func.count()).select_from(FoodLogEntry)) == 1
        # And it stays that way however often the transfer runs.
        for _ in range(3):
            again = (
                await client.post("/nutrition/import", headers=auth_headers, json=payload)
            ).json()
            assert (again["entries_created"], again["entries_deleted"]) == (0, 1)
        assert await db.scalar(select(func.count()).select_from(FoodLogEntry)) == 1

    async def test_an_entry_deleted_then_restored_by_undo_is_not_duplicated_by_a_retry(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        payload = {"entries": [device_entry("a")]}
        await client.post("/nutrition/import", headers=auth_headers, json=payload)
        stored = (await self._stored(client, auth_headers))[0]
        await client.delete(f"/nutrition/log/{stored['id']}", headers=auth_headers)
        # Undo recreates it as an ordinary new entry (it has no source_ref).
        await log(client, auth_headers, name="Oats", log_date="2026-12-01", meal="breakfast")

        await client.post("/nutrition/import", headers=auth_headers, json=payload)

        assert [e["name"] for e in await self._stored(client, auth_headers)] == ["Oats"]

    async def test_receipts_are_per_account(
        self, client: AsyncClient, auth_headers: Headers, other_auth_headers: Headers
    ) -> None:
        payload = {"entries": [device_entry("a")]}
        await client.post("/nutrition/import", headers=auth_headers, json=payload)
        mine = (await self._stored(client, auth_headers))[0]
        await client.delete(f"/nutrition/log/{mine['id']}", headers=auth_headers)

        theirs = (
            await client.post("/nutrition/import", headers=other_auth_headers, json=payload)
        ).json()

        assert (theirs["entries_created"], theirs["entries_deleted"]) == (1, 0)

    async def test_a_duplicate_reference_inside_one_chunk_is_stored_once(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        result = (
            await client.post(
                "/nutrition/import",
                headers=auth_headers,
                json={"entries": [device_entry("a"), device_entry("a")]},
            )
        ).json()

        assert result["entries_created"] == 1
        assert len(await self._stored(client, auth_headers)) == 1

    async def test_adjusted_is_reported_the_same_on_every_retry(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        payload = {"entries": [device_entry("a", fat_g=5, saturated_fat_g=9), device_entry("b")]}

        runs = [
            (await client.post("/nutrition/import", headers=auth_headers, json=payload)).json()
            for _ in range(3)
        ]

        assert [r["entries_adjusted"] for r in runs] == [1, 1, 1]
        assert [r["entries_created"] for r in runs] == [2, 0, 0]
        stored = next(e for e in await self._stored(client, auth_headers) if e["name"] == "Oats")
        assert stored["saturated_fat_g"] is None or stored["saturated_fat_g"] != 9

    async def test_the_phones_values_stay_recoverable_when_a_figure_was_cleared(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        await client.post(
            "/nutrition/import",
            headers=auth_headers,
            json={"entries": [device_entry("a", fat_g=5, saturated_fat_g=9)]},
        )

        archive = (await client.get("/nutrition/import/archive", headers=auth_headers)).json()

        assert len(archive["items"]) == 1
        item = archive["items"][0]
        assert (item["source_ref"], item["adjusted"], item["conflicted"]) == ("a", True, False)
        assert item["original"]["saturated_fat_g"] == 9
        assert item["entry_id"] is not None

    async def test_a_conflict_keeps_the_server_version_and_the_phones_original(
        self, client: AsyncClient, auth_headers: Headers
    ) -> None:
        await client.post(
            "/nutrition/import", headers=auth_headers, json={"entries": [device_entry("a")]}
        )
        stored = (await self._stored(client, auth_headers))[0]
        await client.patch(
            f"/nutrition/log/{stored['id']}", headers=auth_headers, json={"name": "Porridge"}
        )

        runs = [
            (
                await client.post(
                    "/nutrition/import",
                    headers=auth_headers,
                    json={"entries": [device_entry("a")]},
                )
            ).json()
            for _ in range(2)
        ]

        assert [r["entries_conflicting"] for r in runs] == [["a"], ["a"]]
        assert [e["name"] for e in await self._stored(client, auth_headers)] == ["Porridge"]
        archive = (await client.get("/nutrition/import/archive", headers=auth_headers)).json()
        item = archive["items"][0]
        assert item["conflicted"] is True and item["original"]["name"] == "Oats"
        assert item["entry_id"] == stored["id"]

    async def test_the_archive_lists_only_differences_and_survives_a_deletion(
        self, client: AsyncClient, auth_headers: Headers, other_auth_headers: Headers
    ) -> None:
        payload = {
            "entries": [
                device_entry("clean"),
                device_entry("odd", name="Odd", fat_g=5, saturated_fat_g=9),
            ]
        }
        await client.post("/nutrition/import", headers=auth_headers, json=payload)
        await client.post("/nutrition/import", headers=other_auth_headers, json=payload)
        odd = next(e for e in await self._stored(client, auth_headers) if e["name"] == "Odd")
        await client.delete(f"/nutrition/log/{odd['id']}", headers=auth_headers)

        archive = (await client.get("/nutrition/import/archive", headers=auth_headers)).json()

        assert [i["source_ref"] for i in archive["items"]] == ["odd"]
        assert archive["items"][0]["entry_id"] is None
        assert archive["items"][0]["original"]["saturated_fat_g"] == 9
        signed_out = await client.get("/nutrition/import/archive")
        assert signed_out.status_code in (401, 403)

    async def test_deleting_the_account_removes_its_receipts(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        from app.models import FoodImportReceipt

        await client.post(
            "/nutrition/import", headers=auth_headers, json={"entries": [device_entry("a")]}
        )
        assert await db.scalar(select(func.count()).select_from(FoodImportReceipt)) == 1

        await db.execute(text("DELETE FROM users"))
        await db.commit()

        assert await db.scalar(select(func.count()).select_from(FoodImportReceipt)) == 0

    async def test_a_receipt_is_built_for_entries_imported_before_receipts_existed(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        # The state b5e1d0c7a942 left behind: an entry with a source_ref and no receipt.
        await client.post(
            "/nutrition/import", headers=auth_headers, json={"entries": [device_entry("a")]}
        )
        await db.execute(text("DELETE FROM food_import_receipts"))
        await db.commit()

        again = (
            await client.post(
                "/nutrition/import", headers=auth_headers, json={"entries": [device_entry("a")]}
            )
        ).json()
        assert (again["entries_created"], again["entries_unchanged"]) == (0, 1)
        stored = (await self._stored(client, auth_headers))[0]
        await client.delete(f"/nutrition/log/{stored['id']}", headers=auth_headers)

        after = (
            await client.post(
                "/nutrition/import", headers=auth_headers, json={"entries": [device_entry("a")]}
            )
        ).json()
        assert (after["entries_created"], after["entries_deleted"]) == (0, 1)


class TestSchema:
    async def test_deleting_an_account_removes_its_food_data(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        await client.post("/nutrition/foods", headers=auth_headers, json=food_body())
        await log(client, auth_headers)
        await set_goals(client, auth_headers, 2400, 180)

        await db.execute(text("DELETE FROM users"))
        await db.commit()

        for table in (UserFood, FoodLogEntry, FoodLogRequest, FoodDayGoals):
            assert await db.scalar(select(func.count()).select_from(table)) == 0, table

    async def test_the_database_itself_refuses_inconsistent_nutrients(
        self, client: AsyncClient, auth_headers: Headers, db: AsyncSession
    ) -> None:
        from sqlalchemy.exc import IntegrityError

        user_id = await db.scalar(select(User.id))
        db.add(
            FoodLogEntry(
                user_id=user_id,
                log_date=today(),
                meal="lunch",
                fat_g=Decimal(5),
                saturated_fat_g=Decimal(6),
            )
        )

        with pytest.raises(IntegrityError):
            await db.commit()
        await db.rollback()
