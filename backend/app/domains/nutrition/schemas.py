"""Request and response models for nutrition goals."""

from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

# Re-exported so callers have one obvious place to import these from, even
# though they are defined alongside Gender in the auth schemas (UserProfile
# needs them too, since activity_level/nutrition_goal are also editable
# through PATCH /users/me).
from app.domains.auth.schemas import ActivityLevel, NutritionGoalKind

__all__ = [
    "ActivityLevel",
    "DailyMovement",
    "GoalPreviews",
    "TargetPreview",
    "MaintenanceEstimateRead",
    "MaintenanceGoalApplyRequest",
    "MaintenanceEstimateRequest",
    "NutritionGoalKind",
    "NutritionGoalsManualUpdate",
    "NutritionGoalsRead",
]

DailyMovement = Literal["seated", "standing_walking", "mostly_active", "physically_demanding"]


class NutritionGoalsRead(BaseModel):
    """Current goals plus, if the auto-calculation can't run yet, what's
    missing. missing_for_calculation is empty once every required input
    (current weight, height, date of birth, gender, activity level, goal)
    is on file — it does not mean the goals themselves are non-null, since
    the user may simply not have generated or entered any yet."""

    activity_level: ActivityLevel | None
    nutrition_goal: NutritionGoalKind | None
    calorie_goal: int | None
    protein_goal_g: int | None
    carb_goal_g: int | None
    fat_goal_g: int | None
    missing_for_calculation: list[str]


class NutritionGoalsManualUpdate(BaseModel):
    """The user overwriting the suggested numbers by hand. Every field is
    optional (PATCH semantics, exclude_unset) so one field can be tweaked
    without resending the rest. Bounds mirror the CHECK constraints — CHECK
    would catch a violation anyway, but failing here returns a clearer 422
    before a query is even made."""

    calorie_goal: int | None = Field(default=None, ge=800, le=8000)
    protein_goal_g: int | None = Field(default=None, ge=0, le=500)
    carb_goal_g: int | None = Field(default=None, ge=0, le=1000)
    fat_goal_g: int | None = Field(default=None, ge=0, le=400)


class MaintenanceEstimateRequest(BaseModel):
    """Inputs of the read-only maintenance preview. Nothing here is stored:
    the endpoint is a pure calculation, so a skipped, abandoned or failed
    first-entry flow leaves the profile and the saved goals untouched.

    Every input is optional so that "not given" is a state the response can
    name (status=needs_input) rather than a 422 — a missing equation input is
    never filled with a guess. Ranges mirror the profile/body endpoints."""

    sex: Literal["male", "female"] | None = None
    date_of_birth: date | None = None
    age_years: int | None = Field(default=None, ge=0, le=130)
    height_cm: Decimal | None = Field(default=None, ge=50, le=300, decimal_places=1)
    weight_kg: Decimal | None = Field(default=None, ge=20, le=400, decimal_places=1)
    # Asked of (and only meaningful for) women; a "yes" means no automatic number.
    pregnant_or_breastfeeding: bool | None = None
    daily_movement: DailyMovement | None = None
    sessions_per_week: int | None = Field(default=None, ge=0, le=14)
    session_minutes: int | None = Field(default=None, ge=5, le=300)
    # The user's own correction of the suggested category; wins over the heuristic.
    activity_level: ActivityLevel | None = None


MaintenanceStatus = Literal["ok", "needs_input", "adult_only", "not_supported"]


class TargetPreview(BaseModel):
    calorie_goal: int
    protein_goal_g: int
    carb_goal_g: int
    fat_goal_g: int


class GoalPreviews(BaseModel):
    cut: TargetPreview
    maintain: TargetPreview
    bulk: TargetPreview


class MaintenanceEstimateRead(BaseModel):
    """status=ok carries maintenance_kcal. Anything else carries no number and
    the client offers skip / manual goals instead; missing lists the inputs
    still needed (needs_input only)."""

    status: MaintenanceStatus
    missing: list[str]
    maintenance_kcal: int | None
    suggested_activity_level: ActivityLevel | None
    activity_level: ActivityLevel | None
    goal_previews: GoalPreviews | None = None


class MaintenanceGoalApplyRequest(BaseModel):
    """The one explicit confirmation after the preview: the confirmed inputs
    plus the chosen goal. The server re-validates and recalculates from these
    (the client's number is never trusted) and writes everything in a single
    transaction. Unlike the preview, nothing here may be missing: a confirm
    with gaps is rejected with 422 before any write."""

    sex: Literal["male", "female"]
    date_of_birth: date
    height_cm: Decimal = Field(ge=50, le=300, decimal_places=1)
    weight_kg: Decimal = Field(ge=20, le=400, decimal_places=1)
    pregnant_or_breastfeeding: bool | None = None
    # The category the person saw (suggested or corrected); raw activity
    # answers are not part of the confirmation and are never stored.
    activity_level: ActivityLevel
    # Omitted = first-entry completion without a goal: profile fields, activity
    # category and the weigh-in are saved, goal and every target stay as they are.
    nutrition_goal: NutritionGoalKind | None = None
    # Optional known body fat for the weigh-in only; never used in the maths.
    body_fat_pct: Decimal | None = Field(default=None, ge=1, le=70, decimal_places=1)
