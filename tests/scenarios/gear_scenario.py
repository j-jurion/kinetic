"""Gear through the API: adding, editing, distance, default gear and deleting, per account."""

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.accounts.auth import COOKIE_NAME, User, password_hash
from app.core.database import engine
from app.main import fastapi_app

origin = {"Origin": "http://localhost:5173"}

with TestClient(fastapi_app, base_url="http://localhost:5173") as client:
    with Session(engine) as session:
        for username in ("alice", "bob"):
            session.add(
                User(username=username, hashed_password=password_hash.hash("correct-horse-battery"))
            )
        session.commit()

    tokens = {}
    for username in ("alice", "bob"):
        client.cookies.clear()
        response = client.post(
            "/api/auth/login",
            json={"username": username, "password": "correct-horse-battery"},
            headers=origin,
        )
        assert response.status_code == 204, response.text
        tokens[username] = client.cookies.get(COOKIE_NAME)

    def as_user(username):
        client.cookies.clear()
        client.cookies.set(COOKIE_NAME, tokens[username], domain="localhost.local", path="/")

    def post(path, body=None):
        return client.post(path, json=body, headers=origin)

    def patch(path, body):
        return client.patch(path, json=body, headers=origin)

    def run(day, km, **extra):
        body = {
            "name": f"Run {day}",
            "date": f"2026-01-{day:02d}T10:00:00",
            "duration_seconds": 1800,
            "distance_meters": km * 1000,
            **extra,
        }
        response = post("/api/activities", body)
        assert response.status_code == 201, response.text
        return response.json()

    as_user("alice")
    assert post("/api/gear", {"name": "  "}).status_code in (400, 422)
    shoes = post(
        "/api/gear",
        {
            "name": "Pegasus",
            "brand": "Nike",
            "sports": ["running", "trail_running"],
            "start_distance_meters": 50000,
            "max_distance_meters": 700000,
        },
    )
    assert shoes.status_code == 201, shoes.text
    shoes = shoes.json()
    assert shoes["sports"] == ["running", "trail_running"]
    assert shoes["distance_meters"] == 50000 and shoes["activity_count"] == 0

    # New runs get the default gear; an explicit null means none
    first = run(1, 10)
    assert first["gear_id"] == shoes["id"]
    second = run(2, 5)
    assert run(3, 7, gear_id=None)["gear_id"] is None
    bike = post("/api/gear", {"name": "Canyon", "kind": "bike"}).json()

    got = client.get(f"/api/gear/{shoes['id']}").json()
    assert got["activity_count"] == 2
    assert got["distance_meters"] == 50000 + 15000
    assert got["first_used"].startswith("2026-01-01") and got["last_used"].startswith("2026-01-02")
    listed = client.get("/api/activities", params={"gear": shoes["id"]}).json()
    assert [a["id"] for a in listed] == [second["id"], first["id"]]
    totals = client.get("/api/activities/totals", params={"gear": shoes["id"]}).json()
    assert totals["count"] == 2 and totals["meters"] == 15000

    # Moving an activity to other gear, editing and retiring
    assert patch(f"/api/activities/{second['id']}", {"gear_id": bike["id"]}).json()[
        "gear_id"
    ] == bike["id"]
    assert patch(f"/api/activities/{second['id']}", {"gear_id": 999999}).status_code == 400
    edited = patch(f"/api/gear/{shoes['id']}", {"name": "Old Pegasus", "retired": True,
                                                 "sports": []})
    assert edited.status_code == 200, edited.text
    edited = edited.json()
    assert (edited["name"], edited["retired"], edited["sports"]) == ("Old Pegasus", True, [])
    assert edited["distance_meters"] == 60000
    # Retired and without sports: no longer the default
    assert run(4, 3)["gear_id"] is None
    names = [g["name"] for g in client.get("/api/gear").json()]
    assert names == ["Canyon", "Old Pegasus"]

    # Bob neither sees nor uses Alice's gear
    as_user("bob")
    assert client.get("/api/gear").json() == []
    assert client.get(f"/api/gear/{shoes['id']}").status_code == 404
    assert patch(f"/api/gear/{shoes['id']}", {"name": "Mine"}).status_code == 404
    assert client.delete(f"/api/gear/{shoes['id']}", headers=origin).status_code == 404
    assert post(
        "/api/activities",
        {"name": "x", "date": "2026-01-01T10:00:00", "duration_seconds": 1,
         "gear_id": shoes["id"]},
    ).status_code == 400

    # Strava's shoes.csv and bikes.csv
    imported = post(
        "/api/gear/import-strava",
        [
            {"name": "Endorphin", "brand": "Saucony", "model": "Speed 4",
             "sport_types": ["Run", "Trail Run"]},
            {"name": "endorphin", "kind": "shoes"},
            {"name": "Tarmac", "kind": "bike", "sport_types": ["Ride"]},
        ],
    ).json()
    assert imported == {"added": 2, "updated": 0}, imported
    bob_gear = {g["name"]: g for g in client.get("/api/gear").json()}
    assert bob_gear["Endorphin"]["sports"] == ["running", "trail_running"]
    assert bob_gear["Tarmac"]["kind"] == "bike" and bob_gear["Tarmac"]["sports"] == ["cycling"]

    # Deleting gear keeps its activities, without gear
    as_user("alice")
    assert client.delete(f"/api/gear/{shoes['id']}", headers=origin).status_code == 204
    assert client.get(f"/api/activities/{first['id']}").json()["gear_id"] is None
    assert [g["name"] for g in client.get("/api/gear").json()] == ["Canyon"]

print("ok")
