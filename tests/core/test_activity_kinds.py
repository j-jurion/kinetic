"""The split of the old activity kinds into a kind and an intensity (app/core/database.py)."""

import sqlalchemy

from app.core.database import _split_activity_kinds


def test_old_kinds_become_training_with_an_intensity():
    engine = sqlalchemy.create_engine("sqlite://")
    old = {
        1: "race", 2: "training", 3: "easy", 4: "social", 5: "long_run",
        6: "tempo", 7: "interval", 8: "recovery", 9: "other",
    }
    with engine.connect() as conn:
        conn.execute(sqlalchemy.text(
            "CREATE TABLE activity (id INTEGER PRIMARY KEY, kind VARCHAR(8), intensity VARCHAR(8))"
        ))
        for activity_id, kind in old.items():
            conn.execute(
                sqlalchemy.text("INSERT INTO activity (id, kind) VALUES (:id, :kind)"),
                {"id": activity_id, "kind": kind},
            )
        _split_activity_kinds(conn)
        _split_activity_kinds(conn)  # runs at every start: a second time changes nothing
        rows = dict(
            (row.id, (row.kind, row.intensity))
            for row in conn.execute(sqlalchemy.text("SELECT id, kind, intensity FROM activity"))
        )

    assert rows == {
        1: ("race", None),
        2: ("training", None),
        3: ("training", "easy"),
        4: ("social", None),
        5: ("training", "easy"),
        6: ("training", "tempo"),
        7: ("training", "interval"),
        8: ("training", "recovery"),
        9: ("training", None),
    }
