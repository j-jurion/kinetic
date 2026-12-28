"""Best efforts per distance and the top activities rankings."""

import json
from typing import Optional

from fastapi import APIRouter, HTTPException
from sqlmodel import col, select

from app.core.database import engine
from app.core.models import (
    Activity,
    ActivityKind,
    ActivityMetrics,
    BestEffort,
    RaceResult,
    SportType,
)
from app.core.ownership import UserSession as Session
from app.core.queries import multisport_parent_sports, multisport_parents
from app.routes.common import (
    activity_dump,
    dump,
    in_year,
    sport_filter,
)
from app.training.badges import activity_badges, with_badges
from app.training.race_efforts import effort_fields, with_race_efforts

router = APIRouter()


# ── Best efforts ──────────────────────────────────────────────────────────────

# Stored distances come from a fixed set of targets that are far apart, so a small
# tolerance safely absorbs float rounding from the URL round-trip.
_DISTANCE_TOLERANCE = 0.5

TOP_METRIC_FIELDS = {"elevation": "elevation_gain_meters", "distance": "distance_meters"}

# Cycling power records: the seconds of the power curve each one ranks. Running power does
# not compare with cycling power, so these only ever rank rides.
POWER_DURATIONS = {
    "power-1min": 60,
    "power-5min": 300,
    "power-20min": 1200,
    "power-60min": 3600,
}
NORMALIZED_POWER = "normalized-power"
POWER_METRICS = (*POWER_DURATIONS, NORMALIZED_POWER)
# Normalized power of a shorter ride says little: a hard warm-up would take the record
_NORMALIZED_POWER_MIN_SECONDS = 1200


def _best_effort_rows(
    sport: Optional[str], year: Optional[int], distance: Optional[float] = None
) -> list[dict]:
    with Session(engine) as session:
        stmt = select(BestEffort, Activity).join(
            Activity, col(BestEffort.activity_id) == col(Activity.id)
        )
        if distance is not None:
            stmt = stmt.where(col(BestEffort.distance_meters) >= distance - _DISTANCE_TOLERANCE)
            stmt = stmt.where(col(BestEffort.distance_meters) <= distance + _DISTANCE_TOLERANCE)
        sport_types = sport_filter(sport)
        if sport_types:
            stmt = stmt.where(col(BestEffort.sport).in_(sport_types))
        if year:
            stmt = stmt.where(BestEffort.year == year)
        # Races count their official time, or their whole time when measured just short of
        # a distance (see app/training/race_efforts.py)
        results = with_race_efforts(
            session, list(session.exec(stmt).all()), sports=sport_types, year=year,
            distance=distance,
        )
        results.sort(key=lambda row: (row[0].distance_meters, row[0].duration_seconds))
        parents = multisport_parents(session, (a.parent_id for _, a in results))
        raced = set(session.exec(select(RaceResult.activity_id)).all())
        # Badges only for one distance's attempts: the full list is too long to need them
        badges = (
            activity_badges(session, {a.id: a for _, a in results}.values())
            if distance is not None
            else {}
        )

        def parent_of(activity: Activity) -> Optional[Activity]:
            return parents.get(activity.parent_id) if activity.parent_id else None

        return [
            {
                **dump(effort),
                **effort_fields(effort, activity),
                # A multisport leg is named after its event, e.g. the triathlon it belongs to
                "activity_name": (parent_of(activity) or activity).name,
                "kind": activity.kind.value,
                # A race is an activity marked as one or with an official result entered
                "is_race": activity.kind == ActivityKind.race or activity.id in raced,
                # Climb of the whole activity, not just the best-effort segment
                "elevation_gain_meters": activity.elevation_gain_meters,
                "parent_sport": parent.sport.value if (parent := parent_of(activity)) else None,
                # Swims: pool or open water, whose times cannot be compared
                "swim_location": activity.swim_location,
                "badges": badges.get(activity.id, []),
            }
            for effort, activity in results
        ]


def _top_activities(
    metric: str, sport: Optional[str], year: Optional[int], limit: Optional[int] = None
) -> list[dict]:
    """Activities ranked by the metric, best first; multisport legs count per sport."""
    if metric not in TOP_METRIC_FIELDS:
        raise HTTPException(status_code=404, detail=f"Unknown ranking '{metric}'")
    ranked = col(getattr(Activity, TOP_METRIC_FIELDS[metric]))
    with Session(engine) as session:
        stmt = select(Activity).where(ranked.is_not(None)).where(ranked > 0)
        sport_types = sport_filter(sport)
        if sport_types:
            stmt = stmt.where(col(Activity.sport).in_(sport_types))
        else:
            # Without a sport filter a multisport parent already covers its legs
            stmt = stmt.where(col(Activity.parent_id).is_(None))
        stmt = in_year(stmt, Activity.date, year).order_by(ranked.desc())
        if limit:
            stmt = stmt.limit(limit)
        activities = session.exec(stmt).all()
        parents = multisport_parent_sports(session, (a.parent_id for a in activities))
        rows = []
        for activity in activities:
            data = activity_dump(activity)
            data["parent_sport"] = parents.get(activity.parent_id) if activity.parent_id else None
            rows.append(data)
        return with_badges(session, rows, activities)


def _power_rides(
    session: Session, sport: Optional[str], year: Optional[int]
) -> list[tuple[Activity, ActivityMetrics]]:
    """The rides that recorded power, as far as the sport filter includes cycling."""
    sport_types = sport_filter(sport)
    if sport_types and SportType.cycling not in sport_types:
        return []
    stmt = (
        select(Activity, ActivityMetrics)
        .join(ActivityMetrics, col(ActivityMetrics.activity_id) == col(Activity.id))
        .where(Activity.sport == SportType.cycling)
        .where(col(ActivityMetrics.power_curve).is_not(None))
    )
    return list(session.exec(in_year(stmt, Activity.date, year)).all())


def _ride_power(metric: str, metrics: ActivityMetrics) -> Optional[float]:
    """The watts of a ride for a power record; None when it was too short for it."""
    curve = json.loads(metrics.power_curve or "{}")
    if metric == NORMALIZED_POWER:
        # The curve only has the durations the ride was long enough for
        long_enough = str(_NORMALIZED_POWER_MIN_SECONDS) in curve
        return metrics.normalized_power if long_enough else None
    return curve.get(str(POWER_DURATIONS[metric]))


def _top_power(
    session: Session,
    metric: str,
    rides: list[tuple[Activity, ActivityMetrics]],
    limit: Optional[int] = None,
) -> tuple[list[dict], list[Activity]]:
    """Rides ranked by the power record, most watts first, and their activities."""
    ranked = [(watts, a, m) for a, m in rides if (watts := _ride_power(metric, m))]
    ranked.sort(key=lambda row: row[0], reverse=True)
    ranked = ranked[:limit] if limit else ranked
    # The weight at the time of the ride, else the last one known
    last_weight = session.exec(
        select(ActivityMetrics.weight_kg)
        .join(Activity, col(ActivityMetrics.activity_id) == col(Activity.id))
        .where(col(ActivityMetrics.weight_kg) > 0)
        .order_by(col(Activity.date).desc())
        .limit(1)
    ).first()
    parents = multisport_parent_sports(session, (a.parent_id for _, a, _ in ranked))
    rows = []
    for watts, activity, metrics in ranked:
        weight = metrics.weight_kg or last_weight
        rows.append(
            {
                **activity_dump(activity),
                "parent_sport": parents.get(activity.parent_id) if activity.parent_id else None,
                "power_watts": watts,
                "watts_per_kg": round(watts / weight, 2) if weight else None,
            }
        )
    return rows, [a for _, a, _ in ranked]


@router.get("/best-efforts")
def list_best_efforts(sport: Optional[str] = None, year: Optional[int] = None) -> list[dict]:
    return _best_effort_rows(sport, year)


@router.get("/best-efforts/overview")
def best_efforts_overview(sport: Optional[str] = None, year: Optional[int] = None) -> dict:
    """Everything the trophy case shows: the record per distance, standouts, cycling
    power records and totals."""
    records: dict[float, dict] = {}
    for effort in _best_effort_rows(sport, year):
        records.setdefault(effort["distance_meters"], effort)

    with Session(engine) as session:
        stmt = select(Activity)
        sport_types = sport_filter(sport)
        if sport_types:
            stmt = stmt.where(col(Activity.sport).in_(sport_types))
        activities = session.exec(in_year(stmt, Activity.date, year)).all()

    standouts = {}
    for metric in TOP_METRIC_FIELDS:
        top = _top_activities(metric, sport, year, limit=1)
        if top:
            standouts[metric] = top[0]

    power = {}
    if sport_types == [SportType.cycling]:
        with Session(engine) as session:
            rides = _power_rides(session, sport, year)
            for metric in POWER_METRICS:
                rows, _ = _top_power(session, metric, rides, limit=1)
                if rows:
                    power[metric] = rows[0]

    return {
        "records": [records[d] for d in sorted(records)],
        "standouts": standouts,
        "power": power,
        "summary": {
            "count": len(activities),
            "distance_meters": sum(a.distance_meters or 0 for a in activities),
            "duration_seconds": sum(a.duration_seconds for a in activities),
        },
    }


@router.get("/best-efforts/attempts")
def best_effort_attempts(
    distance: float, sport: Optional[str] = None, year: Optional[int] = None
) -> list[dict]:
    rows = _best_effort_rows(sport, year, distance)
    return sorted(rows, key=lambda r: r["duration_seconds"])


@router.get("/top-activities/{metric}")
def top_activities(
    metric: str,
    sport: Optional[str] = None,
    year: Optional[int] = None,
    limit: Optional[int] = None,
) -> list[dict]:
    if metric in POWER_METRICS:
        with Session(engine) as session:
            rides = _power_rides(session, sport, year)
            rows, activities = _top_power(session, metric, rides, limit)
            return with_badges(session, rows, activities)
    return _top_activities(metric, sport, year, limit)
