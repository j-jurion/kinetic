"""A FIT file is decoded once per import, and the decoded data is shared safely."""

import copy
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

import fitparse
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

from app.core.models import ActivityMetrics
from app.core.ownership import current_owner
from app.fit import streams
from app.fit.fit_decode import read_fit
from app.fit.fit_parser import parse_fit_file
from app.integrations import garmin_sync
from app.training import metrics
from tests.samples.fit_samples import write_sample_run


class DecodeOnceTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def test_an_import_with_its_metrics_decodes_the_file_once(self):
        engine = create_engine(
            "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
        )
        SQLModel.metadata.create_all(engine)
        self.addCleanup(engine.dispose)
        content = write_sample_run(self.folder / "run.fit").read_bytes()
        token = current_owner.set(str(uuid.uuid4()))
        self.addCleanup(current_owner.reset, token)
        with (
            patch.object(garmin_sync, "engine", engine),
            patch.object(metrics, "engine", engine),
            patch.object(garmin_sync, "UPLOAD_DIR", self.folder / "uploads"),
            patch.object(streams, "UPLOAD_DIR", self.folder / "uploads"),
            patch.object(fitparse, "FitFile", wraps=fitparse.FitFile) as opened,
        ):
            activity_id = garmin_sync.import_fit_bytes(content)
        self.assertEqual(opened.call_count, 1)
        with Session(engine) as session:
            stored = session.exec(select(ActivityMetrics)).one()
        self.assertEqual(stored.activity_id, activity_id)
        self.assertTrue(stored.has_fit)
        self.assertGreater(stored.moving_seconds, 0)

    def test_removing_distance_jumps_leaves_the_shared_records_alone(self):
        # Manufacturer 255 marks a file Kinetic converted, whose jumps the importer removes
        fit = write_sample_run(self.folder / "run.fit", manufacturer=255, jumps={1000: 900.0})
        self.assertTrue(read_fit(fit).written_by_kinetic)
        before = copy.deepcopy(read_fit(fit).records)
        with patch("app.fit.fit_parser._remove_distance_jumps") as remove:
            parse_fit_file(fit)
        remove.assert_called_once()
        parse_fit_file(fit)
        self.assertEqual(read_fit(fit).records, before)


if __name__ == "__main__":
    unittest.main()
