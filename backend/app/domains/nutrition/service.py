"""Nutrition goal business logic.

The formula (Mifflin-St Jeor + activity multiplier + goal offset) produces a
SUGGESTION, not a fact — the user can overwrite any of the four numbers it
produces, and that override must survive until they explicitly ask to
regenerate it. This is why the four goal fields on `users` are stored values,
not something computed on every read.

Rounding order matters for the "macros add back up to the calorie goal"
guarantee: protein and fat are rounded first, then carbs are computed as
whatever calories are left over. Round-tripping through the *rounded*
calorie_goal (not the raw float) for the fat calculation, and through the
*rounded* protein/fat grams for the carb calculation, keeps the four stored
numbers mutually consistent — the sum of macro calories lands within a few
kcal of calorie_goal, not just each formula step independently.
"""

from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ValidationAppError
from app.domains.nutrition.schemas import (
    GoalPreviews,
    MaintenanceEstimateRead,
    MaintenanceEstimateRequest,
    MaintenanceGoalApplyRequest,
    NutritionGoalsManualUpdate,
    NutritionGoalsRead,
    TargetPreview,
)
from app.models import BodyMeasurement, User

# kcal/kg body weight * activity level. Sedentary = little to no exercise,
# very_active = physical job or training twice a day.
_ACTIVITY_MULTIPLIERS: dict[str, float] = {
    "sedentary": 1.2,
    "light": 1.375,
    "moderate": 1.55,
    "active": 1.725,
    "very_active": 1.9,
}

# kcal offset from maintenance (TDEE). Not symmetric: a bulk that outpaces a
# cut invites more fat gain than the extra muscle is worth, so the surplus is
# kept smaller than the deficit.
_GOAL_DELTAS: dict[str, int] = {"cut": -500, "maintain": 0, "bulk": 350}

# Never suggest a calorie target below these, regardless of how aggressive
# the cut or how sedentary the person is — a small-framed person in an
# aggressive cut was calculating out to 889 kcal before this floor existed.
# 'other'/'prefer_not_to_say' fall back to the average of the two, same
# reasoning as the BMR formula below.
_MIN_CALORIES_MALE = 1500
_MIN_CALORIES_FEMALE = 1200

_MISSING_FIELD_LABELS: dict[str, str] = {
    "weight": "weight",
    "height": "height",
    "date_of_birth": "date of birth",
    "gender": "gender",
    "activity_level": "activity level",
    "nutrition_goal": "goal (cut/maintain/bulk)",
}


def _today_in(timezone: str) -> date:
    """Mirrors app.domains.readiness.service._today_in."""
    return datetime.now(ZoneInfo(timezone)).date()


def _age_years(date_of_birth: date, today: date) -> int:
    had_birthday_this_year = (today.month, today.day) >= (date_of_birth.month, date_of_birth.day)
    return today.year - date_of_birth.year - (0 if had_birthday_this_year else 1)


async def _current_weight_kg(db: AsyncSession, user: User) -> Decimal | None:
    """The latest weigh-in, same source the Weight History screen reads —
    there is no separate "current weight" field on users (see
    app.models.body.BodyMeasurement's docstring)."""
    result: Decimal | None = await db.scalar(
        select(BodyMeasurement.weight_kg)
        .where(BodyMeasurement.user_id == user.id)
        .order_by(BodyMeasurement.measured_on.desc())
        .limit(1)
    )
    return result


async def _missing_fields(db: AsyncSession, user: User) -> list[str]:
    """Which required inputs are absent, in a stable, human-meaningful order."""
    missing: list[str] = []
    if await _current_weight_kg(db, user) is None:
        missing.append("weight")
    if user.height_cm is None:
        missing.append("height")
    if user.date_of_birth is None:
        missing.append("date_of_birth")
    if user.gender is None:
        missing.append("gender")
    if user.activity_level is None:
        missing.append("activity_level")
    if user.nutrition_goal is None:
        missing.append("nutrition_goal")
    return missing


def _missing_fields_message(missing: list[str]) -> str:
    labels = [_MISSING_FIELD_LABELS[field] for field in missing]
    if len(labels) == 1:
        joined = labels[0]
    else:
        joined = ", ".join(labels[:-1]) + " and " + labels[-1]
    return f"{joined} {'is' if len(labels) == 1 else 'are'} required to calculate your goals"


def _bmr(*, weight_kg: Decimal, height_cm: Decimal, age: int, gender: str) -> float:
    """Mifflin-St Jeor resting estimate, kcal/day. Shared by the goal
    calculation and the read-only maintenance preview."""
    w, h = float(weight_kg), float(height_cm)
    bmr_male = 10 * w + 6.25 * h - 5 * age + 5
    bmr_female = 10 * w + 6.25 * h - 5 * age - 161
    if gender == "male":
        return bmr_male
    if gender == "female":
        return bmr_female
    # No EMG-grade way to do better for 'other'/'prefer_not_to_say' than
    # split the difference — not a made-up third formula, just the
    # average of the two real ones.
    return (bmr_male + bmr_female) / 2


def _calculate(
    *, weight_kg: Decimal, height_cm: Decimal, age: int, gender: str, activity_level: str, goal: str
) -> tuple[int, int, int, int]:
    """Returns (calorie_goal, protein_goal_g, carb_goal_g, fat_goal_g)."""
    w = float(weight_kg)
    bmr = _bmr(weight_kg=weight_kg, height_cm=height_cm, age=age, gender=gender)

    tdee = bmr * _ACTIVITY_MULTIPLIERS[activity_level]
    raw_calories = tdee + _GOAL_DELTAS[goal]

    min_calories: float
    if gender == "male":
        min_calories = _MIN_CALORIES_MALE
    elif gender == "female":
        min_calories = _MIN_CALORIES_FEMALE
    else:
        min_calories = (_MIN_CALORIES_MALE + _MIN_CALORIES_FEMALE) / 2

    calorie_goal = round(max(raw_calories, bmr, min_calories))

    # 1.6-2.2 g/kg covers hypertrophy training; 2.0 is the midpoint.
    protein_goal_g = round(2.0 * w)
    # 25% of calories from fat, then carbs take whatever is left over — this
    # is what keeps the three macros' calories summing back to calorie_goal.
    fat_goal_g = round(0.25 * calorie_goal / 9)
    carb_goal_g = max(0, round((calorie_goal - protein_goal_g * 4 - fat_goal_g * 9) / 4))

    return calorie_goal, protein_goal_g, carb_goal_g, fat_goal_g


def _to_read(user: User, missing: list[str]) -> NutritionGoalsRead:
    # model_validate rather than the constructor: activity_level/nutrition_goal
    # come off the ORM as plain `str | None` (the CHECK constraint enforces
    # the allowed values at the database level, not the Python type), and
    # model_validate is where that gets reconciled with the schema's Literal
    # types — the same reason UserProfile.model_validate(current_user) is
    # used instead of the constructor elsewhere.
    return NutritionGoalsRead.model_validate(
        {
            "activity_level": user.activity_level,
            "nutrition_goal": user.nutrition_goal,
            "calorie_goal": user.calorie_goal,
            "protein_goal_g": user.protein_goal_g,
            "carb_goal_g": user.carb_goal_g,
            "fat_goal_g": user.fat_goal_g,
            "missing_for_calculation": missing,
        }
    )


async def get_goals(db: AsyncSession, user: User) -> NutritionGoalsRead:
    missing = await _missing_fields(db, user)
    return _to_read(user, missing)


async def generate_goals(db: AsyncSession, user: User) -> NutritionGoalsRead:
    """Calculate fresh goals from the formula and persist them, overwriting
    whatever was there before — including a previous manual override. The
    user asked for this explicitly by calling this endpoint."""
    missing = await _missing_fields(db, user)
    if missing:
        raise ValidationAppError(_missing_fields_message(missing))

    weight_kg = await _current_weight_kg(db, user)
    assert weight_kg is not None  # just proven absent above would have raised
    assert user.height_cm is not None
    assert user.date_of_birth is not None
    assert user.gender is not None
    assert user.activity_level is not None
    assert user.nutrition_goal is not None

    age = _age_years(user.date_of_birth, _today_in(user.timezone))
    calorie_goal, protein_goal_g, carb_goal_g, fat_goal_g = _calculate(
        weight_kg=weight_kg,
        height_cm=user.height_cm,
        age=age,
        gender=user.gender,
        activity_level=user.activity_level,
        goal=user.nutrition_goal,
    )

    user.calorie_goal = calorie_goal
    user.protein_goal_g = protein_goal_g
    user.carb_goal_g = carb_goal_g
    user.fat_goal_g = fat_goal_g
    await db.commit()
    await db.refresh(user)

    return _to_read(user, missing=[])


async def update_goals(
    db: AsyncSession, user: User, payload: NutritionGoalsManualUpdate
) -> NutritionGoalsRead:
    """Save the user's own numbers. Does not touch activity_level or
    nutrition_goal — those go through PATCH /users/me, same as every other
    profile preference."""
    changes = payload.model_dump(exclude_unset=True)
    for field, value in changes.items():
        setattr(user, field, value)

    await db.commit()
    await db.refresh(user)

    missing = await _missing_fields(db, user)
    return _to_read(user, missing)


# ── Read-only maintenance preview ─────────────────────────────────────────
#
# PRODUCT HEURISTIC, not physiology. The five activity categories above are
# the existing ones and keep their multipliers; this only suggests which one
# to start from. Each fact is counted exactly once:
#   * everyday movement outside training  -> a base step 0..3
#   * current training (sessions x minutes per week) -> a training step 0..3
# The category is the ladder position base + training, capped at very_active.
# The user always sees the suggestion and can correct it.
_LADDER: tuple[str, ...] = ("sedentary", "light", "moderate", "active", "very_active")
_MOVEMENT_STEPS: dict[str, int] = {
    "seated": 0,
    "standing_walking": 1,
    "mostly_active": 2,
    "physically_demanding": 3,
}
# Weekly training minutes -> step: under an hour is not counted, then roughly
# 1-3 sessions, 4-5 sessions, and 7+ hours a week.
_TRAINING_STEP_FLOORS_MIN: tuple[int, ...] = (60, 240, 420)

_MIN_ADULT_AGE = 18
_MAX_ESTIMATE_AGE = 100


def suggest_activity_level(
    daily_movement: str, sessions_per_week: int, session_minutes: int | None
) -> str | None:
    """None when training is described incompletely (sessions but no duration):
    the duration is asked for rather than assumed."""
    weekly_minutes = 0
    if sessions_per_week > 0:
        if session_minutes is None:
            return None
        weekly_minutes = sessions_per_week * session_minutes
    training_step = sum(1 for floor in _TRAINING_STEP_FLOORS_MIN if weekly_minutes >= floor)
    rung = min(_MOVEMENT_STEPS[daily_movement] + training_step, len(_LADDER) - 1)
    return _LADDER[rung]


def _needs_input(missing: list[str], suggested: str | None) -> MaintenanceEstimateRead:
    return MaintenanceEstimateRead.model_validate(
        {
            "status": "needs_input",
            "missing": missing,
            "maintenance_kcal": None,
            "suggested_activity_level": suggested,
            "activity_level": None,
        }
    )


def _no_estimate(status: str) -> MaintenanceEstimateRead:
    return MaintenanceEstimateRead.model_validate(
        {
            "status": status,
            "missing": [],
            "maintenance_kcal": None,
            "suggested_activity_level": None,
            "activity_level": None,
        }
    )


def estimate_maintenance(
    user: User, payload: MaintenanceEstimateRequest, *, include_goal_previews: bool = False
) -> MaintenanceEstimateRead:
    """Resting estimate x activity factor from the given inputs only. Reads and
    writes nothing; the user's saved profile/goals are never consulted, so
    there is nothing to leak or overwrite. Adults only; no automatic number in
    pregnancy or breastfeeding; missing inputs are named, never guessed."""
    suggested: str | None = None
    if payload.daily_movement is not None and payload.sessions_per_week is not None:
        suggested = suggest_activity_level(
            payload.daily_movement, payload.sessions_per_week, payload.session_minutes
        )

    # Eligibility comes first so an ineligible person is not asked for more.
    age: int | None = None
    if payload.date_of_birth is not None:
        age = _age_years(payload.date_of_birth, _today_in(user.timezone))
    elif payload.age_years is not None:
        age = payload.age_years
    if age is not None and not _MIN_ADULT_AGE <= age <= _MAX_ESTIMATE_AGE:
        return _no_estimate("adult_only")
    if payload.pregnant_or_breastfeeding is True:
        return _no_estimate("not_supported")

    missing: list[str] = []
    if payload.sex is None:
        missing.append("sex")
    elif payload.sex == "female" and payload.pregnant_or_breastfeeding is None:
        missing.append("pregnant_or_breastfeeding")
    if age is None:
        missing.append("date_of_birth")
    if payload.height_cm is None:
        missing.append("height")
    if payload.weight_kg is None:
        missing.append("weight")
    level = payload.activity_level or suggested
    if level is None:
        missing.append("activity")
    if missing or age is None or payload.sex is None:
        return _needs_input(missing, suggested)
    assert payload.height_cm is not None and payload.weight_kg is not None
    assert level is not None

    bmr = _bmr(
        weight_kg=payload.weight_kg, height_cm=payload.height_cm, age=age, gender=payload.sex
    )
    result = MaintenanceEstimateRead.model_validate(
        {
            "status": "ok",
            "missing": [],
            "maintenance_kcal": round(bmr * _ACTIVITY_MULTIPLIERS[level]),
            "suggested_activity_level": suggested,
            "activity_level": level,
        }
    )
    if include_goal_previews:
        weight, height, sex = payload.weight_kg, payload.height_cm, payload.sex
        # Use exactly the same inputs and floors as apply_estimate_goal, without any writes.
        def preview(goal: str) -> TargetPreview:
            kcal, protein, carbs, fat = _calculate(
                weight_kg=weight,
                height_cm=height,
                age=age,
                gender=sex,
                activity_level=level,
                goal=goal,
            )
            return TargetPreview(
                calorie_goal=kcal, protein_goal_g=protein, carb_goal_g=carbs, fat_goal_g=fat
            )

        result.goal_previews = GoalPreviews(
            cut=preview("cut"), maintain=preview("maintain"), bulk=preview("bulk")
        )
    return result


async def apply_estimate_goal(
    db: AsyncSession, user: User, payload: MaintenanceGoalApplyRequest
) -> NutritionGoalsRead:
    """The explicit confirmation of an estimate, as ONE transaction. With a goal
    it also sets goal and targets; without one (first-entry completion) only the
    profile fields, activity category and weigh-in are saved and the existing
    goal and targets are left exactly as they were.

    Order: eligibility -> trusted calculation (same _bmr/_calculate as the
    generate endpoint) -> only then writes: profile fields, activity level,
    goal, calories and macros, and the weigh-in. A single commit makes them
    land together; any failure before or at the commit rolls the lot back, so
    the previously stored goal, targets, profile and measurements stay as they
    were. Nothing from the request is logged and eligibility is not stored."""
    age = _age_years(payload.date_of_birth, _today_in(user.timezone))
    if not _MIN_ADULT_AGE <= age <= _MAX_ESTIMATE_AGE:
        raise ValidationAppError("Targets can only be calculated for adults")
    if payload.pregnant_or_breastfeeding is True:
        raise ValidationAppError("Targets cannot be calculated automatically for this answer")
    if payload.sex == "female" and payload.pregnant_or_breastfeeding is None:
        raise ValidationAppError("An eligibility answer is required")

    targets: tuple[int, int, int, int] | None = None
    if payload.nutrition_goal is not None:
        targets = _calculate(
            weight_kg=payload.weight_kg,
            height_cm=payload.height_cm,
            age=age,
            gender=payload.sex,
            activity_level=payload.activity_level,
            goal=payload.nutrition_goal,
        )

    try:
        if user.gender != payload.sex:
            user.gender = payload.sex
        if user.height_cm != payload.height_cm:
            user.height_cm = payload.height_cm
        if user.date_of_birth != payload.date_of_birth:
            user.date_of_birth = payload.date_of_birth
        user.activity_level = payload.activity_level
        if payload.nutrition_goal is not None and targets is not None:
            user.nutrition_goal = payload.nutrition_goal
            user.calorie_goal, user.protein_goal_g, user.carb_goal_g, user.fat_goal_g = targets
        await _record_weigh_in(db, user, payload.weight_kg, payload.body_fat_pct)
        await db.commit()
    except Exception:
        await db.rollback()
        raise
    await db.refresh(user)
    return _to_read(user, missing=await _missing_fields(db, user))


async def _record_weigh_in(
    db: AsyncSession, user: User, weight_kg: Decimal, body_fat_pct: Decimal | None
) -> None:
    """Today's weigh-in without committing (the caller owns the transaction).
    No second measurement for the same weight; a same-day entry keeps its own
    body fat and notes unless a new body fat was given."""
    today = _today_in(user.timezone)
    latest = (
        await db.execute(
            select(BodyMeasurement)
            .where(BodyMeasurement.user_id == user.id)
            .order_by(BodyMeasurement.measured_on.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    same_day = latest is not None and latest.measured_on == today
    if (
        latest is not None
        and abs(latest.weight_kg - weight_kg) < Decimal("0.05")
        and (body_fat_pct is None or body_fat_pct == latest.body_fat_pct)
    ):
        return
    kept_fat = latest.body_fat_pct if same_day and latest is not None else None
    notes = latest.notes if same_day and latest is not None else None
    values = {
        "weight_kg": weight_kg,
        "body_fat_pct": body_fat_pct if body_fat_pct is not None else kept_fat,
        "notes": notes,
    }
    await db.execute(
        pg_insert(BodyMeasurement)
        .values(user_id=user.id, measured_on=today, **values)
        .on_conflict_do_update(
            index_elements=[BodyMeasurement.user_id, BodyMeasurement.measured_on],
            set_=values,
        )
    )
