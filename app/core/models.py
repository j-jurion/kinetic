from datetime import date as Date
from datetime import datetime, timezone
from enum import Enum
from typing import Optional

from sqlalchemy import JSON, BigInteger, Column, Index
from sqlmodel import Field, Relationship, SQLModel


class SportType(str, Enum):
    running = "running"
    trail_running = "trail_running"
    cycling = "cycling"
    swimming = "swimming"
    hiking = "hiking"
    walking = "walking"
    triathlon = "triathlon"
    duathlon = "duathlon"
    multisport = "multisport"
    strength = "strength"
    yoga = "yoga"
    other = "other"


class ActivityKind(str, Enum):
    """Why an activity was done."""

    training = "training"
    social = "social"
    race = "race"


class SwimLocation(str, Enum):
    """Where a swim was: in a pool or in open water; unknown when the file does not say."""

    pool = "pool"
    open_water = "open_water"
    unknown = "unknown"


class ActivityIntensity(str, Enum):
    """How hard an activity was, when known. Independent of its kind: a race can be easy."""

    recovery = "recovery"
    easy = "easy"
    tempo = "tempo"
    interval = "interval"


# Old kinds that were intensities: they became training with that intensity (a long run an
# easy one, "other" plain training; see app/core/database.py)
INTENSITY_KINDS = ("recovery", "easy", "tempo", "interval")


# ── Friends ─────────────────────────────────────────────────────────────────


class Friend(SQLModel, table=True):
    """Someone an account trains with.

    ``user_id`` is set once the friend is linked to their own Kinetic account through an
    accepted friend request; friends without the app keep it empty.
    """

    id: Optional[int] = Field(default=None, primary_key=True)
    owner_id: Optional[str] = Field(default=None, index=True)
    name: str
    email: Optional[str] = None
    user_id: Optional[str] = Field(default=None, index=True)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class FriendRequestStatus(str, Enum):
    pending = "pending"
    accepted = "accepted"
    declined = "declined"


class FriendRequest(SQLModel, table=True):
    """A request from one account to another to become friends."""

    id: Optional[int] = Field(default=None, primary_key=True)
    from_user_id: str = Field(index=True)
    to_user_id: str = Field(index=True)
    # The requester's friend without an account to link once the request is accepted
    from_friend_id: Optional[int] = None
    status: FriendRequestStatus = FriendRequestStatus.pending
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    responded_at: Optional[datetime] = None


class ActivityFriend(SQLModel, table=True):
    activity_id: Optional[int] = Field(default=None, foreign_key="activity.id", primary_key=True)
    friend_id: Optional[int] = Field(default=None, foreign_key="friend.id", primary_key=True)


class TogetherDismissal(SQLModel, table=True):
    """A "trained together?" suggestion the account answered with "not together", so it is
    not suggested again. No foreign keys: a row left after its activity or friend is deleted
    only hides a suggestion that can no longer be made."""

    owner_id: str = Field(primary_key=True)
    activity_id: int = Field(primary_key=True)
    friend_id: int = Field(primary_key=True)


# ── Gear ────────────────────────────────────────────────────────────────────


class GearKind(str, Enum):
    shoes = "shoes"
    bike = "bike"
    other = "other"


class Gear(SQLModel, table=True):
    """Shoes, a bike or other equipment that activities are done with.

    Its distance is ``start_distance_meters`` (what it had done before Kinetic tracked it)
    plus the distance of the activities that use it. ``sports`` lists the sports (comma
    separated) whose new activities get this gear by default. ``garmin_uuid`` links it to
    the same gear on Garmin Connect, whose activity links are copied on every sync.
    """

    id: Optional[int] = Field(default=None, primary_key=True)
    owner_id: Optional[str] = Field(default=None, index=True)
    name: str
    kind: GearKind = GearKind.shoes
    brand: Optional[str] = None
    model: Optional[str] = None
    sports: Optional[str] = None
    start_distance_meters: float = 0
    # Distance after which it is due for replacement (e.g. 700 km for running shoes)
    max_distance_meters: Optional[float] = None
    retired: bool = False
    notes: Optional[str] = None
    garmin_uuid: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


# ── Activity ─────────────────────────────────────────────────────────────────


GARMIN_ID_INDEX = "ux_activity_owner_garmin_id"


class Activity(SQLModel, table=True):
    # Each Garmin activity is imported once per account (NULL ids are not compared)
    __table_args__ = (
        Index(GARMIN_ID_INDEX, "owner_id", "garmin_activity_id", unique=True),
    )

    id: Optional[int] = Field(default=None, primary_key=True)
    owner_id: Optional[str] = Field(default=None, index=True)
    name: str
    sport: SportType = SportType.running
    kind: ActivityKind = ActivityKind.training
    intensity: Optional[ActivityIntensity] = None

    date: datetime
    duration_seconds: float  # seconds
    distance_meters: Optional[float] = None  # meters
    elevation_gain_meters: Optional[float] = None
    avg_heart_rate: Optional[int] = None
    max_heart_rate: Optional[int] = None
    avg_speed_ms: Optional[float] = None  # m/s
    max_speed_ms: Optional[float] = None
    avg_cadence: Optional[int] = None
    avg_power: Optional[int] = None  # watts
    calories: Optional[int] = None
    notes: Optional[str] = None
    # Swims only: a SwimLocation value, and the pool's length in a pool. Stored as plain text,
    # so adding the column needs no database enum type. None: not looked at yet (swims
    # imported before these columns are filled in at startup, see repair_swim_locations).
    swim_location: Optional[str] = Field(default=None, max_length=10)
    pool_length_meters: Optional[float] = None

    # Raw fit file path if uploaded
    fit_file_path: Optional[str] = None
    # GPS route stored as JSON string: [[lat, lon], ...]
    route_json: Optional[str] = None
    # Derived from route_json when it is saved (app/core/route_shapes.py): whether there is a
    # route, and a light version of it for the all-activities map
    has_route: bool = False
    map_route_json: Optional[str] = None
    # The version of route_shapes.simplify() that made map_route_json; older shapes are made
    # again at startup
    map_shape_version: int = 0
    # Parent activity id for multi-sport children (e.g. triathlon sub-sports)
    parent_id: Optional[int] = Field(default=None, foreign_key="activity.id", nullable=True)
    # Garmin Connect activity ID for deduplication during sync
    # Garmin ids exceed 32 bits, so Postgres needs BIGINT (SQLite integers are 64-bit anyway)
    garmin_activity_id: Optional[int] = Field(default=None, sa_column=Column(BigInteger))
    # The gear used; no foreign key, like Goal.activity_id: deleting the gear clears it
    gear_id: Optional[int] = Field(default=None, index=True)

    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    laps: list["Lap"] = Relationship(back_populates="activity")


class Lap(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    activity_id: int = Field(foreign_key="activity.id")
    lap_number: int
    start_time: Optional[datetime] = None
    duration_seconds: Optional[float] = None
    distance_meters: Optional[float] = None
    avg_speed_ms: Optional[float] = None
    avg_heart_rate: Optional[int] = None
    elevation_gain: Optional[float] = None

    activity: Optional[Activity] = Relationship(back_populates="laps")


# ── Best Efforts ──────────────────────────────────────────────────────────────


class BestEffort(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    activity_id: int = Field(foreign_key="activity.id")
    sport: SportType
    distance_meters: float  # the standard distance (e.g. 1000, 5000, 10000, 21097, 42195)
    duration_seconds: float
    date: datetime
    year: int


# ── Training metrics ──────────────────────────────────────────────────────────


class ActivityMetrics(SQLModel, table=True):
    """Numbers computed once from an activity's FIT file, for the training-wide charts.

    ``has_fit`` is false when no FIT file was available; the row then only records that,
    so the activity is not re-read on every visit.
    """

    activity_id: int = Field(foreign_key="activity.id", primary_key=True)
    version: int = 1
    has_fit: bool = False
    computed_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    # Settings from the watch at the time of the activity
    max_hr_setting: Optional[float] = None
    threshold_hr_setting: Optional[float] = None
    ftp_setting: Optional[float] = None
    weight_kg: Optional[float] = None

    # Time spent moving, from the records (the file's own total can be broken)
    moving_seconds: Optional[float] = None
    # Seconds spent at each heart rate, as JSON {"bpm": seconds}
    hr_histogram: Optional[str] = None
    # Best average power per duration, as JSON {"seconds": watts}
    power_curve: Optional[str] = None
    normalized_power: Optional[float] = None

    avg_temperature: Optional[float] = None
    grade_adjusted_speed: Optional[float] = None
    decoupling_pct: Optional[float] = None

    # Running dynamics averages
    avg_step_length: Optional[float] = None
    avg_ground_contact: Optional[float] = None
    avg_vertical_oscillation: Optional[float] = None
    avg_vertical_ratio: Optional[float] = None

    # Pool swims
    avg_swolf: Optional[float] = None
    avg_stroke_rate: Optional[float] = None

    # The watch's own estimates: running VO2max (ml/kg/min) and training effect (0–5)
    vo2max: Optional[float] = None
    aerobic_training_effect: Optional[float] = None
    anaerobic_training_effect: Optional[float] = None


# ── Race Results ──────────────────────────────────────────────────────────────


class RaceResult(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    activity_id: int = Field(foreign_key="activity.id", unique=True)

    official_time_seconds: Optional[float] = None
    bib_number: Optional[str] = None
    age_group: Optional[str] = None

    overall_rank: Optional[int] = None
    overall_total: Optional[int] = None
    gender_rank: Optional[int] = None
    gender_total: Optional[int] = None
    age_group_rank: Optional[int] = None
    age_group_total: Optional[int] = None

    results_url: Optional[str] = None
    notes: Optional[str] = None

    splits: list["RaceResultSplit"] = Relationship(back_populates="race_result")


class RaceResultSplit(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    race_result_id: int = Field(foreign_key="raceresult.id")
    label: str
    order: int
    duration_seconds: Optional[float] = None
    rank: Optional[int] = None

    race_result: Optional[RaceResult] = Relationship(back_populates="splits")


# ── Goals and campaigns ───────────────────────────────────────────────────────


class GoalKind(str, Enum):
    race = "race"  # a race on a date, with a target time
    pr = "pr"  # a new best effort: faster at a standard distance, or a record (GOAL_RECORDS)


# Records a new best effort can beat instead of a time: the Activity field to beat, in meters
GOAL_RECORDS = {"elevation": "elevation_gain_meters", "distance": "distance_meters"}


class GoalPriority(str, Enum):
    a = "A"
    b = "B"
    c = "C"


class Campaign(SQLModel, table=True):
    """A period of training towards one or more goals ("Road to Rotterdam").

    Its activities are not stored: every top-level activity from ``start_date`` through
    ``end_date`` belongs to it, except the ones excluded (see app/training/campaigns.py).
    """

    id: Optional[int] = Field(default=None, primary_key=True)
    owner_id: Optional[str] = Field(default=None, index=True)
    name: str
    start_date: Date
    end_date: Date
    notes: Optional[str] = None
    # The chosen scheme (runs a week, peak volume, ramp, hard sessions) the weekly suggestions
    # follow; see packages/shared/src/goals/campaignSchemes.ts. None: they follow the recent
    # training.
    scheme: Optional[dict] = Field(default=None, sa_column=Column(JSON))
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class Goal(SQLModel, table=True):
    """A race to finish in a target time, or a PR to set, optionally part of a campaign.

    A race goal links to the activity of the race (``activity_id``), found automatically on
    its date or picked by hand. ``marked_race`` records that linking marked that activity as
    a race, so unlinking it can undo that.
    """

    id: Optional[int] = Field(default=None, primary_key=True)
    owner_id: Optional[str] = Field(default=None, index=True)
    campaign_id: Optional[int] = Field(default=None, foreign_key="campaign.id", index=True)
    kind: GoalKind = GoalKind.race
    name: str
    sport: SportType = SportType.running
    # Race distance; a PR goal is at one of the standard best-effort distances
    distance_meters: Optional[float] = None
    target_seconds: Optional[float] = None
    # A record goal (a PR goal without a distance): which record (GOAL_RECORDS), and the
    # meters to reach in one activity. A plain string, so Postgres needs no enum type.
    record: Optional[str] = Field(default=None, max_length=9)
    target_amount: Optional[float] = None
    # The race day; for a PR goal an optional deadline
    date: Optional[Date] = None
    location: Optional[str] = None
    priority: GoalPriority = GoalPriority.a
    notes: Optional[str] = None
    # No foreign key, like TogetherDismissal: deleting the activity clears it
    activity_id: Optional[int] = None
    marked_race: bool = False
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class CampaignExclusion(SQLModel, table=True):
    """An activity in a campaign's period that the account took out of the campaign."""

    campaign_id: int = Field(foreign_key="campaign.id", primary_key=True)
    activity_id: int = Field(primary_key=True)


class GoalLinkDismissal(SQLModel, table=True):
    """An activity the account unlinked from a race goal, so it is not linked again."""

    goal_id: int = Field(foreign_key="goal.id", primary_key=True)
    activity_id: int = Field(primary_key=True)


# Keeps Activity.has_route and map_route_json in step with route_json (registered here so it
# applies wherever activities are saved)
import app.core.route_shapes  # noqa: E402, F401
