"""Exporting an account's data as a zip, run in an isolated process and database."""

import csv
import io
import json
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient
from sqlmodel import Session

from app.accounts.auth import User, password_hash
from app.core.database import engine
from app.core.models import Activity, ActivityMetrics, Lap
from app.main import fastapi_app
from tests.samples.fit_samples import write_sample_run

origin = {"Origin": "http://localhost:5173"}
uploads = Path("uploads")
uploads.mkdir(exist_ok=True)

with TestClient(fastapi_app, base_url="http://localhost:5173") as client:
    with Session(engine) as session:
        for name in ("alice", "bob", "carol"):
            session.add(
                User(username=name, hashed_password=password_hash.hash("correct-horse-battery"))
            )
        session.commit()

    def login(name):
        client.cookies.clear()
        body = {"username": name, "password": "correct-horse-battery"}
        assert client.post("/api/auth/login", headers=origin, json=body).status_code == 204

    def post(path, body):
        response = client.post(path, json=body, headers=origin)
        assert response.status_code == 201, response.text
        return response.json()

    def add(name, **fields):
        body = {"name": name, "date": "2026-01-01T10:00:00", "duration_seconds": 600, **fields}
        return post("/api/activities", body)["id"]

    def export():
        response = client.get("/api/export")
        assert response.status_code == 200, response.text
        assert response.headers["content-type"] == "application/zip"
        assert "content-encoding" not in response.headers
        assert 'filename="kinetic-export-' in response.headers["content-disposition"]
        archive = zipfile.ZipFile(io.BytesIO(response.content))
        assert archive.testzip() is None
        return archive

    assert client.get("/api/export").status_code == 401

    login("bob")
    bob_run = add("Bob's secret run")
    bob_fit = write_sample_run(uploads / "bob.fit")
    post("/api/friends", {"name": "Bob's friend"})
    post("/api/goals", {"name": "Bob's goal", "date": "2026-05-01"})

    login("alice")
    friend = post("/api/friends", {"name": "Zoë"})
    race = add("Café race", kind="race", friend_ids=[friend["id"]])
    leg = add("Leg")
    manual = add("Old walk", sport="walking")
    lost = add("Recording lost")
    result = {"official_time_seconds": 599, "splits": [{"label": "5 km", "duration_seconds": 300}]}
    assert client.put(
        f"/api/activities/{race}/race-result", json=result, headers=origin
    ).status_code == 200
    goal = post("/api/goals", {"name": "Spring race", "date": "2026-04-01"})
    campaign = post(
        "/api/campaigns",
        {"start_date": "2025-12-01", "end_date": "2026-04-01", "goal_id": goal["id"]},
    )
    assert client.put(
        f"/api/campaigns/{campaign['id']}/exclusions/{manual}", headers=origin
    ).status_code == 204
    fit = write_sample_run(uploads / "race.fit")
    with Session(engine) as session:
        for activity_id in (race, leg):
            session.get(Activity, activity_id).fit_file_path = str(fit)
        session.get(Activity, leg).parent_id = race
        session.get(Activity, bob_run).fit_file_path = str(bob_fit)
        walk = session.get(Activity, manual)
        walk.route_json = "[[51.0, 4.0], [51.1, 4.1]]"
        session.get(Activity, lost).fit_file_path = "uploads/gone.fit"
        session.add(Lap(activity_id=race, lap_number=1, duration_seconds=600))
        session.add(ActivityMetrics(activity_id=race, has_fit=True, power_curve='{"60": 250}'))
        session.commit()

    archive = export()
    recording = f"recordings/2026-01-01_{race}.fit"
    assert sorted(archive.namelist()) == sorted([
        "README.txt", "activities.csv", "activities.json", "goals.json", "campaigns.json",
        "friends.json", recording,
    ]), archive.namelist()
    assert archive.read(recording) == fit.read_bytes()

    def read(name):
        return json.loads(archive.read(name))

    activities = {a["id"]: a for a in read("activities.json")}
    assert set(activities) == {race, leg, manual, lost}
    exported = activities[race]
    assert exported["name"] == "Café race" and exported["friends"] == ["Zoë"]
    assert exported["recording"] == activities[leg]["recording"] == recording
    assert [lap["duration_seconds"] for lap in exported["laps"]] == [600]
    assert exported["race_result"]["splits"][0]["label"] == "5 km"
    assert exported["metrics"]["power_curve"] == {"60": 250}
    assert activities[manual]["route"] == [[51.0, 4.0], [51.1, 4.1]]
    assert activities[lost]["recording"] is None
    assert [g["name"] for g in read("goals.json")] == ["Spring race"]
    assert read("campaigns.json")[0]["excluded_activity_ids"] == [manual]
    assert [f["name"] for f in read("friends.json")] == ["Zoë"]

    rows = list(csv.DictReader(io.StringIO(archive.read("activities.csv").decode("utf-8-sig"))))
    assert {r["name"] for r in rows} == {"Café race", "Leg", "Old walk", "Recording lost"}

    # Nothing of another account, and nothing about accounts or where files are stored
    everything = b"".join(archive.read(n) for n in archive.namelist() if n != recording)
    for private in (b"Bob", b"owner_id", b"user_id", b"fit_file_path", b"password_hash"):
        assert private not in everything, private

    # An account without anything still gets its (empty) lists
    login("carol")
    archive = export()
    assert read("activities.json") == [] and archive.read("activities.csv") == b"\xef\xbb\xbf"

print("ok")
