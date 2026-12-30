"""Merging a MyWhoosh recording into the watch's recording of the same ride.

The watch's file is the base: every message in it is kept, and only the fields MyWhoosh knows
better (power, cadence, speed, distance, route, altitude) are replaced. Heart rate stays the
watch's, with its longer gaps filled from MyWhoosh. The clocks of the two devices are matched
on a signal both recorded.
"""

from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

import numpy as np
from garmin_fit_sdk import Decoder, Stream

from app.fit.fit_wire import (
    NAMES,
    TIMESTAMP,
    FitError,
    get,
    new_message,
    parse,
    put,
    put_existing,
    serialize,
)

SPORT, SESSION, LAP, RECORD, EVENT, ACTIVITY, ZONES = 12, 18, 19, 20, 21, 34, 216
FILE_ID, DEVELOPER_DATA_ID, FIELD_DESCRIPTION = 0, 207, 206
VIRTUAL = 58  # sub_sport virtual_activity
MAX_FILL = 3  # interpolate MyWhoosh values over at most this many seconds
MAX_HR_FILL = 10  # the watch may record less often than once a second
MIN_CORRELATION = 0.8
SEARCH = 300  # seconds of clock error to search either way
CHANNELS = (
    "position_lat",
    "position_long",
    "altitude",
    "distance",
    "speed",
    "power",
    "cadence",
    "heart_rate",
)
ENHANCED = {"altitude": "enhanced_altitude", "speed": "enhanced_speed"}


@dataclass
class Report:
    lines: list = field(default_factory=list)
    warnings: list = field(default_factory=list)
    offset: int = 0

    def __str__(self):
        return "\n".join(self.lines + [f"WARNING: {w}" for w in self.warnings])


def when(ts):
    return datetime(1989, 12, 31, tzinfo=timezone.utc) + timedelta(seconds=ts)


def channel(msg, name):
    if name in ENHANCED:
        value = get(msg, ENHANCED[name])
        if value is not None:
            return value
    return get(msg, name)


def read_series(messages):
    """{channel: {timestamp: value}} for all record messages."""
    series = {c: {} for c in CHANNELS}
    for m in messages:
        if m.num == RECORD and m.raw(TIMESTAMP) is not None:
            for c in CHANNELS:
                value = channel(m, c)
                if value is not None:
                    series[c][m.raw(TIMESTAMP)] = value
    lat, lon = series["position_lat"], series["position_long"]
    for t in [t for t in lat if lat[t] == 0 and lon.get(t) == 0]:
        del lat[t], lon[t]  # 0,0 means "no position"
    # A heart rate of 0 means "no reading", e.g. no sensor connected to MyWhoosh.
    series["heart_rate"] = {t: v for t, v in series["heart_rate"].items() if v}
    return series


def fill(series, max_gap):
    """Linearly fill gaps of up to max_gap seconds between samples."""
    out, times = dict(series), sorted(series)
    for a, b in zip(times, times[1:]):
        if 1 < b - a <= max_gap:
            for t in range(a + 1, b):
                out[t] = series[a] + (series[b] - series[a]) * (t - a) / (b - a)
    return out


def bounds(messages, label):
    times = [m.raw(TIMESTAMP) for m in messages if m.num == RECORD and m.raw(TIMESTAMP) is not None]
    if len(times) < 2:
        raise FitError(f"The {label} file has no recorded samples")
    return min(times), max(times)


# --- clock alignment -------------------------------------------------------


def correlations(a, b, base):
    """Pearson r of a(t) against b(t - lag) for each lag around base."""
    a, b = fill(a, MAX_HR_FILL), fill(b, MAX_HR_FILL)
    t0, b0 = min(a), min(b)
    xs = np.full(max(a) - t0 + 1, np.nan)
    ys = np.full(max(b) - b0 + 1, np.nan)
    for t, v in a.items():
        xs[t - t0] = v
    for t, v in b.items():
        ys[t - b0] = v
    need = max(120, 0.5 * min(len(a), len(b)))
    result = {}
    for lag in range(base - SEARCH, base + SEARCH + 1):
        shift = b0 + lag - t0
        lo, hi = max(0, shift), min(len(xs), shift + len(ys))
        if hi - lo < need:
            continue
        x, y = xs[lo:hi], ys[lo - shift : hi - shift]
        ok = ~(np.isnan(x) | np.isnan(y))
        if ok.sum() < need or x[ok].std() < 1e-6 or y[ok].std() < 1e-6:
            continue
        result[lag] = float(np.corrcoef(x[ok], y[ok])[0, 1])
    return result


def overlap(g, w, offset):
    return min(g[1], w[1] + offset) - max(g[0], w[0] + offset)


def align(garmin, whoosh, g, w, report):
    """Seconds to add to MyWhoosh timestamps to match the watch."""
    shorter = min(g[1] - g[0], w[1] - w[0])
    base = 0
    if overlap(g, w, 0) < shorter / 2:
        base = round((g[0] - w[0]) / 1800) * 1800  # clock stored as local time?
        if abs(base) > 14 * 3600 or overlap(g, w, base) < shorter / 2:
            raise FitError(
                f"These rides do not overlap: Garmin {when(g[0]):%Y-%m-%d %H:%M}, "
                f"MyWhoosh {when(w[0]):%Y-%m-%d %H:%M} (UTC)"
            )
    for name in ("power", "cadence", "heart_rate"):
        if not garmin[name] or not whoosh[name]:
            continue
        scores = correlations(garmin[name], whoosh[name], base)
        if not scores:
            continue
        best = max(scores, key=scores.get)
        if scores[best] < MIN_CORRELATION:
            continue
        rivals = [r for lag, r in scores.items() if abs(lag - best) > 30]
        if abs(best - base) == SEARCH or rivals and max(rivals) > scores[best] - 0.02:
            continue
        report.lines.append(
            f"Clock offset: {best:+d} s, matched on {name} (r = {scores[best]:.3f})"
        )
        return best
    if base:
        raise FitError(
            f"The clocks seem to differ by about {base / 3600:g} h, but no shared "
            "signal confirms it"
        )
    report.lines.append("Clock offset: 0 s")
    report.warnings.append(
        "No shared signal could confirm the clock offset; the timestamps were trusted as they are"
    )
    return 0


# --- timeline --------------------------------------------------------------


def timer_pauses(messages, end):
    """[(stop_msg, start_msg, stop_ts, start_ts)] for mid-ride pauses."""
    pauses, stop = [], None
    events = [m for m in messages if m.num == EVENT and get(m, "event") == 0]
    for m in sorted(events, key=lambda m: m.raw(TIMESTAMP)):
        kind = get(m, "event_type")
        if kind in (1, 4) and stop is None:
            stop = m
        elif kind == 0 and stop is not None:
            if m.raw(TIMESTAMP) > stop.raw(TIMESTAMP):
                pauses.append((stop, m, stop.raw(TIMESTAMP), m.raw(TIMESTAMP)))
            stop = None
    return pauses


def merge_distance(times, whoosh, garmin):
    """One rising distance: MyWhoosh while it ran, the watch's own before and after."""
    out, total = {}, 0.0
    source = whoosh or garmin
    if not source:
        return out
    first, last = min(source), max(source)
    prev_w = prev_g = None
    for t in times:
        w, g = source.get(t), garmin.get(t)
        if first <= t <= last:
            if w is not None:
                total += (
                    max(0.0, w - prev_w) if prev_w is not None else (w if prev_g is None else 0)
                )
                prev_w = w
        elif g is not None and prev_g is not None:
            total += max(0.0, g - prev_g)
        if g is not None:
            prev_g = g
        out[t] = total
    return out


def choose(times, primary, secondary):
    return {
        t: primary[t] if t in primary else secondary[t]
        for t in times
        if t in primary or t in secondary
    }


# --- summaries -------------------------------------------------------------


class Ride:
    """The merged samples, with statistics over any time range."""

    def __init__(self, series, times, paused):
        self.s, self.times, self.paused = series, times, paused

    def timer(self, a, b):
        return (b - a) - sum(max(0, min(b, y) - max(a, x)) for x, y in self.paused)

    def values(self, name, a, b, final):
        s = self.s[name]
        return [(t, s[t]) for t in self.times if t in s and a <= t and (t < b or final and t == b)]

    def stats(self, a, b, final):
        out = {}
        timer = self.timer(a, b)
        dist = self.values("distance", a, b, True)
        if dist:
            out["total_distance"] = dist[-1][1] - dist[0][1]
            if a == self.times[0]:
                out["total_distance"] = dist[-1][1]
            if timer > 0:
                out["avg_speed"] = out["total_distance"] / timer
        speed = self.values("speed", a, b, final)
        if speed:
            out["max_speed"] = max(v for _, v in speed)
        hr = [v for _, v in self.values("heart_rate", a, b, final)]
        if hr:
            out.update(avg_heart_rate=np.mean(hr), max_heart_rate=max(hr), min_heart_rate=min(hr))
        cad = self.values("cadence", a, b, final)
        if any(v for _, v in cad):
            out["avg_cadence"] = np.mean([v for _, v in cad if v])
            out["max_cadence"] = max(v for _, v in cad)
            out["total_cycles"] = self._integral(cad) / 60
        power = self.values("power", a, b, final)
        if power:
            out["avg_power"] = np.mean([v for _, v in power])
            out["max_power"] = max(v for _, v in power)
            out["total_work"] = self._integral(power)
            np_ = self._normalized(power)
            if np_ is not None:
                out["normalized_power"] = np_
        alt = [v for _, v in self.values("altitude", a, b, final)]
        if alt:
            steps = np.diff(alt)
            out.update(
                avg_altitude=np.mean(alt),
                min_altitude=min(alt),
                max_altitude=max(alt),
                total_ascent=steps[steps > 0].sum(),
                total_descent=-steps[steps < 0].sum(),
            )
        lat = self.values("position_lat", a, b, final)
        lon = self.values("position_long", a, b, final)
        if lat and lon:
            la, lo = [v for _, v in lat], [v for _, v in lon]
            out.update(
                start_position_lat=la[0],
                start_position_long=lo[0],
                end_position_lat=la[-1],
                end_position_long=lo[-1],
                nec_lat=max(la),
                nec_long=max(lo),
                swc_lat=min(la),
                swc_long=min(lo),
            )
        return out

    @staticmethod
    def _integral(samples):
        ts = [t for t, _ in samples] + [samples[-1][0] + 1]
        return sum(v * min(ts[i + 1] - ts[i], MAX_HR_FILL) for i, (_, v) in enumerate(samples))

    @staticmethod
    def _normalized(samples):
        s = fill(dict(samples), MAX_HR_FILL)
        watts = np.array([s[t] for t in sorted(s)], dtype=float)
        if len(watts) < 30:
            return None
        rolling = np.convolve(watts, np.ones(30) / 30, "valid")
        return float(np.mean(rolling**4) ** 0.25)

    def zone_times(self, name, highs, a, b, count):
        samples = self.values(name, a, b, True)
        zones = [0.0] * count
        for i, (t, v) in enumerate(samples):
            dt = min(samples[i + 1][0] - t, MAX_HR_FILL) if i + 1 < len(samples) else 0
            zones[min(sum(v > h for h in highs), count - 1)] += dt
        return zones


ALIASES = {
    "avg_speed": "enhanced_avg_speed",
    "max_speed": "enhanced_max_speed",
    "avg_altitude": "enhanced_avg_altitude",
    "min_altitude": "enhanced_min_altitude",
    "max_altitude": "enhanced_max_altitude",
}
ALWAYS = {"min_heart_rate", "avg_altitude", "min_altitude"}


def write_stats(msg, stats, elapsed, timer):
    put(msg, "total_elapsed_time", elapsed)
    put(msg, "total_timer_time", timer)
    for name, value in stats.items():
        if name in ALIASES:
            put(msg, ALIASES[name], value)
            put_existing(msg, name, value)
        elif name in ALWAYS:
            put_existing(msg, name, value)
        elif name in NAMES[msg.num]:
            put(msg, name, value)


def only(messages, num, label):
    found = [m for m in messages if m.num == num]
    if len(found) != 1:
        raise FitError(
            f"Expected one session in the {label} file, found {len(found)}"
            if num == SESSION
            else f"Expected one message {num} in the {label} file"
        )
    return found[0]


# --- MyWhoosh's custom fields (track name, route id, ...) -------------------


def ride_details(data: bytes) -> dict[str, str]:
    """The texts MyWhoosh stored about the ride, e.g. its ``Title`` and its unique ``UUID``."""
    decoded, _ = Decoder(Stream.from_byte_array(bytearray(data))).read()
    names = {f["key"]: f.get("field_name") for f in decoded.get("field_description_mesgs", [])}
    details = {}
    for session in decoded.get("session_mesgs", []):
        for key, value in session.get("developer_fields", {}).items():
            name = names.get(key)
            if isinstance(name, str) and isinstance(value, str) and value.strip():
                details.setdefault(name, value.strip())
    return details


def developer_setup(whoosh, garmin):
    """Definitions to add for MyWhoosh's fields, renumbered to avoid the watch's own.

    Returns (messages, {MyWhoosh developer index: new index}).
    """
    index_field = {DEVELOPER_DATA_ID: 3, FIELD_DESCRIPTION: 0}
    used = {m.raw(3) for m in garmin if m.num == DEVELOPER_DATA_ID}
    messages, renumber = [], {}
    for m in whoosh:
        if m.num == DEVELOPER_DATA_ID and m.raw(3) is not None:
            free = next(i for i in range(255) if i not in used)
            renumber[m.raw(3)] = free
            used.add(free)
    for m in whoosh:
        if m.num in index_field and m.raw(index_field[m.num]) in renumber:
            m = m.copy()
            m.set_raw(index_field[m.num], renumber[m.raw(index_field[m.num])], 0x02)
            messages.append(m)
    return messages, renumber


def copy_dev_fields(source, target, renumber):
    if source.definition.endian != target.definition.endian:
        return
    for num, index, packed in source.dev_bytes():
        if index in renumber:
            target.add_dev_field(num, renumber[index], packed)


# --- the merge -------------------------------------------------------------


def merge(whoosh_bytes: bytes, garmin_bytes: bytes) -> tuple[bytes, Report]:
    """The merged file, and a report of how it was made. Raises FitError when they do not fit."""
    report = Report()
    whoosh = parse(whoosh_bytes)
    original = parse(garmin_bytes)
    base = [m.copy() for m in original]
    session, activity = only(base, SESSION, "Garmin"), only(base, ACTIVITY, "Garmin")
    w_session = next((m for m in whoosh if m.num == SESSION), None)
    sports = get(session, "sport"), get(w_session, "sport") if w_session else None
    if sports[1] is not None and sports[0] != sports[1]:
        raise FitError(f"The files are different sports (Garmin {sports[0]}, MyWhoosh {sports[1]})")

    g, w = read_series(base), read_series(whoosh)
    g_span, w_span = bounds(base, "Garmin"), bounds(whoosh, "MyWhoosh")
    offset = align(g, w, g_span, w_span, report)
    report.offset = offset
    w = {c: {t + offset: v for t, v in s.items()} for c, s in w.items()}
    w_records = {}
    for m in whoosh:
        if m.num == RECORD and m.raw(TIMESTAMP) is not None:
            w_records.setdefault(m.raw(TIMESTAMP) + offset, m)
    w_span = (w_span[0] + offset, w_span[1] + offset)

    # A watch pause is ignored when MyWhoosh shows riding through most of it.
    paused, ignored = [], set()
    for stop, start, a, b in timer_pauses(base, g_span[1]):
        riding = sum(
            1 for t in range(a, b) if w["power"].get(t, 0) > 0 or w["speed"].get(t, 0) > 0.5
        )
        if riding * 2 >= b - a:
            ignored |= {id(stop), id(start)}
            report.lines.append(f"Watch pause of {b - a} s ignored: MyWhoosh shows riding")
        else:
            paused.append((a, b))

    def in_pause(t):
        return any(a < t < b for a, b in paused)

    g_times = {m.raw(TIMESTAMP) for m in base if m.num == RECORD}
    extra = sorted(t for t in w_records if t not in g_times and not in_pause(t))
    times = sorted(t for t in g_times | set(extra) if t is not None)
    start, end = min(times[0], g_span[0]), max(times[-1], g_span[1])

    # Pick a source for every channel.
    wf = {c: fill(s, MAX_FILL) for c, s in w.items()}
    gf = {c: fill(s, MAX_HR_FILL) for c, s in g.items()}
    merged = {c: choose(times, wf[c], gf[c]) for c in ("power", "cadence", "speed")}
    hr_order = (gf, wf)
    merged["heart_rate"] = choose(times, hr_order[0]["heart_rate"], hr_order[1]["heart_rate"])
    # Never mix a virtual route with the real location or barometer.
    for c in ("position_lat", "position_long", "altitude"):
        merged[c] = choose(times, wf[c] or gf[c], {})
    merged["distance"] = merge_distance(times, wf["distance"], gf["distance"])
    label = {id(wf): "MyWhoosh", id(gf): "Garmin"}
    for c in CHANNELS:
        have = [t for t in times if t in merged[c]]
        if not have:
            report.lines.append(f"  {c:<14} no data")
            continue
        first, second = hr_order if c == "heart_rate" else (wf, gf)
        used = Counter(
            label[id(first)] if t in first[c] else label[id(second)]
            for t in have
            if t in first[c] or t in second[c]
        )
        report.lines.append(
            f"  {c:<14} {len(have) / len(times):6.1%}  "
            + ", ".join(f"{k} {v}" for k, v in used.most_common())
        )

    ride = Ride(merged, times, paused)
    acc_power, running = {}, 0.0
    for t in times:
        running += merged["power"].get(t, 0)
        acc_power[t] = running

    dev_messages, renumber = developer_setup(whoosh, base)
    if w_session:
        copy_dev_fields(w_session, session, renumber)

    known = {NAMES[RECORD][n][0] for c in CHANNELS for n in (c, ENHANCED.get(c, c))} | {TIMESTAMP}

    def update_record(m, t):
        for c in CHANNELS:
            value = merged[c].get(t)
            name = ENHANCED.get(c, c)
            if value is not None:
                put(m, name, value)
            else:
                put_existing(m, name, None)
            if name != c:
                put_existing(m, c, value)
        if t in wf["cadence"]:
            put_existing(m, "fractional_cadence", None)
        if wf["power"]:
            put_existing(m, "accumulated_power", acc_power[t])
        source = w_records.get(t)
        if source:  # any other field only MyWhoosh recorded, e.g. grade
            pos = 0
            for num, size, bt in source.definition.fields:
                if (
                    num not in known
                    and source.raw(num) is not None
                    and m.raw(num) is None
                    and not m.has(num)
                    and source.definition.endian == m.definition.endian
                ):
                    m.set_bytes(num, source.data[pos : pos + size], bt)
                pos += size
            copy_dev_fields(source, m, renumber)
        return m

    def inserted(t):
        m = new_message(RECORD)
        m.set_raw(TIMESTAMP, t, 0x86)
        return update_record(m, t)

    # Rebuild the message stream, slotting MyWhoosh-only seconds in by time.
    out, queue = [], list(extra)
    last_record = max(i for i, m in enumerate(base) if m.num == RECORD)
    timer = [m for m in base if m.num == EVENT and get(m, "event") == 0]
    if timer:
        timer.sort(key=lambda m: m.raw(TIMESTAMP))
        if get(timer[0], "event_type") == 0 and timer[0].raw(TIMESTAMP) > start:
            put(timer[0], "timestamp", start)
        if get(timer[-1], "event_type") in (1, 4) and timer[-1].raw(TIMESTAMP) < end:
            put(timer[-1], "timestamp", end)
    for i, m in enumerate(base):
        if id(m) in ignored:
            continue
        if m.num == RECORD:
            t = m.raw(TIMESTAMP)
            while t is not None and queue and queue[0] < t:
                out.append(inserted(queue.pop(0)))
            out.append(update_record(m, t) if t is not None else m)
            if i == last_record:
                out.extend(inserted(t) for t in queue)
                queue = []
        else:
            out.append(m)

    # Laps.
    lap_messages = sorted((m for m in out if m.num == LAP), key=lambda m: get(m, "start_time"))
    spans = {}
    for i, m in enumerate(lap_messages):
        # Watches may stamp every lap with the activity's start, so a lap's end
        # comes from the next lap's start, never from its own timestamp.
        final = i == len(lap_messages) - 1
        a = start if i == 0 else get(m, "start_time")
        b = end if final else get(lap_messages[i + 1], "start_time")
        put(m, "timestamp", b)
        put(m, "start_time", a)
        spans[LAP, get(m, "message_index") if m.has(254) else i] = (a, b)
        write_stats(m, ride.stats(a, b, final), b - a, ride.timer(a, b))

    # Session and activity totals.
    stats = ride.stats(start, end, True)
    if w_session and wf["altitude"]:
        for name in ("total_ascent", "total_descent"):
            if get(w_session, name) is not None:
                stats[name] = get(w_session, name)
    write_stats(session, stats, end - start, ride.timer(start, end))
    put(session, "start_time", start)
    put(session, "timestamp", max(end, session.raw(TIMESTAMP)))
    if not get(session, "total_calories") and w_session and get(w_session, "total_calories"):
        put(session, "total_calories", get(w_session, "total_calories"))
    ftp, np_ = get(session, "threshold_power"), stats.get("normalized_power")
    if ftp and np_:
        factor = np_ / ftp
        put(session, "intensity_factor", factor)
        put(session, "training_stress_score", ride.timer(start, end) * np_ * factor / (ftp * 36))
    else:
        put_existing(session, "intensity_factor", None)
        put_existing(session, "training_stress_score", None)
    if wf["position_lat"]:
        put(session, "sub_sport", VIRTUAL)
        for m in out:
            if m.num == SPORT:
                put_existing(m, "sub_sport", VIRTUAL)
            elif m.num == LAP:
                put_existing(m, "sub_sport", VIRTUAL)
    old = activity.raw(TIMESTAMP)
    put(activity, "timestamp", max(end, old))
    local = get(activity, "local_timestamp")
    if local is not None:
        put(activity, "local_timestamp", local + max(end, old) - old)
    put(activity, "total_timer_time", ride.timer(start, end))

    # Zone times: the watch's power zones are empty or stale once power is replaced.
    spans[SESSION, 0] = (start, end)
    highs = {}
    for m in out:
        if m.num == ZONES:
            for key in ("power_zone_high_boundary", "hr_zone_high_boundary"):
                values = [v for v in m.raw_list(NAMES[ZONES][key][0]) if v is not None]
                if values and (key not in highs or get(m, "reference_mesg") == SESSION):
                    highs[key] = values
    hr_changed = any(
        merged["heart_rate"][t] != gf["heart_rate"].get(t) for t in merged["heart_rate"]
    )
    for m in out:
        span = (
            spans.get((get(m, "reference_mesg"), get(m, "reference_index") or 0))
            if m.num == ZONES
            else None
        )
        if not span:
            continue
        for name, target, key, wanted in (
            ("power", "time_in_power_zone", "power_zone_high_boundary", bool(wf["power"])),
            ("heart_rate", "time_in_hr_zone", "hr_zone_high_boundary", hr_changed),
        ):
            count = len(m.raw_list(NAMES[ZONES][target][0]))
            if wanted and count and key in highs:
                put(m, target, ride.zone_times(name, highs[key], *span, count))

    # Definitions must come before the first message that uses them.
    at = 1 + max((i for i, m in enumerate(out) if m.num in (FILE_ID, 49)), default=-1)
    first_use = next((i for i, m in enumerate(out) if m.definition.dev_fields), len(out))
    at = min(at, first_use)
    out[at:at] = dev_messages
    if len(w_records) < sum(m.num == RECORD for m in whoosh):
        report.warnings.append("MyWhoosh has several samples in one second; the first was used")
    if any(m.num in (312, 313) for m in out):
        report.warnings.append("The watch's split messages were kept with their original totals")

    data = serialize(out)
    validate(
        data,
        original,
        ignored_count=len(ignored),
        records=len(times),
        distance=stats.get("total_distance"),
    )
    report.lines += [
        f"Ride: {when(start):%Y-%m-%d %H:%M:%S} UTC, {timedelta(seconds=end - start)}, "
        f"{len(times)} samples ({len(extra)} only in MyWhoosh)",
        "Totals: "
        + ", ".join(
            f"{stats[k]:.0f} {u}"
            for k, u in (
                ("total_distance", "m"),
                ("avg_power", "W avg"),
                ("normalized_power", "W NP"),
                ("avg_heart_rate", "bpm avg"),
                ("total_ascent", "m up"),
            )
            if k in stats
        ),
        "Validated: file decodes with Garmin's SDK and no watch message was lost",
    ]
    return data, report


def validate(data, original, *, ignored_count, records, distance):
    """Independent check with Garmin's SDK, plus proof that nothing was dropped."""
    if not Decoder(Stream.from_byte_array(bytearray(data))).check_integrity():
        raise FitError("Validation failed: integrity check")
    decoded, errors = Decoder(Stream.from_byte_array(bytearray(data))).read()
    if errors:
        raise FitError(f"Validation failed: {errors[0]}")
    if len(decoded.get("record_mesgs", [])) != records:
        raise FitError("Validation failed: wrong number of samples")
    laps = sorted(decoded.get("lap_mesgs", []), key=lambda m: m["start_time"])
    lap_time = sum(m["total_elapsed_time"] for m in laps)
    if laps and (
        min(m["total_elapsed_time"] for m in laps) < 0
        or abs(lap_time - decoded["session_mesgs"][0]["total_elapsed_time"]) > 1
    ):
        raise FitError("Validation failed: laps do not add up to the whole ride")
    if distance is not None and abs(decoded["session_mesgs"][0]["total_distance"] - distance) > 0.1:
        raise FitError("Validation failed: distance does not match")
    after = parse(data)
    edited = {SPORT, SESSION, LAP, RECORD, EVENT, ACTIVITY, ZONES}

    def count(ms, f):
        return Counter((m.definition, m.data) for m in ms if f(m))

    if count(original, lambda m: m.num not in edited) - count(after, lambda m: m.num not in edited):
        raise FitError("Validation failed: a watch message was lost or changed")
    was, now = Counter(m.num for m in original), Counter(m.num for m in after)
    for num in edited:
        expected = was[num] - (ignored_count if num == EVENT else 0)
        if now[num] < expected:
            raise FitError(f"Validation failed: message type {num} lost data")
