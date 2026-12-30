"""MyWhoosh rides, and merging them with the watch's recording of the same ride.

A ride on MyWhoosh is often recorded twice: by MyWhoosh (power, cadence, route, distance) and
by a Garmin watch (heart rate, training effect, temperature). Accounts that turn merging on get
one activity for it. Whichever file comes in second is merged with the activity already there
(``app/fit/ride_merge.py``), which keeps its id, notes, friends and race result.

A ride may also have been merged before it reached Kinetic. Such a file holds everything, so it
replaces whichever half is already there.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Literal, Optional

from loguru import logger
from sqlmodel import col, select

from app.core.models import AccountSettings, Activity, SportType
from app.core.ownership import UserSession, current_owner

# How MyWhoosh signs the fields it adds to a FIT file; a merged ride keeps them
_SIGNATURE = b"mywhoosh"
_MANUFACTURER = 331
# Activities that started longer ago than this cannot overlap the ride
_LONGEST_RIDE = timedelta(hours=24)

# Who recorded a file: MyWhoosh, a watch (or anything else), or both, merged
Source = Literal["mywhoosh", "watch", "merged"]


@dataclass(frozen=True)
class Match:
    """An activity that is the same ride as an incoming file."""

    activity_id: int
    # The file the activity should have from now on; None when it already holds the ride
    fit_bytes: Optional[bytes]


def merging_enabled(session: UserSession) -> bool:
    settings = session.get(AccountSettings, current_owner.get())
    return settings is not None and settings.merge_mywhoosh


def set_merging(session: UserSession, enabled: bool) -> None:
    settings = session.get(AccountSettings, current_owner.get())
    if settings is None:
        settings = AccountSettings(owner_id=str(current_owner.get()))
    settings.merge_mywhoosh = enabled
    session.add(settings)
    session.commit()


def source_of(fit_bytes: bytes) -> Source:
    """Who recorded a FIT file. Files without MyWhoosh's signature are not parsed."""
    if _SIGNATURE not in fit_bytes:
        return "watch"
    from app.fit.fit_wire import FitError, parse

    try:
        messages = parse(fit_bytes)
    except FitError:
        return "watch"
    maker = next((m.raw(1) for m in messages if m.num == 0), None)
    return "mywhoosh" if maker == _MANUFACTURER else "merged"


def ride_name(fit_bytes: bytes) -> Optional[str]:
    """The name for a MyWhoosh ride, after its route: "MyWhoosh: Bhutan Outer Loop"."""
    if source_of(fit_bytes) == "watch":
        return None
    title = _details(fit_bytes).get("Title")
    return f"MyWhoosh: {title}"[:200] if title else None


def _details(fit_bytes: bytes) -> dict[str, str]:
    from app.fit.ride_merge import ride_details

    try:
        return ride_details(fit_bytes)
    except Exception as exc:
        logger.warning("Could not read the MyWhoosh details of a ride: {}", exc)
        return {}


def _span(fit_bytes: bytes) -> Optional[tuple[datetime, datetime]]:
    """When the recording started and ended (naive UTC, as activities are stored)."""
    from app.fit.fit_wire import FitError, parse
    from app.fit.ride_merge import bounds, when

    try:
        start, end = bounds(parse(fit_bytes), "incoming")
    except FitError:
        return None
    return when(start).replace(tzinfo=None), when(end).replace(tzinfo=None)


def _overlapping(session: UserSession, start: datetime, end: datetime) -> list[tuple[int, Path]]:
    """The rides that share at least half of the shorter recording, best match first."""
    from app.fit import streams  # imported here to avoid a circular import

    rows = session.exec(
        select(Activity.id, Activity.date, Activity.duration_seconds, Activity.fit_file_path).where(
            Activity.sport == SportType.cycling,
            col(Activity.parent_id).is_(None),
            col(Activity.fit_file_path).is_not(None),
            col(Activity.date) > start - _LONGEST_RIDE,
            col(Activity.date) < end,
        )
    ).all()
    found = []
    for activity_id, date, duration, stored in rows:
        shared = min(end, date + timedelta(seconds=duration)) - max(start, date)
        shorter = min((end - start).total_seconds(), duration)
        path = streams.fit_path_for(stored)
        if path is not None and shorter > 0 and shared.total_seconds() >= shorter / 2:
            found.append((shared, activity_id, path))
    found.sort(key=lambda item: item[0], reverse=True)
    return [(activity_id, path) for _, activity_id, path in found]


def find_match(session: UserSession, fit_bytes: bytes) -> Optional[Match]:
    """The activity that is the same ride as this file, and the file it should have now.

    None when the file is a ride of its own. With merging off, only a MyWhoosh ride that is
    already here is recognised, so that importing it again adds nothing.
    """
    source = source_of(fit_bytes)
    merging = merging_enabled(session)
    if source == "watch" and not merging:
        return None
    span = _span(fit_bytes)
    if span is None:
        return None
    candidates = [
        (activity_id, path.read_bytes()) for activity_id, path in _overlapping(session, *span)
    ]

    ride = _details(fit_bytes).get("UUID") if source != "watch" else None
    if ride:
        for activity_id, existing in candidates:
            other = source_of(existing)
            if other != "watch" and _details(existing).get("UUID") == ride:
                # The same ride; only a merged file adds something, to MyWhoosh's own
                adds = merging and source == "merged" and other == "mywhoosh"
                return Match(activity_id, fit_bytes if adds else None)
    if not merging:
        return None

    for activity_id, existing in candidates:
        other = source_of(existing)
        if source == "merged" and other == "watch":
            return Match(activity_id, fit_bytes)
        if {source, other} == {"mywhoosh", "watch"}:
            whoosh, watch = (
                (fit_bytes, existing) if source == "mywhoosh" else (existing, fit_bytes)
            )
            merged = _merge(whoosh, watch)
            if merged is not None:
                return Match(activity_id, merged)
    return None


def _merge(whoosh: bytes, watch: bytes) -> Optional[bytes]:
    from app.fit.fit_wire import FitError
    from app.fit.ride_merge import merge

    try:
        merged, report = merge(whoosh, watch)
    except FitError as exc:
        logger.warning("A MyWhoosh ride was not merged: {}", exc)
        return None
    except Exception:
        # An import must not fail over this: the ride then comes in as its own activity
        logger.exception("Merging a MyWhoosh ride failed")
        return None
    logger.info("Merged a MyWhoosh ride:\n{}", report)
    return merged
