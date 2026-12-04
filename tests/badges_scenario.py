"""Activity badges through the API, run in an isolated process and database (see
test_account_integration.py)."""

from datetime import datetime

from fastapi.testclient import TestClient
from sqlmodel import Session

from app.auth import User, password_hash
from app.database import engine
from app.main import fastapi_app
from app.models import (
    Activity,
    ActivityFriend,
    ActivityKind,
    BestEffort,
    Friend,
    Goal,
    GoalPriority,
    RaceResult,
    SportType,
)

origin = {"Origin": "http://localhost:5173"}
FIVE_K = 5000

with TestClient(fastapi_app, base_url="http://localhost:5173") as client:
    with Session(engine) as session:
        users = {}
        for name in ("alice", "bob"):
            user = User(username=name, hashed_password=password_hash.hash("correct-horse-battery"))
            session.add(user)
            session.commit()
            users[name] = user.id

    def save(*rows):
        with Session(engine) as session:
            for row in rows:
                session.add(row)
            session.commit()
            for row in rows:
                session.refresh(row)
            return rows

    def add(name, year, distance, seconds, five_k=None, climb=None, owner="alice",
            sport=SportType.running, kind=ActivityKind.training):
        (activity,) = save(
            Activity(
                owner_id=users[owner],
                name=name,
                sport=sport,
                kind=kind,
                date=datetime(year, 5, 1, 9),
                distance_meters=distance,
                duration_seconds=seconds,
                elevation_gain_meters=climb,
            )
        )
        if five_k:
            save(
                BestEffort(
                    activity_id=activity.id,
                    sport=sport,
                    distance_meters=FIVE_K,
                    duration_seconds=five_k,
                    date=activity.date,
                    year=year,
                )
            )
        return activity.id

    def login(name):
        client.cookies.clear()
        response = client.post(
            "/api/auth/login",
            headers=origin,
            json={"username": name, "password": "correct-horse-battery"},
        )
        assert response.status_code == 204, response.text

    def badges(activity_id):
        return client.get(f"/api/activities/{activity_id}/detail").json()["badges"]

    def types(activity_id):
        return [(b["type"], b.get("rank")) for b in badges(activity_id)]

    fastest = add("Fastest 5k", 2024, 5000, 1200, five_k=1200)
    second = add("Second", 2025, 8000, 2100, five_k=1250)
    third = add("Third", 2025, 6000, 1700, five_k=1300)
    fourth = add("Fourth, best of 2026", 2026, 21000, 6300, five_k=1350, climb=40)
    slow = add("Slow", 2026, 7000, 2500, five_k=1500, climb=400)
    ride = add("Only ride", 2026, 40000, 4800, sport=SportType.cycling, climb=300)
    # Bob's faster 5k and longer run are his, not Alice's
    add("Bob flies", 2026, 50000, 900, five_k=900, owner="bob")
    login("alice")

    # The fastest effort ever is the PR, the fastest of each other year a season best
    assert types(fastest) == [("pr", None)], types(fastest)
    assert types(second) == [], types(second)  # 2025's best, but 2nd fastest ever
    assert types(third) == [], types(third)
    assert types(slow) == [("most_climbing", None)], types(slow)
    fourth_badges = badges(fourth)
    assert [b["type"] for b in fourth_badges] == ["season_best", "longest"], fourth_badges
    assert fourth_badges[0]["year"] == 2026 and fourth_badges[0]["distance_meters"] == FIVE_K
    assert fourth_badges[1]["meters"] == 21000
    # A sport with one activity has nothing to compare it with
    assert badges(ride) == []

    # A race result's podium, the race of an A goal, friends; rarest first
    with Session(engine) as session:
        race = session.get(Activity, slow)
        race.kind = ActivityKind.race
        session.add(race)
        session.commit()
    save(
        RaceResult(activity_id=slow, overall_rank=12, age_group_rank=2, age_group="M35"),
        Goal(owner_id=users["alice"], name="Spring race", priority=GoalPriority.a,
             activity_id=slow),
        Goal(owner_id=users["alice"], name="B race", priority=GoalPriority.b, activity_id=third),
    )
    friends = save(
        Friend(owner_id=users["alice"], name="Zoe"), Friend(owner_id=users["alice"], name="Ann")
    )
    save(*(ActivityFriend(activity_id=slow, friend_id=f.id) for f in friends))
    race_badges = badges(slow)
    assert [b["type"] for b in race_badges] == [
        "podium", "a_race", "most_climbing", "friends"
    ], race_badges
    assert race_badges[0] == {"type": "podium", "rank": 2, "scope": "age_group",
                              "age_group": "M35"}
    assert race_badges[1]["goal_name"] == "Spring race"
    assert race_badges[3] == {"type": "friends", "count": 2, "names": ["Ann", "Zoe"]}
    assert "a_race" not in [b["type"] for b in badges(third)]

    # Lists carry the same badges
    listed = {a["id"]: a["badges"] for a in client.get("/api/activities").json()}
    assert listed[slow] == race_badges and listed[fastest] == badges(fastest)
    raced = client.get("/api/races").json()
    assert raced[0]["activity"]["badges"] == race_badges
    attempts = client.get(f"/api/best-efforts/attempts?distance={FIVE_K}").json()
    assert attempts[0]["badges"] == badges(fastest)
    top = client.get("/api/top-activities/distance?sport=running").json()
    assert top[0]["id"] == fourth and top[0]["badges"] == fourth_badges

    # A faster run moves the PRs along at once
    faster = add("New record", 2026, 5000, 1100, five_k=1100)
    assert types(faster) == [("pr", None)]
    assert types(fastest) == []  # still the best of 2024, but now 2nd fastest ever
    assert [b["type"] for b in badges(fourth)] == ["longest"]  # no longer 2026's best

    # Bob sees only his own records
    login("bob")
    bob_run = client.get("/api/activities").json()[0]
    assert [b["type"] for b in bob_run["badges"]] == ["pr"], bob_run["badges"]

print("ok")
