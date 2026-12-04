"""Badges of activities: what an activity stands out for, shown next to its name.

Badges are worked out when activities are read, never stored, so they move as soon as a
faster run, a longer ride or a race result changes the picture. They are always the current
standing: a PR badge sits on the fastest effort there is now (the best efforts pages show
how records went over time).

Every badge is a dict with a ``type``:

- ``pr``: the fastest effort ever at a standard distance in that sport
  (``distance_meters``, ``seconds``)
- ``season_best``: the fastest effort of its year at a distance, when it is not one of the
  three fastest ever (``year``, ``distance_meters``, ``seconds``)
- ``longest`` / ``most_climbing``: the longest activity, or the one with the most climbing,
  of its sport (``meters``); only when the sport has more than one activity to compare
- ``podium``: 1st to 3rd place in a race result (``rank``), overall, else in the gender or
  age-group ranking (``scope``, with ``age_group``)
- ``a_race``: the race of a goal with priority A (``goal_id``, ``goal_name``)
- ``friends``: done together with friends (``count``, ``names``)

Best efforts count like on the best efforts pages, races with their official time (see
app/race_efforts.py), and are compared within the activity's own sport.
"""

from collections import defaultdict
from collections.abc import Iterable
from typing import Optional

from sqlalchemy import func
from sqlmodel import col, select

from app.models import (
    Activity,
    ActivityFriend,
    BestEffort,
    Friend,
    Goal,
    GoalPriority,
    RaceResult,
)
from app.race_efforts import with_race_efforts

PODIUM = 3
# The order badges are listed in: the rarest first
ORDER = ("podium", "a_race", "pr", "season_best", "longest", "most_climbing", "friends")


def _effort_badges(session, ids: set[int]) -> dict[int, list[dict]]:
    """PR and season-best badges of the activities ``ids``."""
    rows = [(effort, None) for effort in session.exec(select(BestEffort)).all()]
    efforts = [effort for effort, _ in with_race_efforts(session, rows)]
    times: dict[tuple, list[float]] = defaultdict(list)
    year_best: dict[tuple, float] = {}
    for effort in efforts:
        key = (effort.sport, effort.distance_meters)
        times[key].append(effort.duration_seconds)
        year_key = (*key, effort.year)
        year_best[year_key] = min(year_best.get(year_key, effort.duration_seconds),
                                  effort.duration_seconds)

    badges: dict[int, list[dict]] = defaultdict(list)
    for effort in efforts:
        if effort.activity_id not in ids:
            continue
        key = (effort.sport, effort.distance_meters)
        rank = 1 + sum(1 for t in times[key] if t < effort.duration_seconds)
        common = {
            "sport": effort.sport.value,
            "distance_meters": effort.distance_meters,
            "seconds": effort.duration_seconds,
        }
        if rank == 1:
            badges[effort.activity_id].append({"type": "pr", **common})
        # Not on the 2nd and 3rd fastest ever either: they are records, not season bests
        elif rank > PODIUM and effort.duration_seconds <= year_best[(*key, effort.year)]:
            badges[effort.activity_id].append(
                {"type": "season_best", "year": effort.year, **common}
            )
    return badges


def _top_badges(session, activities: list[Activity]) -> dict[int, list[dict]]:
    """Longest and most-climbing badges: the activities that top their sport."""
    badges: dict[int, list[dict]] = defaultdict(list)
    sports = {a.sport for a in activities}
    if not sports:
        return badges
    for badge, field in (
        ("longest", Activity.distance_meters),
        ("most_climbing", Activity.elevation_gain_meters),
    ):
        tops = {
            sport: (best, count)
            for sport, best, count in session.exec(
                select(Activity.sport, func.max(field), func.count())
                .where(col(Activity.sport).in_(sports), col(field) > 0)
                .group_by(col(Activity.sport))
            ).all()
        }
        for activity in activities:
            value = getattr(activity, field.key)
            best, count = tops.get(activity.sport, (None, 0))
            if value and count > 1 and value >= best:
                badges[activity.id].append(
                    {"type": badge, "sport": activity.sport.value, "meters": value}
                )
    return badges


def _podium(result: RaceResult) -> Optional[dict]:
    for scope, rank in (
        ("overall", result.overall_rank),
        ("gender", result.gender_rank),
        ("age_group", result.age_group_rank),
    ):
        if rank is not None and 1 <= rank <= PODIUM:
            return {
                "type": "podium",
                "rank": rank,
                "scope": scope,
                "age_group": result.age_group if scope == "age_group" else None,
            }
    return None


def activity_badges(session, activities: Iterable[Activity]) -> dict[int, list[dict]]:
    """Activity id → its badges, rarest first, for each of ``activities``."""
    activities = [a for a in activities if a.id is not None]
    ids = {a.id for a in activities}
    badges: dict[int, list[dict]] = {activity_id: [] for activity_id in ids}
    if not ids:
        return badges

    for found in (_effort_badges(session, ids), _top_badges(session, activities)):
        for activity_id, items in found.items():
            badges[activity_id].extend(items)

    for result in session.exec(
        select(RaceResult).where(col(RaceResult.activity_id).in_(ids))
    ).all():
        if podium := _podium(result):
            badges[result.activity_id].append(podium)

    for goal in session.exec(
        select(Goal).where(col(Goal.activity_id).in_(ids), Goal.priority == GoalPriority.a)
    ).all():
        badges[goal.activity_id].append(
            {"type": "a_race", "goal_id": goal.id, "goal_name": goal.name}
        )

    names: dict[int, list[str]] = defaultdict(list)
    for activity_id, name in session.exec(
        select(ActivityFriend.activity_id, Friend.name)
        .join(Friend, col(Friend.id) == col(ActivityFriend.friend_id))
        .where(col(ActivityFriend.activity_id).in_(ids))
        .order_by(col(Friend.name))
    ).all():
        names[activity_id].append(name)
    for activity_id, friends in names.items():
        badges[activity_id].append({"type": "friends", "count": len(friends), "names": friends})

    for items in badges.values():
        # Within a type the best rank first, then the longest distance (a marathon PR says
        # more than a 1 km one)
        items.sort(key=lambda b: (ORDER.index(b["type"]), b.get("rank", 0),
                                  -b.get("distance_meters", 0)))
    return badges


def with_badges(session, rows: list[dict], activities: Iterable[Activity]) -> list[dict]:
    """``rows`` (one per activity, in the same order) with each activity's ``badges`` added."""
    activities = list(activities)
    badges = activity_badges(session, activities)
    for row, activity in zip(rows, activities, strict=True):
        row["badges"] = badges.get(activity.id, [])
    return rows
