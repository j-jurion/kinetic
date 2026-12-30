"""MyWhoosh rides: their names, and merging them with the watch's recording, in either order."""

import io
import zipfile
from datetime import date
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.accounts.auth import User, password_hash
from app.core.database import engine
from app.core.models import AccountSettings
from app.core.ownership import current_owner
from app.fit.ride_merge import merge
from app.integrations import garmin_sync
from app.main import fastapi_app
from tests.integrations.test_garmin_sync import FakeGarmin
from tests.samples import ride_samples as samples

origin = {"Origin": "http://localhost:5173"}
ROWS = samples.ride(900)
PASSWORD = "correct-horse-battery"
# MyWhoosh's clock is two minutes off, so the starts alone would not match
WHOOSH = samples.mywhoosh(ROWS, 20, 880, clock_error=117)
WATCH = samples.garmin(ROWS, 0, 900)


def stored_files():
    return sorted(p.name for p in Path("uploads").glob("*.fit"))


with TestClient(fastapi_app, base_url="http://localhost:5173") as client:
    with Session(engine) as session:
        for name in ("alice", "bob"):
            session.add(User(username=name, hashed_password=password_hash.hash(PASSWORD)))
        session.commit()
        alice = session.query(User).filter_by(username="alice").one().id

    def login(name):
        response = client.post(
            "/api/auth/login", json={"username": name, "password": PASSWORD}, headers=origin
        )
        assert response.status_code == 204, response.text

    def upload(content, name="ride.fit"):
        return client.post(
            "/api/activities/upload-fit", files={"file": (name, content)}, headers=origin
        )

    def rides():
        listed = client.get("/api/activities", params={"limit": 50}).json()
        return listed["items"] if isinstance(listed, dict) else listed

    def clear():
        for ride in rides():
            assert client.delete(f"/api/activities/{ride['id']}", headers=origin).status_code < 300
        assert rides() == [] and stored_files() == []

    def set_merge(on):
        response = client.put("/api/mywhoosh/settings", json={"merge": on}, headers=origin)
        assert response.status_code == 200 and response.json() == {"merge": on}, response.text

    def garmin_sync_of(files):
        """A Garmin sync that finds these files: {garmin id: content}."""

        class Garmin(FakeGarmin):
            def get_activities_by_date(self, _start, _end):
                return [{"activityId": i, "activityName": "Bike Indoor"} for i in self.ids]

            def download_activity(self, garmin_id, dl_fmt):
                self.downloads.append(garmin_id)
                buffer = io.BytesIO()
                with zipfile.ZipFile(buffer, "w") as zf:
                    zf.writestr("a.fit", files[garmin_id])
                return buffer.getvalue()

        garmin = Garmin(list(files))
        token = current_owner.set(alice)
        try:
            with (
                patch.object(garmin_sync, "tokens_exist", lambda: True),
                patch.object(garmin_sync, "login_with_tokens", lambda: garmin),
                patch.object(garmin_sync, "save_tokens", lambda _client: None),
                patch.object(garmin_sync, "DOWNLOAD_PAUSE_SECONDS", 0),
            ):
                return garmin_sync.sync_garmin_activities(date(2026, 12, 1)), garmin.downloads
        finally:
            current_owner.reset(token)

    login("alice")

    # Off by default: two recordings stay two activities, but a MyWhoosh ride has its own name
    # and is not added twice
    assert client.get("/api/mywhoosh/settings").json() == {"merge": False}
    first = upload(WHOOSH)
    assert first.status_code == 201, first.text
    assert first.json()["name"] == "MyWhoosh: Mock Loop" and first.json()["merged"] is False
    assert first.json()["is_virtual"] is True
    assert upload(WHOOSH).status_code == 409
    assert upload(WATCH).json()["merged"] is False
    assert len(rides()) == 2
    clear()

    # On: the MyWhoosh ride joins the watch's activity, which keeps what the user added
    set_merge(True)
    watch = upload(WATCH).json()
    assert watch["name"].startswith("Bike Indoor "), watch  # the profile on the watch
    client.patch(
        f"/api/activities/{watch['id']}",
        json={"notes": "Legs of lead", "intensity": "tempo"},
        headers=origin,
    )
    response = upload(WHOOSH)
    assert response.status_code == 201 and response.json()["merged"] is True, response.text
    ride = response.json()
    assert ride["id"] == watch["id"] and len(rides()) == 1
    assert (ride["notes"], ride["intensity"]) == ("Legs of lead", "tempo"), ride
    assert ride["name"] == "MyWhoosh: Mock Loop" and ride["is_virtual"] and ride["has_route"]
    assert ride["avg_power"] and ride["avg_heart_rate"] == watch["avg_heart_rate"], ride
    streams = client.get(f"/api/activities/{ride['id']}/streams").json()
    assert any(streams["points"]["power"]) and any(streams["points"]["temperature"])
    # Two laps from the watch, once, and only the merged file is kept
    assert len(client.get(f"/api/activities/{ride['id']}/laps").json()) == 2
    assert len(stored_files()) == 1
    # Neither recording is added again
    assert upload(WHOOSH).status_code == 409
    assert len(rides()) == 1
    clear()

    # A name the user chose stays
    watch = upload(WATCH).json()
    client.patch(f"/api/activities/{watch['id']}", json={"name": "Evening spin"}, headers=origin)
    assert upload(WHOOSH).json()["name"] == "Evening spin"
    clear()

    # The other way around: a Garmin sync adds the watch's recording to the MyWhoosh ride
    whoosh = upload(WHOOSH).json()
    result, downloads = garmin_sync_of({42: WATCH})
    assert (result["imported"], result["merged"], result["errors"]) == (0, 1, []), result
    (ride,) = rides()
    assert ride["id"] == whoosh["id"] and ride["garmin_activity_id"] == 42
    assert ride["name"] == "MyWhoosh: Mock Loop"
    result, downloads = garmin_sync_of({42: WATCH})
    assert result["skipped"] == 1 and downloads == []

    # Merged elsewhere and put back on Garmin Connect as a new activity: still the same ride
    merged, _report = merge(WHOOSH, WATCH)
    result, _ = garmin_sync_of({43: merged})
    assert (result["imported"], result["merged"], result["skipped"]) == (0, 0, 1), result
    (ride,) = rides()
    assert ride["garmin_activity_id"] == 43
    clear()

    # Such a file also takes the place of the watch's recording that was here before it
    result, _ = garmin_sync_of({42: WATCH})
    assert result["imported"] == 1
    result, _ = garmin_sync_of({43: merged})
    assert result["merged"] == 1 and len(rides()) == 1, result
    assert rides()[0]["name"] == "MyWhoosh: Mock Loop"
    clear()

    # Another ride, straight after this one, stays apart
    later = samples.ride(1800)
    upload(WATCH)
    response = upload(samples.mywhoosh(later, 1000, 1800, uuid="2_=B"))
    assert response.status_code == 201 and response.json()["merged"] is False, response.text
    assert len(rides()) == 2
    clear()

    # The choice, and the rides, are the account's own
    upload(WATCH)
    login("bob")
    assert client.get("/api/mywhoosh/settings").json() == {"merge": False}
    set_merge(True)
    assert upload(WHOOSH).json()["merged"] is False
    deleted = client.post("/api/auth/delete-account", json={"password": PASSWORD}, headers=origin)
    assert deleted.status_code == 204, deleted.text
    with Session(engine) as session:
        assert [s.owner_id for s in session.query(AccountSettings).all()] == [alice]
