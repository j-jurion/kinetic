"""Goals and campaigns: which activities belong to a campaign, which activity was a goal's
race, and how far a goal is from being reached.

Nothing here is stored per activity. A campaign holds every top-level activity (multisport
legs count through their event) from its first through its last day, minus the ones the
account excluded, so activities synced later join it on their own. A race goal is linked
to its race the first time it is read after the race was imported (or when it is saved):
the activity on the goal's date in the same sport, closest to its distance.

Activity dates are stored as naive UTC, so "on the goal's date" looks ``DAY_MARGIN`` into
the days before and after it, preferring an activity on the date itself.
"""

from datetime import date, datetime, time, timedelta
from typing import Optional

from sqlmodel import col, select

from app.core.models import (
    GOAL_RECORDS,
    Activity,
    ActivityKind,
    BestEffort,
    Campaign,
    CampaignExclusion,
    Goal,
    GoalKind,
    GoalLinkDismissal,
    RaceResult,
    SportType,
)
from app.fit.fit_parser import BEST_EFFORT_DISTANCES
from app.training.race_efforts import with_race_efforts

# How far around a race goal's date its race may start (time zones east and west of UTC)
DAY_MARGIN = timedelta(hours=14)
# How much shorter or longer than a race goal's distance its race may have measured
RACE_SHORT = 0.05
RACE_LONG = 0.10
# The same for a multisport goal with its legs set: courses are rarely exact
LEGS_TOLERANCE = 0.20
# Same tolerance as the best-effort pages for stored distances
_SAME_DISTANCE = 0.5

# Sports that count as the same sport for a goal
_FAMILIES: list[set[SportType]] = [
    {SportType.running, SportType.trail_running},
    {SportType.triathlon, SportType.duathlon, SportType.multisport},
]
MULTISPORT = _FAMILIES[1]


def same_sport(goal_sport: SportType, sport: SportType) -> bool:
    if goal_sport == sport:
        return True
    return any(goal_sport in family and sport in family for family in _FAMILIES)


# The sports of a multisport race's legs, which its campaign trains
_LEG_SPORTS = {SportType.swimming, SportType.cycling, SportType.running, SportType.trail_running}


def fits_campaign(sport: SportType, main_sport: SportType) -> bool:
    """Whether a goal of `sport` fits a campaign whose A goal is of `main_sport`: the same sport,
    or a swim, ride or run on the way to a triathlon or duathlon (not the other way round)."""
    return same_sport(main_sport, sport) or (main_sport in MULTISPORT and sport in _LEG_SPORTS)


def day_start(day: date) -> datetime:
    return datetime.combine(day, time())


# ── Campaign membership ───────────────────────────────────────────────────────


def campaign_bounds(campaign: Campaign) -> tuple[datetime, datetime]:
    """The campaign's period as [start, end) moments: its first day through its last."""
    return day_start(campaign.start_date), day_start(campaign.end_date + timedelta(days=1))


def excluded_ids(session, campaign_id: int) -> set[int]:
    return set(
        session.exec(
            select(CampaignExclusion.activity_id).where(
                CampaignExclusion.campaign_id == campaign_id
            )
        ).all()
    )


def campaign_activities(session, campaign: Campaign, include_excluded: bool = False) -> list:
    """The campaign's top-level activities, oldest first."""
    start, end = campaign_bounds(campaign)
    activities = session.exec(
        select(Activity)
        .where(col(Activity.parent_id).is_(None))
        .where(col(Activity.date) >= start)
        .where(col(Activity.date) < end)
        .order_by(col(Activity.date))
    ).all()
    if include_excluded:
        return list(activities)
    excluded = excluded_ids(session, campaign.id)
    return [a for a in activities if a.id not in excluded]


# ── Race goals ────────────────────────────────────────────────────────────────


def distance_matches(goal_distance: Optional[float], distance: Optional[float]) -> bool:
    if not goal_distance:
        return True  # a goal without a distance (e.g. a triathlon) takes any distance
    if not distance:
        return False
    return goal_distance * (1 - RACE_SHORT) <= distance <= goal_distance * (1 + RACE_LONG)


def legs_match(session, goal: Goal, activity: Activity) -> bool:
    """Whether a multisport activity covers the legs of a goal.

    Compares the distance on land: watches measure the swim badly, sometimes hardly at all.
    An activity without legs of its own (entered by hand) is compared on its total, as is a
    goal of swims only.
    """
    legs = goal.legs or []
    wanted = sum(leg["distance_meters"] for leg in legs if leg["sport"] != SportType.swimming.value)
    done = session.exec(select(Activity).where(Activity.parent_id == activity.id)).all()
    if wanted and done:
        distance = sum(a.distance_meters or 0 for a in done if a.sport != SportType.swimming)
    else:
        wanted, distance = goal.distance_meters or 0, activity.distance_meters or 0
    return abs(distance - wanted) <= LEGS_TOLERANCE * wanted


def race_candidates(session, goal: Goal) -> list[Activity]:
    """Activities that could be the race of a race goal, most likely first."""
    if goal.kind != GoalKind.race or goal.date is None:
        return []
    start = day_start(goal.date)
    end = start + timedelta(days=1)
    dismissed = set(
        session.exec(
            select(GoalLinkDismissal.activity_id).where(GoalLinkDismissal.goal_id == goal.id)
        ).all()
    )
    activities = session.exec(
        select(Activity)
        .where(col(Activity.parent_id).is_(None))
        .where(col(Activity.date) >= start - DAY_MARGIN)
        .where(col(Activity.date) < end + DAY_MARGIN)
    ).all()
    matches = [
        a
        for a in activities
        if a.id not in dismissed
        and same_sport(goal.sport, a.sport)
        and (
            legs_match(session, goal, a)
            if goal.legs
            else distance_matches(goal.distance_meters, a.distance_meters)
        )
    ]

    def rank(a: Activity):
        on_the_day = start <= a.date < end
        off_by = abs((a.distance_meters or 0) - (goal.distance_meters or 0))
        return (not on_the_day, a.kind != ActivityKind.race, off_by)

    return sorted(matches, key=rank)


def link_race(session, goal: Goal, activity: Activity) -> None:
    """Link a race goal to its race, marking the activity as a race if it was not one."""
    goal.activity_id = activity.id
    goal.marked_race = activity.kind != ActivityKind.race
    if goal.marked_race:
        activity.kind = ActivityKind.race
        session.add(activity)
    session.add(goal)


def unlink_race(session, goal: Goal, dismiss: bool = True) -> None:
    """Unlink a race goal from its activity, undoing the race mark linking made.

    With ``dismiss`` the activity is not linked to this goal again automatically.
    """
    if goal.activity_id is None:
        return
    activity = session.get(Activity, goal.activity_id)
    if activity is not None:
        # A race result entered since keeps the race tag: results belong to races only
        has_result = session.exec(
            select(RaceResult).where(RaceResult.activity_id == activity.id)
        ).first()
        if goal.marked_race and activity.kind == ActivityKind.race and not has_result:
            activity.kind = ActivityKind.training
            session.add(activity)
        if dismiss and session.get(GoalLinkDismissal, (goal.id, activity.id)) is None:
            session.add(GoalLinkDismissal(goal_id=goal.id, activity_id=activity.id))
    goal.activity_id = None
    goal.marked_race = False
    session.add(goal)


def sync_race_link(session, goal: Goal) -> bool:
    """Link a race goal to its race once it is there; returns whether anything changed.

    A link to an activity that no longer exists is dropped first.
    """
    if goal.kind != GoalKind.race:
        return False
    changed = False
    if goal.activity_id is not None:
        if session.get(Activity, goal.activity_id) is not None:
            return False
        goal.activity_id, goal.marked_race = None, False
        session.add(goal)
        changed = True
    candidates = race_candidates(session, goal)
    if candidates:
        link_race(session, goal, candidates[0])
        changed = True
    return changed


def sync_race_links(session, goals: list[Goal]) -> None:
    if any([sync_race_link(session, goal) for goal in goals]):
        session.commit()
        for goal in goals:
            session.refresh(goal)


def forget_activity(session, activity_id: int) -> None:
    """Remove what goals and campaigns hold about an activity that is being deleted."""
    for goal in session.exec(select(Goal).where(Goal.activity_id == activity_id)).all():
        goal.activity_id, goal.marked_race = None, False
        session.add(goal)
    for model in (CampaignExclusion, GoalLinkDismissal):
        for row in session.exec(select(model).where(model.activity_id == activity_id)).all():
            session.delete(row)


# ── Goal status ───────────────────────────────────────────────────────────────


def race_time(session, activity: Activity) -> float:
    """The race's official time when entered, else its moving time."""
    result = session.exec(select(RaceResult).where(RaceResult.activity_id == activity.id)).first()
    if result and result.official_time_seconds:
        return result.official_time_seconds
    return activity.duration_seconds


def goal_window(session, goal: Goal) -> tuple[Optional[datetime], Optional[datetime]]:
    """The [start, end) period in which efforts count for a PR goal.

    Its campaign's period when it has one; else from the day the goal was set, through its
    deadline if it has one.
    """
    if goal.campaign_id is not None:
        campaign = session.get(Campaign, goal.campaign_id)
        if campaign is not None:
            return campaign_bounds(campaign)
    start = day_start(goal.created_at.date())
    end = day_start(goal.date + timedelta(days=1)) if goal.date else None
    return start, end


def pr_efforts(session, goal: Goal) -> list[tuple[BestEffort, Activity]]:
    """Best efforts at a PR goal's distance in its period, fastest first."""
    if goal.distance_meters is None:
        return []
    sports = [s for s in BEST_EFFORT_DISTANCES if same_sport(goal.sport, s)]
    stmt = (
        select(BestEffort, Activity)
        .join(Activity, col(BestEffort.activity_id) == col(Activity.id))
        .where(col(BestEffort.sport).in_(sports))
        .where(col(BestEffort.distance_meters) >= goal.distance_meters - _SAME_DISTANCE)
        .where(col(BestEffort.distance_meters) <= goal.distance_meters + _SAME_DISTANCE)
    )
    rows = with_race_efforts(
        session, list(session.exec(stmt).all()), sports=sports, distance=goal.distance_meters
    )
    start, end = goal_window(session, goal)
    rows = [
        (effort, activity)
        for effort, activity in rows
        if (start is None or effort.date >= start) and (end is None or effort.date < end)
    ]
    return sorted(rows, key=lambda row: row[0].duration_seconds)


def record_activity(session, goal: Goal) -> Optional[Activity]:
    """The activity with the most of a record goal's record (climb or distance) in its period.

    Multisport legs count for their own sport, as on the Best Efforts page.
    """
    field = GOAL_RECORDS.get(goal.record or "")
    if field is None:
        return None
    column = col(getattr(Activity, field))
    sports = [s for s in SportType if same_sport(goal.sport, s)]
    stmt = select(Activity).where(col(Activity.sport).in_(sports)).where(column > 0)
    start, end = goal_window(session, goal)
    if start is not None:
        stmt = stmt.where(col(Activity.date) >= start)
    if end is not None:
        stmt = stmt.where(col(Activity.date) < end)
    return session.exec(stmt.order_by(column.desc()).limit(1)).first()


def goal_status(session, goal: Goal, today: Optional[date] = None) -> dict:
    """Where a goal stands, for the API.

    ``status`` is one of:

    - ``upcoming``: a race still to come, or a PR goal not reached yet;
    - ``awaiting``: the race day has passed but no race activity is linked;
    - ``achieved`` / ``missed``: the race was within / over the target time, or a PR goal
      was reached / its deadline passed without it;
    - ``done``: a race without a target time was run.

    ``result_seconds`` is the race time or the fastest effort in the PR goal's period;
    for a record goal ``result_amount`` is the most climbing or distance in one activity of
    its period. ``result_activity_id`` is the activity either comes from.
    """
    today = today or date.today()
    result: Optional[float] = None
    amount: Optional[float] = None
    result_activity_id: Optional[int] = None
    result_date: Optional[datetime] = None
    if goal.kind == GoalKind.race:
        activity = session.get(Activity, goal.activity_id) if goal.activity_id else None
        if activity is not None:
            result, result_activity_id, result_date = (
                race_time(session, activity),
                activity.id,
                activity.date,
            )
            if goal.target_seconds is None:
                status = "done"
            else:
                status = "achieved" if result <= goal.target_seconds else "missed"
        elif goal.date is not None and goal.date < today:
            status = "awaiting"
        else:
            status = "upcoming"
    else:
        if goal.record:
            best = record_activity(session, goal)
            if best is not None:
                amount = getattr(best, GOAL_RECORDS[goal.record])
                result_activity_id, result_date = best.id, best.date
            reached = (
                amount is not None and goal.target_amount is not None
                and amount >= goal.target_amount
            )
        else:
            efforts = pr_efforts(session, goal)
            if efforts:
                effort, activity = efforts[0]
                result, result_activity_id, result_date = (
                    effort.duration_seconds,
                    activity.id,
                    effort.date,
                )
            reached = (
                result is not None and goal.target_seconds is not None
                and result <= goal.target_seconds
            )
        _, end = goal_window(session, goal)
        if reached:
            status = "achieved"
        elif end is not None and end.date() <= today:
            status = "missed"
        else:
            status = "upcoming"
    return {
        "status": status,
        "result_seconds": result,
        "result_amount": amount,
        "result_activity_id": result_activity_id,
        "result_date": result_date.isoformat() if result_date else None,
    }


def road_to_name(goal: Goal) -> str:
    """The default name of a campaign towards a goal: "Road to Rotterdam Marathon"."""
    return f"Road to {goal.name}"
