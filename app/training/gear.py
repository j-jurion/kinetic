"""Gear: shoes, bikes and other equipment, with the distance each has done.

An activity uses at most one piece of gear (``Activity.gear_id``). Gear comes from:

- Strava exports: ``shoes.csv`` and ``bikes.csv`` describe the gear and the "Activity Gear"
  column of ``activities.csv`` names the gear of each activity (see ``import_strava_gear``
  and ``app/integrations/strava.py``);
- Garmin Connect: every sync copies the account's gear and which activities use it (see
  ``sync_garmin_gear``); Garmin's FIT files themselves do not record the gear;
- the user, who adds, edits, retires and deletes gear and picks it on an activity.

New activities get the default gear of their sport: the one active piece of gear that lists
the sport in ``sports``.
"""

from datetime import datetime
from typing import Any, Optional

from fastapi import APIRouter, HTTPException
from loguru import logger
from pydantic import BaseModel, Field
from sqlalchemy import exists, func
from sqlalchemy.orm import aliased
from sqlmodel import col, select

from app.core.database import engine, require_id
from app.core.models import Activity, Gear, GearKind, SportType
from app.core.ownership import UserSession as Session

router = APIRouter()

MAX_NAME = 120


# ── Request bodies ────────────────────────────────────────────────────────────


class GearCreate(BaseModel):
    name: str = Field(min_length=1, max_length=MAX_NAME)
    kind: GearKind = GearKind.shoes
    brand: Optional[str] = Field(default=None, max_length=MAX_NAME)
    model: Optional[str] = Field(default=None, max_length=MAX_NAME)
    sports: list[SportType] = []
    start_distance_meters: float = Field(default=0, ge=0)
    max_distance_meters: Optional[float] = Field(default=None, gt=0)
    retired: bool = False
    notes: Optional[str] = Field(default=None, max_length=5000)


class GearUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=MAX_NAME)
    kind: Optional[GearKind] = None
    brand: Optional[str] = Field(default=None, max_length=MAX_NAME)
    model: Optional[str] = Field(default=None, max_length=MAX_NAME)
    sports: Optional[list[SportType]] = None
    start_distance_meters: Optional[float] = Field(default=None, ge=0)
    max_distance_meters: Optional[float] = Field(default=None, gt=0)
    retired: Optional[bool] = None
    notes: Optional[str] = Field(default=None, max_length=5000)


class StravaGear(BaseModel):
    name: str = Field(min_length=1, max_length=MAX_NAME)
    kind: GearKind = GearKind.shoes
    brand: Optional[str] = Field(default=None, max_length=MAX_NAME)
    model: Optional[str] = Field(default=None, max_length=MAX_NAME)
    # Strava activity types ("Run", "Trail Run", …) the gear is the default for
    sport_types: list[str] = []


# ── Helpers ───────────────────────────────────────────────────────────────────


def sports_of(gear: Gear) -> list[str]:
    return [s for s in (gear.sports or "").split(",") if s]


def _join_sports(sports: list[SportType]) -> Optional[str]:
    return ",".join(dict.fromkeys(s.value for s in sports)) or None


def _clean(text: Optional[str]) -> Optional[str]:
    text = (text or "").strip()
    return text or None


def gear_stats(session, gear_ids: Optional[list[int]] = None) -> dict[int, dict[str, Any]]:
    """Use of each piece of gear: activity count, distance, time, climbing, first and last use.

    A multisport leg is not counted again when its event uses the same gear.
    """
    parent = aliased(Activity)
    stmt = (
        select(
            Activity.gear_id,
            func.count(col(Activity.id)),
            func.coalesce(func.sum(Activity.distance_meters), 0),
            func.coalesce(func.sum(Activity.duration_seconds), 0),
            func.coalesce(func.sum(Activity.elevation_gain_meters), 0),
            func.min(Activity.date),
            func.max(Activity.date),
        )
        .where(col(Activity.gear_id).is_not(None))
        .where(
            ~exists().where(
                col(parent.id) == col(Activity.parent_id),
                col(parent.gear_id) == col(Activity.gear_id),
            )
        )
        .group_by(col(Activity.gear_id))
    )
    if gear_ids is not None:
        stmt = stmt.where(col(Activity.gear_id).in_(gear_ids))
    stats = {}
    for gear_id, count, meters, seconds, climb, first, last in session.exec(stmt).all():
        stats[gear_id] = {
            "activity_count": count,
            "activity_distance_meters": float(meters),
            "duration_seconds": float(seconds),
            "elevation_gain_meters": float(climb),
            "first_used": first.isoformat() if isinstance(first, datetime) else first,
            "last_used": last.isoformat() if isinstance(last, datetime) else last,
        }
    return stats


_NO_USE = {
    "activity_count": 0,
    "activity_distance_meters": 0.0,
    "duration_seconds": 0.0,
    "elevation_gain_meters": 0.0,
    "first_used": None,
    "last_used": None,
}


def gear_dump(gear: Gear, stats: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    use = stats or _NO_USE
    data = gear.model_dump(mode="json", exclude={"owner_id", "sports"})
    data["sports"] = sports_of(gear)
    data.update(use)
    data["distance_meters"] = gear.start_distance_meters + use["activity_distance_meters"]
    return data


def fetch_gear(session, gear_id: int) -> Gear:
    gear = session.get(Gear, gear_id)
    if not gear:
        raise HTTPException(status_code=404, detail="Gear not found")
    return gear


def require_gear(session, gear_id: Optional[int]) -> None:
    """Reject a gear id that is not one of the account's gear (None is fine)."""
    if gear_id is not None and session.get(Gear, gear_id) is None:
        raise HTTPException(status_code=400, detail="Unknown gear")


def default_gear_id(session, sport: SportType) -> Optional[int]:
    """The gear new activities of the sport get: the only active gear listing that sport."""
    candidates = [
        g
        for g in session.exec(select(Gear).where(col(Gear.retired).is_(False))).all()
        if sport.value in sports_of(g)
    ]
    return candidates[0].id if len(candidates) == 1 else None


def apply_default_gear(session, activities: list[Activity]) -> None:
    """Give activities without gear the default gear of their sport (not yet committed)."""
    defaults: dict[SportType, Optional[int]] = {}
    for activity in activities:
        if activity.gear_id is not None:
            continue
        if activity.sport not in defaults:
            defaults[activity.sport] = default_gear_id(session, activity.sport)
        if defaults[activity.sport] is not None:
            activity.gear_id = defaults[activity.sport]
            session.add(activity)


def _find_by_name(session, name: str) -> Optional[Gear]:
    wanted = name.strip().lower()
    return next(
        (g for g in session.exec(select(Gear)).all() if g.name.strip().lower() == wanted), None
    )


def gear_kind_for(sport: SportType) -> GearKind:
    if sport in (SportType.running, SportType.trail_running, SportType.hiking,
                 SportType.walking):
        return GearKind.shoes
    if sport == SportType.cycling:
        return GearKind.bike
    return GearKind.other


def find_or_create_gear(session, name: str, sport: SportType) -> int:
    """The id of the account's gear with this name (case ignored), added when missing."""
    name = name.strip()[:MAX_NAME]
    gear = _find_by_name(session, name)
    if gear is None:
        gear = Gear(name=name, kind=gear_kind_for(sport))
        session.add(gear)
        session.flush()
    return require_id(gear.id)


def set_activity_gear(session, activity: Activity, name: Optional[str]) -> bool:
    """Give an activity without gear the named gear (Strava's "Activity Gear"); True if set."""
    name = _clean(name)
    if not name or activity.gear_id is not None:
        return False
    activity.gear_id = find_or_create_gear(session, name, activity.sport)
    session.add(activity)
    return True


# ── Gear ──────────────────────────────────────────────────────────────────────


@router.get("/gear")
def list_gear() -> list[dict]:
    """All gear, active first, then by name, each with its distance and use."""
    with Session(engine) as session:
        gear = session.exec(select(Gear)).all()
        stats = gear_stats(session)
        rows = [gear_dump(g, stats.get(g.id)) for g in gear]
    rows.sort(key=lambda row: (row["retired"], row["name"].lower()))
    return rows


@router.post("/gear", status_code=201)
def create_gear(data: GearCreate) -> dict:
    with Session(engine) as session:
        gear = Gear(
            **data.model_dump(exclude={"sports", "name", "brand", "model", "notes"}),
            name=data.name.strip(),
            brand=_clean(data.brand),
            model=_clean(data.model),
            notes=_clean(data.notes),
            sports=_join_sports(data.sports),
        )
        if not gear.name:
            raise HTTPException(status_code=400, detail="Name is required")
        session.add(gear)
        session.commit()
        session.refresh(gear)
        return gear_dump(gear)


@router.get("/gear/{gear_id}")
def get_gear(gear_id: int) -> dict:
    with Session(engine) as session:
        gear = fetch_gear(session, gear_id)
        return gear_dump(gear, gear_stats(session, [gear_id]).get(gear_id))


@router.patch("/gear/{gear_id}")
def update_gear(gear_id: int, data: GearUpdate) -> dict:
    with Session(engine) as session:
        gear = fetch_gear(session, gear_id)
        changes = data.model_dump(exclude_unset=True)
        if "name" in changes:
            name = (changes.pop("name") or "").strip()
            if not name:
                raise HTTPException(status_code=400, detail="Name is required")
            gear.name = name
        if "sports" in changes:
            changes.pop("sports")
            gear.sports = _join_sports(data.sports or [])
        for key in ("brand", "model", "notes"):
            if key in changes:
                setattr(gear, key, _clean(changes.pop(key)))
        if "start_distance_meters" in changes:
            gear.start_distance_meters = changes.pop("start_distance_meters") or 0
        for key, value in changes.items():
            if key in ("kind", "retired") and value is None:
                continue
            setattr(gear, key, value)
        session.add(gear)
        session.commit()
        session.refresh(gear)
        return gear_dump(gear, gear_stats(session, [gear_id]).get(gear_id))


@router.delete("/gear/{gear_id}", status_code=204)
def delete_gear(gear_id: int) -> None:
    """Delete gear; its activities keep their data and no longer have gear."""
    with Session(engine) as session:
        gear = fetch_gear(session, gear_id)
        for activity in session.exec(select(Activity).where(Activity.gear_id == gear_id)).all():
            activity.gear_id = None
            session.add(activity)
        session.flush()
        session.delete(gear)
        session.commit()


@router.post("/gear/import-strava")
def import_strava_gear(items: list[StravaGear]) -> dict:
    """Add the gear of a Strava export (``shoes.csv``, ``bikes.csv``); existing gear with the
    same name gets the brand, model and default sports it lacks. Returns the counts."""
    from app.integrations.strava import classify

    if len(items) > 500:
        raise HTTPException(status_code=400, detail="Send at most 500 pieces of gear")
    added = updated = 0
    with Session(engine) as session:
        for item in items:
            sports: list[SportType] = []
            for strava_type in item.sport_types:
                sport = _strava_sport(classify(strava_type))
                if sport is not None:
                    sports.append(sport)
            gear = _find_by_name(session, item.name)
            if gear is None:
                session.add(
                    Gear(
                        name=item.name.strip(),
                        kind=item.kind,
                        brand=_clean(item.brand),
                        model=_clean(item.model),
                        sports=_join_sports(sports),
                    )
                )
                session.flush()
                added += 1
                continue
            changed = False
            for key, value in (("brand", _clean(item.brand)), ("model", _clean(item.model))):
                if value and not getattr(gear, key):
                    setattr(gear, key, value)
                    changed = True
            if sports and not gear.sports:
                gear.sports = _join_sports(sports)
                changed = True
            if changed:
                session.add(gear)
                updated += 1
        session.commit()
    return {"added": added, "updated": updated}


def _strava_sport(fit_sport: Optional[tuple[str, str]]) -> Optional[SportType]:
    if fit_sport is None:
        return None
    from app.fit.fit_parser import resolve_sport

    sport = resolve_sport(*fit_sport)
    return None if sport == SportType.other else sport


# ── Garmin Connect ────────────────────────────────────────────────────────────

_GARMIN_KINDS = {"shoes": GearKind.shoes, "bike": GearKind.bike}


def sync_garmin_gear(
    garmin: Any, pause: float = 0.0, fresh: frozenset[int] = frozenset()
) -> dict[str, int]:
    """Copy the account's Garmin Connect gear and give its activities that gear.

    New gear is added (matched to existing gear by its Garmin id, else by name); gear already
    here keeps the user's edits. Activities that already have gear keep it, except those
    imported by this sync (Garmin ids in ``fresh``), whose default gear Garmin's replaces.
    Returns ``{"gear": added, "activities": linked}``.
    """
    import time

    profile_id = getattr(garmin, "profile_id", None)
    if not isinstance(profile_id, int) or isinstance(profile_id, bool):
        return {"gear": 0, "activities": 0}
    items = garmin.get_gear(str(profile_id)) or []
    if isinstance(items, dict):
        items = items.get("gear") or []
    added = linked = 0
    for item in items:
        uuid = item.get("uuid")
        if not uuid:
            continue
        name = _clean(item.get("displayName") or item.get("customMakeModel")) or _clean(
            " ".join(filter(None, (item.get("gearMakeName"), item.get("gearModelName"))))
        )
        if not name:
            continue
        with Session(engine) as session:
            gear = session.exec(select(Gear).where(Gear.garmin_uuid == uuid)).first()
            if gear is None:
                gear = _find_by_name(session, name)
                if gear is None:
                    kind = (item.get("gearTypeName") or "").strip().lower()
                    make = _clean(item.get("gearMakeName"))
                    gear = Gear(
                        name=name[:MAX_NAME],
                        kind=_GARMIN_KINDS.get(kind, GearKind.other),
                        brand=None if make in (None, "Other") else make,
                        model=_clean(item.get("gearModelName")),
                        max_distance_meters=item.get("maximumMeters") or None,
                        retired=(item.get("gearStatusName") or "").lower() == "retired",
                    )
                    added += 1
                gear.garmin_uuid = uuid
                session.add(gear)
                session.commit()
            gear_id = require_id(gear.id)
        if pause:
            time.sleep(pause)
        try:
            used = garmin.get_gear_activities(uuid) or []
        except Exception as exc:
            logger.warning("Could not fetch the activities of Garmin gear {}: {}", uuid, exc)
            continue
        garmin_ids = {int(a["activityId"]) for a in used if a.get("activityId")}
        if not garmin_ids:
            continue
        with Session(engine) as session:
            activities = session.exec(
                select(Activity).where(
                    col(Activity.garmin_activity_id).in_(garmin_ids),
                    col(Activity.gear_id).is_(None)
                    | col(Activity.garmin_activity_id).in_(garmin_ids & fresh),
                    col(Activity.gear_id).is_distinct_from(gear_id),
                )
            ).all()
            for activity in activities:
                activity.gear_id = gear_id
                session.add(activity)
            session.commit()
            linked += len(activities)
    return {"gear": added, "activities": linked}
