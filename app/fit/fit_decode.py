"""Decoding a FIT file, the slow part of reading one.

The importer (``fit_parser``) and the charts and metrics (``streams``) both start from the
result, which is cached: importing an activity and computing its metrics decodes its file once.
"""

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, Optional

# Garmin writes its VO2max estimate in an undocumented message (140) that the FIT profile does
# not name. Field 7 holds it as VO2max / 3.5 in 16.16 fixed point, as decoded by the community
# (not by Garmin): a raw 1051147 is 56.1 ml/kg/min. It is the running VO2max.
GARMIN_METRICS_MESSAGE = 140
GARMIN_VO2MAX_FIELD = 7
_VO2MAX_SCALE = 3.5 / 65536


@dataclass(frozen=True)
class FitData:
    """The contents of a FIT file. It is cached and shared, so never change its dicts."""

    records: tuple[dict, ...]
    lengths: tuple[dict, ...]
    laps: tuple[dict, ...]
    # Every field of each session
    raw_sessions: tuple[dict, ...]
    # Per session: start_time, sport and the training effects
    sessions: tuple[dict, ...]
    # Values the watch was set up with: max_hr, threshold_hr, ftp, weight, resting_hr; and
    # vo2max, the watch's running VO2max estimate
    settings: dict
    # The name of the activity or sport profile, if the file has one
    name: Optional[str]
    # The watch tagged the file as one multisport event
    auto_multisport: bool
    # Converted by Kinetic from an Apple Health or Strava import
    written_by_kinetic: bool


def _plausible(value, low: float, high: float) -> Optional[float]:
    """A setting only when it is a sensible number (watches store 0 or junk for unset)."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if low <= number <= high else None


@lru_cache(maxsize=32)
def _read_fit(path: str, mtime: float) -> FitData:
    """The decoded FIT file (cached per file version)."""
    import fitparse

    records, lengths, laps, raw_sessions, sessions = [], [], [], [], []
    settings: dict = {}
    name: Optional[str] = None
    auto_multisport = written_by_kinetic = False
    message: Any
    for message in fitparse.FitFile(path).get_messages():
        values = {field.name: field.value for field in message.fields}
        if message.mesg_num == GARMIN_METRICS_MESSAGE:
            raw = next(
                (f.raw_value for f in message.fields if f.def_num == GARMIN_VO2MAX_FIELD), None
            )
            if isinstance(raw, int):
                settings.setdefault("vo2max", _plausible(raw * _VO2MAX_SCALE, 20, 95))
        elif message.name == "record":
            records.append(values)
        elif message.name == "length":
            lengths.append(values)
        elif message.name == "lap":
            laps.append(values)
        elif message.name == "session":
            raw_sessions.append(values)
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
        elif message.name == "file_id":
            written_by_kinetic = values.get("manufacturer") in ("development", 255)
        elif message.name == "activity":
            if values.get("type") == "auto_multi_sport":
                auto_multisport = True
            if values.get("name"):
                name = str(values["name"])
        elif message.name == "sport":
            if not name and values.get("name"):
                name = str(values["name"])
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
        records=tuple(records),
        lengths=tuple(lengths),
        laps=tuple(laps),
        raw_sessions=tuple(raw_sessions),
        sessions=tuple(sessions),
        settings={k: v for k, v in settings.items() if v},
        name=name,
        auto_multisport=auto_multisport,
        written_by_kinetic=written_by_kinetic,
    )


def read_fit(path: Path) -> FitData:
    # One spelling per file, so a relative and an absolute path share the cached result
    path = path.resolve()
    return _read_fit(str(path), path.stat().st_mtime)
