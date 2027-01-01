"""Request and response models for nutrition goals."""

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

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


# ───────────────────────── Food logging ─────────────────────────
#
# Numbers cross the API as plain JSON numbers with at most two decimals. They are
# stored as NUMERIC(9, 2); the service quantises on the way in, so 12.345 is
# stored as 12.35 and read back as 12.35, never as a binary-float neighbour.

Meal = Literal["breakfast", "lunch", "dinner", "snack"]
FoodUnit = Literal["g", "ml", "serving"]
KcalSource = Literal["computed", "manual"]

NUTRIENT_FIELDS = (
    "calories",
    "protein_g",
    "carbs_g",
    "fat_g",
    "fiber_g",
    "sugar_g",
    "saturated_fat_g",
    "salt_g",
)
MACRO_FIELDS = ("protein_g", "carbs_g", "fat_g")

# A "computed" calorie figure must agree with 4/4/9 within this many kcal; the
# slack covers rounding of the three macros to two decimals.
COMPUTED_KCAL_TOLERANCE = 0.5

_NAME_MAX = 80
_Grams = Annotated[float, Field(ge=0, le=10_000)]
_Kcal = Annotated[float, Field(ge=0, le=100_000)]
_Amount = Annotated[float, Field(gt=0, le=100_000)]


def clean_name(value: str | None) -> str | None:
    """Trim; blank means "no name"; reject line breaks and over-long names."""
    if value is None:
        return None
    stripped = value.strip()
    if not stripped:
        return None
    if len(stripped) > _NAME_MAX or "\n" in stripped or "\r" in stripped:
        raise ValueError(f"name must be one line of at most {_NAME_MAX} characters")
    return stripped


def computed_calories(protein_g: float, carbs_g: float, fat_g: float) -> float:
    """The 4/4/9 estimate, the same arithmetic as the nutrition goals screen."""
    return 4 * (protein_g + carbs_g) + 9 * fat_g


class _NutrientBase(BaseModel):
    """The eight nutrients and the calorie source, with bounds but no cross-field rules."""

    calories: _Kcal | None = None
    protein_g: _Grams | None = None
    carbs_g: _Grams | None = None
    fat_g: _Grams | None = None
    fiber_g: _Grams | None = None
    sugar_g: _Grams | None = None
    saturated_fat_g: _Grams | None = None
    salt_g: _Grams | None = None
    kcal_source: KcalSource | None = None


class NutrientFields(_NutrientBase):
    """The eight nutrients plus where the calorie figure came from.

    None is "unknown" and is different from 0: a label that omits fibre is not a
    food with no fibre. Saturated fat cannot exceed fat, sugars cannot exceed
    carbohydrate. kcal_source is 'computed' only for the app's own 4/4/9
    estimate (at least one macro known, calories agreeing with the macros, an unknown
    macro counting as 0 in that arithmetic only); a figure the
    user typed or read off a label is 'manual', and an unknown figure has no
    source.
    """

    @model_validator(mode="after")
    def _consistent_nutrients(self) -> "NutrientFields":
        values = {field: getattr(self, field) for field in NUTRIENT_FIELDS}
        problem = nutrient_problem({**values, "kcal_source": self.kcal_source})
        if problem:
            raise ValueError(problem)
        return self


def nutrient_problem(values: dict[str, Any]) -> str | None:
    """Why this set of nutrient values is inconsistent, or None. Shared with PATCH."""
    fat, sat = values.get("fat_g"), values.get("saturated_fat_g")
    if fat is not None and sat is not None and sat > fat:
        return "saturated_fat_g cannot exceed fat_g"
    carbs, sugar = values.get("carbs_g"), values.get("sugar_g")
    if carbs is not None and sugar is not None and sugar > carbs:
        return "sugar_g cannot exceed carbs_g"
    calories, source = values.get("calories"), values.get("kcal_source")
    if calories is None:
        return "kcal_source needs calories" if source is not None else None
    if source == "computed":
        known = [values.get(field) for field in MACRO_FIELDS]
        if all(m is None for m in known):
            return "computed calories need at least one of protein_g, carbs_g, fat_g"
        # An unknown macro counts as 0 in the estimate only; it stays unknown in storage.
        protein, carbs_g, fat_g = (m or 0 for m in known)
        if abs(calories - computed_calories(protein, carbs_g, fat_g)) > COMPUTED_KCAL_TOLERANCE:
            return "computed calories do not match the macros (4/4/9)"
    return None


def is_eligible_new_entry(values: dict[str, Any]) -> bool:
    """The rule for anything the user submits: calories above zero, or at least one macro known."""
    calories = values.get("calories")
    if calories is not None and calories > 0:
        return True
    return any(values.get(field) is not None for field in MACRO_FIELDS)


NOT_ELIGIBLE = "An entry needs calories above zero or at least one of protein, carbs or fat"


class UserFoodIn(NutrientFields):
    """A food worth saving: nutrients for one reference amount (100 g, 100 ml, 1 serving)."""

    name: str
    brand: str | None = None
    ref_amount: _Amount = 1
    ref_unit: FoodUnit = "serving"
    is_favorite: bool = False

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        cleaned = clean_name(value)
        if cleaned is None:
            raise ValueError("a saved food needs a name")
        return cleaned

    @field_validator("brand")
    @classmethod
    def _brand(cls, value: str | None) -> str | None:
        return clean_name(value)


class UserFoodPatch(BaseModel):
    """Partial update of a saved food. Fields not sent are left alone; null clears a nutrient."""

    name: str | None = None
    brand: str | None = None
    ref_amount: _Amount | None = None
    ref_unit: FoodUnit | None = None
    is_favorite: bool | None = None
    calories: _Kcal | None = None
    protein_g: _Grams | None = None
    carbs_g: _Grams | None = None
    fat_g: _Grams | None = None
    fiber_g: _Grams | None = None
    sugar_g: _Grams | None = None
    saturated_fat_g: _Grams | None = None
    salt_g: _Grams | None = None
    kcal_source: KcalSource | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = clean_name(value)
        if cleaned is None:
            raise ValueError("a saved food needs a name")
        return cleaned

    @field_validator("brand")
    @classmethod
    def _brand(cls, value: str | None) -> str | None:
        return clean_name(value)


class FoodSourceReference(BaseModel):
    """The provider's values, frozen at the reference amount they were published for."""

    amount: float
    unit: FoodUnit
    carb_basis: Literal["total", "available"]
    nutrients: dict[str, float | None]


class FoodSource(BaseModel):
    """Where a catalogue-derived food's numbers came from, copied at the time it was saved.

    `provider` (who published the figures) and `capture` (how they reached this account) are
    different things. `edited` is true when the stored figures no longer equal the provider's
    reference scaled to the stored amount; `reference` always keeps the provider's own values.
    """

    provider: str
    provider_record_id: str
    dataset: str
    dataset_release: str
    published_on: date | None
    verified_on: date
    source_url: str
    license: str
    description: str
    name_tr: str
    preparation: str
    category: str
    capture: str
    reference: FoodSourceReference
    edited: bool


class UserFoodRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    brand: str | None
    ref_amount: float
    ref_unit: FoodUnit
    calories: float | None
    protein_g: float | None
    carbs_g: float | None
    fat_g: float | None
    fiber_g: float | None
    sugar_g: float | None
    saturated_fat_g: float | None
    salt_g: float | None
    kcal_source: KcalSource | None
    is_favorite: bool
    last_amount: float | None
    created_at: datetime
    # Set when the food was saved from the shared catalogue.
    catalog_food_id: UUID | None = None
    source: FoodSource | None = None


class FoodLogEntryCreate(NutrientFields):
    """One food eaten.

    The diary day comes from log_date, from eaten_at (read in the account's
    timezone), or from both when they agree. Send eaten_at only when the food was
    eaten about now; a backfilled day sends log_date alone and no time is
    invented. `request_id` makes the request safe to retry.
    """

    request_id: UUID
    meal: Meal
    log_date: date | None = None
    eaten_at: AwareDatetime | None = None
    name: str | None = None
    amount: _Amount | None = None
    unit: FoodUnit | None = None
    user_food_id: UUID | None = None
    # Save this as a food in the same transaction (and link the entry to it).
    save_food: UserFoodIn | None = None
    # Log a food of the shared catalogue: `amount` and `unit` (the catalogue's reference
    # unit) say how much; the server scales the catalogue figures and freezes them with their
    # provenance. Nutrient fields are then optional: sent, they are the user's own edit of
    # the figures and the entry is marked as edited.
    catalog_food_id: UUID | None = None
    # With save_food only: the account's own saved food or log entry this food was built from.
    # The server copies that row's provenance snapshot; a client cannot send one. With
    # save_food, catalog_food_id means the same: where the figures started from.
    origin_food_id: UUID | None = None
    origin_entry_id: UUID | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, value: str | None) -> str | None:
        return clean_name(value)

    @model_validator(mode="after")
    def _entry_rules(self) -> "FoodLogEntryCreate":
        if self.log_date is None and self.eaten_at is None:
            raise ValueError("send log_date, eaten_at or both")
        if (self.amount is None) != (self.unit is None):
            raise ValueError("amount and unit go together")
        if self.user_food_id is not None and self.save_food is not None:
            raise ValueError("send user_food_id or save_food, not both")
        origins = (self.catalog_food_id, self.origin_food_id, self.origin_entry_id)
        if sum(origin is not None for origin in origins) > 1:
            raise ValueError("send only one of catalog_food_id, origin_food_id, origin_entry_id")
        if self.save_food is None and (self.origin_food_id or self.origin_entry_id):
            raise ValueError("origin_food_id and origin_entry_id go with save_food")
        if self.catalog_food_id is not None and self.user_food_id is not None:
            raise ValueError("send catalog_food_id without user_food_id")
        if self.catalog_food_id is not None and self.save_food is None:
            if self.amount is None:
                raise ValueError("a catalogue food needs an amount and a unit")
            supplied = {*NUTRIENT_FIELDS, "kcal_source"} & self.model_fields_set
            if supplied and not is_eligible_new_entry(self.model_dump()):
                raise ValueError(NOT_ELIGIBLE)
            return self
        if not is_eligible_new_entry(self.model_dump()):
            raise ValueError(NOT_ELIGIBLE)
        return self


class FoodLogEntryPatch(BaseModel):
    """Edit any part of an entry. Fields not sent stay; null clears a nutrient or the amount."""

    meal: Meal | None = None
    log_date: date | None = None
    name: str | None = None
    amount: _Amount | None = None
    unit: FoodUnit | None = None
    calories: _Kcal | None = None
    protein_g: _Grams | None = None
    carbs_g: _Grams | None = None
    fat_g: _Grams | None = None
    fiber_g: _Grams | None = None
    sugar_g: _Grams | None = None
    saturated_fat_g: _Grams | None = None
    salt_g: _Grams | None = None
    kcal_source: KcalSource | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, value: str | None) -> str | None:
        return clean_name(value)

    @model_validator(mode="after")
    def _not_null_columns(self) -> "FoodLogEntryPatch":
        for field in ("meal", "log_date"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be cleared")
        return self


class FoodLogEntryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    meal: Meal | None
    log_date: date
    eaten_at: datetime | None
    name: str | None
    amount: float | None
    unit: FoodUnit | None
    calories: float | None
    protein_g: float | None
    carbs_g: float | None
    fat_g: float | None
    fiber_g: float | None
    sugar_g: float | None
    saturated_fat_g: float | None
    salt_g: float | None
    kcal_source: KcalSource | None
    user_food_id: UUID | None
    created_at: datetime
    # Set when the food came from the shared catalogue (see FoodSource).
    catalog_food_id: UUID | None = None
    source: FoodSource | None = None


class FoodRestoreRequest(BaseModel):
    """Put a deleted entry back. Carries no values: the server restores what it kept."""

    request_id: UUID


class FoodCopyRequest(BaseModel):
    """Copy one entry to another diary day. The copy has no eaten_at."""

    request_id: UUID
    target_date: date
    meal: Meal | None = None


class FoodRepeatRequest(BaseModel):
    """Copy a whole meal of one day to another, all or nothing."""

    request_id: UUID
    source_date: date
    source_meal: Meal
    target_date: date
    target_meal: Meal | None = None


class NutrientTotals(BaseModel):
    """Sums over entries. A nutrient is None when any entry leaves it unknown."""

    calories: float | None
    protein_g: float | None
    carbs_g: float | None
    fat_g: float | None


class MealGroup(BaseModel):
    meal: Meal | None
    totals: NutrientTotals
    entries: list[FoodLogEntryRead]


class DayGoals(BaseModel):
    calorie_goal: int | None
    protein_goal_g: int | None
    carb_goal_g: int | None
    fat_goal_g: int | None
    # snapshot: frozen when the day's first entry was logged. current: today's goals,
    # used for a day that has no snapshot. none: nothing to compare against.
    source: Literal["snapshot", "current", "none"]


class FoodDayRead(BaseModel):
    date: date
    entry_count: int
    totals: NutrientTotals
    goals: DayGoals
    meals: list[MealGroup]


class FoodHistoryRead(BaseModel):
    """Days that have entries, newest first. Goals are the day's own snapshot or none."""

    days: list[FoodDayRead]
    next_before: date | None


class RecentFoodRead(BaseModel):
    """A food eaten lately, with the amount and nutrients of the last time it was logged."""

    user_food_id: UUID | None
    name: str
    amount: float | None
    unit: FoodUnit | None
    calories: float | None
    protein_g: float | None
    carbs_g: float | None
    fat_g: float | None
    fiber_g: float | None
    sugar_g: float | None
    saturated_fat_g: float | None
    salt_g: float | None
    kcal_source: KcalSource | None
    is_favorite: bool
    last_logged_on: date
    # Set when the last use came from the shared catalogue, edited figures included, so that
    # logging it again keeps its source.
    catalog_food_id: UUID | None = None
    # The entry of the last use, when it carries a source: what "Save to My foods" sends as
    # origin_entry_id. Set even after the catalogue row is gone.
    origin_entry_id: UUID | None = None


# ───────────────────────── Device transfer ─────────────────────────


class ImportEntry(_NutrientBase):
    """One entry from the encrypted journal an older app version kept on the phone.

    Not held to the "new submission" calorie rule: an old entry that was logged with
    zero calories still has to arrive.
    """

    source_ref: Annotated[str, Field(min_length=1, max_length=80)]
    log_date: date
    # The "HH:MM" the old journal recorded, in the account's timezone; None if it had none.
    time: Annotated[str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")] | None = None
    meal: Meal | None = None
    name: str | None = None
    amount: _Amount | None = None
    unit: FoodUnit | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, value: str | None) -> str | None:
        return clean_name(value)

    @model_validator(mode="after")
    def _pair(self) -> "ImportEntry":
        if (self.amount is None) != (self.unit is None):
            raise ValueError("amount and unit go together")
        return self


class ImportDayGoals(BaseModel):
    log_date: date
    calorie_goal: Annotated[int, Field(ge=0, le=100_000)] | None = None
    protein_goal_g: Annotated[int, Field(ge=0, le=10_000)] | None = None
    carb_goal_g: Annotated[int, Field(ge=0, le=10_000)] | None = None
    fat_goal_g: Annotated[int, Field(ge=0, le=10_000)] | None = None


class ImportRequest(BaseModel):
    """One chunk of a device transfer. Chunks are independent and each is safe to repeat."""

    foods: list[UserFoodIn] = Field(default_factory=list, max_length=500)
    entries: list[ImportEntry] = Field(default_factory=list, max_length=300)
    day_goals: list[ImportDayGoals] = Field(default_factory=list, max_length=400)


class ImportResult(BaseModel):
    """What the server did with a chunk.

    `persisted` is true only when every item is now stored (or was already stored with
    the same content). The phone deletes its local copy only after that.
    """

    persisted: bool
    entries_created: int
    entries_unchanged: int
    # Entries whose receipt shows they were transferred before and have since been deleted
    # from the account. They are NOT created again.
    entries_deleted: int = 0
    # Same source_ref, different content: the server keeps its version (it was edited
    # after an earlier transfer) and these ids are listed so nothing is silent.
    entries_conflicting: list[str]
    # Entries whose saturated-fat or sugar figure was larger than fat or carbohydrate
    # (the old journal never checked); that one figure was dropped to unknown. Counted for
    # every entry of the chunk that was adjusted when it was first stored, so a retry that
    # finds them already stored reports the same number.
    entries_adjusted: int
    foods_created: int
    foods_matched: int
    day_goals_created: int
    day_goals_kept: int


class ImportArchiveItem(BaseModel):
    """An entry whose phone values differ from what the account holds, with those values."""

    source_ref: str
    # The entry in the account now; None once the user deleted it.
    entry_id: UUID | None
    adjusted: bool
    conflicted: bool
    # Exactly what the phone sent, before any figure was cleared.
    original: dict[str, Any]


class ImportArchive(BaseModel):
    items: list[ImportArchiveItem]


# ───────────────────────── Shared catalogue ─────────────────────────

CatalogCategory = Literal[
    "protein", "dairy", "grains", "legumes", "vegetables", "fruit", "nuts_oils"
]
CatalogPreparation = Literal["raw", "dry", "cooked", "canned", "as_sold"]


class CatalogFoodRead(BaseModel):
    """A generic reference food of the shared, read-only catalogue.

    Figures are for `ref_amount` `ref_unit` (100 g for every USDA record). Calories are the
    provider's own figure; `carbs_g` includes fibre when `carb_basis` is "total". A null
    nutrient is unknown, never zero. These are reference compositions, not a particular brand
    or recipe.
    """

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    provider: str
    provider_record_id: str
    dataset: str
    dataset_release: str
    published_on: date | None
    verified_on: date
    source_url: str
    source_license: str
    name_tr: str
    name_en: str
    category: CatalogCategory
    category_tr: str
    preparation: CatalogPreparation
    ref_amount: float
    ref_unit: Literal["g", "ml"]
    carb_basis: Literal["total", "available"]
    calories: float | None
    protein_g: float | None
    carbs_g: float | None
    fat_g: float | None
    fiber_g: float | None
    note: str | None


class CatalogSaveRequest(BaseModel):
    """Save a catalogue food into the account's own foods (and optionally star it)."""

    is_favorite: bool = False
