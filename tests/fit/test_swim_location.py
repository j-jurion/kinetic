"""Where a swim was (pool or open water) and its pool length: read from the FIT file when it is
imported, filled in at startup for swims imported before, and editable by hand."""

import tempfile
import unittest
import uuid
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app.admin import repair
from app.core.models import Activity, SportType
from app.fit import streams
from app.fit.fit_parser import parse_fit_file, swim_details
from app.fit.fit_summary import read_summaries
from tests.samples.fit_samples import write_sessions_fit

LAP_SWIMMING = 17
OPEN_WATER = 18
OWNER = str(uuid.uuid4())


class SwimDetailsTests(unittest.TestCase):
    def test_reads_the_session(self):
        cases = [
            (
                {"sport": "swimming", "sub_sport": "lap_swimming", "pool_length": 25.0},
                ("pool", 25.0),
            ),
            ({"sport": "swimming", "sub_sport": "lap_swimming"}, ("pool", None)),
            ({"sport": "swimming", "sub_sport": "generic", "pool_length": 50.0}, ("pool", 50.0)),
            (
                {"sport": "swimming", "sub_sport": "open_water", "pool_length": 25.0},
                ("open_water", None),
            ),
            ({"sport": "open_water_swimming"}, ("open_water", None)),
            ({"sport": "swimming", "sub_sport": "generic"}, ("unknown", None)),
            ({"sport": "swimming", "pool_length": 0}, ("unknown", None)),
            ({"sport": "running", "pool_length": 25.0}, (None, None)),
        ]
        for session, want in cases:
            with self.subTest(session):
                self.assertEqual(swim_details(session), want)


class ParsingTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def test_pool_and_open_water_swims(self):
        pool = write_sessions_fit(
            self.folder / "pool.fit",
            [("swimming", 0, 1800, 1700)],
            session_fields=[{"sub_sport": LAP_SWIMMING, "pool_length": 25}],
        )
        lake = write_sessions_fit(
            self.folder / "lake.fit",
            [("swimming", 0, 1800, 1800)],
            session_fields=[{"sub_sport": OPEN_WATER}],
        )
        run = write_sessions_fit(self.folder / "run.fit", [("running", 0, 1800, 1800)])
        activity = parse_fit_file(pool)[0]
        self.assertEqual((activity.swim_location, activity.pool_length_meters), ("pool", 25.0))
        activity = parse_fit_file(lake)[0]
        self.assertEqual(
            (activity.swim_location, activity.pool_length_meters), ("open_water", None)
        )
        activity = parse_fit_file(run)[0]
        self.assertEqual((activity.swim_location, activity.pool_length_meters), (None, None))

    def test_the_swim_leg_of_a_triathlon(self):
        fit = write_sessions_fit(
            self.folder / "tri.fit",
            [
                ("swimming", 0, 1500, 1500),
                ("transition", 1500, 90, 90),
                ("cycling", 1590, 3600, 3600),
                ("transition", 5190, 60, 60),
                ("running", 5250, 2400, 2400),
            ],
            multisport_profile=True,
            session_fields=[{"sub_sport": OPEN_WATER}, {}, {}, {}, {}],
        )
        event, _, _, legs = parse_fit_file(fit)
        self.assertIsNone(event.swim_location)
        locations = {leg.sport: leg.swim_location for leg, _, _ in legs}
        self.assertEqual(
            locations,
            {SportType.swimming: "open_water", SportType.cycling: None, SportType.running: None},
        )

    def test_the_quick_reader_gives_the_pool_length(self):
        fit = write_sessions_fit(
            self.folder / "pool.fit",
            [("swimming", 0, 1800, 1700)],
            session_fields=[{"sub_sport": LAP_SWIMMING, "pool_length": 50}],
        )
        sessions, _ = read_summaries(fit.read_bytes())
        self.assertEqual(sessions[0]["pool_length"], 50.0)
        self.assertEqual(swim_details(sessions[0]), ("pool", 50.0))


class RepairTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
        )
        SQLModel.metadata.create_all(self.engine)
        self.addCleanup(self.engine.dispose)
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.uploads = Path(folder.name)
        for patcher in (
            patch.object(repair, "engine", self.engine),
            patch.object(streams, "UPLOAD_DIR", self.uploads),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)

    def add(self, **fields) -> int:
        with Session(self.engine) as session:
            activity = Activity(
                owner_id=OWNER,
                name="Swim",
                date=datetime(2026, 5, 10, 11),
                duration_seconds=1800,
                **fields,
            )
            session.add(activity)
            session.commit()
            return activity.id

    def get(self, activity_id: int) -> Activity:
        with Session(self.engine) as session:
            return session.get(Activity, activity_id)

    def test_fills_in_swims_imported_before(self):
        pool_fit = write_sessions_fit(
            self.uploads / "pool.fit",
            [("swimming", 0, 1800, 1700)],
            session_fields=[{"sub_sport": LAP_SWIMMING, "pool_length": 25}],
        )
        tri_fit = write_sessions_fit(
            self.uploads / "tri.fit",
            [
                ("swimming", 0, 1500, 1500),
                ("transition", 1500, 90, 90),
                ("running", 1590, 2400, 2400),
            ],
            multisport_profile=True,
            session_fields=[{"sub_sport": OPEN_WATER}, {}, {}],
        )
        plain_fit = write_sessions_fit(self.uploads / "strava.fit", [("swimming", 0, 1800, 1800)])
        pool = self.add(sport=SportType.swimming, fit_file_path=str(pool_fit))
        event = self.add(sport=SportType.triathlon, fit_file_path=str(tri_fit))
        leg = self.add(sport=SportType.swimming, fit_file_path=str(tri_fit), parent_id=event)
        plain = self.add(sport=SportType.swimming, fit_file_path=str(plain_fit))
        no_file = self.add(sport=SportType.swimming, fit_file_path="gone.fit")
        done = self.add(sport=SportType.swimming, swim_location="open_water")
        run = self.add(sport=SportType.running)

        self.assertEqual(repair.repair_swim_locations(), 4)
        self.assertEqual(
            (self.get(pool).swim_location, self.get(pool).pool_length_meters), ("pool", 25.0)
        )
        self.assertEqual(self.get(leg).swim_location, "open_water")
        self.assertIsNone(self.get(event).swim_location)
        self.assertEqual(self.get(plain).swim_location, "unknown")
        self.assertEqual(self.get(no_file).swim_location, "unknown")
        self.assertEqual(self.get(done).swim_location, "open_water")
        self.assertIsNone(self.get(run).swim_location)
        # Each swim is looked at once
        self.assertEqual(repair.repair_swim_locations(), 0)


if __name__ == "__main__":
    unittest.main()
