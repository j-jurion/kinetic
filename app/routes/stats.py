"""Data for the Graphs page and the all-activities map."""

import json
from datetime import date, datetime, time, timedelta
from typing import Optional

from fastapi import APIRouter, HTTPException
from sqlmodel import and_, col, not_, or_, select

from app.core.database import engine
from app.core.formatting import MAP_SPORTS, VIRTUAL_CYCLING
from app.core.models import (
    Activity,
    SportType,
)
from app.core.ownership import UserSession as Session
from app.routes.common import (
    activity_dump,
    sport_filter,
)

router = APIRouter()


# ── Stats for charts ──────────────────────────────────────────────────────────


@router.get("/stats/graphs")
def graph_stats(sport: Optional[str] = None) -> dict:
    """One compact row per activity of the sport, oldest first, for the Graphs page.

    The page aggregates these in the browser (weekly/monthly/yearly volume, breakdowns,
    year-over-year progress, pace trend), so changing the year filter needs no new request.
    It needs every activity of the sport, so it is not paged; only these columns are read.
    """
    with Session(engine) as session:
        stmt = select(
            Activity.id,
            Activity.name,
            Activity.date,
            Activity.sport,
            Activity.kind,
            Activity.intensity,
            Activity.distance_meters,
            Activity.duration_seconds,
            Activity.elevation_gain_meters,
            Activity.avg_heart_rate,
        )
        sport_types = sport_filter(sport)
        if sport_types:
            stmt = stmt.where(col(Activity.sport).in_(sport_types))
        activities = session.exec(stmt.order_by(col(Activity.date))).all()

    return {
        "activities": [
            {
                "id": a.id,
                "name": a.name,
                "date": a.date.isoformat(),
                "sport": a.sport.value,
                "kind": a.kind.value,
                "intensity": a.intensity.value if a.intensity else None,
                "distance_meters": a.distance_meters,
                "duration_seconds": a.duration_seconds,
                "elevation_meters": a.elevation_gain_meters,
                "avg_heart_rate": a.avg_heart_rate,
            }
            for a in activities
        ],
    }


# ── Map ───────────────────────────────────────────────────────────────────────

def _map_sport_filter(sports: list[str]):
    """The condition for the activities the map draws under these (map) sports.

    A ride counts as virtual only when it has a route: one without is not on the map, and
    stays among the cycling activities without GPS data.
    """
    virtual = and_(
        col(Activity.sport) == SportType.cycling,
        col(Activity.is_virtual).is_(True),
        col(Activity.has_route),
    )
    # Written out as is_not(True), as most activities have no value (NULL)
    real = or_(col(Activity.is_virtual).is_not(True), not_(col(Activity.has_route)))
    conditions = []
    for sport in sports:
        if sport == VIRTUAL_CYCLING:
            conditions.append(virtual)
        elif sport == SportType.cycling.value:
            conditions.append(and_(col(Activity.sport) == SportType.cycling, real))
        else:
            conditions.append(col(Activity.sport) == SportType(sport))
    return or_(*conditions)


@router.get("/map")
def map_routes(
    sports: Optional[str] = None,
    since: Optional[date] = None,
    until: Optional[date] = None,
) -> dict:
    """Every activity with GPS data, for the all-activities map.

    ``sports`` is an optional comma-separated list of sports; by default every sport that has
    a route is drawn, except virtual cycling: its routes are not where they were ridden.
    ``since`` and ``until`` keep the activities from and to those days, both
    included. ``available`` lists every sport with a route, whatever the period. A multisport
    leg is dropped when its parent is drawn as well, since both share the same GPS track.
    """
    with Session(engine) as session:
        present = {
            VIRTUAL_CYCLING if virtual and sport == SportType.cycling else sport.value
            for sport, virtual in session.exec(
                select(Activity.sport, Activity.is_virtual)
                .where(col(Activity.has_route))
                .distinct()
            ).all()
        }
        available = [s for s in MAP_SPORTS if s in present]
        wanted = (
            [s.strip() for s in sports.split(",") if s.strip()]
            if sports is not None
            else [s for s in available if s != VIRTUAL_CYCLING]
        )
        if any(s not in MAP_SPORTS for s in wanted):
            raise HTTPException(status_code=400, detail="Unknown sport")
        stmt = select(Activity)
        if wanted:
            stmt = stmt.where(_map_sport_filter(wanted))
        if since is not None:
            stmt = stmt.where(col(Activity.date) >= datetime.combine(since, time.min))
        if until is not None:
            end = datetime.combine(until + timedelta(days=1), time.min)
            stmt = stmt.where(col(Activity.date) < end)
        candidates = (
            session.exec(
                stmt.order_by(col(Activity.date).desc())
                # The light version of each route, stored when the route was saved
                .execution_options(activity_columns=("map_route_json",))
            ).all()
            if wanted
            else []
        )

    ids = {a.id for a in candidates}
    candidates = [a for a in candidates if a.parent_id not in ids]
    routes = []
    for activity in candidates:
        if not activity.map_route_json:
            continue
        data = activity_dump(activity)
        data["coords"] = json.loads(activity.map_route_json)
        routes.append(data)

    return {
        "available": available,
        "routes": routes,
        "counts": {
            "drawn": len(routes),
            "total": len(candidates),
            "without_gps": sum(1 for a in candidates if not a.has_route),
        },
    }
