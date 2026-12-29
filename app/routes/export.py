"""Export everything an account stored, as one zip."""

import csv
import io
import json
import zipfile
from collections import defaultdict
from collections.abc import Iterator
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from loguru import logger
from sqlmodel import col, select

from app.core.database import engine
from app.core.models import (
    Activity,
    ActivityFriend,
    ActivityMetrics,
    BestEffort,
    Campaign,
    CampaignExclusion,
    Friend,
    Goal,
    Lap,
    RaceResult,
    RaceResultSplit,
)
from app.core.ownership import UserSession as Session
from app.fit import streams
from app.routes.common import activity_dump

router = APIRouter()

README = """Your Kinetic data, exported on {date} (UTC).

activities.csv   One row per activity, to open in a spreadsheet
activities.json  Every activity with its laps, best efforts, race result, friends and the
                 metrics computed from its recording
goals.json       Your goals
campaigns.json   Your campaigns
friends.json     Your friends
recordings/      The original FIT files; "recording" in the activity lists names an
                 activity's file. The legs of a multisport event share the event's file.

Distances are in metres, durations in seconds, speeds in metres per second and times in UTC,
unless the activity was entered by hand. Your password and the connections to Garmin and Apple
Health are not included.
"""


class _Chunks(io.RawIOBase):
    """Collects what the zip writes, to send on; without seeking the zip is written in order."""

    def __init__(self):
        self.data = bytearray()

    def writable(self) -> bool:
        return True

    def write(self, data) -> int:
        self.data += data
        return len(data)

    def take(self) -> bytes:
        data = bytes(self.data)
        self.data.clear()
        return data


def _row(model, *exclude: str) -> dict:
    return model.model_dump(mode="json", exclude={"owner_id", *exclude})


def _by_activity(session, model, *exclude: str) -> dict[int, list[dict]]:
    rows = defaultdict(list)
    for row in session.exec(select(model)).all():
        rows[row.activity_id].append(_row(row, "activity_id", *exclude))
    return rows


def _collect() -> tuple[dict[str, object], dict[Path, str]]:
    """The account's records per JSON file, and its recordings with their names in the zip."""
    with Session(engine) as session:
        friends = session.exec(select(Friend).order_by(col(Friend.name))).all()
        friend_names = {f.id: f.name for f in friends}
        activity_friends = defaultdict(list)
        for link in session.exec(select(ActivityFriend)).all():
            activity_friends[link.activity_id].append(friend_names[link.friend_id])
        laps = _by_activity(session, Lap, "id")
        efforts = _by_activity(session, BestEffort, "id", "sport", "date", "year")
        metrics = _by_activity(session, ActivityMetrics, "version", "computed_at")
        splits = defaultdict(list)
        for split in session.exec(select(RaceResultSplit).order_by(col(RaceResultSplit.order))):
            splits[split.race_result_id].append(_row(split, "id", "race_result_id"))
        results = {
            r.activity_id: {**_row(r, "id", "activity_id"), "splits": splits[r.id]}
            for r in session.exec(select(RaceResult)).all()
        }

        recordings: dict[Path, str] = {}
        activities = []
        for a in session.exec(select(Activity).order_by(col(Activity.date))).all():
            path = streams.fit_path_for(a.fit_file_path)
            if path is not None and path not in recordings:
                recordings[path] = f"recordings/{a.date:%Y-%m-%d}_{a.id}{path.suffix}"
            row = activity_dump(a)
            for name in ("owner_id", "fit_file_path"):
                row.pop(name)
            activity_metrics = metrics[a.id][0] if metrics[a.id] else None
            for name in ("hr_histogram", "power_curve"):
                if activity_metrics and activity_metrics[name]:
                    activity_metrics[name] = json.loads(activity_metrics[name])
            activities.append({
                **row,
                "recording": recordings.get(path) if path else None,
                "friends": sorted(activity_friends[a.id]),
                "laps": sorted(laps[a.id], key=lambda lap: lap["lap_number"]),
                "best_efforts": sorted(efforts[a.id], key=lambda e: e["distance_meters"]),
                "race_result": results.get(a.id),
                "metrics": activity_metrics,
            })
        # A recording holds its route; without one, the stored route is all there is
        unrecorded = {a["id"]: a for a in activities if a["has_route"] and not a["recording"]}
        for activity_id, activity in unrecorded.items():
            route = session.exec(
                select(Activity.route_json).where(Activity.id == activity_id)
            ).first()
            activity["route"] = json.loads(route) if route else None

        excluded = defaultdict(list)
        for exclusion in session.exec(select(CampaignExclusion)).all():
            excluded[exclusion.campaign_id].append(exclusion.activity_id)
        data = {
            "activities": activities,
            "goals": [_row(g, "marked_race") for g in session.exec(select(Goal)).all()],
            "campaigns": [
                {**_row(c), "excluded_activity_ids": excluded[c.id]}
                for c in session.exec(select(Campaign)).all()
            ],
            "friends": [_row(f, "user_id") for f in friends],
        }
    return data, recordings


def _csv(activities: list[dict]) -> bytes:
    """The activities as a table; the byte order mark makes Excel read it as UTF-8."""
    nested = {"laps", "best_efforts", "race_result", "metrics", "route"}
    out = io.StringIO(newline="")
    if activities:
        # The first activity may lack "route", which is left out anyway
        columns = [name for name in activities[0] if name not in nested]
        writer = csv.DictWriter(out, columns, extrasaction="ignore")
        writer.writeheader()
        for a in activities:
            writer.writerow({**a, "friends": ", ".join(a["friends"])})
    return out.getvalue().encode("utf-8-sig")


def _zip(texts: dict[str, bytes], recordings: dict[Path, str]) -> Iterator[bytes]:
    out = _Chunks()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, content in texts.items():
            archive.writestr(name, content)
            yield out.take()
        for path, name in recordings.items():
            try:
                content = path.read_bytes()
            except OSError as exc:  # its activity was deleted since the export started
                logger.warning("Left {} out of an export: {}", path.name, exc)
                continue
            archive.writestr(name, content)
            yield out.take()
    yield out.take()


@router.get("/export")
def export_data() -> StreamingResponse:
    """Everything the account stored as a zip, sent while it is made: the recordings together
    can be larger than the server's memory."""
    # Read before the response starts, so a failure is an error and not a broken download
    data, recordings = _collect()
    today = f"{datetime.now(timezone.utc):%Y-%m-%d}"
    texts = {"README.txt": README.format(date=today).encode()}
    texts["activities.csv"] = _csv(data["activities"])
    for name, rows in data.items():
        texts[f"{name}.json"] = json.dumps(rows, ensure_ascii=False, indent=2).encode()
    return StreamingResponse(
        _zip(texts, recordings),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="kinetic-export-{today}.zip"'},
    )
