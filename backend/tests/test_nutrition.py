"""Tests for calorie/macro goal calculation and storage.

This is a health-adjacent calculation, so the known-input/known-output and
safety-floor cases get the most scrutiny — a silent regression here would
suggest a genuinely unsafe number to someone. age is computed server-side
from date_of_birth and "today" in the user's timezone, so it is frozen the
same way test_body.py freezes measured_on: patching datetime rather than
depending on when the suite happens to run.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

# Registered users default to Europe/Istanbul (UTC+3); 10:00 UTC is safely
# inside the same local calendar day with no midnight-boundary risk.
FROZEN_TODAY_UTC = datetime(2026, 6, 1, 10, 0, tzinfo=ZoneInfo("UTC"))


@contextmanager
def _frozen_today() -> Iterator[None]:
    with patch("app.domains.nutrition.service.datetime") as mock_datetime:
        mock_datetime.now.side_effect = lambda tz: FROZEN_TODAY_UTC.astimezone(tz)
        yield


async def _complete_profile(
    client: AsyncClient,
    headers: dict[str, str],
    *,
    weight_kg: float,
    height_cm: float,
    date_of_birth: str,
    gender: str,
    activity_level: str,
    nutrition_goal: str,
) -> None:
    """Fills in every input the formula needs, mirroring what the Personal
    Details and Preferences screens would have already collected."""
    patch_response = await client.patch(
        "/users/me",
        headers=headers,
        json={
            "height_cm": height_cm,
            "date_of_birth": date_of_birth,
            "gender": gender,
            "activity_level": activity_level,
            "nutrition_goal": nutrition_goal,
        },
    )
    assert patch_response.status_code == 200, patch_response.text

    weigh_in = await client.put(
        "/body/measurements", headers=headers, json={"weight_kg": weight_kg}
    )
    assert weigh_in.status_code == 200, weigh_in.text


class TestGenerateKnownInputs:
    async def test_matches_the_reference_calculation(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        """77kg/170cm/22yo male, moderate activity, cut -> ~2178 kcal,
        P154 C255 F60 (rounding tolerance ±2 per the task spec)."""
        await _complete_profile(
            client,
            auth_headers,
            weight_kg=77,
            height_cm=170,
            date_of_birth="2004-01-15",  # 22 on the frozen date below
            gender="male",
            activity_level="moderate",
            nutrition_goal="cut",
        )

        with _frozen_today():
            response = await client.post("/nutrition/goals/generate", headers=auth_headers)

        assert response.status_code == 200, response.text
        body = response.json()
        assert abs(body["calorie_goal"] - 2178) <= 2
        assert abs(body["protein_goal_g"] - 154) <= 2
        assert abs(body["carb_goal_g"] - 255) <= 2
        assert abs(body["fat_goal_g"] - 60) <= 2
        assert body["missing_for_calculation"] == []

    async def test_macros_add_back_up_to_the_calorie_goal(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        await _complete_profile(
            client,
            auth_headers,
            weight_kg=90,
            height_cm=182,
            date_of_birth="1994-03-10",
            gender="male",
            activity_level="active",
            nutrition_goal="bulk",
        )

        with _frozen_today():
            response = await client.post("/nutrition/goals/generate", headers=auth_headers)

        body = response.json()
        macro_calories = (
            body["protein_goal_g"] * 4 + body["carb_goal_g"] * 4 + body["fat_goal_g"] * 9
        )
        assert abs(macro_calories - body["calorie_goal"]) <= 5


class TestSafetyFloor:
    async def test_never_drops_below_bmr_or_the_gender_floor(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        """50kg/155cm/30yo female, sedentary, cut: an unclamped TDEE-500
        lands around 889 kcal, well under both BMR (~1158) and the 1200 kcal
        female floor — this used to be exactly the case that shipped an
        unsafe suggestion."""
        await _complete_profile(
            client,
            auth_headers,
            weight_kg=50,
            height_cm=155,
            date_of_birth="1996-01-15",  # 30 on the frozen date below
            gender="female",
            activity_level="sedentary",
            nutrition_goal="cut",
        )

        with _frozen_today():
            response = await client.post("/nutrition/goals/generate", headers=auth_headers)

        assert response.status_code == 200, response.text
        calorie_goal = response.json()["calorie_goal"]
        bmr = 10 * 50 + 6.25 * 155 - 5 * 30 - 161
        assert calorie_goal >= bmr
        assert calorie_goal >= 1200


class TestMissingData:
    async def test_generate_without_any_profile_data_is_422_and_names_the_fields(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        response = await client.post("/nutrition/goals/generate", headers=auth_headers)

        assert response.status_code == 422, response.text
        detail = response.json()["detail"]
        assert "weight" in detail
        assert "height" in detail

    async def test_get_goals_lists_whats_missing(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        response = await client.get("/nutrition/goals", headers=auth_headers)

        assert response.status_code == 200, response.text
        missing = response.json()["missing_for_calculation"]
        assert "weight" in missing
        assert "height" in missing
        assert "date_of_birth" in missing
        assert "gender" in missing
        assert "activity_level" in missing
        assert "nutrition_goal" in missing

    async def test_missing_only_weight_still_blocks_generate(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        """height/dob/gender/activity/goal present, but no weigh-in yet."""
        await client.patch(
            "/users/me",
            headers=auth_headers,
            json={
                "height_cm": 170,
                "date_of_birth": "2004-01-15",
                "gender": "male",
                "activity_level": "moderate",
                "nutrition_goal": "cut",
            },
        )

        response = await client.post("/nutrition/goals/generate", headers=auth_headers)

        assert response.status_code == 422, response.text
        assert "weight" in response.json()["detail"]


class TestManualOverride:
    async def test_manual_values_are_saved(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        response = await client.patch(
            "/nutrition/goals",
            headers=auth_headers,
            json={
                "calorie_goal": 2500,
                "protein_goal_g": 180,
                "carb_goal_g": 250,
                "fat_goal_g": 70,
            },
        )

        assert response.status_code == 200, response.text
        body = response.json()
        assert body["calorie_goal"] == 2500
        assert body["protein_goal_g"] == 180
        assert body["carb_goal_g"] == 250
        assert body["fat_goal_g"] == 70

    async def test_manual_value_survives_until_generate_is_called_again(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        await _complete_profile(
            client,
            auth_headers,
            weight_kg=77,
            height_cm=170,
            date_of_birth="2004-01-15",
            gender="male",
            activity_level="moderate",
            nutrition_goal="cut",
        )
        with _frozen_today():
            await client.post("/nutrition/goals/generate", headers=auth_headers)

        await client.patch("/nutrition/goals", headers=auth_headers, json={"calorie_goal": 3000})

        response = await client.get("/nutrition/goals", headers=auth_headers)
        assert response.json()["calorie_goal"] == 3000

    async def test_calling_generate_again_overwrites_the_manual_value(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        await _complete_profile(
            client,
            auth_headers,
            weight_kg=77,
            height_cm=170,
            date_of_birth="2004-01-15",
            gender="male",
            activity_level="moderate",
            nutrition_goal="cut",
        )
        await client.patch("/nutrition/goals", headers=auth_headers, json={"calorie_goal": 3000})

        with _frozen_today():
            response = await client.post("/nutrition/goals/generate", headers=auth_headers)

        assert abs(response.json()["calorie_goal"] - 2178) <= 2

    async def test_rejects_absurd_calorie_value(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        response = await client.patch(
            "/nutrition/goals", headers=auth_headers, json={"calorie_goal": 300}
        )
        assert response.status_code == 422, response.text

    async def test_rejects_absurd_protein_value(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        response = await client.patch(
            "/nutrition/goals", headers=auth_headers, json={"protein_goal_g": 900}
        )
        assert response.status_code == 422, response.text

    async def test_only_sent_fields_change(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        await client.patch(
            "/nutrition/goals",
            headers=auth_headers,
            json={
                "calorie_goal": 2500,
                "protein_goal_g": 180,
                "carb_goal_g": 250,
                "fat_goal_g": 70,
            },
        )

        response = await client.patch(
            "/nutrition/goals", headers=auth_headers, json={"calorie_goal": 2600}
        )

        body = response.json()
        assert body["calorie_goal"] == 2600
        assert body["protein_goal_g"] == 180  # untouched


class TestActivityAndGoalViaUsersMe:
    async def test_activity_level_and_nutrition_goal_are_settable_via_patch_users_me(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        response = await client.patch(
            "/users/me",
            headers=auth_headers,
            json={"activity_level": "active", "nutrition_goal": "bulk"},
        )

        assert response.status_code == 200, response.text
        assert response.json()["activity_level"] == "active"
        assert response.json()["nutrition_goal"] == "bulk"

    async def test_rejects_unknown_activity_level(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        response = await client.patch(
            "/users/me", headers=auth_headers, json={"activity_level": "superhuman"}
        )
        assert response.status_code == 422, response.text

    async def test_rejects_unknown_nutrition_goal(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        response = await client.patch(
            "/users/me", headers=auth_headers, json={"nutrition_goal": "shred"}
        )
        assert response.status_code == 422, response.text


# ── Read-only maintenance preview ─────────────────────────────────────────

_ADULT_MALE = {
    "sex": "male",
    "date_of_birth": "2004-01-15",  # 22 on the frozen date
    "height_cm": 170,
    "weight_kg": 77,
    "daily_movement": "standing_walking",
    "sessions_per_week": 3,
    "session_minutes": 60,
}


async def _estimate(
    client: AsyncClient, headers: dict[str, str], **overrides: object
) -> dict[str, object]:
    payload = {**_ADULT_MALE, **overrides}
    with _frozen_today():
        response = await client.post(
            "/nutrition/maintenance-estimate", headers=headers, json=payload
        )
    assert response.status_code == 200, response.text
    body: dict[str, object] = response.json()
    return body


class TestMaintenanceEstimate:
    async def test_requires_authentication(self, client: AsyncClient) -> None:
        response = await client.post("/nutrition/maintenance-estimate", json=_ADULT_MALE)
        assert response.status_code == 401

    async def test_matches_the_goal_calculation_for_the_same_inputs(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        """Resting 1727.5 x 1.55 (moderate) = 2678: the same figure the goal
        generator starts from (its 'cut' reference above is 2678 - 500)."""
        body = await _estimate(client, auth_headers)
        assert body["status"] == "ok"
        assert body["activity_level"] == "moderate"
        assert body["suggested_activity_level"] == "moderate"
        assert body["maintenance_kcal"] == 2678

    async def test_needs_no_goal_and_changes_nothing_saved(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        manual = await client.patch(
            "/nutrition/goals", headers=auth_headers, json={"calorie_goal": 2222}
        )
        assert manual.status_code == 200
        before = (await client.get("/nutrition/goals", headers=auth_headers)).json()
        profile_before = (await client.get("/users/me", headers=auth_headers)).json()

        await _estimate(client, auth_headers)

        assert (await client.get("/nutrition/goals", headers=auth_headers)).json() == before
        assert (await client.get("/users/me", headers=auth_headers)).json() == profile_before
        history = (await client.get("/body/measurements", headers=auth_headers)).json()
        assert history["items"] == []

    async def test_user_correction_wins_over_the_suggestion(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        body = await _estimate(client, auth_headers, activity_level="sedentary")
        assert body["suggested_activity_level"] == "moderate"
        assert body["activity_level"] == "sedentary"
        assert body["maintenance_kcal"] == round(1727.5 * 1.2)

    async def test_female_uses_the_female_equation(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        body = await _estimate(
            client, auth_headers, sex="female", pregnant_or_breastfeeding=False
        )
        assert body["maintenance_kcal"] == round((1727.5 - 166) * 1.55)

    async def test_missing_inputs_are_named_not_guessed(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        body = await _estimate(
            client, auth_headers, sex=None, height_cm=None, daily_movement=None
        )
        assert body["status"] == "needs_input"
        assert body["maintenance_kcal"] is None
        assert body["missing"] == ["sex", "height", "activity"]

    async def test_women_must_answer_the_eligibility_question(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        body = await _estimate(client, auth_headers, sex="female")
        assert body["status"] == "needs_input"
        assert body["missing"] == ["pregnant_or_breastfeeding"]

    async def test_no_automatic_number_in_pregnancy_or_breastfeeding(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        body = await _estimate(
            client, auth_headers, sex="female", pregnant_or_breastfeeding=True
        )
        assert body["status"] == "not_supported"
        assert body["maintenance_kcal"] is None

    async def test_adults_only(self, client: AsyncClient, auth_headers: dict[str, str]) -> None:
        minor = await _estimate(client, auth_headers, date_of_birth="2012-06-01")
        assert minor["status"] == "adult_only"
        assert minor["maintenance_kcal"] is None
        just_18 = await _estimate(client, auth_headers, date_of_birth="2008-06-01")
        assert just_18["status"] == "ok"
        by_age = await _estimate(client, auth_headers, date_of_birth=None, age_years=17)
        assert by_age["status"] == "adult_only"

    async def test_out_of_range_inputs_are_rejected(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        for bad in ({"height_cm": 20}, {"weight_kg": 5}, {"sessions_per_week": 40}):
            response = await client.post(
                "/nutrition/maintenance-estimate",
                headers=auth_headers,
                json={**_ADULT_MALE, **bad},
            )
            assert response.status_code == 422, bad

    async def test_sessions_without_a_duration_ask_for_it(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        body = await _estimate(client, auth_headers, session_minutes=None)
        assert body["status"] == "needs_input"
        assert body["missing"] == ["activity"]


class TestActivitySuggestion:
    """The product heuristic: movement step + training step, each counted once."""

    def test_ladder(self) -> None:
        from app.domains.nutrition.service import suggest_activity_level as suggest

        assert suggest("seated", 0, None) == "sedentary"
        assert suggest("seated", 3, 45) == "light"  # 135 min/week
        assert suggest("seated", 4, 60) == "moderate"  # 240
        assert suggest("seated", 7, 60) == "active"  # 420
        assert suggest("standing_walking", 0, None) == "light"
        assert suggest("standing_walking", 3, 60) == "moderate"
        assert suggest("mostly_active", 0, None) == "moderate"
        assert suggest("physically_demanding", 0, None) == "active"

    def test_is_capped_and_ignores_trivial_training(self) -> None:
        from app.domains.nutrition.service import suggest_activity_level as suggest

        assert suggest("physically_demanding", 7, 90) == "very_active"
        assert suggest("mostly_active", 5, 90) == "very_active"
        assert suggest("seated", 1, 30) == "sedentary"  # under an hour a week

    def test_more_movement_or_training_never_lowers_the_category(self) -> None:
        from app.domains.nutrition.service import suggest_activity_level as suggest

        ladder = ["sedentary", "light", "moderate", "active", "very_active"]
        moves = ["seated", "standing_walking", "mostly_active", "physically_demanding"]
        for index, move in enumerate(moves[:-1]):
            for sessions in range(0, 8):
                low = suggest(move, sessions, 60)
                high = suggest(moves[index + 1], sessions, 60)
                assert low is not None and high is not None
                assert ladder.index(high) >= ladder.index(low)
        for move in moves:
            rungs = [ladder.index(suggest(move, s, 60) or "") for s in range(0, 8)]
            assert rungs == sorted(rungs)


# ── Confirming an estimate with a goal: one atomic operation ──────────────

_APPLY = {
    "sex": "female",
    "date_of_birth": "2000-01-01",  # 26 on the frozen date
    "height_cm": 165,
    "weight_kg": 60,
    "pregnant_or_breastfeeding": False,
    "activity_level": "light",
    "nutrition_goal": "cut",
}


async def _existing_state(
    client: AsyncClient, headers: dict[str, str]
) -> dict[str, object]:
    """Everything the confirmation may write, as currently persisted."""
    goals = (await client.get("/nutrition/goals", headers=headers)).json()
    me = (await client.get("/users/me", headers=headers)).json()
    history = (await client.get("/body/measurements", headers=headers)).json()
    return {
        "goals": {k: v for k, v in goals.items() if k != "missing_for_calculation"},
        "profile": {k: me[k] for k in ("gender", "height_cm", "date_of_birth")},
        "weigh_ins": history["items"],
    }


async def _seed_existing(client: AsyncClient, headers: dict[str, str]) -> dict[str, object]:
    await _complete_profile(
        client,
        headers,
        weight_kg=90,
        height_cm=185,
        date_of_birth="1985-03-10",
        gender="male",
        activity_level="active",
        nutrition_goal="bulk",
    )
    manual = await client.patch(
        "/nutrition/goals",
        headers=headers,
        json={
            "calorie_goal": 3333,
            "protein_goal_g": 150,
            "carb_goal_g": 400,
            "fat_goal_g": 100,
        },
    )
    assert manual.status_code == 200, manual.text
    return await _existing_state(client, headers)


async def _apply(
    client: AsyncClient, headers: dict[str, str], **overrides: object
) -> object:
    with _frozen_today():
        return await client.post(
            "/nutrition/goals/apply-estimate", headers=headers, json={**_APPLY, **overrides}
        )


class TestGoalPreviews:
    async def test_opt_in_read_only_and_matches_apply(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        before = await _seed_existing(client, auth_headers)
        legacy = await _estimate(client, auth_headers)
        assert "goal_previews" not in legacy
        route = "/nutrition/maintenance-estimate?include_goal_previews=true"
        with _frozen_today():
            for person in (_ADULT_MALE, {k: v for k, v in _APPLY.items() if k != "nutrition_goal"}):
                for level in ("sedentary", "light", "moderate", "active", "very_active"):
                    inputs = {**person, "activity_level": level}
                    response = await client.post(route, headers=auth_headers, json=inputs)
                    assert response.status_code == 200
                    choices = response.json()["goal_previews"]
                    assert set(choices) == {"cut", "maintain", "bulk"}
                    assert await _existing_state(client, auth_headers) == before
                    if person is _ADULT_MALE and level == "sedentary":
                        assert choices["cut"]["calorie_goal"] == 1728
                    for goal, preview in choices.items():
                        apply = await client.post(
                            "/nutrition/goals/apply-estimate",
                            headers=auth_headers,
                            json={
                                **{k: v for k, v in inputs.items() if k in _APPLY},
                                "nutrition_goal": goal,
                            },
                        )
                        assert apply.status_code == 200
                        assert len(preview) == 4
                        assert preview == {k: apply.json()[k] for k in preview}
                    before = await _existing_state(client, auth_headers)

    async def test_no_previews_for_incomplete_or_ineligible_input(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        route = "/nutrition/maintenance-estimate?include_goal_previews=true"
        assert (await client.post(route, json={})).status_code == 401
        before = await _existing_state(client, auth_headers)
        for patch_input, status in (
            ({"height_cm": None}, "needs_input"),
            ({"sex": "female"}, "needs_input"),
            ({"date_of_birth": "2015-01-01"}, "adult_only"),
            ({"sex": "female", "pregnant_or_breastfeeding": True}, "not_supported"),
        ):
            with _frozen_today():
                response = await client.post(
                    route, headers=auth_headers, json={**_ADULT_MALE, **patch_input}
                )
            body = response.json()
            assert body["status"] == status
            assert body["maintenance_kcal"] is None
            assert "goal_previews" not in body
        assert await _existing_state(client, auth_headers) == before


class TestApplyEstimateGoal:
    async def test_success_updates_the_whole_set(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        before = await _seed_existing(client, auth_headers)
        response = await _apply(client, auth_headers, body_fat_pct=22)
        assert response.status_code == 200, response.text  # type: ignore[attr-defined]
        body = response.json()  # type: ignore[attr-defined]
        assert body["nutrition_goal"] == "cut"
        assert body["activity_level"] == "light"
        # 26y female: (600 + 1031.25 - 130 - 161) * 1.375 - 500, rounded.
        assert body["calorie_goal"] == 1343
        assert body["protein_goal_g"] == 120
        assert body["fat_goal_g"] == 37
        assert body["carb_goal_g"] == 132
        after = await _existing_state(client, auth_headers)
        assert after["profile"] == {
            "gender": "female",
            "height_cm": "165.0",
            "date_of_birth": "2000-01-01",
        }
        assert len(after["weigh_ins"]) == len(before["weigh_ins"]) + 1  # type: ignore[arg-type]
        newest = next(m for m in after["weigh_ins"] if m["measured_on"] == "2026-06-01")  # type: ignore[attr-defined]
        assert newest["weight_kg"] == "60.0"
        assert newest["body_fat_pct"] == "22.0"

    async def test_same_weight_adds_no_second_measurement(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        before = await _seed_existing(client, auth_headers)
        response = await _apply(client, auth_headers, weight_kg=90)
        assert response.status_code == 200, response.text  # type: ignore[attr-defined]
        after = await _existing_state(client, auth_headers)
        assert after["weigh_ins"] == before["weigh_ins"]

    async def test_validation_failures_change_nothing(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        before = await _seed_existing(client, auth_headers)
        bad_inputs: list[dict[str, object]] = [
            {"date_of_birth": "2012-06-01"},  # not an adult
            {"date_of_birth": "2999-01-01"},
            {"pregnant_or_breastfeeding": True},
            {"pregnant_or_breastfeeding": None},  # female, no answer
            {"height_cm": 20},
            {"weight_kg": 5},
            {"body_fat_pct": 90},
            {"nutrition_goal": "extreme"},
            {"activity_level": "couch"},
            {"sex": None},
        ]
        for bad in bad_inputs:
            response = await _apply(client, auth_headers, **bad)
            assert response.status_code == 422, bad  # type: ignore[attr-defined]
            assert await _existing_state(client, auth_headers) == before, bad

    async def test_commit_failure_rolls_everything_back(
        self,
        client: AsyncClient,
        auth_headers: dict[str, str],
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        before = await _seed_existing(client, auth_headers)

        async def _boom(self: AsyncSession) -> None:
            raise RuntimeError("commit failed")

        monkeypatch.setattr(AsyncSession, "commit", _boom)
        with pytest.raises(RuntimeError):
            await _apply(client, auth_headers)
        monkeypatch.undo()
        assert await _existing_state(client, auth_headers) == before

    async def test_failure_after_the_profile_writes_rolls_back_too(
        self,
        client: AsyncClient,
        auth_headers: dict[str, str],
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        before = await _seed_existing(client, auth_headers)

        async def _boom(*args: object, **kwargs: object) -> None:
            raise RuntimeError("weigh-in failed")

        monkeypatch.setattr("app.domains.nutrition.service._record_weigh_in", _boom)
        with pytest.raises(RuntimeError):
            await _apply(client, auth_headers)
        monkeypatch.undo()
        assert await _existing_state(client, auth_headers) == before

    async def test_without_a_goal_saves_the_profile_and_leaves_every_target_alone(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        before = await _seed_existing(client, auth_headers)
        response = await _apply(client, auth_headers, nutrition_goal=None, body_fat_pct=22)
        assert response.status_code == 200, response.text  # type: ignore[attr-defined]
        after = await _existing_state(client, auth_headers)
        goals_before = before["goals"]
        goals_after = after["goals"]
        # The confirmed activity category is saved; goal and all four targets are not touched.
        assert goals_after["activity_level"] == "light"  # type: ignore[index]
        untouched = (
            "nutrition_goal",
            "calorie_goal",
            "protein_goal_g",
            "carb_goal_g",
            "fat_goal_g",
        )
        for key in untouched:
            assert goals_after[key] == goals_before[key], key  # type: ignore[index]
        assert after["profile"] == {
            "gender": "female",
            "height_cm": "165.0",
            "date_of_birth": "2000-01-01",
        }
        assert len(after["weigh_ins"]) == len(before["weigh_ins"]) + 1  # type: ignore[arg-type]

    async def test_without_a_goal_a_new_account_gets_no_invented_goal(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        response = await _apply(client, auth_headers, nutrition_goal=None)
        assert response.status_code == 200, response.text  # type: ignore[attr-defined]
        body = response.json()  # type: ignore[attr-defined]
        assert body["activity_level"] == "light"
        assert body["nutrition_goal"] is None
        assert body["calorie_goal"] is None
        assert body["protein_goal_g"] is None

    async def test_without_a_goal_validation_and_commit_failures_change_nothing(
        self,
        client: AsyncClient,
        auth_headers: dict[str, str],
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        before = await _seed_existing(client, auth_headers)
        for bad in (
            {"date_of_birth": "2012-06-01"},
            {"pregnant_or_breastfeeding": True},
            {"pregnant_or_breastfeeding": None},
            {"weight_kg": 5},
            {"sex": None},
        ):
            response = await _apply(client, auth_headers, nutrition_goal=None, **bad)
            assert response.status_code == 422, bad  # type: ignore[attr-defined]
            assert await _existing_state(client, auth_headers) == before, bad

        async def _boom(*args: object, **kwargs: object) -> None:
            raise RuntimeError("weigh-in failed")

        monkeypatch.setattr("app.domains.nutrition.service._record_weigh_in", _boom)
        with pytest.raises(RuntimeError):
            await _apply(client, auth_headers, nutrition_goal=None)
        monkeypatch.undo()
        assert await _existing_state(client, auth_headers) == before

    async def test_requires_authentication_and_leaves_other_accounts_alone(
        self,
        client: AsyncClient,
        auth_headers: dict[str, str],
        other_auth_headers: dict[str, str],
    ) -> None:
        anonymous = await client.post("/nutrition/goals/apply-estimate", json=_APPLY)
        assert anonymous.status_code == 401
        other_before = await _existing_state(client, other_auth_headers)
        await _seed_existing(client, auth_headers)
        response = await _apply(client, auth_headers)
        assert response.status_code == 200  # type: ignore[attr-defined]
        assert await _existing_state(client, other_auth_headers) == other_before

    async def test_legacy_endpoints_still_work(
        self, client: AsyncClient, auth_headers: dict[str, str]
    ) -> None:
        await _seed_existing(client, auth_headers)
        with _frozen_today():
            generated = await client.post("/nutrition/goals/generate", headers=auth_headers)
        assert generated.status_code == 200, generated.text
        patched = await client.patch(
            "/nutrition/goals", headers=auth_headers, json={"calorie_goal": 2500}
        )
        assert patched.json()["calorie_goal"] == 2500
