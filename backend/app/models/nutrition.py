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

The shared reference catalogue (CatalogFood) is separate from all of this: read-only for
users, never edited by them, and never referenced by value. A food taken from it is copied
into the entry (nutrients AND a `source` snapshot) at the moment it is logged, so a later
catalogue update cannot rewrite a past meal.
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
# A catalogue figure keeps the precision its source publishes (USDA SR Legacy: up to 3 places).
_CatalogQty = Numeric(9, 3)

CATALOG_UNITS = ("g", "ml")
CARB_BASES = ("total", "available")
CATALOG_PREPARATIONS = ("raw", "dry", "cooked", "canned", "as_sold")
CATALOG_CATEGORIES = (
    "protein",
    "dairy",
    "grains",
    "legumes",
    "vegetables",
    "fruit",
    "nuts_oils",
)
CATALOG_NUTRIENT_COLUMNS = ("calories", "protein_g", "carbs_g", "fat_g", "fiber_g")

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


class CatalogFood(Base):
    """One record of the shared, read-only reference catalogue (a generic food, not a product).

    Loaded from a committed data file by an Alembic migration (see
    app/data/catalogue/SOURCE.md). The id is a UUIDv5 of provider and provider record id, so it
    is the same in every environment. NULL in a nutrient means the source gives no value; a
    published zero is stored as 0. Calories are the provider's own figure, never a 4/4/9
    estimate. `carb_basis = 'total'` means carbs_g includes fibre.
    """

    __tablename__ = "catalog_foods"

    id: Mapped[UUID] = mapped_column(PgUUID(as_uuid=True), primary_key=True)
    provider: Mapped[str] = mapped_column(Text, nullable=False)
    provider_record_id: Mapped[str] = mapped_column(Text, nullable=False)
    ndb_number: Mapped[str | None] = mapped_column(Text)
    dataset: Mapped[str] = mapped_column(Text, nullable=False)
    # The provider's release (USDA SR Legacy "2018-04"), the date it published this record,
    # and the day WE checked it against the official archive: three different facts.
    dataset_release: Mapped[str] = mapped_column(Text, nullable=False)
    published_on: Mapped[date | None] = mapped_column(Date)
    verified_on: Mapped[date] = mapped_column(Date, nullable=False)
    source_url: Mapped[str] = mapped_column(Text, nullable=False)
    source_license: Mapped[str] = mapped_column(Text, nullable=False)

    name_tr: Mapped[str] = mapped_column(Text, nullable=False)
    # The provider's own description, unedited.
    name_en: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(Text, nullable=False)
    category_tr: Mapped[str] = mapped_column(Text, nullable=False)
    preparation: Mapped[str] = mapped_column(Text, nullable=False)

    ref_amount: Mapped[Decimal] = mapped_column(_Qty, nullable=False)
    ref_unit: Mapped[str] = mapped_column(Text, nullable=False)
    carb_basis: Mapped[str] = mapped_column(Text, nullable=False)
    calories: Mapped[Decimal | None] = mapped_column(_CatalogQty)
    protein_g: Mapped[Decimal | None] = mapped_column(_CatalogQty)
    carbs_g: Mapped[Decimal | None] = mapped_column(_CatalogQty)
    fat_g: Mapped[Decimal | None] = mapped_column(_CatalogQty)
    fiber_g: Mapped[Decimal | None] = mapped_column(_CatalogQty)
    note: Mapped[str | None] = mapped_column(Text)

    created_at: Mapped[created_at]
    updated_at: Mapped[updated_at]

    __table_args__ = (
        UniqueConstraint("provider", "provider_record_id", name="uq_catalog_foods_provider_record"),
        CheckConstraint(
            "ref_amount > 0 AND ref_amount <= 100000", name="catalog_foods_ref_amount_check"
        ),
        CheckConstraint(f"ref_unit IN {CATALOG_UNITS!r}", name="catalog_foods_ref_unit_check"),
        CheckConstraint(f"carb_basis IN {CARB_BASES!r}", name="catalog_foods_carb_basis_check"),
        CheckConstraint(
            f"preparation IN {CATALOG_PREPARATIONS!r}", name="catalog_foods_preparation_check"
        ),
        CheckConstraint(f"category IN {CATALOG_CATEGORIES!r}", name="catalog_foods_category_check"),
        CheckConstraint(
            "char_length(name_tr) BETWEEN 1 AND 80", name="catalog_foods_name_tr_check"
        ),
        CheckConstraint("char_length(name_en) >= 1", name="catalog_foods_name_en_check"),
        *(
            CheckConstraint(
                f"{column} IS NULL OR {column} BETWEEN 0 AND "
                f"{100000 if column == 'calories' else 10000}",
                name=f"catalog_foods_{column}_check",
            )
            for column in CATALOG_NUTRIENT_COLUMNS
        ),
        CheckConstraint(
            "carb_basis <> 'total' OR fiber_g IS NULL OR carbs_g IS NULL OR fiber_g <= carbs_g",
            name="catalog_foods_fibre_within_total_carbs_check",
        ),
        # Same expressions the searches use, so "%term%" can use the trigram indexes.
        Index(
            "idx_catalog_foods_name_tr",
            func.lower(func.immutable_unaccent(name_tr)),
            postgresql_using="gin",
            postgresql_ops={"lower_1": "gin_trgm_ops"},
        ),
        Index(
            "idx_catalog_foods_name_en",
            func.lower(func.immutable_unaccent(name_en)),
            postgresql_using="gin",
            postgresql_ops={"lower_1": "gin_trgm_ops"},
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
    # Set when the food was saved from the shared catalogue: the catalogue row (informational,
    # SET NULL) and a frozen snapshot of its provenance and reference values (see
    # app/domains/nutrition/catalogue.py). NULL for every food the user typed in.
    catalog_food_id: Mapped[UUID | None] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("catalog_foods.id", ondelete="SET NULL")
    )
    source: Mapped[dict[str, Any] | None] = mapped_column(JSONB)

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
        Index("idx_user_foods_catalog", "catalog_food_id"),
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

    # A food taken from the shared catalogue: the row it came from (informational; the
    # catalogue may change or lose it) and an IMMUTABLE snapshot of where the numbers came
    # from (provider, dataset, record, description, reference values) and whether the user
    # changed them. `source` is independent of `source_ref`, which only names a device
    # journal entry. NULL for every entry that did not come from the catalogue.
    catalog_food_id: Mapped[UUID | None] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("catalog_foods.id", ondelete="SET NULL")
    )
    source: Mapped[dict[str, Any] | None] = mapped_column(JSONB)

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
        Index("idx_food_log_catalog", "catalog_food_id"),
        Index(
            "uq_food_log_user_source_ref",
            "user_id",
            "source_ref",
            unique=True,
            postgresql_where=text("source_ref IS NOT NULL"),
        ),
    )


class FoodLogRequest(Base):
    """Receipt for a create / copy / repeat / restore request, kept after the entries are deleted.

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
            "kind IN ('create', 'copy', 'repeat', 'restore')", name="food_log_requests_kind_check"
        ),
    )


class FoodDeletedEntry(Base):
    """A deleted log entry, kept for a while so that Undo can put back exactly what was there.

    The client restores by id only; every value and the provenance snapshot come from this row,
    never from the request. Rows older than the retention window are removed at the account's
    next delete, and all of them with the account.
    """

    __tablename__ = "food_deleted_entries"

    user_id: Mapped[UUID] = mapped_column(
        PgUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    entry_id: Mapped[UUID] = mapped_column(PgUUID(as_uuid=True), primary_key=True)
    entry: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    deleted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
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
