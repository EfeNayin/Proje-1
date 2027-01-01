"""Food logging business logic: saved foods, the daily log and the device transfer.

Conventions that hold across this module:

* Everything is scoped by user_id in the query itself. A row that belongs to
  someone else is "not found", never "forbidden", so ids cannot be probed.
* A log entry stores a snapshot of the nutrients eaten; saved foods only
  provide a starting point (see app.models.nutrition).
* The diary day is `log_date`. `eaten_at` is only set when the app knew when the
  food was eaten; this module never invents one. When both are sent they must
  agree in the account's timezone.
* Create / copy / repeat / restore are idempotent through food_log_requests receipts that
  outlive the entries: a retry that arrives after the entry was deleted answers
  410 instead of recreating it.
* Provenance is only ever copied from a row the server already holds (the catalogue, or
  the account's own food, entry or deleted entry). No request carries a snapshot.
"""

import copy
import hashlib
import json
import unicodedata
from collections.abc import Iterable, Sequence
from datetime import UTC, date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, NamedTuple, cast
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import ColumnElement, delete, func, literal, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, GoneError, NotFoundError, ValidationAppError
from app.domains.nutrition import catalogue
from app.domains.nutrition.schemas import (
    MACRO_FIELDS,
    NOT_ELIGIBLE,
    NUTRIENT_FIELDS,
    DayGoals,
    FoodCopyRequest,
    FoodDayRead,
    FoodHistoryRead,
    FoodLogEntryCreate,
    FoodLogEntryPatch,
    FoodLogEntryRead,
    FoodRepeatRequest,
    FoodRestoreRequest,
    ImportArchive,
    ImportArchiveItem,
    ImportDayGoals,
    ImportEntry,
    ImportRequest,
    ImportResult,
    MealGroup,
    NutrientTotals,
    RecentFoodRead,
    UserFoodIn,
    UserFoodPatch,
    UserFoodRead,
    is_eligible_new_entry,
    nutrient_problem,
)
from app.models import (
    CatalogFood,
    FoodDayGoals,
    FoodDeletedEntry,
    FoodImportReceipt,
    FoodLogEntry,
    FoodLogRequest,
    User,
    UserFood,
)

MEAL_ORDER = ("breakfast", "lunch", "dinner", "snack")
_TWO_PLACES = Decimal("0.01")
# How far from today a diary day may be. Generous both ways: backfilling a few years
# is real, planning a week ahead is real, a year 2999 is a typo.
_MAX_PAST_DAYS = 3650
_MAX_FUTURE_DAYS = 366
HISTORY_PAGE_DAYS = 14
RECENT_LIMIT = 25
_RECENT_SCAN = 400
# How long a deleted entry is kept for Undo, at least; older ones go at the next delete.
DELETED_RETENTION = timedelta(hours=24)
# Request fields added after the first release: left out of the request hash when unused, so a
# retry that spans a deployment still matches its receipt.
_HASH_ONLY_WHEN_SET = ("catalog_food_id", "origin_food_id", "origin_entry_id")


# ───────────────────────── small helpers ─────────────────────────


def _q(value: float | Decimal | None) -> Decimal | None:
    """Two decimals, half up, from the number as written (not its binary neighbour)."""
    if value is None:
        return None
    return Decimal(str(value)).quantize(_TWO_PLACES, rounding=ROUND_HALF_UP)


def _f(value: Decimal | None) -> float | None:
    return None if value is None else float(value)


def _zone(user: User) -> ZoneInfo:
    return ZoneInfo(user.timezone)


def _today(user: User) -> date:
    return datetime.now(_zone(user)).date()


def _check_day_in_range(user: User, day: date) -> None:
    today = _today(user)
    if day < today - timedelta(days=_MAX_PAST_DAYS) or day > today + timedelta(
        days=_MAX_FUTURE_DAYS
    ):
        raise ValidationAppError("That day is too far from today to log food on")


def resolve_day(user: User, log_date: date | None, eaten_at: datetime | None) -> date:
    """The diary day for a new entry. See the module docstring for the rule."""
    if eaten_at is not None:
        local = eaten_at.astimezone(_zone(user)).date()
        if log_date is not None and log_date != local:
            raise ValidationAppError(
                f"log_date {log_date} is not the day of eaten_at in your timezone "
                f"({user.timezone}): {local}"
            )
        day = local
    elif log_date is not None:
        day = log_date
    else:  # the schema forbids this; keep the function total
        raise ValidationAppError("send log_date, eaten_at or both")
    _check_day_in_range(user, day)
    return day


def _canonical_hash(payload: dict[str, Any]) -> str:
    return hashlib.sha256(
        json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str).encode()
    ).hexdigest()


def _nutrient_values(source: Any) -> dict[str, Decimal | None]:
    return {field: _q(getattr(source, field)) for field in NUTRIENT_FIELDS}


def _content_key(
    name: str,
    brand: str | None,
    unit: str,
    ref_amount: Decimal,
    nutrients: dict[str, Decimal | None],
) -> str:
    """What makes two saved foods "the same food": identity, reference amount and numbers."""
    parts: list[Any] = [
        unicodedata.normalize("NFC", name).casefold(),
        unicodedata.normalize("NFC", brand).casefold() if brand else None,
        unit,
        format(ref_amount, ".2f"),
        *(
            None if nutrients[f] is None else format(cast(Decimal, nutrients[f]), ".2f")
            for f in NUTRIENT_FIELDS
        ),
    ]
    return hashlib.sha256(json.dumps(parts, separators=(",", ":")).encode()).hexdigest()


def _food_nutrients(food: UserFood) -> dict[str, Decimal | None]:
    return {field: getattr(food, field) for field in NUTRIENT_FIELDS}


def _normalised(column: Any) -> ColumnElement[str]:
    """Same expression as idx_user_foods_name, so the trigram index serves the search."""
    return cast(ColumnElement[str], func.lower(func.immutable_unaccent(column)))


# ───────────────────────── saved foods ─────────────────────────


async def _owned_food(db: AsyncSession, user: User, food_id: UUID) -> UserFood:
    food = await db.scalar(
        select(UserFood).where(UserFood.id == food_id, UserFood.user_id == user.id)
    )
    if food is None:
        raise NotFoundError("Food not found")
    return food


async def get_catalog_food(db: AsyncSession, catalog_food_id: UUID) -> CatalogFood:
    """A row of the shared catalogue; it is the same for every account."""
    food = await db.get(CatalogFood, catalog_food_id)
    if food is None:
        raise NotFoundError("Catalogue food not found")
    return food


class Origin(NamedTuple):
    """Where a food's figures started: a provenance snapshot the server holds, and its row."""

    source: dict[str, Any]
    catalog_food_id: UUID | None


def catalogue_origin(row: CatalogFood) -> Origin:
    return Origin(catalogue.build_source(row), row.id)


def _copied_origin(row: UserFood | FoodLogEntry) -> Origin | None:
    if row.source is None:
        return None
    return Origin(copy.deepcopy(row.source), row.catalog_food_id)


async def _find_or_create_food(
    db: AsyncSession, user: User, payload: UserFoodIn, origin: Origin | None = None
) -> tuple[UserFood, bool]:
    """Save a food, or return the identical one that already exists. (food, created).

    With an `origin`, the saved food carries its provenance snapshot. An identical food that
    already exists is returned as it is; it only receives the snapshot if it had none.
    """
    nutrients = _nutrient_values(payload)
    ref_amount = cast(Decimal, _q(payload.ref_amount))
    key = _content_key(payload.name, payload.brand, payload.ref_unit, ref_amount, nutrients)
    existing = await db.scalar(
        select(UserFood).where(UserFood.user_id == user.id, UserFood.content_key == key)
    )
    if existing is not None:
        if payload.is_favorite and not existing.is_favorite:
            existing.is_favorite = True
        if origin is not None and existing.source is None:
            existing.source = catalogue.with_edited_flag(
                origin.source, ref_amount, payload.ref_unit, nutrients
            )
            existing.catalog_food_id = origin.catalog_food_id
        return existing, False
    food = UserFood(
        user_id=user.id,
        name=payload.name,
        brand=payload.brand,
        ref_amount=ref_amount,
        ref_unit=payload.ref_unit,
        kcal_source=payload.kcal_source,
        is_favorite=payload.is_favorite,
        content_key=key,
        catalog_food_id=origin.catalog_food_id if origin else None,
        source=catalogue.with_edited_flag(origin.source, ref_amount, payload.ref_unit, nutrients)
        if origin
        else None,
        **nutrients,
    )
    db.add(food)
    await db.flush()
    return food, True


async def create_food(
    db: AsyncSession, user: User, payload: UserFoodIn
) -> tuple[UserFoodRead, bool]:
    food, created = await _find_or_create_food(db, user, payload)
    await db.commit()
    await db.refresh(food)
    return UserFoodRead.model_validate(food), created


async def list_foods(
    db: AsyncSession,
    user: User,
    *,
    q: str | None,
    favorites_only: bool,
    limit: int,
    offset: int,
) -> list[UserFoodRead]:
    stmt = select(UserFood).where(UserFood.user_id == user.id)
    if favorites_only:
        stmt = stmt.where(UserFood.is_favorite.is_(True))
    if q and q.strip():
        needle = _normalised(literal(q.strip()))
        stmt = stmt.where(
            _normalised(UserFood.name).like(func.concat("%", _like_escape_sql(needle), "%"))
        )
    stmt = stmt.order_by(_normalised(UserFood.name), UserFood.id).limit(limit).offset(offset)
    rows = (await db.scalars(stmt)).all()
    return [UserFoodRead.model_validate(row) for row in rows]


def _like_escape_sql(expr: ColumnElement[str]) -> ColumnElement[str]:
    """LIKE metacharacters in the (already normalised) search term, escaped in SQL."""
    return func.replace(func.replace(func.replace(expr, "\\", "\\\\"), "%", "\\%"), "_", "\\_")


async def update_food(
    db: AsyncSession, user: User, food_id: UUID, patch: UserFoodPatch
) -> UserFoodRead:
    food = await _owned_food(db, user, food_id)
    changes = patch.model_dump(exclude_unset=True)
    for required in ("name", "ref_amount", "ref_unit", "is_favorite"):
        if required in changes and changes[required] is None:
            raise ValidationAppError(f"{required} cannot be cleared")

    merged_nutrients = {f: _f(getattr(food, f)) for f in NUTRIENT_FIELDS}
    merged_nutrients["kcal_source"] = food.kcal_source  # type: ignore[assignment]
    for field in (*NUTRIENT_FIELDS, "kcal_source"):
        if field in changes:
            merged_nutrients[field] = changes[field]
    if "calories" in changes and "kcal_source" not in changes:
        merged_nutrients["kcal_source"] = None if changes["calories"] is None else "manual"  # type: ignore[assignment]
    problem = nutrient_problem(merged_nutrients)
    if problem:
        raise ValidationAppError(problem)

    # Work out the food's new identity before touching the row: the duplicate check below
    # is a query, and a pending change would be flushed (and trip the unique constraint)
    # before it could be answered with a clean 409.
    name = changes["name"] if "name" in changes else food.name
    brand = changes["brand"] if "brand" in changes else food.brand
    ref_unit = changes["ref_unit"] if "ref_unit" in changes else food.ref_unit
    ref_amount = _q(changes["ref_amount"]) if "ref_amount" in changes else food.ref_amount
    nutrients = {f: (_q(changes[f]) if f in changes else getattr(food, f)) for f in NUTRIENT_FIELDS}
    key = _content_key(name, brand, ref_unit, cast(Decimal, ref_amount), nutrients)
    clash = await db.scalar(
        select(UserFood.id).where(
            UserFood.user_id == user.id, UserFood.content_key == key, UserFood.id != food.id
        )
    )
    if clash is not None:
        raise ConflictError("You already saved this exact food")

    food.name, food.brand, food.ref_unit = name, brand, ref_unit
    food.ref_amount = cast(Decimal, ref_amount)
    if "is_favorite" in changes:
        food.is_favorite = changes["is_favorite"]
    for field, value in nutrients.items():
        setattr(food, field, value)
    food.kcal_source = cast("str | None", merged_nutrients["kcal_source"])
    food.content_key = key
    if food.source is not None:
        food.source = catalogue.with_edited_flag(
            food.source, food.ref_amount, food.ref_unit, nutrients
        )
    await db.commit()
    await db.refresh(food)
    return UserFoodRead.model_validate(food)


async def delete_food(db: AsyncSession, user: User, food_id: UUID) -> None:
    food = await _owned_food(db, user, food_id)
    await db.delete(food)  # entries keep their snapshot; their link becomes NULL
    await db.commit()


def _density_key(entry: FoodLogEntry) -> tuple[Any, ...]:
    """Two log rows are "the same food" when the name matches and the nutrient density does."""
    name = unicodedata.normalize("NFC", entry.name or "").casefold()
    if entry.amount and entry.calories is not None:
        return (name, entry.unit, round(float(entry.calories) / float(entry.amount), 2))
    return (name, entry.unit, _f(entry.calories), _f(entry.protein_g), _f(entry.carbs_g))


async def recent_foods(db: AsyncSession, user: User) -> list[RecentFoodRead]:
    """Distinct foods logged lately, newest first, each with the amount of its last use."""
    rows = (
        await db.scalars(
            select(FoodLogEntry)
            .where(FoodLogEntry.user_id == user.id, FoodLogEntry.name.is_not(None))
            .order_by(FoodLogEntry.log_date.desc(), FoodLogEntry.created_at.desc(), FoodLogEntry.id)
            .limit(_RECENT_SCAN)
        )
    ).all()
    favorites: set[UUID] = set(
        (
            await db.scalars(
                select(UserFood.id).where(
                    UserFood.user_id == user.id, UserFood.is_favorite.is_(True)
                )
            )
        ).all()
    )
    seen: set[Any] = set()
    out: list[RecentFoodRead] = []
    for row in rows:
        key: Any = row.user_food_id or _density_key(row)
        if key in seen:
            continue
        seen.add(key)
        out.append(
            RecentFoodRead(
                user_food_id=row.user_food_id,
                name=cast(str, row.name),
                amount=_f(row.amount),
                unit=cast("Any", row.unit),
                calories=_f(row.calories),
                protein_g=_f(row.protein_g),
                carbs_g=_f(row.carbs_g),
                fat_g=_f(row.fat_g),
                fiber_g=_f(row.fiber_g),
                sugar_g=_f(row.sugar_g),
                saturated_fat_g=_f(row.saturated_fat_g),
                salt_g=_f(row.salt_g),
                kcal_source=cast("Any", row.kcal_source),
                is_favorite=row.user_food_id in favorites,
                last_logged_on=row.log_date,
                catalog_food_id=row.catalog_food_id,
                origin_entry_id=row.id if row.source is not None else None,
            )
        )
        if len(out) >= RECENT_LIMIT:
            break
    return out


# ───────────────────────── reading a day ─────────────────────────


def _sum(entries: Sequence[FoodLogEntry], field: str) -> float | None:
    values = [getattr(entry, field) for entry in entries]
    if any(v is None for v in values):
        return None
    return float(sum((cast(Decimal, v) for v in values), Decimal(0)))


def _totals(entries: Sequence[FoodLogEntry]) -> NutrientTotals:
    return NutrientTotals(
        calories=_sum(entries, "calories") if entries else 0.0,
        protein_g=_sum(entries, "protein_g") if entries else 0.0,
        carbs_g=_sum(entries, "carbs_g") if entries else 0.0,
        fat_g=_sum(entries, "fat_g") if entries else 0.0,
    )


def _goals(user: User | None, snapshot: FoodDayGoals | None, *, fall_back: bool) -> DayGoals:
    if snapshot is not None:
        return DayGoals(
            calorie_goal=snapshot.calorie_goal,
            protein_goal_g=snapshot.protein_goal_g,
            carb_goal_g=snapshot.carb_goal_g,
            fat_goal_g=snapshot.fat_goal_g,
            source="snapshot",
        )
    if (
        fall_back
        and user is not None
        and any(
            g is not None
            for g in (user.calorie_goal, user.protein_goal_g, user.carb_goal_g, user.fat_goal_g)
        )
    ):
        return DayGoals(
            calorie_goal=user.calorie_goal,
            protein_goal_g=user.protein_goal_g,
            carb_goal_g=user.carb_goal_g,
            fat_goal_g=user.fat_goal_g,
            source="current",
        )
    return DayGoals(
        calorie_goal=None, protein_goal_g=None, carb_goal_g=None, fat_goal_g=None, source="none"
    )


def _day_read(
    day: date,
    entries: Sequence[FoodLogEntry],
    snapshot: FoodDayGoals | None,
    user: User | None,
    *,
    fall_back: bool,
) -> FoodDayRead:
    groups: list[MealGroup] = []
    for meal in (*MEAL_ORDER, None):
        rows = [e for e in entries if e.meal == meal]
        if rows:
            groups.append(
                MealGroup(
                    meal=meal,
                    totals=_totals(rows),
                    entries=[FoodLogEntryRead.model_validate(r) for r in rows],
                )
            )
    return FoodDayRead(
        date=day,
        entry_count=len(entries),
        totals=_totals(entries),
        goals=_goals(user, snapshot, fall_back=fall_back),
        meals=groups,
    )


async def _entries_on(db: AsyncSession, user: User, days: Iterable[date]) -> list[FoodLogEntry]:
    return list(
        (
            await db.scalars(
                select(FoodLogEntry)
                .where(FoodLogEntry.user_id == user.id, FoodLogEntry.log_date.in_(list(days)))
                .order_by(FoodLogEntry.created_at, FoodLogEntry.id)
            )
        ).all()
    )


async def get_day(db: AsyncSession, user: User, day: date) -> FoodDayRead:
    entries = await _entries_on(db, user, [day])
    snapshot = await db.get(FoodDayGoals, (user.id, day))
    return _day_read(day, entries, snapshot, user, fall_back=True)


async def get_history(
    db: AsyncSession, user: User, before: date | None, limit: int
) -> FoodHistoryRead:
    """Days with entries, newest first, `limit` per page. Goals: the day's snapshot or none."""
    stmt = select(FoodLogEntry.log_date).where(FoodLogEntry.user_id == user.id).distinct()
    if before is not None:
        stmt = stmt.where(FoodLogEntry.log_date < before)
    days = list(
        (await db.scalars(stmt.order_by(FoodLogEntry.log_date.desc()).limit(limit + 1))).all()
    )
    more = len(days) > limit
    days = days[:limit]
    if not days:
        return FoodHistoryRead(days=[], next_before=None)
    entries = await _entries_on(db, user, days)
    snapshots = {
        row.log_date: row
        for row in (
            await db.scalars(
                select(FoodDayGoals).where(
                    FoodDayGoals.user_id == user.id, FoodDayGoals.log_date.in_(days)
                )
            )
        ).all()
    }
    return FoodHistoryRead(
        days=[
            _day_read(
                d, [e for e in entries if e.log_date == d], snapshots.get(d), None, fall_back=False
            )
            for d in days
        ],
        next_before=days[-1] if more else None,
    )


# ───────────────────────── writing entries ─────────────────────────


async def _snapshot_goals(db: AsyncSession, user: User, day: date) -> None:
    """Freeze today's goals under today's date, once, when its first entry is logged.

    Only for the real current day: a backfilled or future day has no honest "goal at
    the time", so it keeps reading the current goals until it has a snapshot.
    """
    if day != _today(user):
        return
    if all(
        g is None
        for g in (user.calorie_goal, user.protein_goal_g, user.carb_goal_g, user.fat_goal_g)
    ):
        return
    await db.execute(
        pg_insert(FoodDayGoals)
        .values(
            user_id=user.id,
            log_date=day,
            calorie_goal=user.calorie_goal,
            protein_goal_g=user.protein_goal_g,
            carb_goal_g=user.carb_goal_g,
            fat_goal_g=user.fat_goal_g,
        )
        .on_conflict_do_nothing()
    )


async def _prune_day_goals(db: AsyncSession, user: User, day: date) -> None:
    """A day with no entries left has no use for its goal snapshot."""
    remaining = await db.scalar(
        select(func.count())
        .select_from(FoodLogEntry)
        .where(FoodLogEntry.user_id == user.id, FoodLogEntry.log_date == day)
    )
    if not remaining:
        await db.execute(
            delete(FoodDayGoals).where(
                FoodDayGoals.user_id == user.id, FoodDayGoals.log_date == day
            )
        )


async def _claim_request(
    db: AsyncSession,
    user: User,
    request_id: UUID,
    kind: str,
    request_hash: str,
    entry_ids: list[UUID],
) -> FoodLogRequest | None:
    """Reserve the request id. None: this call owns it. A receipt: it was handled before.

    INSERT .. ON CONFLICT waits for a concurrent holder to commit, so two simultaneous
    retries cannot both create the entry.
    """
    claimed = await db.scalar(
        pg_insert(FoodLogRequest)
        .values(
            user_id=user.id,
            request_id=request_id,
            request_hash=request_hash,
            kind=kind,
            entry_ids=entry_ids,
        )
        .on_conflict_do_nothing()
        .returning(FoodLogRequest.request_id)
    )
    if claimed is not None:
        return None
    receipt = await db.get(FoodLogRequest, (user.id, request_id), populate_existing=True)
    if receipt is None:  # vanished between the two statements: treat as a fresh request
        raise ConflictError("Please retry")
    if receipt.request_hash != request_hash or receipt.kind != kind:
        raise ConflictError("This request id was already used with different details")
    return receipt


async def _replay(db: AsyncSession, user: User, receipt: FoodLogRequest) -> list[FoodLogEntry]:
    """The surviving entries of an earlier identical request, in their original order."""
    rows = {
        row.id: row
        for row in (
            await db.scalars(
                select(FoodLogEntry).where(
                    FoodLogEntry.user_id == user.id, FoodLogEntry.id.in_(receipt.entry_ids)
                )
            )
        ).all()
    }
    entries = [rows[i] for i in receipt.entry_ids if i in rows]
    if not entries:
        raise GoneError(
            "This request was applied earlier and its entries were deleted since",
            code="food_entry_deleted",
        )
    return entries


def _entry_from(user: User, day: date, **values: Any) -> FoodLogEntry:
    return FoodLogEntry(user_id=user.id, log_date=day, **values)


async def create_entry(
    db: AsyncSession, user: User, payload: FoodLogEntryCreate
) -> tuple[FoodLogEntryRead, bool]:
    """Log one food. Returns (entry, created); created is False for a replayed request."""
    sent = payload.model_dump(mode="json", exclude={"request_id"})
    for field in _HASH_ONLY_WHEN_SET:
        if sent[field] is None:
            del sent[field]
    request_hash = _canonical_hash(sent)
    entry_id = uuid4()
    receipt = await _claim_request(db, user, payload.request_id, "create", request_hash, [entry_id])
    if receipt is not None:
        return FoodLogEntryRead.model_validate((await _replay(db, user, receipt))[0]), False

    day = resolve_day(user, payload.log_date, payload.eaten_at)
    food: UserFood | None = None
    catalog_row: CatalogFood | None = None  # logged straight from the catalogue
    origin: Origin | None = None  # where a food being saved started
    if payload.user_food_id is not None:
        food = await _owned_food(db, user, payload.user_food_id)
    elif payload.save_food is not None:
        if payload.catalog_food_id is not None:
            origin = catalogue_origin(await get_catalog_food(db, payload.catalog_food_id))
        elif payload.origin_food_id is not None:
            origin = _copied_origin(await _owned_food(db, user, payload.origin_food_id))
        elif payload.origin_entry_id is not None:
            origin = _copied_origin(await _owned_entry(db, user, payload.origin_entry_id))
        food, _ = await _find_or_create_food(db, user, payload.save_food, origin)
    elif payload.catalog_food_id is not None:
        catalog_row = await get_catalog_food(db, payload.catalog_food_id)

    values = _nutrient_values(payload)
    kcal_source: str | None = payload.kcal_source
    name = payload.name
    provenance: dict[str, Any] | None = None
    catalog_id: UUID | None = None
    amount = _q(payload.amount)
    if catalog_row is not None:
        if payload.unit != catalog_row.ref_unit:
            raise ValidationAppError(f"This food is logged in {catalog_row.ref_unit}")
        assert amount is not None  # the schema requires it with a catalogue food
        supplied = {*NUTRIENT_FIELDS, "kcal_source"} & payload.model_fields_set
        if not supplied:
            # The server's own scaling of the provider's figures; the provider's calories are
            # kept as published, never re-derived from the macros.
            values = catalogue.scale_nutrients(
                {f: getattr(catalog_row, f) for f in catalogue.CATALOG_FIELDS},
                catalog_row.ref_amount,
                amount,
            )
            kcal_source = catalogue.SOURCE_KCAL if values["calories"] is not None else None
        elif kcal_source is None and values["calories"] is not None:
            kcal_source = "manual"
        provenance = catalogue.with_edited_flag(
            catalogue.build_source(catalog_row), amount, payload.unit, values
        )
        catalog_id = catalog_row.id
        name = name or catalog_row.name_tr
    else:
        origin = origin or (_copied_origin(food) if food is not None else None)
        if origin is not None:
            provenance = catalogue.with_edited_flag(origin.source, amount, payload.unit, values)
            catalog_id = origin.catalog_food_id
    entry = _entry_from(
        user,
        day,
        id=entry_id,
        user_food_id=food.id if food else None,
        name=name,
        meal=payload.meal,
        eaten_at=payload.eaten_at.astimezone(UTC) if payload.eaten_at else None,
        amount=amount,
        unit=payload.unit,
        kcal_source=kcal_source,
        catalog_food_id=catalog_id,
        source=provenance,
        **values,
    )
    if entry.name is None and food is not None:
        entry.name = food.name
    db.add(entry)
    if food is not None and payload.amount is not None and payload.unit == food.ref_unit:
        food.last_amount = _q(payload.amount)
    await _snapshot_goals(db, user, day)
    await db.commit()
    await db.refresh(entry)
    return FoodLogEntryRead.model_validate(entry), True


async def _owned_entry(db: AsyncSession, user: User, entry_id: UUID) -> FoodLogEntry:
    entry = await db.scalar(
        select(FoodLogEntry).where(FoodLogEntry.id == entry_id, FoodLogEntry.user_id == user.id)
    )
    if entry is None:
        raise NotFoundError("Entry not found")
    return entry


async def update_entry(
    db: AsyncSession, user: User, entry_id: UUID, patch: FoodLogEntryPatch
) -> FoodLogEntryRead:
    entry = await _owned_entry(db, user, entry_id)
    changes = patch.model_dump(exclude_unset=True)
    old_day = entry.log_date

    values: dict[str, Any] = {f: _f(getattr(entry, f)) for f in NUTRIENT_FIELDS}
    values["kcal_source"] = entry.kcal_source
    nutrients_touched = any(f in changes for f in (*NUTRIENT_FIELDS, "kcal_source"))
    for field in (*NUTRIENT_FIELDS, "kcal_source"):
        if field in changes:
            values[field] = changes[field]
    if "calories" in changes and "kcal_source" not in changes:
        values["kcal_source"] = None if changes["calories"] is None else "manual"
    problem = nutrient_problem(values)
    if problem:
        raise ValidationAppError(problem)
    # An old zero-calorie entry can still be moved or renamed; the eligibility rule
    # applies when the user edits the nutrients themselves.
    if nutrients_touched and not is_eligible_new_entry(values):
        raise ValidationAppError(NOT_ELIGIBLE)

    amount = changes["amount"] if "amount" in changes else _f(entry.amount)
    unit = changes["unit"] if "unit" in changes else entry.unit
    if (amount is None) != (unit is None):
        raise ValidationAppError("amount and unit go together")

    if "log_date" in changes and changes["log_date"] != entry.log_date:
        _check_day_in_range(user, changes["log_date"])
        entry.log_date = changes["log_date"]
        # A time of day belongs to the day it was eaten on; once the entry is filed
        # under another day there is no honest time left to show.
        entry.eaten_at = None
    if "meal" in changes:
        entry.meal = changes["meal"]
    if "name" in changes:
        entry.name = changes["name"]
    entry.amount = _q(amount)
    entry.unit = unit
    for field in NUTRIENT_FIELDS:
        setattr(entry, field, _q(values[field]))
    entry.kcal_source = values["kcal_source"]
    if entry.source is not None:
        # Provenance never changes; only whether the figures still equal the provider's.
        entry.source = catalogue.with_edited_flag(
            entry.source,
            entry.amount,
            entry.unit,
            {f: getattr(entry, f) for f in NUTRIENT_FIELDS},
        )

    await db.flush()
    if entry.log_date != old_day:
        await _prune_day_goals(db, user, old_day)
        await _snapshot_goals(db, user, entry.log_date)
    await db.commit()
    await db.refresh(entry)
    return FoodLogEntryRead.model_validate(entry)


def _keep(entry: FoodLogEntry) -> dict[str, Any]:
    """A deleted entry as JSON, decimals as written so nothing is rounded on the way back."""

    def text_of(value: Any) -> str | None:
        return None if value is None else str(value)

    return {
        "name": entry.name,
        "meal": entry.meal,
        "log_date": entry.log_date.isoformat(),
        "eaten_at": entry.eaten_at.isoformat() if entry.eaten_at else None,
        "amount": text_of(entry.amount),
        "unit": entry.unit,
        **{f: text_of(getattr(entry, f)) for f in NUTRIENT_FIELDS},
        "kcal_source": entry.kcal_source,
        "source_ref": entry.source_ref,
        "user_food_id": text_of(entry.user_food_id),
        "catalog_food_id": text_of(entry.catalog_food_id),
        "source": entry.source,
        "created_at": entry.created_at.isoformat(),
    }


async def delete_entry(db: AsyncSession, user: User, entry_id: UUID) -> None:
    entry = await _owned_entry(db, user, entry_id)
    day = entry.log_date
    await db.execute(
        delete(FoodDeletedEntry).where(
            FoodDeletedEntry.user_id == user.id,
            FoodDeletedEntry.deleted_at < func.now() - DELETED_RETENTION,
        )
    )
    kept = _keep(entry)
    await db.execute(
        pg_insert(FoodDeletedEntry)
        .values(user_id=user.id, entry_id=entry.id, entry=kept)
        .on_conflict_do_update(
            index_elements=["user_id", "entry_id"], set_={"entry": kept, "deleted_at": func.now()}
        )
    )
    await db.delete(entry)
    await db.flush()
    await _prune_day_goals(db, user, day)
    await db.commit()


async def restore_entry(
    db: AsyncSession, user: User, entry_id: UUID, payload: FoodRestoreRequest
) -> tuple[FoodLogEntryRead, bool]:
    """Undo of a delete: the entry as it was, under its old id.

    Returns (entry, restored); restored is False when it is already there (a repeated Undo).
    The values and the provenance come from what delete_entry kept, so later changes to the
    catalogue do not reach them. A link whose target is gone becomes NULL, as it would have
    had the entry never been deleted.
    """
    request_hash = _canonical_hash({"entry": str(entry_id)})
    receipt = await _claim_request(
        db, user, payload.request_id, "restore", request_hash, [entry_id]
    )
    if receipt is not None:
        return FoodLogEntryRead.model_validate((await _replay(db, user, receipt))[0]), False

    # Taking the row is what makes two simultaneous Undos produce one entry.
    kept = await db.scalar(
        delete(FoodDeletedEntry)
        .where(FoodDeletedEntry.user_id == user.id, FoodDeletedEntry.entry_id == entry_id)
        .returning(FoodDeletedEntry.entry)
    )
    if kept is None:
        present = FoodLogEntryRead.model_validate(await _owned_entry(db, user, entry_id))
        await db.commit()
        return present, False

    food_id = UUID(kept["user_food_id"]) if kept["user_food_id"] else None
    if food_id is not None:
        food_id = await db.scalar(
            select(UserFood.id).where(UserFood.id == food_id, UserFood.user_id == user.id)
        )
    catalog_id = UUID(kept["catalog_food_id"]) if kept["catalog_food_id"] else None
    if catalog_id is not None:
        catalog_id = await db.scalar(select(CatalogFood.id).where(CatalogFood.id == catalog_id))

    def number(field: str) -> Decimal | None:
        return None if kept[field] is None else Decimal(kept[field])

    day = date.fromisoformat(kept["log_date"])
    entry = _entry_from(
        user,
        day,
        id=entry_id,
        user_food_id=food_id,
        name=kept["name"],
        meal=kept["meal"],
        eaten_at=datetime.fromisoformat(kept["eaten_at"]) if kept["eaten_at"] else None,
        amount=number("amount"),
        unit=kept["unit"],
        kcal_source=kept["kcal_source"],
        source_ref=kept["source_ref"],
        catalog_food_id=catalog_id,
        source=kept["source"],
        created_at=datetime.fromisoformat(kept["created_at"]),
        **{f: number(f) for f in NUTRIENT_FIELDS},
    )
    db.add(entry)
    await _snapshot_goals(db, user, day)
    await db.commit()
    await db.refresh(entry)
    return FoodLogEntryRead.model_validate(entry), True


def _clone(
    user: User,
    source: FoodLogEntry,
    day: date,
    meal: str | None,
    *,
    entry_id: UUID,
    created_at: datetime,
) -> FoodLogEntry:
    return _entry_from(
        user,
        day,
        id=entry_id,
        user_food_id=source.user_food_id,
        name=source.name,
        meal=meal,
        eaten_at=None,
        amount=source.amount,
        unit=source.unit,
        kcal_source=source.kcal_source,
        created_at=created_at,
        catalog_food_id=source.catalog_food_id,
        source=copy.deepcopy(source.source),
        **{f: getattr(source, f) for f in NUTRIENT_FIELDS},
    )


async def copy_entry(
    db: AsyncSession, user: User, entry_id: UUID, payload: FoodCopyRequest
) -> tuple[FoodLogEntryRead, bool]:
    request_hash = _canonical_hash(
        {"source": str(entry_id), **payload.model_dump(mode="json", exclude={"request_id"})}
    )
    new_id = uuid4()
    receipt = await _claim_request(db, user, payload.request_id, "copy", request_hash, [new_id])
    if receipt is not None:
        return FoodLogEntryRead.model_validate((await _replay(db, user, receipt))[0]), False
    source = await _owned_entry(db, user, entry_id)
    _check_day_in_range(user, payload.target_date)
    copy = _clone(
        user,
        source,
        payload.target_date,
        payload.meal or source.meal,
        entry_id=new_id,
        created_at=datetime.now(UTC),
    )
    db.add(copy)
    await _snapshot_goals(db, user, payload.target_date)
    await db.commit()
    await db.refresh(copy)
    return FoodLogEntryRead.model_validate(copy), True


async def repeat_meal(
    db: AsyncSession, user: User, payload: FoodRepeatRequest
) -> tuple[list[FoodLogEntryRead], bool]:
    """Copy every entry of one meal on one day to another day, atomically."""
    request_hash = _canonical_hash(payload.model_dump(mode="json", exclude={"request_id"}))
    source_rows = list(
        (
            await db.scalars(
                select(FoodLogEntry)
                .where(
                    FoodLogEntry.user_id == user.id,
                    FoodLogEntry.log_date == payload.source_date,
                    FoodLogEntry.meal == payload.source_meal,
                )
                .order_by(FoodLogEntry.created_at, FoodLogEntry.id)
            )
        ).all()
    )
    new_ids = [uuid4() for _ in source_rows]
    receipt = await _claim_request(db, user, payload.request_id, "repeat", request_hash, new_ids)
    if receipt is not None:
        return [FoodLogEntryRead.model_validate(e) for e in await _replay(db, user, receipt)], False
    if not source_rows:
        raise NotFoundError("There is nothing logged for that meal on that day")
    _check_day_in_range(user, payload.target_date)
    base = datetime.now(UTC)
    clones = [
        _clone(
            user,
            row,
            payload.target_date,
            payload.target_meal or row.meal,
            entry_id=new_id,
            created_at=base + timedelta(microseconds=i),
        )
        for i, (row, new_id) in enumerate(zip(source_rows, new_ids, strict=True))
    ]
    db.add_all(clones)
    await _snapshot_goals(db, user, payload.target_date)
    await db.commit()
    for clone in clones:
        await db.refresh(clone)
    return [FoodLogEntryRead.model_validate(c) for c in clones], True


# ───────────────────────── device transfer ─────────────────────────


def _import_signature(
    day: date,
    meal: str | None,
    name: str | None,
    amount: Decimal | None,
    unit: str | None,
    nutrients: dict[str, Decimal | None],
    kcal_source: str | None,
) -> tuple[Any, ...]:
    return (day, meal, name, amount, unit, kcal_source, *(nutrients[f] for f in NUTRIENT_FIELDS))


def _legacy_eaten_at(user: User, day: date, clock: str | None) -> datetime | None:
    """The old journal's "HH:MM" (in the account's zone) as an instant; None if it had none."""
    if clock is None:
        return None
    hour, minute = int(clock[:2]), int(clock[3:])
    return datetime.combine(day, time(hour, minute), tzinfo=_zone(user)).astimezone(UTC)


async def import_chunk(db: AsyncSession, user: User, payload: ImportRequest) -> ImportResult:
    """Store one chunk of an older device journal. Idempotent; all of it or none of it.

    Two chunks that race on the same source_ref (a retry that overlaps the original) collide
    on the receipt's primary key; the loser starts over once and then finds the receipt.
    """
    try:
        return await _import_chunk_once(db, user, payload)
    except IntegrityError:
        await db.rollback()
        return await _import_chunk_once(db, user, payload)


async def _import_chunk_once(db: AsyncSession, user: User, payload: ImportRequest) -> ImportResult:
    """The work of import_chunk, in one transaction.

    * Foods are matched by content (name, unit, reference amount, nutrients): a food that
      is already saved is reused, favourites are merged (a favourite stays a favourite).
    * Entries are matched by source_ref, the id they had on the phone, through a RECEIPT that
      outlives the entry. Same content: left alone. Different content: the server keeps what
      it has (it was edited since an earlier transfer) and the id is reported back. A
      source_ref that has a receipt but no entry was deleted by the user: it is not created
      again, however often the transfer is retried.
    * Old entries are accepted as they were: a zero-calorie entry is not refused. The two
      "part within whole" rules and the 4/4/9 claim were never checked on the phone, so a
      violating figure is cleared to unknown (counted in entries_adjusted) rather than
      losing the whole entry. The receipt keeps what the phone sent, uncleared.
    * Day goals fill gaps only; a snapshot the server already has is never replaced.
    """
    foods_created = foods_matched = 0
    seen_foods: set[str] = set()
    for food_in in payload.foods:
        nutrients = _nutrient_values(food_in)
        key = _content_key(
            food_in.name,
            food_in.brand,
            food_in.ref_unit,
            cast(Decimal, _q(food_in.ref_amount)),
            nutrients,
        )
        if key in seen_foods:
            continue
        seen_foods.add(key)
        _, created = await _find_or_create_food(db, user, food_in)
        foods_created += created
        foods_matched += not created

    refs = [e.source_ref for e in payload.entries]
    existing = {
        row.source_ref: row
        for row in (
            await db.scalars(
                select(FoodLogEntry).where(
                    FoodLogEntry.user_id == user.id, FoodLogEntry.source_ref.in_(refs)
                )
            )
        ).all()
    }
    receipts = {
        row.source_ref: row
        for row in (
            await db.scalars(
                select(FoodImportReceipt).where(
                    FoodImportReceipt.user_id == user.id, FoodImportReceipt.source_ref.in_(refs)
                )
            )
        ).all()
    }
    created_n = unchanged = adjusted = deleted = 0
    conflicts: list[str] = []
    handled: set[str] = set()
    base = datetime.now(UTC)
    ordered = sorted(
        enumerate(payload.entries),
        key=lambda item: (item[1].log_date, item[1].time or "99:99", item[0]),
    )
    for position, (_, item) in enumerate(ordered):
        values: dict[str, Any] = {f: _f(_q(getattr(item, f))) for f in NUTRIENT_FIELDS}
        values["kcal_source"] = item.kcal_source
        fixed = False
        if (
            values["saturated_fat_g"] is not None
            and values["fat_g"] is not None
            and values["saturated_fat_g"] > values["fat_g"]
        ):
            values["saturated_fat_g"] = None
            fixed = True
        if (
            values["sugar_g"] is not None
            and values["carbs_g"] is not None
            and values["sugar_g"] > values["carbs_g"]
        ):
            values["sugar_g"] = None
            fixed = True
        if nutrient_problem(values):
            # Only the calorie claim can still be wrong here: keep the number, drop the claim.
            values["kcal_source"] = "manual" if values["calories"] is not None else None
            fixed = True
        nutrients = {f: _q(values[f]) for f in NUTRIENT_FIELDS}
        amount = _q(item.amount)
        signature = _import_signature(
            item.log_date, item.meal, item.name, amount, item.unit, nutrients, values["kcal_source"]
        )
        if item.source_ref in handled:
            unchanged += 1
            continue
        handled.add(item.source_ref)
        previous = existing.get(item.source_ref)
        receipt = receipts.get(item.source_ref)
        if previous is not None:
            same = (
                _import_signature(
                    previous.log_date,
                    previous.meal,
                    previous.name,
                    previous.amount,
                    previous.unit,
                    {f: getattr(previous, f) for f in NUTRIENT_FIELDS},
                    previous.kcal_source,
                )
                == signature
            )
            if receipt is None:
                # An entry transferred before receipts existed (see the c7d2a9f4e1b6 backfill).
                receipt = _receipt_for(user, item, previous.id, adjusted=fixed)
                db.add(receipt)
            adjusted += receipt.adjusted
            if same:
                unchanged += 1
            else:
                conflicts.append(item.source_ref)
                receipt.conflicted = True
            continue
        if receipt is not None:
            # Transferred before and deleted since: respect the deletion.
            deleted += 1
            adjusted += receipt.adjusted
            continue
        adjusted += fixed
        entry_id = uuid4()
        db.add(_receipt_for(user, item, entry_id, adjusted=fixed))
        db.add(
            _entry_from(
                user,
                item.log_date,
                id=entry_id,
                name=item.name,
                meal=item.meal,
                eaten_at=_legacy_eaten_at(user, item.log_date, item.time),
                amount=amount,
                unit=item.unit,
                kcal_source=values["kcal_source"],
                source_ref=item.source_ref,
                created_at=base + timedelta(microseconds=position),
                **nutrients,
            )
        )
        created_n += 1

    goals_created = goals_kept = 0
    for goals in _unique_goal_days(payload.day_goals):
        inserted = await db.scalar(
            pg_insert(FoodDayGoals)
            .values(
                user_id=user.id,
                log_date=goals.log_date,
                calorie_goal=goals.calorie_goal,
                protein_goal_g=goals.protein_goal_g,
                carb_goal_g=goals.carb_goal_g,
                fat_goal_g=goals.fat_goal_g,
            )
            .on_conflict_do_nothing()
            .returning(FoodDayGoals.log_date)
        )
        goals_created += inserted is not None
        goals_kept += inserted is None

    await db.commit()
    return ImportResult(
        persisted=True,
        entries_created=created_n,
        entries_unchanged=unchanged,
        entries_deleted=deleted,
        entries_conflicting=conflicts,
        entries_adjusted=adjusted,
        foods_created=foods_created,
        foods_matched=foods_matched,
        day_goals_created=goals_created,
        day_goals_kept=goals_kept,
    )


def _receipt_for(
    user: User, item: ImportEntry, entry_id: UUID, *, adjusted: bool
) -> FoodImportReceipt:
    return FoodImportReceipt(
        user_id=user.id,
        source_ref=item.source_ref,
        entry_id=entry_id,
        adjusted=adjusted,
        conflicted=False,
        original=item.model_dump(mode="json"),
    )


async def get_import_archive(db: AsyncSession, user: User) -> ImportArchive:
    """The transferred entries that differ from the phone's copy, with the phone's values.

    Where the user can find what a conflict or a cleared figure replaced. Entries that were
    transferred without any difference are not listed.
    """
    receipts = (
        await db.scalars(
            select(FoodImportReceipt)
            .where(
                FoodImportReceipt.user_id == user.id,
                FoodImportReceipt.adjusted | FoodImportReceipt.conflicted,
            )
            .order_by(FoodImportReceipt.created_at, FoodImportReceipt.source_ref)
        )
    ).all()
    alive = set(
        (
            await db.scalars(
                select(FoodLogEntry.id).where(
                    FoodLogEntry.user_id == user.id,
                    FoodLogEntry.id.in_([r.entry_id for r in receipts if r.entry_id]),
                )
            )
        ).all()
    )
    return ImportArchive(
        items=[
            ImportArchiveItem(
                source_ref=r.source_ref,
                entry_id=r.entry_id if r.entry_id in alive else None,
                adjusted=r.adjusted,
                conflicted=r.conflicted,
                original=r.original,
            )
            for r in receipts
        ]
    )


def _unique_goal_days(rows: Sequence[ImportDayGoals]) -> list[ImportDayGoals]:
    by_day: dict[date, ImportDayGoals] = {}
    for row in rows:
        by_day.setdefault(row.log_date, row)
    return list(by_day.values())


__all__ = [
    "HISTORY_PAGE_DAYS",
    "MACRO_FIELDS",
    "copy_entry",
    "create_entry",
    "create_food",
    "delete_entry",
    "delete_food",
    "get_day",
    "get_history",
    "get_import_archive",
    "import_chunk",
    "list_foods",
    "recent_foods",
    "repeat_meal",
    "resolve_day",
    "restore_entry",
    "update_entry",
    "update_food",
]
