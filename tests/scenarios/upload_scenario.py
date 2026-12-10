"""Uploading single activity files on the activities page: .fit from a watch, and the .gpx and
.tcx files (optionally gzipped) that Strava and Apple Health export."""

import gzip
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.accounts.auth import User, password_hash
from app.core.database import engine
from app.main import fastapi_app
from tests.integrations.test_strava import gpx, tcx
from tests.samples.fit_samples import write_sample_run, write_sessions_fit

origin = {"Origin": "http://localhost:5173"}

with TestClient(fastapi_app, base_url="http://localhost:5173") as client:
    with Session(engine) as session:
        hashed = password_hash.hash("correct-horse-battery")
        session.add(User(username="alice", hashed_password=hashed))
        session.commit()
    response = client.post(
        "/api/auth/login",
        json={"username": "alice", "password": "correct-horse-battery"},
        headers=origin,
    )
    assert response.status_code == 204, response.text

    def upload(name, content):
        return client.post(
            "/api/activities/upload-fit", files={"file": (name, content)}, headers=origin
        )

    # A watch's .fit file, as before
    fit = write_sample_run(Path("run.fit")).read_bytes()
    response = upload("run.fit", fit)
    assert response.status_code == 201, response.text

    # A Strava .gpx, converted to FIT; the same file again is a duplicate
    response = upload("Morning_Run.gpx", gpx())
    assert response.status_code == 201, response.text
    assert response.json()["sport"] == "running", response.json()
    assert response.json()["fit_file_path"], response.json()
    response = upload("Morning_Run.gpx", gpx())
    assert response.status_code == 409, response.text
    assert response.json()["detail"] == "Already imported"

    # A gzipped .tcx, as Strava's bulk export keeps them
    response = upload("123.tcx.gz", gzip.compress(tcx()))
    assert response.status_code == 201, response.text
    assert response.json()["sport"] == "cycling", response.json()

    # Other files and unreadable ones are refused
    assert upload("notes.txt", b"hello").status_code == 400
    response = upload("broken.gpx", b"<gpx></gpx>")
    assert response.status_code == 400, response.text
    assert "Could not import file" in response.json()["detail"]

    listed = client.get("/api/activities", params={"limit": 50}).json()
    items = listed["items"] if isinstance(listed, dict) else listed
    assert len(items) == 3, items

    # A pool swim keeps where it was and the pool's length; a swim whose file does not say can
    # be set by hand, and only to a known place and a sensible length
    pool = write_sessions_fit(
        Path("pool.fit"),
        [("swimming", 0, 1800, 1700)],
        session_fields=[{"sub_sport": 17, "pool_length": 25}],
    ).read_bytes()
    response = upload("pool.fit", pool)
    assert response.status_code == 201, response.text
    swim = response.json()
    assert (swim["swim_location"], swim["pool_length_meters"]) == ("pool", 25.0), swim
    other = write_sessions_fit(Path("swim.fit"), [("swimming", 7200, 1800, 1800)]).read_bytes()
    response = upload("swim.fit", other)
    assert response.status_code == 201, response.text
    assert response.json()["swim_location"] == "unknown", response.json()
    swim_id = response.json()["id"]
    response = client.patch(
        f"/api/activities/{swim_id}", json={"swim_location": "open_water"}, headers=origin
    )
    assert response.status_code == 200, response.text
    assert response.json()["swim_location"] == "open_water", response.json()
    assert client.get(f"/api/activities/{swim_id}").json()["swim_location"] == "open_water"
    bad = client.patch(f"/api/activities/{swim_id}", json={"swim_location": "lake"}, headers=origin)
    assert bad.status_code == 422, bad.text
    bad = client.patch(f"/api/activities/{swim_id}", json={"pool_length_meters": 0}, headers=origin)
    assert bad.status_code == 422, bad.text
