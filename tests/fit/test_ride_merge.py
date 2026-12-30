import unittest

from garmin_fit_sdk import Decoder, Stream

from app.fit.fit_wire import FitError, parse, serialize
from app.fit.ride_merge import merge, ride_details, when
from tests.samples import ride_samples as samples

ROWS = samples.ride(900)


def decode(data):
    messages, errors = Decoder(Stream.from_byte_array(bytearray(data))).read()
    assert not errors, errors
    return messages


def records(data):
    start = samples.FIT_EPOCH + samples.START
    return {int(r["timestamp"].timestamp()) - start: r for r in decode(data)["record_mesgs"]}


class RideMergeTests(unittest.TestCase):
    def test_clocks_are_matched_and_each_value_comes_from_the_best_source(self):
        for error in (0, 7, -117):
            with self.subTest(error=error):
                whoosh = samples.mywhoosh(ROWS, 45, 870, error)
                data, report = merge(whoosh, samples.garmin(ROWS, 0, 900))
                self.assertEqual(report.offset, -error)
                recs = records(data)
                self.assertEqual(len(recs), 900)
                for t in (45, 500, 869):
                    self.assertEqual(recs[t]["power"], ROWS[t]["power"])
                    self.assertEqual(recs[t]["heart_rate"], ROWS[t]["hr"])
                    self.assertEqual(recs[t]["temperature"], 21)
                    self.assertEqual(recs[t][107], t % 7)  # undocumented field of the watch
                self.assertNotIn("power", recs[10])

    def test_totals_are_rebuilt_and_the_watch_metrics_kept(self):
        data, _ = merge(samples.mywhoosh(ROWS, 0, 900), samples.garmin(ROWS, 0, 900))
        session = decode(data)["session_mesgs"][0]
        powers = [r["power"] for r in ROWS]
        self.assertEqual(session["avg_power"], round(sum(powers) / 900))
        self.assertEqual(session["max_power"], max(powers))
        self.assertEqual(session["total_training_effect"], 3.2)
        self.assertEqual(session["total_calories"], 310)
        self.assertEqual(session["sub_sport"], "virtual_activity")
        self.assertEqual(session["start_time"], when(samples.START))

    def test_a_forgotten_watch_pause_is_ignored(self):
        watch = samples.garmin(ROWS, 0, 900, pause=(300, 400))
        data, _ = merge(samples.mywhoosh(ROWS, 0, 900), watch)
        self.assertEqual(decode(data)["session_mesgs"][0]["total_timer_time"], 899)

    def test_a_heart_rate_of_zero_is_no_reading(self):
        whoosh = samples.mywhoosh([dict(r, hr=0) for r in ROWS], 0, 900)
        data, report = merge(whoosh, samples.garmin(ROWS, 100, 800, step=15))
        self.assertTrue(report.warnings)  # nothing to match the clocks on
        with_rate = {t for t, r in records(data).items() if "heart_rate" in r}
        self.assertEqual(with_rate, set(range(100, 800, 15)))

    def test_the_details_of_the_ride_are_kept(self):
        whoosh = samples.mywhoosh(ROWS, 0, 900)
        data, _ = merge(whoosh, samples.garmin(ROWS, 0, 900))
        self.assertEqual(ride_details(whoosh), {"Title": "Mock Loop", "UUID": "1_=A"})
        self.assertEqual(ride_details(data), ride_details(whoosh))

    def test_files_that_do_not_belong_together_are_refused(self):
        whoosh = samples.mywhoosh(ROWS, 0, 900)
        with self.assertRaises(FitError):
            merge(whoosh, samples.garmin(ROWS, 0, 900, sport=1))
        with self.assertRaises(FitError):
            merge(samples.mywhoosh(ROWS, 0, 900, 40 * 3600), samples.garmin(ROWS, 0, 900))
        with self.assertRaises(FitError):
            merge(whoosh[:-20], samples.garmin(ROWS, 0, 900))

    def test_an_untouched_file_survives_a_round_trip(self):
        messages = parse(samples.garmin(ROWS, 0, 900))
        again = parse(serialize(messages))
        self.assertEqual(
            [(m.definition, m.data) for m in again], [(m.definition, m.data) for m in messages]
        )


if __name__ == "__main__":
    unittest.main()
