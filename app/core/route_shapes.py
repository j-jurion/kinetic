"""The GPS route of an activity in the shapes the API serves.

``route_json`` holds every recorded point (often thousands). Lists and the all-activities map
only need to know whether there is a route, and a light version of it, so two columns are
derived from it whenever it is saved: ``has_route`` and ``map_route_json`` (at most
``MAP_POINTS`` points chosen by Douglas–Peucker, rounded to about a metre). Queries through
the account-scoped session skip the heavy columns unless asked for them (see
``app/core/ownership.py``).
"""

import json
import math
from typing import Any, Optional

from sqlalchemy import event, inspect

from app.core.models import Activity

MAP_POINTS = 250


def parse_route(route_json: Optional[str]) -> Optional[list[list[float]]]:
    """The located points of a stored route, or None when it has fewer than two."""
    if not route_json:
        return None
    try:
        raw: Any = json.loads(route_json)
    except (ValueError, TypeError):
        return None
    if not isinstance(raw, list):
        return None
    coords = [
        c for c in raw if isinstance(c, list) and len(c) >= 2 and None not in (c[0], c[1])
    ]
    return coords if len(coords) >= 2 else None


# How far (in metres) a dropped point may lie from the simplified line. Points closer than this
# add nothing visible on the map, so a straight stretch keeps only its ends.
TOLERANCE_M = 2.0
# Bumped whenever simplify() changes, so stored shapes are made again at startup
# (app/core/database.py)
MAP_SHAPE_VERSION = 2


def _significance(xy: list[tuple[float, float]]) -> list[float]:
    """How much each point matters to the shape, by Douglas–Peucker.

    A point's significance is its distance from the line between the two points that bound it
    when the recursion reaches it, capped by the significance of the split above it, so
    keeping every point above a threshold gives the same line as Douglas–Peucker with that
    tolerance, and keeping the N most significant ones gives the best N-point version. The
    ends are always kept.
    """
    n = len(xy)
    sig = [0.0] * n
    sig[0] = sig[-1] = float("inf")
    stack = [(0, n - 1, float("inf"))]
    while stack:
        first, last, cap = stack.pop()
        if last - first < 2:
            continue
        ax, ay = xy[first]
        bx, by = xy[last]
        dx, dy = bx - ax, by - ay
        length2 = dx * dx + dy * dy
        best, at = -1.0, first + 1
        for i in range(first + 1, last):
            px, py = xy[i]
            if length2 == 0:
                # A loop that ends where it starts: distance to that point
                d2 = (px - ax) ** 2 + (py - ay) ** 2
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / length2))
                d2 = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2
            if d2 > best:
                best, at = d2, i
        value = min(best**0.5, cap)
        sig[at] = value
        stack.append((first, at, value))
        stack.append((at, last, value))
    return sig


def simplify(
    coords: list[list[float]], points: int = MAP_POINTS, tolerance_m: float = TOLERANCE_M
) -> list[list[float]]:
    """A light version of a route: at most ``points`` + 1 points, rounded to about a metre.

    Douglas–Peucker keeps the corners and drops points on straight stretches, so a route keeps
    its shape with far fewer points than evenly spaced ones would need.
    """
    if len(coords) > 2:
        # Metres on a local flat projection, good enough to compare distances along one route
        lat0 = math.radians(sum(float(c[0]) for c in coords) / len(coords))
        kx, ky = 111_320.0 * math.cos(lat0), 110_540.0
        xy = [(float(c[1]) * kx, float(c[0]) * ky) for c in coords]
        sig = _significance(xy)
        ranked = sorted(range(len(coords)), key=lambda i: sig[i], reverse=True)
        keep = sorted(i for i in ranked[: points + 1] if sig[i] > tolerance_m)
        coords = [coords[i] for i in keep]
    return [[round(float(c[0]), 5), round(float(c[1]), 5)] for c in coords]


def map_route_json(route_json: Optional[str]) -> Optional[str]:
    coords = parse_route(route_json)
    return json.dumps(simplify(coords), separators=(",", ":")) if coords else None


def _sync(target: Activity) -> None:
    target.has_route = bool(target.route_json)
    target.map_route_json = map_route_json(target.route_json)
    target.map_shape_version = MAP_SHAPE_VERSION


@event.listens_for(Activity, "before_insert")
def _before_insert(_mapper, _connection, target: Activity) -> None:
    _sync(target)


@event.listens_for(Activity, "before_update")
def _before_update(_mapper, _connection, target: Activity) -> None:
    state = inspect(target)
    if "route_json" not in state.unloaded and state.attrs.route_json.history.has_changes():
        _sync(target)
