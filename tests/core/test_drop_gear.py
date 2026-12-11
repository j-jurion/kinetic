"""Dropping what the removed gear feature left in the database (app/core/database.py)."""

import sqlalchemy

from app.core.database import _columns, _drop_gear


def test_gear_table_and_column_are_dropped():
    engine = sqlalchemy.create_engine("sqlite://")
    with engine.connect() as conn:
        conn.execute(sqlalchemy.text(
            "CREATE TABLE activity (id INTEGER PRIMARY KEY, name VARCHAR, gear_id INTEGER)"
        ))
        conn.execute(sqlalchemy.text("CREATE INDEX ix_activity_gear_id ON activity(gear_id)"))
        conn.execute(sqlalchemy.text("CREATE TABLE gear (id INTEGER PRIMARY KEY, name VARCHAR)"))
        conn.execute(
            sqlalchemy.text("INSERT INTO activity (id, name, gear_id) VALUES (1, 'Run', 4)")
        )

        _drop_gear(conn, _columns(conn, "activity"))
        _drop_gear(conn, _columns(conn, "activity"))  # runs at every start: then a no-op

        assert _columns(conn, "activity") == {"id", "name"}
        assert not sqlalchemy.inspect(conn).has_table("gear")
        rows = conn.execute(sqlalchemy.text("SELECT id, name FROM activity")).all()
    assert [tuple(row) for row in rows] == [(1, "Run")]
