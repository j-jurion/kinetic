"""The light route shapes drawn on the all-activities map."""

import math

from app.core.route_shapes import MAP_POINTS, simplify

# About a metre in degrees of latitude
M = 1 / 111_000


def test_straight_line_keeps_only_its_ends():
    line = [[50.0 + i * 10 * M, 4.0] for i in range(500)]
    assert simplify(line) == [[50.0, 4.0], [round(line[-1][0], 5), 4.0]]


def test_corners_are_kept_and_points_on_straight_stretches_dropped():
    # An L: 100 points north, then 100 points east
    north = [[50.0 + i * 10 * M, 4.0] for i in range(100)]
    east = [[north[-1][0], 4.0 + i * 15 * M] for i in range(1, 100)]
    shape = simplify(north + east)
    assert len(shape) == 3
    assert shape[1] == [round(north[-1][0], 5), 4.0]


def test_wiggles_smaller_than_the_tolerance_are_smoothed_out():
    # GPS noise of half a metre either side of a straight line
    noisy = [[50.0 + i * 10 * M, 4.0 + (0.5 if i % 2 else -0.5) * M * 1.6] for i in range(300)]
    assert len(simplify(noisy)) == 2


def test_a_closed_loop_keeps_its_shape():
    # A circle of 500 m that ends where it starts
    loop = [
        [50.0 + 500 * M * math.sin(a), 4.0 + 500 * M * 1.6 * math.cos(a)]
        for a in (2 * math.pi * i / 1000 for i in range(1001))
    ]
    shape = simplify(loop)
    assert 8 < len(shape) <= MAP_POINTS + 1
    assert shape[0] == shape[-1]
    # Every kept point lies on the circle
    for lat, lng in shape:
        radius = math.hypot((lat - 50.0) / M, (lng - 4.0) / (M * 1.6))
        assert abs(radius - 500) < 2


def test_a_detailed_route_is_capped_at_the_point_budget():
    zigzag = [[50.0 + i * 5 * M, 4.0 + (40 * M if i % 2 else 0)] for i in range(2000)]
    shape = simplify(zigzag)
    assert len(shape) == MAP_POINTS + 1
    assert shape[0] == [50.0, 4.0] and shape[-1] == [round(c, 5) for c in zigzag[-1]]
    # Points stay in route order
    assert [p[0] for p in shape] == sorted(p[0] for p in shape)


def test_short_routes_are_only_rounded():
    assert simplify([[50.123456, 4.987654], [50.2, 4.3]]) == [[50.12346, 4.98765], [50.2, 4.3]]
