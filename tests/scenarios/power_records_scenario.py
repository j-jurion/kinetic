"""Cycling power records through the API, run in an isolated process and database (see
test_account_integration.py)."""

import json
from datetime import datetime

from fastapi.testclient import TestClient
from sqlmodel import Session

from app.accounts.auth import User, password_hash
from app.core.database import engine
from app.core.models import Activity, ActivityMetrics, SportType
from app.main import fastapi_app
from app.training.metrics import METRICS_VERSION

with TestClient(fastapi_app, base_url="http://localhost:5173") as client:
    with Session(engine) as session:
        users = {}
        for name in ("alice", "bob"):
            user = User(username=name, hashed_password=password_hash.hash("correct-horse-battery"))
            session.add(user)
            session.commit()
            users[name] = user.id

    def add(name, date, curve, np, weight=None, sport=SportType.cycling, owner="alice"):
        with Session(engine) as session:
            activity = Activity(
                owner_id=users[owner], name=name, sport=sport, date=date, duration_seconds=4000
            )
            session.add(activity)
            session.commit()
            session.add(
                ActivityMetrics(
                    activity_id=activity.id,
                    version=METRICS_VERSION,
                    has_fit=True,
                    power_curve=json.dumps(curve) if curve else None,
                    normalized_power=np,
                    weight_kg=weight,
                )
            )
            session.commit()

    long = {60: 400.0, 300: 300.0, 1200: 250.0, 3600: 220.0}
    add("Long", datetime(2025, 5, 1), long, 240.0, weight=80.0)
    add("Hard", datetime(2026, 5, 1), {60: 450.0, 300: 330.0, 1200: 245.0}, 260.0)
    # Too short for a normalized power record, however hard
    add("Sprints", datetime(2026, 6, 1), {60: 500.0, 300: 280.0}, 400.0, weight=75.0)
    add("No power meter", datetime(2026, 6, 2), None, None)
    # Running power and other accounts stay out of it
    add("Run", datetime(2026, 6, 3), {60: 900.0, 1200: 800.0}, 800.0, sport=SportType.running)
    add("Bob", datetime(2026, 6, 4), {60: 999.0, 1200: 999.0}, 999.0, weight=60.0, owner="bob")

    response = client.post(
        "/api/auth/login",
        headers={"Origin": "http://localhost:5173"},
        json={"username": "alice", "password": "correct-horse-battery"},
    )
    assert response.status_code == 204, response.text

    def records(query):
        power = client.get(f"/api/best-efforts/overview?{query}").json()["power"]
        return {m: (r["name"], r["power_watts"], r["watts_per_kg"]) for m, r in power.items()}

    # W/kg uses the weight of the ride, else the last known one (75 kg)
    assert records("sport=cycling") == {
        "power-1min": ("Sprints", 500.0, 6.67),
        "power-5min": ("Hard", 330.0, 4.4),
        "power-20min": ("Long", 250.0, 3.12),
        "power-60min": ("Long", 220.0, 2.75),
        "normalized-power": ("Hard", 260.0, 3.47),
    }, records("sport=cycling")
    in_2025 = records("sport=cycling&year=2025")
    assert {name for name, _, _ in in_2025.values()} == {"Long"} and len(in_2025) == 5
    assert records("sport=cycling&year=2020") == {}
    assert records("sport=all_running") == {}

    def ranking(path):
        return [r["name"] for r in client.get(f"/api/top-activities/{path}").json()]

    assert ranking("power-1min?sport=cycling") == ["Sprints", "Hard", "Long"]
    assert ranking("power-1min?sport=cycling&limit=1") == ["Sprints"]
    assert ranking("power-60min?sport=cycling") == ["Long"]
    assert ranking("normalized-power?sport=cycling&year=2026") == ["Hard"]
    assert ranking("power-1min?sport=running") == []
    assert client.get("/api/top-activities/power-7min").status_code == 404

print("ok")
