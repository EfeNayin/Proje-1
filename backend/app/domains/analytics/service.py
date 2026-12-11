"""Weekly training volume against hypertrophy landmarks.

The core feature. Two decisions shape everything here:

1. Weeks are cut in the user's own timezone. performed_at is stored in UTC,
   so a session at 01:00 Monday in Istanbul is 22:00 Sunday UTC and would
   land in the previous week if the boundary were computed in UTC.

2. Only *direct* sets count toward the landmarks. MEV/MAV/MRV as published by
   Renaissance Periodization refer to direct work for a muscle; the indirect
   stimulus from compound pressing and pulling is already folded into those
   numbers. Counting assistance work again would inflate every total and
   push users into false "over MRV" territory.
"""

from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import Date, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.elements import ColumnElement

from app.domains.analytics.schemas import (
    DiagnosisDomains,
    DiagnosisQuery,
    DiagnosisResponse,
    DomainCoverage,
    DomainReason,
    DomainState,
    Finding,
    MuscleWeeklyVolume,
    TrainingCoverage,
    VolumeStatus,
    WeeklyVolume,
    WeeklyVolumeQuery,
    WeeklyVolumeResponse,
)
from app.models import (
    BodyMeasurement,
    ExerciseMuscleGroup,
    MuscleGroup,
    ReadinessLog,
    Set,
    User,
    Workout,
)

_PRIMARY = "primary"


def _has_working_set() -> ColumnElement[bool]:
    """Actual recorded work, independent of the finish button or cached totals.

    Zero external weight is valid (bodyweight exercises); zero repetitions
    and warmups do not establish a training session.
    """
    return (
        select(Set.id)
        .where(Set.workout_id == Workout.id, Set.is_warmup.is_(False), Set.reps > 0)
        .exists()
    )

# (direct_sets, involved_sets, avg_effectiveness, volume_kg) per (week, muscle).
_WeekMuscleAggregates = dict[date, dict[int, tuple[int, int, float | None, Decimal]]]


def _classify(direct_sets: int, mev: int | None, mav: int | None, mrv: int | None) -> VolumeStatus:
    """Place a week's direct set count against the landmarks.

    "untrained" is kept separate from "below_mev" because zero sets and a few
    sets need different nudges in the UI: one is "you skipped this muscle",
    the other is "you are close, add a couple".
    """
    if direct_sets == 0:
        return "untrained"
    if mev is None or mav is None or mrv is None:
        # No published landmark for this muscle; report the count without a
        # verdict rather than inventing one. "optimal" would be a verdict —
        # it claims the count sits inside a real range that does not exist
        # here, and a client would be right to render it exactly like a
        # muscle that really is on track. "no_reference" says neither.
        return "no_reference"
    if direct_sets < mev:
        return "below_mev"
    if direct_sets <= mav:
        return "optimal"
    if direct_sets <= mrv:
        return "high"
    return "above_mrv"


def _week_start_in(timezone: str, moment: datetime | None = None) -> date:
    """The Monday of the week containing `moment`, in the given timezone.

    date_trunc('week') in PostgreSQL is ISO 8601 and always starts on Monday,
    so this matches what the query produces.
    """
    zone = ZoneInfo(timezone)
    local = (moment or datetime.now(zone)).astimezone(zone)
    return (local - timedelta(days=local.weekday())).date()


async def _week_muscle_aggregates(
    db: AsyncSession, user: User, weeks: int, *, last_week: date | None = None
) -> tuple[date, _WeekMuscleAggregates]:
    """Direct/involved sets, avg effectiveness and tonnage per (week, muscle).

    Shared by weekly_volume() and diagnosis() so the "which sets count,
    which week do they land in" query — the one thing that must never drift
    out of sync between the two — lives in exactly one place.
    """
    current_week = last_week or _week_start_in(user.timezone)
    earliest_week = current_week - timedelta(weeks=weeks - 1)

    # AT TIME ZONE in function form: converts the stored UTC instant into the
    # user's wall clock, so date_trunc cuts the week where they experienced it.
    local_time = func.timezone(user.timezone, Workout.performed_at)
    # Cast the local (zone-less) Monday straight to DATE. Going through
    # timestamptz would reinterpret it in the DB session's zone, and a
    # non-UTC session would turn local Monday 00:00 into Sunday in UTC.
    week_start = func.date_trunc("week", local_time).cast(Date).label("week_start")

    is_direct = ExerciseMuscleGroup.role == _PRIMARY

    stmt = (
        select(
            week_start,
            ExerciseMuscleGroup.muscle_group_id,
            func.count().filter(is_direct).label("direct_sets"),
            func.count().label("involved_sets"),
            func.avg(ExerciseMuscleGroup.effectiveness)
            .filter(is_direct)
            .label("avg_effectiveness"),
            func.coalesce(
                func.sum(Set.weight_kg * Set.reps).filter(is_direct), 0
            ).label("volume_kg"),
        )
        .select_from(Set)
        .join(Workout, Workout.id == Set.workout_id)
        .join(ExerciseMuscleGroup, ExerciseMuscleGroup.exercise_id == Set.exercise_id)
        .where(
            Workout.user_id == user.id,
            # Warmups would inflate every count and trigger false "over MRV".
            Set.is_warmup.is_(False),
            Set.reps > 0,
            func.date_trunc("week", local_time) >= earliest_week,
            local_time < current_week + timedelta(weeks=1),
            Workout.performed_at <= datetime.now(UTC),
        )
        .group_by(week_start, ExerciseMuscleGroup.muscle_group_id)
    )

    rows = (await db.execute(stmt)).all()

    # (week_start, muscle_group_id) -> aggregates
    by_week: _WeekMuscleAggregates = {}
    for row in rows:
        bucket = by_week.setdefault(row.week_start, {})
        bucket[row.muscle_group_id] = (
            row.direct_sets,
            row.involved_sets,
            float(row.avg_effectiveness) if row.avg_effectiveness is not None else None,
            Decimal(row.volume_kg).quantize(Decimal("0.01")),
        )

    return current_week, by_week


async def weekly_volume(
    db: AsyncSession, user: User, query: WeeklyVolumeQuery
) -> WeeklyVolumeResponse:
    """Per-muscle volume for the last N weeks, newest first."""
    current_week, by_week = await _week_muscle_aggregates(db, user, query.weeks)

    muscle_groups = (
        await db.scalars(select(MuscleGroup).order_by(MuscleGroup.region, MuscleGroup.name))
    ).all()

    weeks: list[WeeklyVolume] = []
    for offset in range(query.weeks):
        start = current_week - timedelta(weeks=offset)
        found = by_week.get(start, {})

        muscles = []
        for group in muscle_groups:
            direct, involved, effectiveness, volume = found.get(
                group.id, (0, 0, None, Decimal("0.00"))
            )
            muscles.append(
                MuscleWeeklyVolume(
                    muscle_group_id=group.id,
                    name=group.name,
                    name_tr=group.name_tr,
                    region=group.region,
                    direct_sets=direct,
                    involved_sets=involved,
                    avg_effectiveness=round(effectiveness, 2)
                    if effectiveness is not None
                    else None,
                    volume_kg=volume,
                    mev=group.mev,
                    mav=group.mav,
                    mrv=group.mrv,
                    status=_classify(direct, group.mev, group.mav, group.mrv),
                )
            )

        weeks.append(WeeklyVolume(week_start=start, muscles=muscles))

    return WeeklyVolumeResponse(weeks=weeks, timezone=user.timezone)


# ── Diagnosis ────────────────────────────────────────────────────────────
#
# "Why am I not growing" combines three independent signals (volume,
# recovery, weight trend vs. goal) into a short, ranked list of findings.
# Raw thresholds alone produce noise, not insight: a real 4-week account
# tested here surfaced 7 "below MEV" muscles plus 14 "untrained" ones — 21
# lines nobody reads. Two rules keep it readable:
#
#  1. A muscle that was never touched is "muscles_untrained", not
#     "volume_below_mev" — zero sets and a few sets need different advice.
#  2. Untrained muscles are grouped by region (one finding per region, not
#     one per muscle), and both untrained-region findings and below/above
#     -landmark findings share a single combined budget of 3, picked by how
#     far off they are. The readiness/weight/consistency findings (at most
#     one each) are added on top of that, so "good news" findings are never
#     crowded out by a bad volume week — worst case 3 + 3 = 6, matching the
#     "5-6 bulgu" product rule.

_MIN_TRAINING_WEEKS = 2
_UNDERTRAINED_WEEKLY_AVG = 2.0
_CONSISTENT_WEEKLY_AVG = 3.0
_LOW_SLEEP_HOURS = Decimal("7")
_VERY_LOW_SLEEP_HOURS = Decimal("6")
_MIN_READINESS_NIGHTS = 3
_MAX_SLEEP_AGE_DAYS = 7  # Product recency rule, not a medical threshold.
_MIN_WEIGHT_MEASUREMENTS = 2
# Product sufficiency rules, not clinical thresholds or a prescribed rate of change.
_MIN_WEIGHT_SPAN_DAYS = 14
_MAX_WEIGHT_AGE_DAYS = 7
_STALL_THRESHOLD_PCT = Decimal("0.5")
_VOLUME_FINDING_BUDGET = 3


def _today_in(timezone: str) -> date:
    """The user's current local calendar day. Mirrors readiness._today_in."""
    return datetime.now(ZoneInfo(timezone)).date()


@dataclass
class _Candidate:
    """A volume/region finding plus how critical it is, for ranking.

    score is a 0..1+ fraction of "how far outside the acceptable range" —
    comparable across below_mev, above_mrv and untrained-region findings
    even though they come from different queries.
    """

    score: float
    finding: Finding


async def _training_coverage(db: AsyncSession, user: User, weeks: int) -> TrainingCoverage:
    """Whole local weeks after recording began, within the requested window.

    The first recorded week may be partial. Empty weeks inside the eligible
    interval stay in the denominator; they represent missing recorded work.
    """
    now = datetime.now(UTC)
    end = _week_start_in(user.timezone, now)
    earliest = await db.scalar(
        select(func.min(Workout.performed_at)).where(
            Workout.user_id == user.id, Workout.performed_at <= now, _has_working_set()
        )
    )
    start = end if earliest is None else min(end, max(
        end - timedelta(weeks=weeks),
        _week_start_in(user.timezone, earliest) + timedelta(weeks=1),
    ))
    local_time = func.timezone(user.timezone, Workout.performed_at)
    recorded_week = func.date_trunc("week", local_time)
    rows = (await db.execute(
        select(recorded_week, func.count())
        .where(Workout.user_id == user.id, _has_working_set(),
               local_time >= start, local_time < end)
        .group_by(recorded_week)
    )).all()
    return TrainingCoverage(
        period_start=start if start < end else None,
        period_end=end - timedelta(days=1),
        completed_weeks=(end - start).days // 7,
        weeks_with_work=len(rows),
        sessions=sum(row[1] for row in rows),
        required_weeks_with_work=_MIN_TRAINING_WEEKS,
    )


def _volume_candidates(
    muscle_groups: list[MuscleGroup],
    by_week: _WeekMuscleAggregates,
    current_week: date,
    weeks: int,
) -> list[_Candidate]:
    """below_mev / above_mrv / untrained-region candidates, unranked."""
    region_sizes = Counter(group.region for group in muscle_groups)
    untrained_by_region: dict[str, list[MuscleGroup]] = defaultdict(list)
    candidates: list[_Candidate] = []

    for group in muscle_groups:
        weekly_counts = [
            by_week.get(current_week - timedelta(weeks=offset), {}).get(
                group.id, (0, 0, None, Decimal("0"))
            )[0]
            for offset in range(weeks)
        ]
        total = sum(weekly_counts)

        if total == 0:
            untrained_by_region[group.region].append(group)
            continue

        avg_sets = total / weeks
        mev, mrv = group.mev, group.mrv
        if mev is not None and avg_sets < mev:
            weeks_below = sum(1 for count in weekly_counts if count < mev)
            candidates.append(
                _Candidate(
                    score=(mev - avg_sets) / mev,
                    finding=Finding(
                        code="volume_below_mev",
                        severity="warning",
                        data={
                            "muscle": group.name,
                            "muscle_tr": group.name_tr,
                            "avg_sets": round(avg_sets, 1),
                            "mev": mev,
                            "weeks_below": weeks_below,
                            "weeks_total": weeks,
                        },
                    ),
                )
            )
        elif mrv is not None and avg_sets > mrv:
            weeks_above = sum(1 for count in weekly_counts if count > mrv)
            candidates.append(
                _Candidate(
                    score=(avg_sets - mrv) / mrv,
                    finding=Finding(
                        code="volume_above_mrv",
                        severity="warning",
                        data={
                            "muscle": group.name,
                            "muscle_tr": group.name_tr,
                            "avg_sets": round(avg_sets, 1),
                            "mrv": mrv,
                            "weeks_above": weeks_above,
                            "weeks_total": weeks,
                        },
                    ),
                )
            )

    for region, untrained in untrained_by_region.items():
        candidates.append(
            _Candidate(
                score=len(untrained) / region_sizes[region],
                finding=Finding(
                    code="muscles_untrained",
                    severity="warning",
                    data={
                        "region": region,
                        "count": len(untrained),
                        "muscles": [group.name for group in untrained],
                        "muscles_tr": [group.name_tr for group in untrained],
                    },
                ),
            )
        )

    return candidates


async def _sleep_assessment(
    db: AsyncSession, user: User, weeks: int
) -> tuple[DomainCoverage, Finding | None]:
    """Recovery signal from recorded sleep, plus what that signal rests on.

    The window is the selected number of days up to the user's local today (a search
    boundary, not a measurement duration). A night without a record is unknown, never
    zero hours: only recorded nights are averaged.
    """
    today = _today_in(user.timezone)
    window_start = today - timedelta(days=weeks * 7 - 1)

    raw_nights = (
        await db.scalars(
            select(ReadinessLog).where(
                ReadinessLog.user_id == user.id,
                ReadinessLog.log_date >= window_start,
                ReadinessLog.log_date <= today,
                ReadinessLog.sleep_hours.is_not(None),
            ).order_by(ReadinessLog.log_date)
        )
    ).all()
    # The IS NOT NULL filter above already guarantees this, but the column's
    # static type is still Decimal | None — narrow it so sum() type-checks.
    nights = [row.sleep_hours for row in raw_nights if row.sleep_hours is not None]
    latest_age = (today - raw_nights[-1].log_date).days if raw_nights else None
    coverage = {
        "nights_total": len(nights),
        "days_total": weeks * 7,
        "period_start": window_start.isoformat(),
        "period_end": today.isoformat(),
        "first_logged_on": raw_nights[0].log_date.isoformat() if raw_nights else None,
        "last_logged_on": raw_nights[-1].log_date.isoformat() if raw_nights else None,
        "latest_age_days": latest_age,
    }

    state: DomainState
    reason: DomainReason | None
    if not nights:
        state, reason = "missing", "no_sleep_records"
    elif len(nights) < _MIN_READINESS_NIGHTS:
        state, reason = "insufficient", "too_few_nights"
    elif latest_age is not None and latest_age > _MAX_SLEEP_AGE_DAYS:
        state, reason = "stale", "stale_records"
    else:
        state, reason = "sufficient", None
    domain = DomainCoverage(
        state=state, reason=reason, period_start=window_start, period_end=today,
        record_count=len(nights),
        first_recorded_on=raw_nights[0].log_date if raw_nights else None,
        last_recorded_on=raw_nights[-1].log_date if raw_nights else None,
        latest_age_days=latest_age,
    )

    if state != "sufficient":
        return domain, Finding(
            code="readiness_no_data",
            severity="info",
            data={**coverage, "reason": "stale_records" if state == "stale" else "too_few_nights"},
        )

    avg_hours = sum(nights, start=Decimal("0")) / len(nights)
    nights_under_7 = sum(1 for hours in nights if hours < _LOW_SLEEP_HOURS)
    sleep_data = {
        "avg_hours": float(round(avg_hours, 1)),
        "nights_under_7": nights_under_7,
        **coverage,
    }

    if avg_hours < _VERY_LOW_SLEEP_HOURS:
        return domain, Finding(code="sleep_very_low", severity="critical", data=sleep_data)
    if avg_hours < _LOW_SLEEP_HOURS:
        return domain, Finding(code="sleep_low", severity="warning", data=sleep_data)
    return domain, None


async def _readiness_finding(db: AsyncSession, user: User, weeks: int) -> Finding | None:
    """The sleep finding alone (see _sleep_assessment for the coverage that goes with it)."""
    return (await _sleep_assessment(db, user, weeks))[1]


async def _weight_assessment(
    db: AsyncSession, user: User, weeks: int
) -> tuple[DomainCoverage, Finding | None]:
    """Describe endpoint weight change over its actual observed date interval.

    The selected window is a search boundary, not the measurement duration.
    This compares direction only; it does not infer intake, an ideal pace, or muscle
    gain: body weight does not separate muscle from fat or water. Without a
    directional goal the comparison does not apply, but the records are still reported.
    """
    goal = user.nutrition_goal
    today = _today_in(user.timezone)
    window_start = today - timedelta(days=weeks * 7 - 1)
    rows = (
        await db.scalars(
            select(BodyMeasurement)
            .where(
                BodyMeasurement.user_id == user.id,
                BodyMeasurement.measured_on >= window_start,
                BodyMeasurement.measured_on <= today,
            )
            .order_by(BodyMeasurement.measured_on.asc())
        )
    ).all()

    span_days = (rows[-1].measured_on - rows[0].measured_on).days if rows else 0
    latest_age_days = (today - rows[-1].measured_on).days if rows else None
    coverage = {
        "goal": goal,
        "weeks": weeks,  # Retained for older clients: selected window only.
        "measurement_count": len(rows),
        "first_measured_on": rows[0].measured_on.isoformat() if rows else None,
        "last_measured_on": rows[-1].measured_on.isoformat() if rows else None,
        "span_days": span_days,
        "required_span_days": _MIN_WEIGHT_SPAN_DAYS,
        "latest_age_days": latest_age_days,
    }

    def describe(state: DomainState, reason: DomainReason | None) -> DomainCoverage:
        return DomainCoverage(
            state=state, reason=reason, period_start=window_start, period_end=today,
            record_count=len(rows),
            first_recorded_on=rows[0].measured_on if rows else None,
            last_recorded_on=rows[-1].measured_on if rows else None,
            latest_age_days=latest_age_days,
        )

    if goal is None or goal == "maintain":
        # Nothing directional to check: maintain has no "wrong direction",
        # and without a goal we don't know which direction would be right.
        return describe("not_applicable", "no_goal" if goal is None else "goal_maintain"), None

    shortfall: tuple[DomainState, DomainReason, str] | None = None
    if not rows:
        shortfall = ("missing", "no_measurements", "too_few_measurements")
    elif len(rows) < _MIN_WEIGHT_MEASUREMENTS:
        shortfall = ("insufficient", "too_few_measurements", "too_few_measurements")
    elif span_days < _MIN_WEIGHT_SPAN_DAYS:
        shortfall = ("insufficient", "short_span", "short_span")
    elif latest_age_days is not None and latest_age_days > _MAX_WEIGHT_AGE_DAYS:
        shortfall = ("stale", "stale_measurements", "stale_measurements")
    if shortfall is not None:
        state, reason, finding_reason = shortfall
        return describe(state, reason), Finding(
            code="weight_no_data",
            severity="info",
            data={**coverage, "reason": finding_reason},
        )

    first, last = rows[0], rows[-1]
    change_kg = last.weight_kg - first.weight_kg
    change_pct = (change_kg / first.weight_kg) * 100
    weight_data = {
        **coverage,
        "change_kg": float(round(change_kg, 2)),
        "change_pct": float(round(change_pct, 2)),
    }
    domain = describe("sufficient", None)

    if goal == "bulk":
        if change_pct < _STALL_THRESHOLD_PCT:
            return domain, Finding(code="weight_stalled_bulk", severity="warning", data=weight_data)
        return domain, Finding(code="weight_on_track", severity="good", data=weight_data)

    # goal == "cut": the only branch left after the maintain/None guard above.
    if change_pct > -_STALL_THRESHOLD_PCT:
        return domain, Finding(code="weight_stalled_cut", severity="warning", data=weight_data)
    return domain, Finding(code="weight_on_track", severity="good", data=weight_data)


async def _weight_finding(db: AsyncSession, user: User, weeks: int) -> Finding | None:
    """The weight finding alone (see _weight_assessment for the coverage that goes with it)."""
    return (await _weight_assessment(db, user, weeks))[1]


def _consistency_finding(coverage: TrainingCoverage) -> Finding | None:
    """Use exactly the same complete interval as volume and coverage."""
    avg_per_week = coverage.sessions / coverage.completed_weeks
    consistency_data = {"avg_per_week": round(avg_per_week, 1),
                        "weeks_total": coverage.completed_weeks}

    if avg_per_week < _UNDERTRAINED_WEEKLY_AVG:
        return Finding(code="training_infrequent", severity="warning", data=consistency_data)
    if avg_per_week >= _CONSISTENT_WEEKLY_AVG:
        return Finding(code="training_consistent", severity="good", data=consistency_data)
    return None


async def _training_domain(
    db: AsyncSession, user: User, coverage: TrainingCoverage
) -> DomainCoverage:
    """What the training evaluation rests on: whole completed local weeks, and only
    sessions with recorded working sets. No record is not "no training": the user may
    simply not have logged it."""
    state: DomainState
    reason: DomainReason | None
    first_on: date | None = None
    last_on: date | None = None
    if coverage.period_start is not None:
        local_time = func.timezone(user.timezone, Workout.performed_at)
        first_on, last_on = (
            await db.execute(
                select(func.min(local_time).cast(Date), func.max(local_time).cast(Date)).where(
                    Workout.user_id == user.id,
                    _has_working_set(),
                    local_time >= coverage.period_start,
                    local_time < coverage.period_end + timedelta(days=1),
                )
            )
        ).one()

    if coverage.weeks_with_work >= _MIN_TRAINING_WEEKS:
        state, reason = "sufficient", None
    elif coverage.period_start is None:
        # Nothing recorded yet, or only in the unfinished first/current week.
        has_any = await db.scalar(
            select(Workout.id)
            .where(Workout.user_id == user.id, Workout.performed_at <= datetime.now(UTC),
                   _has_working_set())
            .limit(1)
        )
        if has_any is None:
            state, reason = "missing", "no_working_sets"
        else:
            state, reason = "insufficient", "no_completed_week"
    elif coverage.weeks_with_work == 0:
        state, reason = "missing", "no_working_sets"
    else:
        state, reason = "insufficient", "too_few_weeks_with_work"
    return DomainCoverage(
        state=state, reason=reason, period_start=coverage.period_start,
        period_end=coverage.period_end if coverage.period_start is not None else None,
        record_count=coverage.sessions, first_recorded_on=first_on, last_recorded_on=last_on,
        latest_age_days=None,
    )


async def diagnosis(db: AsyncSession, user: User, query: DiagnosisQuery) -> DiagnosisResponse:
    """The "why am I not growing" screen's endpoint. See the module comment
    above for the ranking and budget rules that keep this from turning into
    a wall of text.

    Each domain is judged on its own records. Training sufficiency gates only the
    volume and consistency findings; sleep and weight findings (and their coverage)
    are returned either way, so a user with plenty of sleep records but little
    training still sees what those records support, and `domains` says which parts of
    the assessment are missing rather than hiding the whole result.
    """
    coverage = await _training_coverage(db, user, query.weeks)
    training_ok = coverage.weeks_with_work >= _MIN_TRAINING_WEEKS
    findings: list[Finding] = []

    if training_ok:
        muscle_groups_query = select(MuscleGroup).order_by(MuscleGroup.region, MuscleGroup.name)
        muscle_groups = list((await db.scalars(muscle_groups_query)).all())
        current_week, by_week = await _week_muscle_aggregates(
            db, user, coverage.completed_weeks,
            last_week=coverage.period_end - timedelta(days=6),
        )
        candidates = _volume_candidates(
            muscle_groups, by_week, current_week, coverage.completed_weeks
        )
        candidates.sort(key=lambda candidate: candidate.score, reverse=True)
        findings = [candidate.finding for candidate in candidates[:_VOLUME_FINDING_BUDGET]]

    sleep_domain, sleep_finding = await _sleep_assessment(db, user, query.weeks)
    weight_domain, weight_finding = await _weight_assessment(db, user, query.weeks)
    for finding in (
        sleep_finding,
        weight_finding,
        _consistency_finding(coverage) if training_ok else None,
    ):
        if finding is not None:
            findings.append(finding)

    return DiagnosisResponse(
        period_weeks=query.weeks,
        has_enough_data=training_ok,
        training_coverage=coverage,
        findings=findings,
        today=_today_in(user.timezone),
        timezone=user.timezone,
        domains=DiagnosisDomains(
            training=await _training_domain(db, user, coverage),
            sleep=sleep_domain,
            weight=weight_domain,
        ),
    )
