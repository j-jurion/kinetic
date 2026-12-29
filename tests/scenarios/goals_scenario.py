"""Goals and campaigns through the API, run in an isolated process and database (see
test_account_integration.py)."""

from datetime import date, datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.accounts.auth import User, password_hash
from app.core.database import engine
from app.core.models import Activity, ActivityKind, BestEffort, Friend, Goal, SportType
from app.main import fastapi_app

origin = {"Origin": "http://localhost:5173"}
MARATHON = 42195
# A deadline for new best efforts, far enough ahead to be open
DEADLINE = "2099-12-31"

with TestClient(fastapi_app, base_url="http://localhost:5173") as client:
    with Session(engine) as session:
        users = {}
        for name in ("alice", "bob"):
            user = User(username=name, hashed_password=password_hash.hash("correct-horse-battery"))
            session.add(user)
            session.commit()
            users[name] = user.id

    def add(
        name,
        when,
        distance=10000,
        seconds=3000,
        kind=ActivityKind.training,
        sport=SportType.running,
        owner="alice",
        parent_id=None,
    ):
        with Session(engine) as session:
            activity = Activity(
                owner_id=users[owner],
                name=name,
                sport=sport,
                kind=kind,
                parent_id=parent_id,
                date=when,
                distance_meters=distance,
                duration_seconds=seconds,
            )
            session.add(activity)
            session.commit()
            return activity.id

    def login(name):
        client.cookies.clear()
        response = client.post(
            "/api/auth/login",
            headers=origin,
            json={"username": name, "password": "correct-horse-battery"},
        )
        assert response.status_code == 204, response.text

    def post(url, body, status=201):
        response = client.post(url, json=body, headers=origin)
        assert response.status_code == status, (url, response.status_code, response.text)
        return response.json()

    def patch(url, body, status=200):
        response = client.patch(url, json=body, headers=origin)
        assert response.status_code == status, (url, response.status_code, response.text)
        return response.json()

    def put(url, body=None, status=200):
        response = client.put(url, json=body, headers=origin)
        assert response.status_code == status, (url, response.status_code, response.text)
        return response.json() if response.content else None

    def delete(url, status=204):
        response = client.delete(url, headers=origin)
        assert response.status_code == status, (url, response.status_code, response.text)
        return response.json() if response.content else None

    def kind_of(activity_id):
        with Session(engine) as session:
            return session.get(Activity, activity_id).kind

    login("alice")

    # ── A race goal links to the race on its day ─────────────────────────────
    # Too short, another sport, and a run the day before do not count
    add("Shakeout", datetime(2026, 4, 11, 8), distance=5000)
    add("Bike", datetime(2026, 4, 12, 15), distance=42000, sport=SportType.cycling)
    add("Half", datetime(2026, 4, 12, 16), distance=21100)
    race = add("Rotterdam", datetime(2026, 4, 12, 8), distance=42420, seconds=3 * 3600 + 20 * 60)

    goal = post(
        "/api/goals",
        {
            "name": "Rotterdam Marathon",
            "sport": "running",
            "distance_meters": MARATHON,
            "target_seconds": 3 * 3600 + 15 * 60,
            "date": "2026-04-12",
        },
    )
    assert goal["activity_id"] == race and goal["marked_race"], goal
    assert kind_of(race) == ActivityKind.race
    # 3:20 is over 3:15
    assert goal["status"] == "missed" and goal["result_seconds"] == 12000, goal
    # ... but the official time counts once entered
    put(f"/api/activities/{race}/race-result", {"official_time_seconds": 11650, "splits": []})
    goal = client.get(f"/api/goals/{goal['id']}").json()
    assert goal["status"] == "achieved" and goal["result_seconds"] == 11650, goal

    # Unlinking keeps the race mark while the race has a result (results belong to races)
    goal = delete(f"/api/goals/{goal['id']}/activity", status=200)
    assert goal["activity_id"] is None and goal["status"] == "awaiting", goal
    assert kind_of(race) == ActivityKind.race
    delete(f"/api/activities/{race}/race-result")
    patch(f"/api/activities/{race}", {"kind": "training"})
    assert client.get(f"/api/goals/{goal['id']}").json()["activity_id"] is None

    # Picking it by hand links it again
    goal = put(f"/api/goals/{goal['id']}/activity", {"activity_id": race})
    assert goal["activity_id"] == race and kind_of(race) == ActivityKind.race

    # Changing the date drops the link; the race is found again when it fits
    goal = patch(f"/api/goals/{goal['id']}", {"date": "2026-04-19"})
    assert goal["activity_id"] is None and kind_of(race) == ActivityKind.training
    goal = patch(f"/api/goals/{goal['id']}", {"date": "2026-04-12"})
    assert goal["activity_id"] == race

    # A race imported after the goal is linked when the goal is next read
    future = (date.today() + timedelta(days=60)).isoformat()
    later = post(
        "/api/goals",
        {"name": "Berlin", "distance_meters": MARATHON, "date": "2026-09-27", "priority": "B"},
    )
    assert later["activity_id"] is None and later["status"] == "awaiting"
    berlin = add("Berlin", datetime(2026, 9, 27, 7), distance=42195, kind=ActivityKind.race)
    berlin_goal = client.get(f"/api/goals/{later['id']}").json()
    assert berlin_goal["activity_id"] == berlin and not berlin_goal["marked_race"]
    assert berlin_goal["status"] == "done"  # no target time
    upcoming = post("/api/goals", {"name": "Valencia", "distance_meters": MARATHON, "date": future})
    assert upcoming["status"] == "upcoming"

    # Deleting the race clears the link
    delete(f"/api/activities/{berlin}")
    assert client.get(f"/api/goals/{later['id']}").json()["activity_id"] is None

    # Validation
    post("/api/goals", {"name": "No date", "kind": "race"}, status=422)
    post("/api/goals", {"name": "Odd PR", "kind": "pr", "distance_meters": 7000,
                        "target_seconds": 1800, "date": DEADLINE}, status=422)
    post("/api/goals", {"name": "No target", "kind": "pr", "distance_meters": 5000,
                        "date": DEADLINE}, status=422)
    # A new best effort has a deadline, like a race has its date
    post("/api/goals", {"name": "No deadline", "kind": "pr", "distance_meters": 5000,
                        "target_seconds": 1200}, status=422)

    # ── PR goals ──────────────────────────────────────────────────────────────
    # Dates are stored as naive UTC; a minute ago is after the goals below were set
    just_now = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=1)
    five_k = add("Parkrun", just_now, distance=5000, seconds=1210)
    with Session(engine) as session:
        session.add(BestEffort(activity_id=five_k, sport=SportType.running,
                               distance_meters=5000, duration_seconds=1205,
                               date=just_now, year=just_now.year))
        session.commit()
    sub20 = post("/api/goals", {"name": "Sub-20 5K", "kind": "pr", "distance_meters": 5000,
                                "target_seconds": 1200, "date": DEADLINE})
    assert sub20["status"] == "upcoming" and sub20["result_seconds"] == 1205, sub20
    sub21 = post("/api/goals", {"name": "Sub-21 5K", "kind": "pr", "distance_meters": 5000,
                                "target_seconds": 1260, "date": DEADLINE})
    assert sub21["status"] == "achieved" and sub21["result_activity_id"] == five_k, sub21
    # A deadline that has passed without the PR is missed
    missed = post("/api/goals", {"name": "Sub-19", "kind": "pr", "distance_meters": 5000,
                                 "target_seconds": 1140, "date": "2020-01-01"})
    assert missed["status"] == "missed", missed

    # Record goals: the most climbing or the longest activity, in one activity of the period
    hilly = add("Hill run", just_now, distance=21000, seconds=7200)
    ride = add("Long ride", just_now, distance=120000, seconds=14400, sport=SportType.cycling)
    with Session(engine) as session:
        for activity_id, climb in ((hilly, 850), (ride, 1500)):
            activity = session.get(Activity, activity_id)
            activity.elevation_gain_meters = climb
            session.add(activity)
        session.commit()
    climb = post("/api/goals", {"name": "Climb 800 m", "kind": "pr", "record": "elevation",
                                "target_amount": 800, "date": DEADLINE})
    assert climb["status"] == "achieved", climb
    assert climb["result_amount"] == 850 and climb["result_activity_id"] == hilly, climb
    assert climb["result_seconds"] is None and climb["distance_meters"] is None, climb
    # Only the goal's sport counts: the ride is longer, but not a run
    longest = post("/api/goals", {"name": "30 km", "kind": "pr", "record": "distance",
                                  "target_amount": 30000, "date": DEADLINE})
    assert longest["status"] == "upcoming" and longest["result_amount"] == 21000, longest
    long_ride = post("/api/goals", {"name": "100 km ride", "kind": "pr", "sport": "cycling",
                                    "record": "distance", "target_amount": 100000,
                                    "date": DEADLINE})
    assert long_ride["status"] == "achieved" and long_ride["result_activity_id"] == ride
    # Switching a record goal to a time at a distance clears the record
    switched = patch(f"/api/goals/{longest['id']}", {"record": None, "target_amount": None,
                                                     "distance_meters": 5000,
                                                     "target_seconds": 1200})
    assert switched["record"] is None and switched["result_seconds"] == 1205, switched
    post("/api/goals", {"name": "No amount", "kind": "pr", "record": "elevation",
                        "date": DEADLINE}, status=422)
    post("/api/goals", {"name": "Both", "kind": "pr", "record": "distance", "target_amount": 1,
                        "distance_meters": 5000, "target_seconds": 1200, "date": DEADLINE},
         status=422)
    post("/api/goals", {"name": "Race record", "kind": "race", "date": "2027-01-01",
                        "record": "distance", "target_amount": 1}, status=422)
    post("/api/goals", {"name": "Odd record", "kind": "pr", "record": "speed",
                        "target_amount": 1}, status=422)

    # ── Campaigns ─────────────────────────────────────────────────────────────
    goal_id = goal["id"]
    # A campaign is made for an A goal and ends on its date; without a name, it is the road to it
    post("/api/campaigns", {"start_date": "2026-01-05", "end_date": "2026-04-12"}, status=422)
    post("/api/campaigns", {"start_date": "2026-04-13", "goal_id": goal_id}, status=422)
    post("/api/campaigns", {"start_date": "2026-01-05", "goal_id": later["id"]},
         status=422)  # Berlin is a B goal
    campaign = post("/api/campaigns", {"start_date": "2026-01-05", "goal_id": goal_id})
    assert campaign["name"] == "Road to Rotterdam Marathon", campaign
    assert campaign["end_date"] == "2026-04-12", campaign
    assert [g["id"] for g in campaign["goals"]] == [goal_id]
    assert campaign["goals"][0]["campaign_name"] == "Road to Rotterdam Marathon"

    before = add("Before", datetime(2026, 1, 4, 23))
    first = add("First day", datetime(2026, 1, 5, 6))
    after = add("After", datetime(2026, 4, 13, 0, 30))
    tri = add("Triathlon", datetime(2026, 3, 1, 9), distance=51500, sport=SportType.triathlon)
    add("Swim leg", datetime(2026, 3, 1, 9), distance=1500, sport=SportType.swimming,
        parent_id=tri)
    add("Bob's run", datetime(2026, 2, 1, 9), owner="bob")

    detail = client.get(f"/api/campaigns/{campaign['id']}").json()
    names = [a["name"] for a in detail["activities"]]
    # The race day counts in full; legs count through their event; Bob's runs are not here
    assert names == ["First day", "Triathlon", "Shakeout", "Rotterdam", "Bike", "Half"], names
    assert detail["activity_count"] == 6

    # Excluding an activity keeps it listed, marked, but out of the totals
    put(f"/api/campaigns/{campaign['id']}/exclusions/{tri}", status=204)
    put(f"/api/campaigns/{campaign['id']}/exclusions/{tri}", status=204)  # twice is fine
    detail = client.get(f"/api/campaigns/{campaign['id']}").json()
    assert [a["name"] for a in detail["activities"] if a["excluded"]] == ["Triathlon"]
    assert detail["activity_count"] == 5
    delete(f"/api/campaigns/{campaign['id']}/exclusions/{tri}")
    assert client.get(f"/api/campaigns/{campaign['id']}").json()["activity_count"] == 6

    # Moving the dates moves the activities with them
    patch(f"/api/campaigns/{campaign['id']}", {"start_date": "2026-01-04"})
    names = [a["name"] for a in client.get(f"/api/campaigns/{campaign['id']}").json()["activities"]]
    assert names[0] == "Before", names
    patch(f"/api/campaigns/{campaign['id']}", {"end_date": "2026-01-01"}, status=422)
    patch(f"/api/campaigns/{campaign['id']}", {"end_date": "2026-04-19"}, status=422)
    # The end moves with its A goal's date, which cannot go before the start
    patch(f"/api/goals/{goal_id}", {"date": "2026-04-19"})
    assert client.get(f"/api/campaigns/{campaign['id']}").json()["end_date"] == "2026-04-19"
    patch(f"/api/goals/{goal_id}", {"date": "2026-04-12"})
    assert client.get(f"/api/campaigns/{campaign['id']}").json()["end_date"] == "2026-04-12"
    patch(f"/api/goals/{goal_id}", {"date": "2026-01-01"}, status=422)
    patch(f"/api/campaigns/{campaign['id']}", {"name": None}, status=422)

    # A chosen scheme is kept as given, can be replaced and taken away; nonsense is refused
    assert campaign["scheme"] is None
    scheme = {"key": "balanced", "runs_per_week": 4, "peak_weekly_meters": 49500, "ramp": 0.07,
              "hard_build": 1, "hard_peak": 2}
    assert patch(f"/api/campaigns/{campaign['id']}", {"scheme": scheme})["scheme"] == scheme
    detail = client.get(f"/api/campaigns/{campaign['id']}").json()
    assert detail["scheme"] == scheme and detail["name"] == "Road to Rotterdam Marathon", detail
    patch(f"/api/campaigns/{campaign['id']}", {"scheme": {**scheme, "key": "easy"}}, status=422)
    patch(f"/api/campaigns/{campaign['id']}", {"scheme": {**scheme, "ramp": 0.5}}, status=422)
    # A scheme planned by time (cycling) peaks at seconds a week instead of metres, never both
    timed = {**scheme, "peak_weekly_seconds": 27000}
    patch(f"/api/campaigns/{campaign['id']}", {"scheme": timed}, status=422)
    del timed["peak_weekly_meters"]
    assert patch(f"/api/campaigns/{campaign['id']}", {"scheme": timed})["scheme"] == timed
    patch(f"/api/campaigns/{campaign['id']}", {"scheme": scheme})
    patch(f"/api/campaigns/{campaign['id']}", {"name": "Spring"})
    assert client.get(f"/api/campaigns/{campaign['id']}").json()["scheme"] == scheme
    assert patch(f"/api/campaigns/{campaign['id']}", {"scheme": None})["scheme"] is None
    patch(f"/api/campaigns/{campaign['id']}", {"name": "Road to Rotterdam Marathon"})

    # Every campaign has exactly one A goal: another is refused, B and C goals join it
    post("/api/campaigns", {"start_date": "2026-01-05", "end_date": "2026-04-12",
                            "goal_id": goal_id}, status=422)  # it has a campaign already
    post("/api/goals", {"name": "Second A", "date": "2026-03-01",
                        "campaign_id": campaign["id"]}, status=422)
    patch(f"/api/goals/{goal_id}", {"priority": "B"}, status=422)
    patch(f"/api/goals/{goal_id}", {"campaign_id": None}, status=422)
    # A PR goal in a campaign counts efforts in the campaign's period
    pr = post("/api/goals", {"name": "Spring 5K", "kind": "pr", "distance_meters": 5000,
                             "target_seconds": 1260, "priority": "C", "date": "2026-04-01",
                             "campaign_id": campaign["id"]})
    assert pr["result_seconds"] is None and pr["status"] == "missed", pr
    patch(f"/api/goals/{pr['id']}", {"priority": "A"}, status=422)

    # A goal joins only within the period, and only as B or C; the list is ordered by date
    patch(f"/api/goals/{later['id']}", {"campaign_id": campaign["id"]}, status=422)  # September
    half = post("/api/goals", {"name": "Half", "distance_meters": 21097.5, "date": "2026-03-15"})
    patch(f"/api/goals/{half['id']}", {"campaign_id": campaign["id"]}, status=422)  # an A goal
    patch(f"/api/goals/{half['id']}", {"priority": "B", "campaign_id": campaign["id"]})
    # A campaign is of one sport: its A goal's (a trail run counts as a run)
    post("/api/goals", {"name": "Gran fondo", "sport": "cycling", "distance_meters": 120000,
                        "date": "2026-03-20", "priority": "B", "campaign_id": campaign["id"]},
         status=422)
    patch(f"/api/goals/{half['id']}", {"sport": "cycling"}, status=422)
    patch(f"/api/goals/{goal_id}", {"sport": "cycling"}, status=422)  # its B goal runs
    trail = post("/api/goals", {"name": "Trail", "sport": "trail_running", "distance_meters": 25000,
                                "date": "2026-03-22", "priority": "C",
                                "campaign_id": campaign["id"]})
    delete(f"/api/goals/{trail['id']}")
    patch(f"/api/goals/{pr['id']}", {"campaign_id": None})
    listed = client.get("/api/campaigns").json()
    assert [g["name"] for g in listed[0]["goals"]] == ["Half", "Rotterdam Marathon"]
    with Session(engine) as session:
        assert session.get(Goal, pr["id"]).campaign_id is None
    # Once in, a B goal may fall outside the period as dates move
    patch(f"/api/goals/{half['id']}", {"date": "2025-12-01"})
    assert client.get(f"/api/goals/{half['id']}").json()["campaign_id"] == campaign["id"]

    # A triathlon campaign takes a run on the way, a running campaign no triathlon
    olympic = post("/api/goals", {"name": "Tri", "sport": "triathlon", "distance_meters": 51500,
                                  "date": "2026-07-05"})
    tri_campaign = post("/api/campaigns", {"start_date": "2026-05-04", "goal_id": olympic["id"]})
    in_tri = {"date": "2026-06-07", "priority": "B", "campaign_id": tri_campaign["id"]}
    tune_up = post("/api/goals", {"name": "City 10K", "sport": "running",
                                  "distance_meters": 10000, **in_tri})
    post("/api/goals", {"name": "Hike", "sport": "hiking", "distance_meters": 10000, **in_tri},
         status=422)
    patch(f"/api/goals/{olympic['id']}", {"sport": "cycling"}, status=422)  # its B goal runs
    delete(f"/api/campaigns/{tri_campaign['id']}")
    delete(f"/api/goals/{tune_up['id']}")
    delete(f"/api/goals/{olympic['id']}")
    post("/api/goals", {"name": "Tri", "sport": "triathlon", "distance_meters": 51500,
                        "date": "2026-03-20", "priority": "B", "campaign_id": campaign["id"]},
         status=422)

    # A campaign for a PR goal ends on its deadline
    spare = post("/api/goals", {"name": "Spare", "kind": "pr", "distance_meters": 10000,
                                "target_seconds": 2400, "date": "2026-06-01"})
    spare_campaign = post("/api/campaigns", {"start_date": "2026-05-01", "goal_id": spare["id"]})
    assert spare_campaign["end_date"] == "2026-06-01", spare_campaign

    # ── An activity's goals and campaigns ─────────────────────────────────────
    plan = client.get(f"/api/activities/{race}/plan").json()
    assert [g["name"] for g in plan["goals"]] == ["Rotterdam Marathon"], plan
    assert plan["campaigns"] == [{
        "id": campaign["id"], "name": "Road to Rotterdam Marathon", "start_date": "2026-01-04",
        "end_date": "2026-04-12", "week": 15, "weeks": 15, "excluded": False,
    }], plan
    # A leg answers for its event; an excluded event says so
    swim_leg = client.get(f"/api/activities/{tri}/detail").json()["children"][0]["id"]
    put(f"/api/campaigns/{campaign['id']}/exclusions/{tri}", status=204)
    plan = client.get(f"/api/activities/{swim_leg}/plan").json()
    assert plan["goals"] == [] and plan["campaigns"][0]["excluded"], plan
    delete(f"/api/campaigns/{campaign['id']}/exclusions/{tri}")
    # The fastest effort of a reached PR goal; nothing outside any campaign
    plan = client.get(f"/api/activities/{five_k}/plan").json()
    assert {g["name"] for g in plan["goals"]} >= {"Sub-21 5K"} and plan["campaigns"] == [], plan
    # Opening a race that was synced after its goal links them
    late = post("/api/goals", {"name": "Late 10K", "distance_meters": 10000, "date": "2026-05-03"})
    late_race = add("Late 10K", datetime(2026, 5, 3, 9))
    plan = client.get(f"/api/activities/{late_race}/plan").json()
    assert [g["id"] for g in plan["goals"]] == [late["id"]], plan
    # The races list shows the goal a race was run for
    rows = {r["activity"]["id"]: r for r in client.get("/api/races").json()}
    assert rows[race]["goal"]["name"] == "Rotterdam Marathon", rows[race]

    # ── Other accounts ────────────────────────────────────────────────────────
    login("bob")
    assert client.get("/api/goals").json() == []
    assert client.get("/api/campaigns").json() == []
    assert client.get(f"/api/campaigns/{campaign['id']}").status_code == 404
    assert client.get(f"/api/goals/{goal_id}").status_code == 404
    assert client.get(f"/api/activities/{race}/plan").status_code == 404
    assert client.patch(f"/api/goals/{goal_id}", json={"name": "Mine"},
                        headers=origin).status_code == 404
    post("/api/goals", {"name": "Sneaky", "date": "2026-04-12",
                        "campaign_id": campaign["id"]}, status=404)
    bobs = post("/api/goals", {"name": "Bob's race", "date": "2026-04-12"})
    put(f"/api/goals/{bobs['id']}/activity", {"activity_id": race}, status=404)
    post("/api/campaigns", {"start_date": "2026-01-01", "end_date": "2026-02-01",
                            "goal_id": goal_id}, status=400)
    login("alice")

    # ── Friends with the same race ────────────────────────────────────────────
    # Bob's race is on the same day; only a mutual friendship shows it
    assert client.get("/api/goals/friends").json() == []
    with Session(engine) as session:
        session.add(Friend(owner_id=users["alice"], name="Bobby", user_id=users["bob"]))
        session.add(Friend(owner_id=users["alice"], name="Not linked"))
        session.commit()
    assert client.get("/api/goals/friends").json() == []
    with Session(engine) as session:
        session.add(Friend(owner_id=users["bob"], name="Alice", user_id=users["alice"]))
        session.commit()
    shared = client.get("/api/goals/friends").json()
    assert [(s["goal_id"], [f["name"] for f in s["friends"]]) for s in shared] == [
        (goal_id, ["Bobby"])
    ], shared
    # Another distance on that day is another race
    login("bob")
    patch(f"/api/goals/{bobs['id']}", {"distance_meters": 10000})
    login("alice")
    assert client.get("/api/goals/friends").json() == []

    # ── The legs of a multisport race ─────────────────────────────────────────
    legs = [
        {"sport": "swimming", "distance_meters": 500},
        {"sport": "cycling", "distance_meters": 30000},
        {"sport": "running", "distance_meters": 7700},
    ]
    day = datetime(2025, 9, 6, 13)

    def add_event(name, distances, when=day):
        event = add(name, when, distance=sum(distances), sport=SportType.triathlon)
        for i, (sport, distance) in enumerate(
            zip((SportType.swimming, SportType.cycling, SportType.running), distances)
        ):
            add(name, when + timedelta(hours=i), distance=distance, sport=sport, parent_id=event)
        return event

    # Another distance on the day does not count; a swim the watch hardly measured does not matter
    add_event("Sprint", (750, 20000, 5000))
    hofstade = add_event("Hofstade", (56, 29750, 7715))
    tri = post(
        "/api/goals",
        {"name": "Hofstade", "sport": "triathlon", "date": "2025-09-06", "legs": legs},
    )
    assert tri["legs"] == legs and tri["distance_meters"] == 38200, tri
    assert tri["activity_id"] == hofstade, tri
    url = f"/api/goals/{tri['id']}"
    assert client.get(url).json()["legs"] == legs
    # New legs are looked for again, and make another total
    longer = [legs[0], {"sport": "cycling", "distance_meters": 90000}, legs[2]]
    tri = patch(url, {"legs": longer})
    assert tri["distance_meters"] == 98200 and tri["activity_id"] is None, tri
    # Other changes keep them, also from an app that sends the same total without legs
    assert patch(url, {"name": "Long", "distance_meters": 98200})["legs"] == longer
    # ... but another total, or a single sport, makes them wrong
    tri = patch(url, {"distance_meters": 25750})
    assert tri["legs"] is None and tri["distance_meters"] == 25750, tri
    patch(url, {"legs": legs})
    assert patch(url, {"sport": "running"})["legs"] is None
    # An event without legs of its own is compared on its total
    typed = add("Typed", datetime(2025, 6, 1, 9), distance=40000, sport=SportType.triathlon)
    by_hand = post(
        "/api/goals",
        {"name": "Typed", "sport": "triathlon", "date": "2025-06-01", "legs": legs},
    )
    assert by_hand["activity_id"] == typed, by_hand
    for body in (
        {"sport": "running", "legs": legs},
        {"sport": "triathlon", "legs": legs[:1]},
        {"sport": "triathlon", "legs": [legs[0], {"sport": "duathlon", "distance_meters": 1}]},
        {"sport": "triathlon", "legs": [legs[0], {"sport": "running", "distance_meters": 0}]},
    ):
        post("/api/goals", {"name": "x", "date": "2025-09-06", **body}, status=422)

    # ── Deleting ──────────────────────────────────────────────────────────────
    # A deleted campaign leaves its goals; a deleted goal leaves its race marked
    delete(f"/api/campaigns/{campaign['id']}")
    assert client.get(f"/api/goals/{goal_id}").json()["campaign_id"] is None
    assert client.get(f"/api/goals/{later['id']}").json()["campaign_id"] is None
    # Deleting a campaign's A goal deletes the campaign: none is without its goal
    delete(f"/api/goals/{spare['id']}")
    assert client.get(f"/api/campaigns/{spare_campaign['id']}").status_code == 404
    delete(f"/api/goals/{goal_id}")
    assert kind_of(race) == ActivityKind.race
    with Session(engine) as session:
        assert session.exec(select(Goal).where(Goal.id == goal_id)).first() is None

print("ok")
