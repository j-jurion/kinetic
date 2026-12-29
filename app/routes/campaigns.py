"""Goals (a race in a target time, or a PR) and the campaigns that train towards them."""

from datetime import date as Date
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, model_validator
from sqlmodel import Session as AnyAccountSession
from sqlmodel import col, select

from app.core.database import engine, require_id
from app.core.models import (
    Activity,
    Campaign,
    CampaignExclusion,
    Friend,
    Goal,
    GoalKind,
    GoalLinkDismissal,
    GoalPriority,
    SportType,
)
from app.core.ownership import UserSession as Session
from app.core.ownership import current_owner
from app.fit.fit_parser import BEST_EFFORT_DISTANCES
from app.routes.common import activity_dump, dump, fetch_activity
from app.training.badges import with_badges
from app.training.campaigns import (
    MULTISPORT,
    campaign_activities,
    excluded_ids,
    fits_campaign,
    goal_status,
    link_race,
    road_to_name,
    same_sport,
    sync_race_links,
    unlink_race,
)

router = APIRouter()

_SAME_DISTANCE = 0.5


# ── Request bodies ────────────────────────────────────────────────────────────


GoalRecordIn = Literal["elevation", "distance"]


class GoalLegIn(BaseModel):
    """One leg of a multisport race."""

    sport: SportType
    distance_meters: float = Field(gt=0)


class GoalIn(BaseModel):
    kind: GoalKind = GoalKind.race
    name: str = Field(min_length=1, max_length=200)
    sport: SportType = SportType.running
    distance_meters: Optional[float] = Field(default=None, gt=0)
    # A multisport race's legs, in order; distance_meters becomes their sum
    legs: Optional[list[GoalLegIn]] = Field(default=None, min_length=2, max_length=12)
    target_seconds: Optional[float] = Field(default=None, gt=0)
    record: Optional[GoalRecordIn] = None
    target_amount: Optional[float] = Field(default=None, gt=0)
    date: Optional[Date] = None
    location: Optional[str] = Field(default=None, max_length=200)
    priority: GoalPriority = GoalPriority.a
    notes: Optional[str] = None
    campaign_id: Optional[int] = None


class GoalUpdate(BaseModel):
    kind: Optional[GoalKind] = None
    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    sport: Optional[SportType] = None
    distance_meters: Optional[float] = Field(default=None, gt=0)
    legs: Optional[list[GoalLegIn]] = Field(default=None, min_length=2, max_length=12)
    target_seconds: Optional[float] = Field(default=None, gt=0)
    record: Optional[GoalRecordIn] = None
    target_amount: Optional[float] = Field(default=None, gt=0)
    date: Optional[Date] = None
    location: Optional[str] = Field(default=None, max_length=200)
    priority: Optional[GoalPriority] = None
    notes: Optional[str] = None
    campaign_id: Optional[int] = None


class GoalActivityIn(BaseModel):
    activity_id: int


class SchemeIn(BaseModel):
    """A campaign's chosen scheme (packages/shared/src/goals/campaignSchemes.ts)."""

    key: Literal["just_enough", "balanced", "with_margin"]
    runs_per_week: int = Field(ge=1, le=14)
    # The weekly volume it builds up to: a distance or, for sports planned by time, seconds
    peak_weekly_meters: Optional[float] = Field(default=None, gt=0, le=300_000)
    peak_weekly_seconds: Optional[float] = Field(default=None, gt=0, le=200_000)
    ramp: float = Field(ge=0, le=0.25)
    hard_build: int = Field(ge=0, le=4)
    hard_peak: int = Field(ge=0, le=4)

    @model_validator(mode="after")
    def _one_peak(self):
        if (self.peak_weekly_meters is None) == (self.peak_weekly_seconds is None):
            raise ValueError("A scheme peaks at either a weekly distance or a weekly time")
        return self


class CampaignIn(BaseModel):
    # Empty: "Road to" its goal
    name: Optional[str] = Field(default=None, max_length=200)
    start_date: Date
    # A campaign ends on its A goal's date; only a goal without one (a PR goal without a
    # deadline) needs it given
    end_date: Optional[Date] = None
    notes: Optional[str] = None
    scheme: Optional[SchemeIn] = None
    # The goal the campaign trains for: it becomes the campaign's A goal
    goal_id: int


class CampaignUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    start_date: Optional[Date] = None
    end_date: Optional[Date] = None
    notes: Optional[str] = None
    # None takes the scheme away
    scheme: Optional[SchemeIn] = None


# ── Helpers ───────────────────────────────────────────────────────────────────

# Fields that decide which activity is a race goal's race
_LINK_FIELDS = {"kind", "sport", "distance_meters", "legs", "date"}


def _fetch_goal(session, goal_id: int) -> Goal:
    goal = session.get(Goal, goal_id)
    if not goal:
        raise HTTPException(status_code=404, detail="Goal not found")
    return goal


def _fetch_campaign(session, campaign_id: int) -> Campaign:
    campaign = session.get(Campaign, campaign_id)
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    return campaign


def _goal_fields(data: GoalIn | GoalUpdate, **options) -> dict:
    """The columns a request sets; legs as plain JSON, for their column."""
    fields = data.model_dump(**options)
    if fields.get("legs"):
        fields["legs"] = [{**leg, "sport": leg["sport"].value} for leg in fields["legs"]]
    return fields


def _drop_stale_legs(goal: Goal, changes: dict) -> None:
    """Forget the legs when a change without legs (from an app that does not know them) gives
    the goal another distance, or makes it something other than a multisport race."""
    if not goal.legs or "legs" in changes:
        return
    total = sum(leg["distance_meters"] for leg in goal.legs)
    if (
        goal.kind != GoalKind.race
        or goal.sport not in MULTISPORT
        or abs((goal.distance_meters or 0) - total) >= _SAME_DISTANCE
    ):
        goal.legs = None


def _validate_legs(goal: Goal) -> None:
    """Only a multisport race has legs, each in a sport of its own; its distance is their sum."""
    if not goal.legs:
        return
    if goal.kind != GoalKind.race or goal.sport not in MULTISPORT:
        raise HTTPException(status_code=422, detail="Only a multisport race has legs")
    if any(SportType(leg["sport"]) in MULTISPORT for leg in goal.legs):
        raise HTTPException(status_code=422, detail="A leg is in a single sport")
    goal.distance_meters = sum(leg["distance_meters"] for leg in goal.legs)


def _validate_goal(session, goal: Goal) -> None:
    _validate_legs(goal)
    if goal.date is None:
        raise HTTPException(
            status_code=422,
            detail="A race goal needs a date"
            if goal.kind == GoalKind.race
            else "A new best effort needs a deadline",
        )
    if goal.kind != GoalKind.pr and goal.record is not None:
        raise HTTPException(status_code=422, detail="Only a new best effort can beat a record")
    if goal.kind == GoalKind.pr and goal.record is not None:
        if goal.target_amount is None:
            raise HTTPException(status_code=422, detail="A new best effort needs a target")
        if goal.distance_meters is not None or goal.target_seconds is not None:
            raise HTTPException(
                status_code=422,
                detail="A new best effort beats either a time at a distance or a record",
            )
    elif goal.kind == GoalKind.pr:
        if goal.target_seconds is None:
            raise HTTPException(status_code=422, detail="A new best effort needs a target time")
        distances = {
            d for sport, ds in BEST_EFFORT_DISTANCES.items()
            if same_sport(goal.sport, sport) for d in ds
        }
        if goal.distance_meters is None or not any(
            abs(goal.distance_meters - d) < _SAME_DISTANCE for d in distances
        ):
            raise HTTPException(
                status_code=422,
                detail="A new best effort needs one of the best-effort distances of its sport",
            )
    if goal.campaign_id is not None:
        _fetch_campaign(session, goal.campaign_id)
        _check_sport(session, goal)


def _check_sport(session, goal: Goal) -> None:
    """A campaign trains for one sport: its B and C goals are of its A goal's sport (a trail run
    counts as a run), or a swim, ride or run on the way to a multisport A goal. Its A goal keeps
    to theirs."""
    others = session.exec(
        select(Goal).where(Goal.campaign_id == goal.campaign_id, Goal.id != goal.id)
    ).all()
    if goal.priority == GoalPriority.a:
        mismatch = [g for g in others if not fits_campaign(g.sport, goal.sport)]
    else:
        mismatch = [
            g for g in others
            if g.priority == GoalPriority.a and not fits_campaign(goal.sport, g.sport)
        ]
    if mismatch:
        raise HTTPException(
            status_code=422,
            detail="A campaign's goals are of its A goal's sport, or a leg of its multisport race",
        )


def _goal_dump(session, goal: Goal, campaigns: Optional[dict[int, Campaign]] = None) -> dict:
    campaign = None
    if goal.campaign_id is not None:
        campaign = (campaigns or {}).get(goal.campaign_id) or session.get(
            Campaign, goal.campaign_id
        )
    return {
        **dump(goal),
        **goal_status(session, goal),
        "campaign_name": campaign.name if campaign else None,
    }


def _ordered_goals(goals) -> list[Goal]:
    """Goals by date (undated ones last), then by priority."""
    return sorted(goals, key=lambda g: (g.date is None, g.date or Date.max, g.priority.value))


def _campaign_goals(session, campaign_id: int) -> list[Goal]:
    goals = list(session.exec(select(Goal).where(Goal.campaign_id == campaign_id)).all())
    sync_race_links(session, goals)
    return _ordered_goals(goals)


def _summary(activities: list[Activity]) -> dict:
    return {
        "activity_count": len(activities),
        "distance_meters": sum(a.distance_meters or 0 for a in activities),
        "duration_seconds": sum(a.duration_seconds or 0 for a in activities),
        "elevation_gain_meters": sum(a.elevation_gain_meters or 0 for a in activities),
    }


def _campaign_dump(session, campaign: Campaign) -> dict:
    goals = _campaign_goals(session, require_id(campaign.id))
    campaigns = {require_id(campaign.id): campaign}
    return {
        **dump(campaign),
        "goals": [_goal_dump(session, g, campaigns) for g in goals],
        **_summary(campaign_activities(session, campaign)),
    }


def _check_a_goals(session, goal: Goal, campaign_ids: set[Optional[int]]) -> None:
    """Every campaign has exactly one A goal: the goal it trains for. `goal` is as it will be
    saved; `campaign_ids` are the campaigns it is in before and after the change."""
    for campaign_id in campaign_ids - {None}:
        others = session.exec(
            select(Goal).where(Goal.campaign_id == campaign_id, Goal.id != goal.id)
        ).all()
        a_goals = sum(g.priority == GoalPriority.a for g in others)
        if goal.campaign_id == campaign_id and goal.priority == GoalPriority.a:
            a_goals += 1
        if a_goals > 1:
            raise HTTPException(
                status_code=422,
                detail="Its campaign already has an A goal: make this a B or C goal",
            )
        if a_goals == 0:
            raise HTTPException(
                status_code=422,
                detail="This is the A goal of its campaign: every campaign has one",
            )


def _check_joins(session, goal: Goal) -> None:
    """A goal joining a campaign: only a B or C goal (the A goal starts the campaign), dated within
    the campaign's period. A PR goal without a deadline may join any: it counts the efforts of the
    period. Once joined, a goal may fall outside the period when dates move."""
    campaign = _fetch_campaign(session, goal.campaign_id)
    if goal.priority == GoalPriority.a:
        raise HTTPException(
            status_code=422,
            detail="An A goal starts its own campaign: make this a B or C goal to join one",
        )
    if goal.date is not None and not campaign.start_date <= goal.date <= campaign.end_date:
        raise HTTPException(
            status_code=422, detail="Its date is outside the period of that campaign"
        )


def _a_goal(session, campaign_id: int) -> Optional[Goal]:
    return session.exec(
        select(Goal).where(Goal.campaign_id == campaign_id, Goal.priority == GoalPriority.a)
    ).first()


def _remove_campaign(session, campaign_id: int) -> None:
    """Delete a campaign and its exclusions; its goals stay, without a campaign."""
    for goal in session.exec(select(Goal).where(Goal.campaign_id == campaign_id)).all():
        goal.campaign_id = None
        session.add(goal)
    for row in session.exec(
        select(CampaignExclusion).where(CampaignExclusion.campaign_id == campaign_id)
    ).all():
        session.delete(row)
    session.flush()
    session.delete(_fetch_campaign(session, campaign_id))


def _monday(day: Date) -> Date:
    """The Monday of the week the day falls in."""
    return day - timedelta(days=day.weekday())


def _validate_period(start: Date, end: Date) -> None:
    if end < start:
        raise HTTPException(status_code=422, detail="A campaign cannot end before it starts")


# ── Goals ─────────────────────────────────────────────────────────────────────


@router.get("/goals")
def list_goals() -> list[dict]:
    with Session(engine) as session:
        goals = list(session.exec(select(Goal)).all())
        sync_race_links(session, goals)
        campaigns = {c.id: c for c in session.exec(select(Campaign)).all()}
        return [_goal_dump(session, g, campaigns) for g in _ordered_goals(goals)]


@router.post("/goals", status_code=201)
def create_goal(data: GoalIn) -> dict:
    with Session(engine) as session:
        goal = Goal(**_goal_fields(data))
        _validate_goal(session, goal)
        if goal.campaign_id is not None:
            _check_joins(session, goal)
        _check_a_goals(session, goal, {goal.campaign_id})
        session.add(goal)
        session.commit()
        session.refresh(goal)
        sync_race_links(session, [goal])
        return _goal_dump(session, goal)


# A friend's race is the same race when its distance is within this share of the goal's
_SAME_RACE = 0.1


def _same_race(mine: Goal, theirs: Goal) -> bool:
    if mine.date != theirs.date or not same_sport(mine.sport, theirs.sport):
        return False
    if not mine.distance_meters or not theirs.distance_meters:
        return True
    return abs(mine.distance_meters - theirs.distance_meters) <= _SAME_RACE * mine.distance_meters


@router.get("/goals/friends")
def goals_with_friends() -> list[dict]:
    """Race goals that friends have too: the same race day, sport and distance.

    Only friends linked to their own account count, and only while the friendship is mutual
    (as for activities done together, see app/social/together.py). Their goals are read only to find
    these matches: the answer names the friend, nothing of the friend's goal.
    """
    owner_id = current_owner.get()
    with Session(engine) as session:
        mine = list(
            session.exec(
                select(Goal).where(Goal.kind == GoalKind.race, col(Goal.date).is_not(None))
            ).all()
        )
        linked = list(session.exec(select(Friend).where(col(Friend.user_id).is_not(None))).all())
    if not mine or not linked:
        return []
    with AnyAccountSession(engine) as session:
        mutual = set(
            session.exec(
                select(Friend.owner_id).where(
                    col(Friend.owner_id).in_([f.user_id for f in linked]),
                    Friend.user_id == owner_id,
                )
            ).all()
        )
        friends = [f for f in linked if f.user_id in mutual]
        if not friends:
            return []
        theirs = list(
            session.exec(
                select(Goal).where(
                    col(Goal.owner_id).in_([f.user_id for f in friends]),
                    Goal.kind == GoalKind.race,
                    col(Goal.date).in_({g.date for g in mine}),
                )
            ).all()
        )
    result = []
    for goal in mine:
        names = [
            {"id": f.id, "name": f.name}
            for f in friends
            if any(t.owner_id == f.user_id and _same_race(goal, t) for t in theirs)
        ]
        if names:
            result.append({"goal_id": goal.id, "friends": names})
    return result


@router.get("/goals/{goal_id}")
def get_goal(goal_id: int) -> dict:
    with Session(engine) as session:
        goal = _fetch_goal(session, goal_id)
        sync_race_links(session, [goal])
        return _goal_dump(session, goal)


@router.patch("/goals/{goal_id}")
def update_goal(goal_id: int, data: GoalUpdate) -> dict:
    with Session(engine) as session:
        goal = _fetch_goal(session, goal_id)
        changes = _goal_fields(data, exclude_unset=True)
        if changes.get("priority", True) is None:
            raise HTTPException(status_code=422, detail="priority cannot be empty")
        campaign_before = goal.campaign_id
        with session.no_autoflush:
            for key, value in changes.items():
                setattr(goal, key, value)
            _drop_stale_legs(goal, changes)
            _validate_goal(session, goal)
            if goal.campaign_id is not None and goal.campaign_id != campaign_before:
                _check_joins(session, goal)
            _check_a_goals(session, goal, {campaign_before, goal.campaign_id})
            # A campaign ends on its A goal's date: it moves with it
            if (
                "date" in changes
                and goal.date is not None
                and goal.campaign_id is not None
                and goal.priority == GoalPriority.a
            ):
                campaign = _fetch_campaign(session, goal.campaign_id)
                if goal.date < campaign.start_date:
                    raise HTTPException(
                        status_code=422,
                        detail=(
                            "That is before its campaign starts: "
                            "move the campaign's first day first"
                        ),
                    )
                campaign.end_date = goal.date
                campaign.updated_at = datetime.now(timezone.utc)
                session.add(campaign)
        if _LINK_FIELDS & changes.keys():
            # The race may be another activity now; links picked by hand are dropped too
            unlink_race(session, goal, dismiss=False)
            for row in session.exec(
                select(GoalLinkDismissal).where(GoalLinkDismissal.goal_id == goal_id)
            ).all():
                session.delete(row)
        session.add(goal)
        session.commit()
        session.refresh(goal)
        sync_race_links(session, [goal])
        return _goal_dump(session, goal)


@router.delete("/goals/{goal_id}", status_code=204)
def delete_goal(goal_id: int) -> None:
    """Delete a goal. Its race stays marked as a race: it still was one. The A goal of a
    campaign takes the campaign with it: no campaign is without its goal."""
    with Session(engine) as session:
        goal = _fetch_goal(session, goal_id)
        if goal.campaign_id is not None and goal.priority == GoalPriority.a:
            _remove_campaign(session, goal.campaign_id)
        for row in session.exec(
            select(GoalLinkDismissal).where(GoalLinkDismissal.goal_id == goal_id)
        ).all():
            session.delete(row)
        session.flush()
        session.delete(goal)
        session.commit()


@router.put("/goals/{goal_id}/activity")
def set_goal_activity(goal_id: int, data: GoalActivityIn) -> dict:
    """Link a race goal to the activity picked by hand as its race."""
    with Session(engine) as session:
        goal = _fetch_goal(session, goal_id)
        if goal.kind != GoalKind.race:
            raise HTTPException(status_code=422, detail="Only a race goal has a race")
        activity = fetch_activity(session, data.activity_id)
        if activity.parent_id is not None:
            raise HTTPException(status_code=422, detail="Pick the whole event, not one leg")
        if goal.activity_id != activity.id:
            unlink_race(session, goal)
            dismissal = session.get(GoalLinkDismissal, (goal_id, activity.id))
            if dismissal is not None:
                session.delete(dismissal)
            link_race(session, goal, activity)
            session.commit()
            session.refresh(goal)
        return _goal_dump(session, goal)


@router.delete("/goals/{goal_id}/activity")
def unset_goal_activity(goal_id: int) -> dict:
    """Unlink a race goal's race; that activity is not linked to the goal again."""
    with Session(engine) as session:
        goal = _fetch_goal(session, goal_id)
        unlink_race(session, goal)
        session.commit()
        session.refresh(goal)
        return _goal_dump(session, goal)


# ── Campaigns ─────────────────────────────────────────────────────────────────


@router.get("/campaigns")
def list_campaigns() -> list[dict]:
    with Session(engine) as session:
        campaigns = session.exec(select(Campaign).order_by(col(Campaign.start_date))).all()
        return [_campaign_dump(session, c) for c in campaigns]


@router.post("/campaigns", status_code=201)
def create_campaign(data: CampaignIn) -> dict:
    """Start a campaign towards an A goal: it ends on the goal's date."""
    with Session(engine) as session:
        goal = session.get(Goal, data.goal_id)
        if goal is None:
            raise HTTPException(status_code=400, detail="Unknown goal")
        if goal.campaign_id is not None:
            raise HTTPException(status_code=422, detail="This goal already has a campaign")
        if goal.priority != GoalPriority.a:
            raise HTTPException(
                status_code=422,
                detail="Only an A goal gets a campaign; a B or C goal joins one",
            )
        end = goal.date or data.end_date
        if end is None:
            raise HTTPException(
                status_code=422, detail="Give the campaign a last day: its goal has no date"
            )
        _validate_period(data.start_date, end)
        name = (data.name or "").strip() or road_to_name(goal)
        campaign = Campaign(
            name=name,
            start_date=data.start_date,
            end_date=end,
            notes=data.notes,
            scheme=data.scheme.model_dump(exclude_none=True) if data.scheme else None,
        )
        session.add(campaign)
        session.flush()
        goal.campaign_id = campaign.id
        session.add(goal)
        session.commit()
        session.refresh(campaign)
        return _campaign_dump(session, campaign)


@router.get("/campaigns/{campaign_id}")
def get_campaign(campaign_id: int) -> dict:
    """A campaign with its goals and every activity in its period, excluded ones marked."""
    with Session(engine) as session:
        campaign = _fetch_campaign(session, campaign_id)
        excluded = excluded_ids(session, campaign_id)
        activities = campaign_activities(session, campaign, include_excluded=True)
        return {
            **_campaign_dump(session, campaign),
            "activities": with_badges(
                session,
                [{**activity_dump(a), "excluded": a.id in excluded} for a in activities],
                activities,
            ),
        }


@router.patch("/campaigns/{campaign_id}")
def update_campaign(campaign_id: int, data: CampaignUpdate) -> dict:
    with Session(engine) as session:
        campaign = _fetch_campaign(session, campaign_id)
        changes = data.model_dump(exclude_unset=True)
        if data.scheme:
            changes["scheme"] = data.scheme.model_dump(exclude_none=True)
        main = _a_goal(session, campaign_id)
        if (
            changes.get("end_date") is not None
            and main is not None
            and main.date is not None
            and changes["end_date"] != main.date
        ):
            raise HTTPException(
                status_code=422,
                detail="A campaign ends on its A goal's date: move the goal instead",
            )
        for key, value in changes.items():
            if value is None and key not in ("notes", "scheme"):
                raise HTTPException(status_code=422, detail=f"{key} cannot be empty")
            setattr(campaign, key, value)
        _validate_period(campaign.start_date, campaign.end_date)
        campaign.updated_at = datetime.now(timezone.utc)
        session.add(campaign)
        session.commit()
        session.refresh(campaign)
        return _campaign_dump(session, campaign)


@router.delete("/campaigns/{campaign_id}", status_code=204)
def delete_campaign(campaign_id: int) -> None:
    """Delete a campaign; its goals stay, without a campaign."""
    with Session(engine) as session:
        _remove_campaign(session, campaign_id)
        session.commit()


@router.put("/campaigns/{campaign_id}/exclusions/{activity_id}", status_code=204)
def exclude_activity(campaign_id: int, activity_id: int) -> None:
    """Take an activity out of a campaign."""
    with Session(engine) as session:
        _fetch_campaign(session, campaign_id)
        fetch_activity(session, activity_id)
        if session.get(CampaignExclusion, (campaign_id, activity_id)) is None:
            session.add(CampaignExclusion(campaign_id=campaign_id, activity_id=activity_id))
            session.commit()


@router.delete("/campaigns/{campaign_id}/exclusions/{activity_id}", status_code=204)
def include_activity(campaign_id: int, activity_id: int) -> None:
    """Put an excluded activity back in its campaign."""
    with Session(engine) as session:
        _fetch_campaign(session, campaign_id)
        exclusion = session.get(CampaignExclusion, (campaign_id, activity_id))
        if exclusion is not None:
            session.delete(exclusion)
            session.commit()


# ── An activity's goals and campaigns ─────────────────────────────────────────


@router.get("/activities/{activity_id}/plan")
def activity_plan(activity_id: int) -> dict:
    """The goals an activity is the race or the record of, and the campaigns it falls in.

    A multisport leg answers for its event: the event is what counts towards a campaign and
    what a race goal links to.
    """
    with Session(engine) as session:
        activity = fetch_activity(session, activity_id)
        event = session.get(Activity, activity.parent_id) if activity.parent_id else activity
        event = event or activity
        day = event.date.date()
        # Link race goals on the activity's day here too, not only on the goals page
        sync_race_links(
            session,
            list(
                session.exec(
                    select(Goal)
                    .where(Goal.kind == GoalKind.race, col(Goal.activity_id).is_(None))
                    .where(col(Goal.date) >= day - timedelta(days=1))
                    .where(col(Goal.date) <= day + timedelta(days=1))
                ).all()
            ),
        )
        ids = {activity.id, event.id}
        campaigns = {c.id: c for c in session.exec(select(Campaign)).all()}
        goals = []
        for goal in _ordered_goals(session.exec(select(Goal)).all()):
            if goal.kind == GoalKind.race and goal.activity_id not in ids:
                continue
            dumped = _goal_dump(session, goal, campaigns)
            if dumped["result_activity_id"] in ids:
                goals.append(dumped)
        member = [c for c in campaigns.values() if c.start_date <= day <= c.end_date]
        return {
            "goals": goals,
            "campaigns": [
                {
                    "id": c.id,
                    "name": c.name,
                    "start_date": c.start_date.isoformat(),
                    "end_date": c.end_date.isoformat(),
                    # Weeks run Monday to Sunday, from the week of the first day (as in the apps)
                    "week": (day - _monday(c.start_date)).days // 7 + 1,
                    "weeks": (_monday(c.end_date) - _monday(c.start_date)).days // 7 + 1,
                    "excluded": event.id in excluded_ids(session, require_id(c.id)),
                }
                for c in sorted(member, key=lambda c: c.start_date)
            ],
        }
