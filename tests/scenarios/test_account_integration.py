import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


class AccountIntegrationTests(unittest.TestCase):
    def test_accounts_and_private_activities(self):
        self._run_scenario("account_scenario.py")

    def test_friend_requests(self):
        self._run_scenario("friends_scenario.py")

    def test_activities_done_together(self):
        self._run_scenario("together_scenario.py")

    def test_account_deletion(self):
        self._run_scenario("account_deletion_scenario.py")

    def test_route_shapes_streams_cache_and_paging(self):
        self._run_scenario("performance_scenario.py")

    def test_deleting_activities_removes_unused_files(self):
        self._run_scenario("file_cleanup_scenario.py")

    def test_races_measured_short_count_for_their_distance(self):
        self._run_scenario("race_efforts_scenario.py")

    def test_goals_and_campaigns(self):
        self._run_scenario("goals_scenario.py")

    def test_activity_badges(self):
        self._run_scenario("badges_scenario.py")

    def test_cycling_power_records(self):
        self._run_scenario("power_records_scenario.py")

    def test_uploading_fit_gpx_and_tcx_files(self):
        self._run_scenario("upload_scenario.py")

    def test_exporting_all_data(self):
        self._run_scenario("export_scenario.py")

    def test_merging_mywhoosh_rides(self):
        self._run_scenario("mywhoosh_scenario.py")

    def _run_scenario(self, script: str):
        root = Path(__file__).resolve().parents[2]
        env = os.environ.copy()
        env.update(
            {
                "PYTHONPATH": str(root),
                "KINETIC_PUBLIC_ORIGIN": "http://localhost:5173",
                "KINETIC_ALLOW_INSECURE_HTTP": "1",
            }
        )
        with tempfile.TemporaryDirectory() as workdir:
            result = subprocess.run(
                [sys.executable, str(root / "tests" / "scenarios" / script)],
                cwd=workdir,
                env=env,
                text=True,
                capture_output=True,
                timeout=60,
            )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
