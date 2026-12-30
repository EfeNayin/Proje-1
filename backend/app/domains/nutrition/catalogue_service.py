"""Searching the shared reference catalogue and saving one of its foods to an account.

The catalogue is read-only here: nothing in this module (or any endpoint) inserts, updates or
deletes a `catalog_foods` row. It is loaded by migration and by catalogue_loader. Every account
sees the same rows; what an account does with one lives in its own `user_foods` and
`food_log_entries` (see food_service).
"""

from typing import Any, cast
from uuid import UUID

from sqlalchemy import ColumnElement, case, func, literal, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domains.nutrition import catalogue
from app.domains.nutrition.food_service import (
    _find_or_create_food,
    _like_escape_sql,
    _normalised,
    catalogue_origin,
    get_catalog_food,
)
from app.domains.nutrition.schemas import CatalogFoodRead, UserFoodIn, UserFoodRead
from app.models import CatalogFood, User
from app.models.nutrition import CATALOG_CATEGORIES

MAX_TOKENS = 6
_CATEGORY_RANK = case(
    {name: rank for rank, name in enumerate(CATALOG_CATEGORIES)}, value=CatalogFood.category
)


def _contains(column: ColumnElement[str], needle: ColumnElement[str]) -> ColumnElement[bool]:
    return column.like(func.concat("%", _like_escape_sql(needle), "%"))


async def search_catalogue(
    db: AsyncSession,
    *,
    q: str | None,
    category: str | None,
    limit: int,
    offset: int,
) -> list[CatalogFoodRead]:
    """Catalogue foods whose Turkish or English name contains every word of `q`.

    Matching is case- and accent-insensitive with the same expression the personal-food
    search uses (lower(immutable_unaccent(...))), so "ISPANAK", "ıspanak" and "ispanak" are
    one word, as are "kirmizi" and "Kırmızı". With no `q` the whole catalogue is listed.
    """
    stmt = select(CatalogFood)
    if category is not None:
        stmt = stmt.where(CatalogFood.category == category)
    for token in (q or "").split()[:MAX_TOKENS]:
        needle = _normalised(literal(token))
        stmt = stmt.where(
            or_(
                _contains(_normalised(CatalogFood.name_tr), needle),
                _contains(_normalised(CatalogFood.name_en), needle),
            )
        )
    stmt = (
        stmt.order_by(_CATEGORY_RANK, _normalised(CatalogFood.name_tr), CatalogFood.id)
        .limit(limit)
        .offset(offset)
    )
    rows = (await db.scalars(stmt)).all()
    return [CatalogFoodRead.model_validate(row) for row in rows]


async def read_catalogue_food(db: AsyncSession, catalog_food_id: UUID) -> CatalogFoodRead:
    return CatalogFoodRead.model_validate(await get_catalog_food(db, catalog_food_id))


async def save_catalogue_food(
    db: AsyncSession, user: User, catalog_food_id: UUID, *, is_favorite: bool
) -> tuple[UserFoodRead, bool]:
    """Copy a catalogue food into this account's own foods (the usual saved-food mechanism).

    The account gets its own row, with the reference figures and a provenance snapshot;
    starring it or editing it affects only this account. Saving the same food again returns
    the existing one (and stars it if asked).
    """
    origin = await get_catalog_food(db, catalog_food_id)
    figures = {f: getattr(origin, f) for f in catalogue.CATALOG_FIELDS}
    payload = UserFoodIn(
        name=origin.name_tr,
        ref_amount=float(origin.ref_amount),
        ref_unit=cast("Any", origin.ref_unit),
        is_favorite=is_favorite,
        kcal_source=catalogue.SOURCE_KCAL if figures["calories"] is not None else None,
        **{f: None if v is None else float(v) for f, v in figures.items()},
    )
    food, created = await _find_or_create_food(db, user, payload, catalogue_origin(origin))
    await db.commit()
    await db.refresh(food)
    return UserFoodRead.model_validate(food), created
