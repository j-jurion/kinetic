"""Synthetic MyWhoosh and Garmin recordings of one ride, so the repository holds no real ones."""

import math
import random
from datetime import datetime, timezone

from app.fit.fit_wire import TIMESTAMP, new_message, put, serialize

FIT_EPOCH = 631065600
START = int(datetime(2026, 12, 20, 18, 0, tzinfo=timezone.utc).timestamp()) - FIT_EPOCH
SEMI = 2 ** 31 / 180


def _msg(num, ts=None, raw=(), **named):
    m = new_message(num)
    if ts is not None:
        m.set_raw(TIMESTAMP, ts, 0x86)
    for name, value in named.items():
        put(m, name, value)
    for fnum, value, bt in raw:
        m.set_raw(fnum, value, bt)
    return m


def _file_id(manufacturer, product, created):
    return _msg(0, raw=[(0, 4, 0x00), (1, manufacturer, 0x84), (2, product, 0x84),
                        (3, 123456, 0x8C), (4, created, 0x86)])


def ride(seconds, seed=1):
    """The 'truth' that both devices observe, one row per second."""
    rng = random.Random(seed)
    rows, hr, dist, power = [], 95.0, 0.0, 120.0
    target = 150
    for t in range(seconds):
        if t % 97 == 0:
            target = rng.choice([120, 150, 180, 220, 280])
        power += (target - power) * 0.2 + rng.gauss(0, 6)
        hr += ((75 + power * 0.38) - hr) * 0.03 + rng.gauss(0, 0.3)
        speed = 9 + 2 * math.sin(t / 130) + power / 100
        dist += speed
        rows.append(dict(power=max(0, round(power)), hr=round(hr), speed=speed, dist=dist,
                         cad=round(85 + 6 * math.sin(t / 40)),
                         lat=(24.45 + 0.02 * math.sin(t / 500)) * SEMI,
                         lon=(54.38 + 0.02 * math.cos(t / 500)) * SEMI,
                         alt=20 + 15 * math.sin(t / 300)))
    return rows


def mywhoosh(rows, first, last, clock_error=0, hr=True, track="Mock Loop", uuid="1_=A"):
    base = START + clock_error

    def text(s):
        return s.encode() + b"\0"

    out = [_file_id(331, 3288, base + first)]
    if track:  # custom fields, defined the way MyWhoosh does
        out.append(_msg(207, raw=[(1, list(b"mywhoosh.whooshg"), 0x0D), (3, 0, 0x02)]))
        for num, name, kind in ((1, "Title", 0x07), (2, "CurrentRouteId", 0x85), (3, "UUID", 0x07)):
            m = _msg(206, raw=[(0, 0, 0x02), (1, num, 0x02), (2, kind, 0x02)])
            m.set_bytes(3, text(name), 0x07)
            out.append(m)
    out += [_msg(21, base + first, event=0, event_type=0)]
    d0 = rows[first]["dist"]
    for t in range(first, last):
        r = rows[t]
        named = dict(position_lat=r["lat"], position_long=r["lon"], altitude=r["alt"],
                     distance=r["dist"] - d0, speed=r["speed"], power=r["power"], cadence=r["cad"])
        if hr:
            named["heart_rate"] = r["hr"]
        out.append(_msg(20, base + t, **named))
    n = last - first
    out.append(_msg(21, base + last - 1, event=0, event_type=4))
    common = dict(start_time=base + first, total_elapsed_time=n, total_timer_time=n,
                  total_distance=rows[last - 1]["dist"] - d0, total_calories=n // 5)
    out.append(_msg(19, base + last - 1, message_index=0, **common))
    out.append(_msg(18, base + last - 1, message_index=0, sport=2, sub_sport=58,
                    first_lap_index=0, num_laps=1, **common))
    if track:
        out[-1].add_dev_field(1, 0, text(track))
        out[-1].add_dev_field(2, 0, (128).to_bytes(4, "little"))
        out[-1].add_dev_field(3, 0, text(uuid))
    out.append(_msg(34, base + last - 1, total_timer_time=n, num_sessions=1, type=0,
                    event=26, event_type=1))
    return serialize(out)


def garmin(rows, first, last, pause=None, step=1, sport=2):
    out = [_file_id(1, 3992, START + first), _msg(21, START + first, event=0, event_type=0, data=0),
           _msg(140, START + first, raw=[(9, 27, 0x02), (17, 41000, 0x86)]),  # undocumented
           _msg(12, sport=sport, sub_sport=6)]
    out[-1].set_bytes(3, b"Bike Indoor\0", 0x07)

    def in_pause(t):
        return bool(pause) and pause[0] <= t < pause[1]

    hrs = []
    for t in range(first, last):
        if pause and t == pause[0]:
            out.append(_msg(21, START + t, event=0, event_type=4))
        if pause and t == pause[1]:
            out.append(_msg(21, START + t, event=0, event_type=0))
        if in_pause(t) or (t - first) % step:
            continue
        hr = rows[t]["hr"]
        hrs.append(hr)
        out.append(_msg(20, START + t, heart_rate=hr, temperature=21,
                        raw=[(107, t % 7, 0x02), (108, 1500 + t % 90, 0x84), (136, hr, 0x02)]))
        out.append(_msg(78, raw=[(0, [60000 // hr, None, None, None, None], 0x84)]))  # HRV
        if t % 60 == 0:
            out.append(_msg(325, START + t, raw=[(0, t % 251, 0x02), (1, 7, 0x84)]))  # undocumented
    end = START + last - 1
    out.append(_msg(21, end, event=0, event_type=4))
    timer = last - first - (pause[1] - pause[0] if pause else 0)
    cuts = [first, (first + last) // 2, last - 1]
    for i in range(2):
        span = cuts[i + 1] - cuts[i]
        out.append(_msg(19, START + first, message_index=i, start_time=START + cuts[i],
                        total_elapsed_time=span, total_timer_time=span, total_distance=0,
                        avg_heart_rate=sum(hrs) / len(hrs), max_heart_rate=max(hrs),
                        total_calories=150))
    out.append(_msg(216, end, reference_mesg=18, reference_index=0, time_in_power_zone=[0] * 8,
                    power_zone_high_boundary=[137, 188, 225, 263, 300, 375, 2000]))
    out.append(_msg(18, end, message_index=0, start_time=START + first, sport=sport, sub_sport=6,
                    total_elapsed_time=last - first, total_timer_time=timer, total_distance=0,
                    total_calories=310, avg_heart_rate=sum(hrs) / len(hrs), max_heart_rate=max(hrs),
                    total_training_effect=3.2, total_anaerobic_training_effect=0.8,
                    first_lap_index=0, num_laps=2, raw=[(178, 88, 0x84)]))
    out.append(_msg(34, end, total_timer_time=timer, num_sessions=1, type=0, event=26,
                    event_type=1, local_timestamp=end + 3600))
    return serialize(out)

