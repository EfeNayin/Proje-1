"""Food logging endpoints: saved foods, the daily log, copy/repeat, and the device transfer.

Mounted under /nutrition next to the goals endpoints (see router.py). Routes with a
fixed second segment (recent, history, repeat, import) are declared before the ones
that take an id, so an id route can never swallow them.
"""

from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.domains.auth.dependencies import CurrentUser
from app.domains.nutrition import catalogue_service
from app.domains.nutrition import food_service as service
from app.domains.nutrition.schemas import (
    CatalogCategory,
    CatalogFoodRead,
    CatalogSaveRequest,
    FoodCopyRequest,
    FoodDayRead,
    FoodHistoryRead,
    FoodLogEntryCreate,
    FoodLogEntryPatch,
    FoodLogEntryRead,
    FoodRepeatRequest,
    FoodRestoreRequest,
    ImportArchive,
    ImportRequest,
    ImportResult,
    RecentFoodRead,
    UserFoodIn,
    UserFoodPatch,
    UserFoodRead,
)

router = APIRouter(prefix="/nutrition", tags=["food log"])

DbSession = Annotated[AsyncSession, Depends(get_db)]


# ── saved foods ──


@router.get("/foods", response_model=list[UserFoodRead], summary="Search the user's saved foods")
async def list_foods(
    current_user: CurrentUser,
    db: DbSession,
    q: Annotated[str | None, Query(max_length=80)] = None,
    favorite: bool = False,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[UserFoodRead]:
    return await service.list_foods(
        db, current_user, q=q, favorites_only=favorite, limit=limit, offset=offset
    )


@router.get(
    "/foods/recent",
    response_model=list[RecentFoodRead],
    summary="Foods logged lately, each with the amount it was last eaten at",
)
async def recent_foods(current_user: CurrentUser, db: DbSession) -> list[RecentFoodRead]:
    return await service.recent_foods(db, current_user)


@router.post(
    "/foods",
    response_model=UserFoodRead,
    status_code=status.HTTP_201_CREATED,
    summary="Save a food (an identical saved food is returned instead, with 200)",
)
async def create_food(
    payload: UserFoodIn, response: Response, current_user: CurrentUser, db: DbSession
) -> UserFoodRead:
    food, created = await service.create_food(db, current_user, payload)
    if not created:
        response.status_code = status.HTTP_200_OK
    return food


@router.patch("/foods/{food_id}", response_model=UserFoodRead, summary="Edit a saved food")
async def update_food(
    food_id: UUID, payload: UserFoodPatch, current_user: CurrentUser, db: DbSession
) -> UserFoodRead:
    return await service.update_food(db, current_user, food_id, payload)


@router.delete(
    "/foods/{food_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a saved food; entries already logged keep their numbers",
)
async def delete_food(food_id: UUID, current_user: CurrentUser, db: DbSession) -> Response:
    await service.delete_food(db, current_user, food_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ── the shared reference catalogue (read-only; the same rows for every account) ──


@router.get(
    "/catalogue",
    response_model=list[CatalogFoodRead],
    summary="Search the shared basic-food catalogue (Turkish or English, accent-insensitive)",
)
async def search_catalogue(
    current_user: CurrentUser,
    db: DbSession,
    q: Annotated[str | None, Query(max_length=80)] = None,
    category: CatalogCategory | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[CatalogFoodRead]:
    return await catalogue_service.search_catalogue(
        db, q=q, category=category, limit=limit, offset=offset
    )


@router.get(
    "/catalogue/{catalog_food_id}",
    response_model=CatalogFoodRead,
    summary="One catalogue food with its source details",
)
async def read_catalogue_food(
    catalog_food_id: UUID, current_user: CurrentUser, db: DbSession
) -> CatalogFoodRead:
    return await catalogue_service.read_catalogue_food(db, catalog_food_id)


@router.post(
    "/catalogue/{catalog_food_id}/save",
    response_model=UserFoodRead,
    status_code=status.HTTP_201_CREATED,
    summary="Copy a catalogue food into My foods (200 when it is already there)",
)
async def save_catalogue_food(
    catalog_food_id: UUID,
    payload: CatalogSaveRequest,
    response: Response,
    current_user: CurrentUser,
    db: DbSession,
) -> UserFoodRead:
    food, created = await catalogue_service.save_catalogue_food(
        db, current_user, catalog_food_id, is_favorite=payload.is_favorite
    )
    if not created:
        response.status_code = status.HTTP_200_OK
    return food


# ── the daily log ──


@router.get(
    "/log",
    response_model=FoodDayRead,
    summary="One diary day: entries grouped by meal, day totals and the goals for that day",
)
async def read_day(
    current_user: CurrentUser, db: DbSession, date: Annotated[date, Query()]
) -> FoodDayRead:
    return await service.get_day(db, current_user, date)


@router.get(
    "/log/history",
    response_model=FoodHistoryRead,
    summary="Days that have entries, newest first, with the goals recorded for each day",
)
async def read_history(
    current_user: CurrentUser,
    db: DbSession,
    before: Annotated[date | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=31)] = service.HISTORY_PAGE_DAYS,
) -> FoodHistoryRead:
    return await service.get_history(db, current_user, before, limit)


@router.post(
    "/log",
    response_model=FoodLogEntryRead,
    status_code=status.HTTP_201_CREATED,
    summary="Log a food (idempotent on request_id; 200 when it was already applied)",
)
async def create_entry(
    payload: FoodLogEntryCreate, response: Response, current_user: CurrentUser, db: DbSession
) -> FoodLogEntryRead:
    entry, created = await service.create_entry(db, current_user, payload)
    if not created:
        response.status_code = status.HTTP_200_OK
    return entry


@router.post(
    "/log/repeat",
    response_model=list[FoodLogEntryRead],
    status_code=status.HTTP_201_CREATED,
    summary="Copy one meal of a day to another day, all or nothing",
)
async def repeat_meal(
    payload: FoodRepeatRequest, response: Response, current_user: CurrentUser, db: DbSession
) -> list[FoodLogEntryRead]:
    entries, created = await service.repeat_meal(db, current_user, payload)
    if not created:
        response.status_code = status.HTTP_200_OK
    return entries


@router.patch("/log/{entry_id}", response_model=FoodLogEntryRead, summary="Edit a logged food")
async def update_entry(
    entry_id: UUID, payload: FoodLogEntryPatch, current_user: CurrentUser, db: DbSession
) -> FoodLogEntryRead:
    return await service.update_entry(db, current_user, entry_id, payload)


@router.delete(
    "/log/{entry_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a logged food (also what Undo of an add calls)",
)
async def delete_entry(entry_id: UUID, current_user: CurrentUser, db: DbSession) -> Response:
    await service.delete_entry(db, current_user, entry_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/log/{entry_id}/restore",
    response_model=FoodLogEntryRead,
    status_code=status.HTTP_201_CREATED,
    summary="Undo a delete: the entry as it was (200 when it is already there)",
)
async def restore_entry(
    entry_id: UUID,
    payload: FoodRestoreRequest,
    response: Response,
    current_user: CurrentUser,
    db: DbSession,
) -> FoodLogEntryRead:
    entry, restored = await service.restore_entry(db, current_user, entry_id, payload)
    if not restored:
        response.status_code = status.HTTP_200_OK
    return entry


@router.post(
    "/log/{entry_id}/copy",
    response_model=FoodLogEntryRead,
    status_code=status.HTTP_201_CREATED,
    summary="Copy a logged food to another day (for example tomorrow)",
)
async def copy_entry(
    entry_id: UUID,
    payload: FoodCopyRequest,
    response: Response,
    current_user: CurrentUser,
    db: DbSession,
) -> FoodLogEntryRead:
    entry, created = await service.copy_entry(db, current_user, entry_id, payload)
    if not created:
        response.status_code = status.HTTP_200_OK
    return entry


# ── moving an older on-device journal to the account ──


@router.post(
    "/import",
    response_model=ImportResult,
    summary="Store one chunk of the encrypted journal an older app version kept on the phone",
)
async def import_chunk(
    payload: ImportRequest, current_user: CurrentUser, db: DbSession
) -> ImportResult:
    return await service.import_chunk(db, current_user, payload)


@router.get(
    "/import/archive",
    response_model=ImportArchive,
    summary="Entries whose phone values differ from the account's, with the phone's values",
)
async def import_archive(current_user: CurrentUser, db: DbSession) -> ImportArchive:
    return await service.get_import_archive(db, current_user)
