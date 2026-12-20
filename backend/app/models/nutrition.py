"""Food logging: a user's saved foods, their daily log, and the bookkeeping around it.

Three rules shape every table here.

1. NULL means "unknown", never zero. A label that does not print fibre leaves
   fiber_g NULL; writing 0 would claim the food has none, and a day total built
   on that would be silently wrong.
2. A log entry holds a SNAPSHOT of the nutrients eaten. Editing or deleting a
   saved food (user_foods) must never rewrite what was already logged, so the
   link back to the food is informational and ON DELETE SET NULL.
3. The diary day is stored, not derived. `log_date` is the calendar day the user
   chose to file the entry under; `eaten_at` is an optional UTC instant that
   only exists when the app really knew when the food was eaten. Grouping by
   day reads log_date, so changing the account timezone later cannot move
   yesterday's dinner to another day, and a backfilled entry never carries an
   invented time of day.
"""

from datetime import date, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import (
    ARRAY,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PgUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, created_at, updated_at

UNITS = ("g", "ml", "serving")
MEALS = ("breakfast", "lunch", "dinner", "snack")
KCAL_SOURCES = ("computed", "manual")

# One macro or kcal figure, to two decimals. Wide enough for the largest value
# the checks below allow (100 000 kcal for a whole-day "serving").
_Qty = Numeric(9, 2)

_NUTRIENT_COLUMNS = (
    "calories",
    "protein_g",
    "carbs_g",
    "fat_g",
    "fiber_g",
    "sugar_g",
    "saturated_fat_g",
    "salt_g",
)


def _nutrient_checks(prefix: str) -> tuple[CheckConstraint, ...]:
    """Bounds and the two "part cannot exceed the whole" rules, for either table."""
    return (
        CheckConstraint("calories BETWEEN 0 AND 100000", name=f"{prefix}_calories_check"),
        *(
            CheckConstraint(f"{column} BETWEEN 0 AND 10000", name=f"{prefix}_{column}_check")
            for column in _NUTRIENT_COLUMNS[1:]
        ),
        CheckConstraint(
            "saturated_fat_g IS NULL OR fat_g IS NULL OR saturated_fat_g <= fat_g",
            name=f"{prefix}_saturated_within_fat_check",
        ),
        CheckConstraint(
            "sugar_g IS NULL OR carbs_g IS NULL OR sugar_g <= carbs_g",
            name=f"{prefix}_sugar_within_carbs_check",
        ),
        CheckConstraint(
            f"kcal_source IS NULL OR kcal_source IN {KCAL_SOURCES!r}",
            name=f"{prefix}_kcal_source_check",
        ),
    )


class UserFood(Base):
    """A food the user saved, with its nutrients for one reference amount.

    Typically 100 g / 100 ml from a label, or 1 serving of a home recipe.
    """

    __tablename__ = "user_foods"

    id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    user_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    brand: Mapped[str | None] = mapped_column(Text)
    ref_amount: Mapped[Decimal] = mapped_column(_Qty, nullable=False)
    ref_unit: Mapped[str] = mapped_column(Text, nullable=False)

    calories: Mapped[Decimal | None] = mapped_column(_Qty)
    protein_g: Mapped[Decimal | None] = mapped_column(_Qty)
    carbs_g: Mapped[Decimal | None] = mapped_column(_Qty)
    fat_g: Mapped[Decimal | None] = mapped_column(_Qty)
    fiber_g: Mapped[Decimal | None] = mapped_column(_Qty)
    sugar_g: Mapped[Decimal | None] = mapped_column(_Qty)
    saturated_fat_g: Mapped[Decimal | None] = mapped_column(_Qty)
    salt_g: Mapped[Decimal | None] = mapped_column(_Qty)
    kcal_source: Mapped[str | None] = mapped_column(Text)

    is_favorite: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    # What the user last ate of it, in ref_unit, so a one-tap add repeats it.
    last_amount: Mapped[Decimal | None] = mapped_column(_Qty)
    # Hash of the identifying content (name, unit, reference amount, nutrients).
    # Saving the same food twice, or importing it again after a partial transfer,
    # finds the existing row instead of piling up duplicates.
    content_key: Mapped[str] = mapped_column(Text, nullable=False)

    created_at: Mapped[created_at]
    updated_at: Mapped[updated_at]

    __table_args__ = (
        CheckConstraint(f"ref_unit IN {UNITS!r}", name="user_foods_ref_unit_check"),
        CheckConstraint(
            "ref_amount > 0 AND ref_amount <= 100000", name="user_foods_ref_amount_check"
        ),
        CheckConstraint(
            "last_amount IS NULL OR (last_amount > 0 AND last_amount <= 100000)",
            name="user_foods_last_amount_check",
        ),
        CheckConstraint("char_length(name) BETWEEN 1 AND 80", name="user_foods_name_check"),
        *_nutrient_checks("user_foods"),
        UniqueConstraint("user_id", "content_key", name="uq_user_foods_user_content"),
        # Same expression as the exercise search, so accent-insensitive substring
        # matches ("gogus" finds "Göğüs") can use the trigram index.
        Index(
            "idx_user_foods_name",
            func.lower(func.immutable_unaccent(name)),
            postgresql_using="gin",
            postgresql_ops={"lower_1": "gin_trgm_ops"},
        ),
        Index("idx_user_foods_user", "user_id"),
    )


class FoodLogEntry(Base):
    """One food eaten, filed under one diary day."""

    __tablename__ = "food_log_entries"

    id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    user_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    user_food_id: Mapped[UUID | None] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("user_foods.id", ondelete="SET NULL")
    )
    name: Mapped[str | None] = mapped_column(Text)
    # NULL only for entries transferred from an older device journal that had no meal.
    meal: Mapped[str | None] = mapped_column(Text)

    # The diary day, in the user's calendar. Authoritative for grouping.
    log_date: Mapped[date] = mapped_column(Date, nullable=False)
    # When it was eaten, if that was known (UTC). NULL for backfilled, copied and
    # repeated entries: the app does not invent a time of day.
    eaten_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    amount: Mapped[Decimal | None] = mapped_column(_Qty)
    unit: Mapped[str | None] = mapped_column(Text)

    calories: Mapped[Decimal | None] = mapped_column(_Qty)
    protein_g: Mapped[Decimal | None] = mapped_column(_Qty)
    carbs_g: Mapped[Decimal | None] = mapped_column(_Qty)
    fat_g: Mapped[Decimal | None] = mapped_column(_Qty)
    fiber_g: Mapped[Decimal | None] = mapped_column(_Qty)
    sugar_g: Mapped[Decimal | None] = mapped_column(_Qty)
    saturated_fat_g: Mapped[Decimal | None] = mapped_column(_Qty)
    salt_g: Mapped[Decimal | None] = mapped_column(_Qty)
    # 'computed': the calories are the 4/4/9 estimate from the macros.
    # 'manual': they came from a label or from the user. Never overwritten by a
    # later estimate; NULL when calories are unknown.
    kcal_source: Mapped[str | None] = mapped_column(Text)

    # The id the entry had in the device journal it was transferred from, so a
    # transfer that is run twice finds the first one instead of duplicating it.
    source_ref: Mapped[str | None] = mapped_column(Text)

    created_at: Mapped[created_at]
    updated_at: Mapped[updated_at]

    __table_args__ = (
        CheckConstraint(f"meal IS NULL OR meal IN {MEALS!r}", name="food_log_entries_meal_check"),
        CheckConstraint(f"unit IS NULL OR unit IN {UNITS!r}", name="food_log_entries_unit_check"),
        CheckConstraint(
            "(amount IS NULL) = (unit IS NULL)", name="food_log_entries_amount_unit_pair_check"
        ),
        CheckConstraint(
            "amount IS NULL OR (amount > 0 AND amount <= 100000)",
            name="food_log_entries_amount_check",
        ),
        CheckConstraint(
            "name IS NULL OR char_length(name) BETWEEN 1 AND 80",
            name="food_log_entries_name_check",
        ),
        *_nutrient_checks("food_log_entries"),
        Index("idx_food_log_user_date", "user_id", "log_date"),
        Index("idx_food_log_user_food", "user_food_id"),
        Index(
            "uq_food_log_user_source_ref",
            "user_id",
            "source_ref",
            unique=True,
            postgresql_where=text("source_ref IS NOT NULL"),
        ),
    )


class FoodLogRequest(Base):
    """Receipt for a create / copy / repeat request, kept after the entries are deleted.

    A phone that lost the response retries with the same request_id. Without a
    receipt that outlives the entry, a retry that arrives after the user pressed
    Undo would put the food back. entry_ids has no foreign key for that reason.
    """

    __tablename__ = "food_log_requests"

    user_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    request_id: Mapped[UUID] = mapped_column(PgUUID(as_uuid=True), primary_key=True)
    request_hash: Mapped[str] = mapped_column(Text, nullable=False)
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    entry_ids: Mapped[list[UUID]] = mapped_column(ARRAY(PgUUID(as_uuid=True)), nullable=False)
    created_at: Mapped[created_at]

    __table_args__ = (
        CheckConstraint(
            "kind IN ('create', 'copy', 'repeat')", name="food_log_requests_kind_check"
        ),
    )


class FoodImportReceipt(Base):
    """What a device-journal transfer did with one on-phone entry, kept after the entry is gone.

    The transfer is retried until the phone is sure the server has everything, and a retry
    may arrive after the user deleted (or edited) the entry it created. The receipt is what
    makes the replay respect that: a source_ref that has a receipt is never created again.
    entry_id has no foreign key for the same reason as FoodLogRequest.entry_ids.

    `original` is the entry exactly as the phone sent it, before any figure was cleared, so
    the device values stay recoverable when the server's version differs (it was edited after
    the transfer, or an impossible fat / sugar figure had to be dropped).
    """

    __tablename__ = "food_import_receipts"

    user_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    source_ref: Mapped[str] = mapped_column(Text, primary_key=True)
    entry_id: Mapped[UUID | None] = mapped_column(PgUUID(as_uuid=True))
    # A figure had to be cleared to store the entry (the original keeps it).
    adjusted: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    # A later transfer found the server's entry different from what the phone holds.
    conflicted: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    original: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[created_at]


class FoodDayGoals(Base):
    """The goals that applied on a diary day, frozen when its first entry was logged.

    Goals change over time; "you ate 2 100 of 2 400" must keep meaning what it
    meant that day. A day without a row falls back to the current goals.
    """

    __tablename__ = "food_day_goals"

    user_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    log_date: Mapped[date] = mapped_column(Date, primary_key=True)
    calorie_goal: Mapped[int | None] = mapped_column(Integer)
    protein_goal_g: Mapped[int | None] = mapped_column(SmallInteger)
    carb_goal_g: Mapped[int | None] = mapped_column(SmallInteger)
    fat_goal_g: Mapped[int | None] = mapped_column(SmallInteger)
    created_at: Mapped[created_at]
