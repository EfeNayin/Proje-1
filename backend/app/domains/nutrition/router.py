"""Nutrition goal endpoints: read, auto-generate, and manual override."""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.domains.auth.dependencies import CurrentUser
from app.domains.nutrition import service
from app.domains.nutrition.schemas import (
    MaintenanceEstimateRead,
    MaintenanceEstimateRequest,
    MaintenanceGoalApplyRequest,
    NutritionGoalsManualUpdate,
    NutritionGoalsRead,
)

router = APIRouter(prefix="/nutrition", tags=["nutrition"])

DbSession = Annotated[AsyncSession, Depends(get_db)]


@router.get(
    "/goals",
    response_model=NutritionGoalsRead,
    summary="Current nutrition goals, plus what's missing to auto-calculate them",
)
async def read_goals(current_user: CurrentUser, db: DbSession) -> NutritionGoalsRead:
    return await service.get_goals(db, current_user)


@router.post(
    "/goals/generate",
    response_model=NutritionGoalsRead,
    summary="Calculate goals from the Mifflin-St Jeor formula and save them",
)
async def generate_goals(current_user: CurrentUser, db: DbSession) -> NutritionGoalsRead:
    return await service.generate_goals(db, current_user)


@router.patch(
    "/goals",
    response_model=NutritionGoalsRead,
    summary="Overwrite one or more goals by hand",
)
async def update_goals(
    payload: NutritionGoalsManualUpdate,
    current_user: CurrentUser,
    db: DbSession,
) -> NutritionGoalsRead:
    return await service.update_goals(db, current_user, payload)


@router.post(
    "/maintenance-estimate",
    response_model=MaintenanceEstimateRead,
    response_model_exclude_unset=True,
    summary="Read-only maintenance calories estimate; stores nothing, needs no goal",
)
async def maintenance_estimate(
    payload: MaintenanceEstimateRequest,
    current_user: CurrentUser,
    include_goal_previews: bool = False,
) -> MaintenanceEstimateRead:
    return service.estimate_maintenance(
        current_user, payload, include_goal_previews=include_goal_previews
    )


@router.post(
    "/goals/apply-estimate",
    response_model=NutritionGoalsRead,
    summary="Confirm an estimate with a goal; profile, weigh-in and targets in one transaction",
)
async def apply_estimate(
    payload: MaintenanceGoalApplyRequest, current_user: CurrentUser, db: DbSession
) -> NutritionGoalsRead:
    return await service.apply_estimate_goal(db, current_user, payload)
