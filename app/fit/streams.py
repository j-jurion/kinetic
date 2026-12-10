"""Per-second activity data (heart rate, speed, altitude, …) read back from the FIT file.

Only summaries, laps and the route are stored in the database, so the detail charts read the
original FIT file on request. Parsing is slow, so files are cached once read.
"""

import gzip
import hashlib
import json
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Optional

from loguru import logger

from app.integrations.garmin_sync import UPLOAD_DIR
from app.training import analysis

# Points returned per activity; each is the average of an equal slice of the records
MAX_POINTS = 600
# Sports whose FIT cadence counts one foot, so steps per minute are twice the value
_STEP_SPORTS = {"running", "trail_running", "walking", "hiking"}
# Sports shown as running pace, which get a grade-adjusted pace
RUNNING_SPORTS = {"running", "trail_running"}

FIELDS = (
    "t",
    "distance",
    "heart_rate",
    "speed",
    "altitude",
    "cadence",
    "power",
    "lat",
    "lon",
    "temperature",
    "step_length",
    "ground_contact",
    "vertical_oscillation",
    "vertical_ratio",
    "grade_adjusted_speed",
)
# FIT stores positions in semicircles
_SEMICIRCLES_TO_DEG = 180.0 / (2**31)
# Decimals kept per field when averaging (positions need ~10 cm precision)
_DECIMALS = {"lat": 6, "lon": 6}
# Garmin writes its VO2max estimate in an undocumented message (140) that the FIT profile does
# not name. Field 7 holds it as VO2max / 3.5 in 16.16 fixed point, as decoded by the community
# (not by Garmin): a raw 1051147 is 56.1 ml/kg/min. It is the running VO2max.
GARMIN_METRICS_MESSAGE = 140
GARMIN_VO2MAX_FIELD = 7
_VO2MAX_SCALE = 3.5 / 65536


@dataclass(frozen=True)
class FitData:
    records: tuple[dict, ...]
    lengths: tuple[dict, ...]
    # Values the watch was set up with: max_hr, threshold_hr, ftp, weight, resting_hr; and
    # vo2max, the watch's running VO2max estimate
    settings: dict
    # Per session: start_time, sport and the training effects
    sessions: tuple[dict, ...] = ()


def _value(record: dict, *names: str) -> Optional[float]:
    for name in names:
        value = record.get(name)
        if value is not None:
            try:
                return float(value)
            except (TypeError, ValueError):
                return None
    return None


def _as_utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _plausible(value, low: float, high: float) -> Optional[float]:
    """A setting only when it is a sensible number (watches store 0 or junk for unset)."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if low <= number <= high else None


@lru_cache(maxsize=32)
def _read_fit(path: str, mtime: float) -> FitData:
    """Records, pool lengths and watch settings of a FIT file (cached per file version)."""
    import fitparse

    records, lengths, sessions = [], [], []
    settings: dict = {}
    for message in fitparse.FitFile(path).get_messages(
        ["record", "length", "zones_target", "user_profile", "session", GARMIN_METRICS_MESSAGE]
    ):
        values = {field.name: field.value for field in message.fields}
        if message.mesg_num == GARMIN_METRICS_MESSAGE:
            raw = next(
                (f.raw_value for f in message.fields if f.def_num == GARMIN_VO2MAX_FIELD), None
            )
            if isinstance(raw, int):
                settings.setdefault("vo2max", _plausible(raw * _VO2MAX_SCALE, 20, 95))
        elif message.name == "session":
            sessions.append(
                {
                    "start_time": values.get("start_time"),
                    "sport": values.get("sport"),
                    "aerobic_te": _plausible(values.get("total_training_effect"), 0, 5),
                    "anaerobic_te": _plausible(
                        values.get("total_anaerobic_training_effect"), 0, 5
                    ),
                }
            )
        elif message.name == "record":
            records.append(values)
        elif message.name == "length":
            lengths.append(values)
        elif message.name == "zones_target":
            settings.setdefault("max_hr", _plausible(values.get("max_heart_rate"), 120, 230))
            settings.setdefault(
                "threshold_hr", _plausible(values.get("threshold_heart_rate"), 100, 220)
            )
            settings.setdefault(
                "ftp", _plausible(values.get("functional_threshold_power"), 50, 600)
            )
        elif message.name == "user_profile":
            settings.setdefault("weight", _plausible(values.get("weight"), 30, 200))
            settings.setdefault("resting_hr", _plausible(values.get("resting_heart_rate"), 30, 100))
    return FitData(
        tuple(records),
        tuple(lengths),
        {k: v for k, v in settings.items() if v},
        tuple(sessions),
    )


def read_fit(path: Path) -> FitData:
    return _read_fit(str(path), path.stat().st_mtime)


def fit_path_for(stored: Optional[str]) -> Optional[Path]:
    """The FIT file of an activity, if it exists in the uploads folder.

    Files are looked up by name in ``UPLOAD_DIR`` rather than by the stored path, so the
    folder can move (``KINETIC_UPLOAD_DIR``) and the server can start from any directory.
    Only a plain file name inside that folder is ever read.
    """
    if not stored:
        return None
    # The stored path may use either separator, depending on the OS that imported it
    name = stored.replace("\\", "/").rsplit("/", 1)[-1]
    if not name or name in (".", ".."):
        return None
    path = (UPLOAD_DIR / name).resolve()
    if not path.is_file() or path.parent != UPLOAD_DIR.resolve():
        return None
    return path


def _in_window(items, start: Optional[datetime], duration: Optional[float], key="timestamp"):
    """Only the items of one multisport leg (all items when ``start`` is None)."""
    if start is None:
        return [i for i in items if isinstance(i.get(key), datetime)]
    begin = _as_utc(start) - timedelta(seconds=5)
    end = _as_utc(start) + timedelta(seconds=(duration or 0) + 60)
    return [
        i for i in items if isinstance(i.get(key), datetime) and begin <= _as_utc(i[key]) <= end
    ]


def activity_rows(
    data: FitData, sport: str, start: Optional[datetime] = None, duration: Optional[float] = None
) -> list[dict]:
    """The records of one activity as plain rows in common units.

    ``start`` and ``duration`` limit the records to one leg of a multisport file.
    """
    timed = _in_window(data.records, start, duration)
    if not timed:
        return []
    first = _as_utc(timed[0]["timestamp"])
    first_distance = _value(timed[0], "distance") or 0.0
    steps = sport in _STEP_SPORTS
    rows = []
    for r in timed:
        cadence = _value(r, "cadence")
        if cadence is not None:
            cadence += _value(r, "fractional_cadence") or 0.0
            if steps:
                cadence *= 2
        distance = _value(r, "distance")
        lat = _value(r, "position_lat")
        lon = _value(r, "position_long")
        step_length = _value(r, "step_length")  # millimetres
        oscillation = _value(r, "vertical_oscillation")  # millimetres
        rows.append(
            {
                "t": (_as_utc(r["timestamp"]) - first).total_seconds(),
                "distance": distance - first_distance if distance is not None else None,
                "heart_rate": _value(r, "heart_rate"),
                "speed": _value(r, "enhanced_speed", "speed"),
                "altitude": _value(r, "enhanced_altitude", "altitude"),
                "cadence": cadence or None,
                "power": _value(r, "power"),
                "lat": lat * _SEMICIRCLES_TO_DEG if lat is not None else None,
                "lon": lon * _SEMICIRCLES_TO_DEG if lon is not None else None,
                "temperature": _value(r, "temperature"),
                "step_length": step_length / 1000 if step_length else None,  # metres
                "ground_contact": _value(r, "stance_time") or None,  # milliseconds
                "vertical_oscillation": oscillation / 10 if oscillation else None,  # cm
                "vertical_ratio": _value(r, "vertical_ratio") or None,  # percent
            }
        )
    return rows


def activity_session(data: FitData, start: Optional[datetime] = None) -> Optional[dict]:
    """The session of one activity: the leg starting at ``start`` in a multisport file, or
    the only session (None when a file without ``start`` holds several)."""
    sessions = [s for s in data.sessions if s.get("sport") != "transition"]
    if start is None:
        return sessions[0] if len(sessions) == 1 else None
    timed = [s for s in sessions if isinstance(s.get("start_time"), datetime)]
    if not timed:
        return None

    def offset(session: dict) -> float:
        return abs((_as_utc(session["start_time"]) - _as_utc(start)).total_seconds())

    closest = min(timed, key=offset)
    return closest if offset(closest) <= 60 else None


def watch_values(data: FitData, sport: str, start: Optional[datetime] = None) -> dict:
    """The watch's own estimates for one activity: VO2max (runs only, not multisport legs)
    and the aerobic and anaerobic training effect (0–5)."""
    session = activity_session(data, start) or {}
    running = sport in RUNNING_SPORTS and start is None
    return {
        "vo2max": _round(data.settings.get("vo2max"), 1) if running else None,
        "aerobic_training_effect": session.get("aerobic_te"),
        "anaerobic_training_effect": session.get("anaerobic_te"),
    }


def activity_lengths(
    data: FitData, start: Optional[datetime] = None, duration: Optional[float] = None
) -> list[dict]:
    return _in_window(data.lengths, start, duration, key="start_time")


def _downsample(rows: list[dict]) -> dict[str, list]:
    """Average equal slices of rows so the charts stay light but smooth."""
    size = max(1, -(-len(rows) // MAX_POINTS))
    points: dict[str, list] = {f: [] for f in FIELDS}
    for i in range(0, len(rows), size):
        chunk = rows[i : i + size]
        for field in FIELDS:
            values = [r.get(field) for r in chunk if r.get(field) is not None]
            average = sum(values) / len(values) if values else None
            points[field].append(
                round(average, _DECIMALS.get(field, 2)) if average is not None else None
            )
    return points


def read_streams(
    path: Path,
    sport: str,
    start: Optional[datetime] = None,
    duration_seconds: Optional[float] = None,
    max_hr: Optional[float] = None,
    ftp: Optional[float] = None,
) -> dict:
    """Downsampled streams plus zones, climbs, swim lengths and a summary for one activity.

    ``max_hr`` and ``ftp`` are fallbacks for when the file has no watch settings.
    """
    data = read_fit(path)
    rows = activity_rows(data, sport, start, duration_seconds)
    if not rows:
        return {"points": {f: [] for f in FIELDS}, "zones": [], "zone_max_hr": None}

    if sport in RUNNING_SPORTS:
        for row, adjusted in zip(rows, analysis.grade_adjusted_speeds(rows)):
            row["grade_adjusted_speed"] = adjusted

    settings = data.settings
    # Zones follow the watch's maximum heart rate; otherwise the highest one recorded
    histogram = analysis.hr_histogram(rows)
    record_max = max(histogram, default=None)
    reference = settings.get("max_hr") or max(filter(None, [max_hr, record_max]), default=None)
    zones = []
    if reference and histogram:
        seconds = analysis.hr_zone_seconds(histogram, reference)
        zones = [
            {
                "zone": name,
                "low": round(low * reference),
                "high": round(min(high, 1) * reference),
                "seconds": s,
            }
            for (name, low, high), s in zip(analysis.HR_ZONES, seconds)
        ]

    series = analysis.power_series(rows)
    threshold_power = settings.get("ftp") or ftp
    np_ = analysis.normalized_power(series)
    power_zones = []
    if series and threshold_power:
        seconds = analysis.power_zone_seconds(series, threshold_power)
        power_zones = [
            {
                "zone": name,
                "name": label,
                "low": round(low * threshold_power),
                "high": round(min(high, 2) * threshold_power) if high < 100 else None,
                "seconds": round(s),
            }
            for (name, low, high, label), s in zip(analysis.POWER_ZONES, seconds)
        ]

    gap = analysis.average_grade_adjusted_speed(rows) if sport in RUNNING_SPORTS else None
    return {
        "points": _downsample(rows),
        "zones": zones,
        "zone_max_hr": round(reference) if reference else None,
        "zone_source": "watch" if settings.get("max_hr") else "estimate",
        "power_zones": power_zones,
        "ftp": round(threshold_power) if threshold_power else None,
        "climbs": analysis.climbs(rows),
        "lengths": analysis.swim_lengths(activity_lengths(data, start, duration_seconds)),
        "summary": {
            "normalized_power": np_,
            "intensity_factor": round(np_ / threshold_power, 2)
            if np_ and threshold_power
            else None,
            "decoupling_pct": analysis.decoupling(
                rows, use_power=bool(series) and sport == "cycling"
            ),
            "avg_temperature": _round(analysis.average_moving(rows, "temperature", minimum=-100)),
            "grade_adjusted_speed": _round(gap, 3),
            "avg_step_length": _round(analysis.average_moving(rows, "step_length"), 2),
            "avg_ground_contact": _round(analysis.average_moving(rows, "ground_contact")),
            "avg_vertical_oscillation": _round(
                analysis.average_moving(rows, "vertical_oscillation"), 1
            ),
            "avg_vertical_ratio": _round(analysis.average_moving(rows, "vertical_ratio"), 1),
            "weight": settings.get("weight"),
            **watch_values(data, sport, start),
        },
    }


def _round(value: Optional[float], digits: int = 0) -> Optional[float]:
    if value is None:
        return None
    return round(value, digits) if digits else round(value)


# ── Cache ─────────────────────────────────────────────────────────────────────

# Reading and analysing a FIT file takes up to a second, and an activity page asks for its
# streams on every visit. The result is kept on disk next to the FIT file, so it survives
# restarts; the file name holds a digest of everything the result depends on, so a changed
# file or argument (or a new STREAMS_CACHE_VERSION) is computed afresh.
STREAMS_CACHE_VERSION = 2
STREAMS_CACHE_SUFFIX = ".streams.json.gz"


def streams_cache_files(fit_path: Path) -> list[Path]:
    """Every cached result of one FIT file."""
    return list(fit_path.parent.glob(f"{fit_path.stem}.*{STREAMS_CACHE_SUFFIX}"))


def cached_read_streams(
    path: Path,
    sport: str,
    start: Optional[datetime] = None,
    duration_seconds: Optional[float] = None,
    max_hr: Optional[float] = None,
    ftp: Optional[float] = None,
) -> dict:
    """``read_streams`` as the API returns it (JSON-ready), cached on disk."""
    from fastapi.encoders import jsonable_encoder

    stat = path.stat()
    key = repr((
        STREAMS_CACHE_VERSION, stat.st_mtime_ns, stat.st_size, sport,
        start.isoformat() if start else None, duration_seconds, max_hr, ftp,
    ))
    digest = hashlib.sha256(key.encode()).hexdigest()[:16]
    cache = path.with_name(f"{path.stem}.{digest}{STREAMS_CACHE_SUFFIX}")
    try:
        return json.loads(gzip.decompress(cache.read_bytes()))
    except (OSError, ValueError, EOFError):
        pass  # not cached yet, or unreadable: compute it

    data = jsonable_encoder(read_streams(path, sport, start, duration_seconds, max_hr, ftp))
    try:
        temporary = cache.with_name(cache.name + ".tmp")
        temporary.write_bytes(gzip.compress(json.dumps(data, separators=(",", ":")).encode()))
        temporary.replace(cache)
        # Results for earlier arguments of this file are stale now
        for old in streams_cache_files(path):
            if old != cache:
                old.unlink(missing_ok=True)
    except OSError:
        logger.warning("Could not cache the streams of {}", path.name)
    return data
