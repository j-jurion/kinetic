import os

import sqlalchemy
from loguru import logger
from sqlmodel import Session, SQLModel, create_engine


def _database_url() -> str:
    """SQLite file locally; set DATABASE_URL (e.g. Supabase Postgres) in production."""
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        return "sqlite:///./app.db"
    # Supabase and Fly hand out postgres:// / postgresql:// URLs; use the psycopg 3 driver.
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


DATABASE_URL = _database_url()
IS_SQLITE = DATABASE_URL.startswith("sqlite")

if IS_SQLITE:
    engine = create_engine(DATABASE_URL, echo=False, connect_args={"check_same_thread": False})
else:
    # pool_pre_ping recovers from connections the Supabase pooler closed while idle.
    engine = create_engine(
        DATABASE_URL, echo=False, pool_pre_ping=True, pool_size=5, max_overflow=5,
        pool_recycle=300,
    )


def _columns(conn, table: str) -> set[str]:
    return {column["name"] for column in sqlalchemy.inspect(conn).get_columns(table)}


def create_db_and_tables() -> None:
    import app.core.models  # noqa: F401  (registers the tables on SQLModel.metadata)

    SQLModel.metadata.create_all(engine)
    # Add columns introduced after initial schema (safe to run repeatedly). A new database
    # gets them from create_all above, so this only upgrades older SQLite files.
    with engine.connect() as conn:
        existing = _columns(conn, "activity")
        if "route_json" not in existing:
            conn.execute(sqlalchemy.text("ALTER TABLE activity ADD COLUMN route_json TEXT"))
            conn.commit()
        if "parent_id" not in existing:
            conn.execute(
                sqlalchemy.text(
                    "ALTER TABLE activity ADD COLUMN parent_id INTEGER REFERENCES activity(id)"
                )
            )
            conn.commit()
        if "garmin_activity_id" not in existing:
            conn.execute(
                sqlalchemy.text("ALTER TABLE activity ADD COLUMN garmin_activity_id BIGINT")
            )
            conn.commit()
        if "has_route" not in existing:
            conn.execute(
                sqlalchemy.text(
                    "ALTER TABLE activity ADD COLUMN has_route BOOLEAN NOT NULL DEFAULT FALSE"
                )
            )
            conn.execute(sqlalchemy.text("ALTER TABLE activity ADD COLUMN map_route_json TEXT"))
            conn.commit()
        if "map_shape_version" not in existing:
            conn.execute(
                sqlalchemy.text(
                    "ALTER TABLE activity ADD COLUMN map_shape_version INTEGER NOT NULL DEFAULT 0"
                )
            )
            conn.commit()
        if "is_virtual" not in existing:
            conn.execute(sqlalchemy.text("ALTER TABLE activity ADD COLUMN is_virtual BOOLEAN"))
            conn.commit()
        if "owner_id" not in existing:
            conn.execute(sqlalchemy.text("ALTER TABLE activity ADD COLUMN owner_id VARCHAR"))
        if "swim_location" not in existing:
            conn.execute(
                sqlalchemy.text("ALTER TABLE activity ADD COLUMN swim_location VARCHAR(10)")
            )
        if "pool_length_meters" not in existing:
            conn.execute(
                sqlalchemy.text("ALTER TABLE activity ADD COLUMN pool_length_meters FLOAT")
            )
        friend_columns = _columns(conn, "friend")
        if "owner_id" not in friend_columns:
            conn.execute(sqlalchemy.text("ALTER TABLE friend ADD COLUMN owner_id VARCHAR"))
        if "user_id" not in friend_columns:
            conn.execute(sqlalchemy.text("ALTER TABLE friend ADD COLUMN user_id VARCHAR"))
        conn.execute(
            sqlalchemy.text("CREATE INDEX IF NOT EXISTS ix_friend_user_id ON friend(user_id)")
        )
        conn.execute(
            sqlalchemy.text("CREATE INDEX IF NOT EXISTS ix_activity_owner_id ON activity(owner_id)")
        )
        conn.execute(
            sqlalchemy.text("CREATE INDEX IF NOT EXISTS ix_friend_owner_id ON friend(owner_id)")
        )
        metrics_columns = _columns(conn, "activitymetrics")
        for column in (
            "moving_seconds", "vo2max", "aerobic_training_effect", "anaerobic_training_effect"
        ):
            if column not in metrics_columns:
                conn.execute(
                    sqlalchemy.text(f"ALTER TABLE activitymetrics ADD COLUMN {column} FLOAT")
                )
        if "intensity" not in existing:
            _add_intensity_column(conn)
        if "scheme" not in _columns(conn, "campaign"):
            conn.execute(sqlalchemy.text("ALTER TABLE campaign ADD COLUMN scheme JSON"))
        goal_columns = _columns(conn, "goal")
        if "record" not in goal_columns:
            conn.execute(sqlalchemy.text("ALTER TABLE goal ADD COLUMN record VARCHAR(9)"))
        if "target_amount" not in goal_columns:
            conn.execute(sqlalchemy.text("ALTER TABLE goal ADD COLUMN target_amount FLOAT"))
        if "legs" not in goal_columns:
            conn.execute(sqlalchemy.text("ALTER TABLE goal ADD COLUMN legs JSON"))
        _add_garmin_id_index(conn)
        _drop_gear(conn, existing)
        conn.commit()
        _split_activity_kinds(conn)
        _backfill_route_shapes(conn)


def _drop_gear(conn, activity_columns: set[str]) -> None:
    """Drop the gear table and activity.gear_id, left over from the removed gear feature."""
    if "gear_id" in activity_columns:
        # SQLite will not drop a column that is indexed; Postgres drops the index with it
        conn.execute(sqlalchemy.text("DROP INDEX IF EXISTS ix_activity_gear_id"))
        conn.execute(sqlalchemy.text("ALTER TABLE activity DROP COLUMN gear_id"))
    conn.execute(sqlalchemy.text("DROP TABLE IF EXISTS gear"))


def _add_intensity_column(conn) -> None:
    """Add activity.intensity, as the enum type create_all would give it in Postgres."""
    if IS_SQLITE:
        conn.execute(sqlalchemy.text("ALTER TABLE activity ADD COLUMN intensity VARCHAR(8)"))
        return
    from app.core.models import ActivityIntensity

    labels = ", ".join(f"'{i.name}'" for i in ActivityIntensity)
    conn.execute(
        sqlalchemy.text(
            "DO $$ BEGIN CREATE TYPE activityintensity AS ENUM "
            f"({labels}); EXCEPTION WHEN duplicate_object THEN NULL; END $$"
        )
    )
    conn.execute(sqlalchemy.text("ALTER TABLE activity ADD COLUMN intensity activityintensity"))


def _split_activity_kinds(conn) -> None:
    """Move the intensities that used to be kinds to activity.intensity.

    Kinds were once one list (easy, tempo, long run, ...); now an activity has a kind
    (training, social or race) and, apart from it, an intensity. Old intensity kinds become
    training with that intensity, a long run an easy one, and "other" plain training. Runs at
    every start and changes nothing once no old kinds are left. In Postgres the old labels
    stay in the activitykind type, unused.
    """
    from app.core.models import INTENSITY_KINDS

    moves = [(kind, kind) for kind in INTENSITY_KINDS] + [("long_run", "easy"), ("other", None)]
    for old, intensity in moves:
        # Constants only, so they are written into the statement: Postgres then reads them
        # as labels of the enum types. The old kind is compared as text, as a Postgres
        # database created after the split has no such label.
        value = f"'{intensity}'" if intensity else "NULL"
        conn.execute(
            sqlalchemy.text(
                f"UPDATE activity SET kind = 'training', intensity = {value} "
                f"WHERE CAST(kind AS VARCHAR) = '{old}'"
            )
        )
    conn.commit()


def _backfill_route_shapes(conn, batch: int = 200) -> int:
    """Fill has_route and map_route_json of activities stored before they existed, or whose
    map_route_json an older version of route_shapes.simplify() made.

    Runs once per activity and version: new routes get the columns when they are saved
    (app/core/route_shapes.py).
    """
    from app.core.route_shapes import MAP_SHAPE_VERSION, map_route_json

    done = 0
    while True:
        rows = conn.execute(
            sqlalchemy.text(
                "SELECT id, route_json FROM activity WHERE route_json IS NOT NULL "
                "AND (has_route = FALSE OR map_shape_version < :version) LIMIT :batch"
            ),
            {"batch": batch, "version": MAP_SHAPE_VERSION},
        ).all()
        if not rows:
            return done
        for row in rows:
            conn.execute(
                sqlalchemy.text(
                    "UPDATE activity SET has_route = TRUE, map_route_json = :shape, "
                    "map_shape_version = :version WHERE id = :id"
                ),
                {
                    "shape": map_route_json(row.route_json),
                    "version": MAP_SHAPE_VERSION,
                    "id": row.id,
                },
            )
        conn.commit()
        done += len(rows)


def _add_garmin_id_index(conn) -> None:
    """Make Garmin ids unique per account on databases created before the index existed."""
    from app.core.models import GARMIN_ID_INDEX

    duplicate = conn.execute(
        sqlalchemy.text(
            "SELECT owner_id, garmin_activity_id FROM activity "
            "WHERE garmin_activity_id IS NOT NULL "
            "GROUP BY owner_id, garmin_activity_id HAVING COUNT(*) > 1"
        )
    ).first()
    if duplicate is not None:
        # Creating the index would fail; keep starting up and say what to clean up
        logger.warning(
            "Not adding {}: Garmin activity {} is imported more than once; remove the "
            "duplicates and restart",
            GARMIN_ID_INDEX,
            duplicate.garmin_activity_id,
        )
        return
    conn.execute(
        sqlalchemy.text(
            f"CREATE UNIQUE INDEX IF NOT EXISTS {GARMIN_ID_INDEX} "
            "ON activity(owner_id, garmin_activity_id)"
        )
    )


def lock_down_postgres_tables() -> None:
    """Enable row-level security on every table in Postgres.

    Supabase exposes the ``public`` schema through its Data API, where anyone holding the
    project's public anon key could otherwise read every table. The app connects as the table
    owner, which bypasses RLS, so this changes nothing for the app itself. No-op on SQLite.
    """
    if IS_SQLITE:
        return
    with engine.begin() as conn:
        tables = conn.execute(
            sqlalchemy.text("SELECT tablename FROM pg_tables WHERE schemaname = current_schema()")
        ).scalars()
        for table in tables:
            conn.execute(sqlalchemy.text(f'ALTER TABLE "{table}" ENABLE ROW LEVEL SECURITY'))


def get_session() -> Session:
    return Session(engine)


def require_id(value: int | None) -> int:
    """Narrow the primary key of a freshly committed row to a non-optional int."""
    if value is None:
        raise RuntimeError("Expected a persisted row with an assigned id")
    return value
