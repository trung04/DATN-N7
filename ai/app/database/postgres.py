"""PostgreSQL-backed AI store with a small compatibility boundary for repositories."""

from contextlib import contextmanager
from pathlib import Path

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .repositories.place_repository import PlaceRepository
from .repositories.recommendation_repository import RecommendationRepository
from .repositories.user_repository import UserRepository
from .repositories.interaction_repository import InteractionRepository


class CompatRow(dict):
    """Support the sqlite.Row access patterns used by the existing repositories."""

    def __getitem__(self, key):
        if isinstance(key, int):
            return tuple(self.values())[key]
        return super().__getitem__(key)


class CompatCursor:
    def __init__(self, cursor=None, *, rowcount=0):
        self.cursor = cursor
        self.rowcount = cursor.rowcount if cursor is not None else rowcount

    @staticmethod
    def _row(value):
        return None if value is None else CompatRow(value)

    def fetchone(self):
        return self._row(self.cursor.fetchone()) if self.cursor is not None else None

    def fetchall(self):
        return [self._row(row) for row in self.cursor.fetchall()] if self.cursor is not None else []

    def __iter__(self):
        if self.cursor is None:
            return iter(())
        return (self._row(row) for row in self.cursor)


def _postgres_sql(sql):
    # Repository SQL never contains question marks inside string literals.
    return sql.replace("?", "%s")


class CompatConnection:
    def __init__(self, connection):
        self.connection = connection

    def execute(self, sql, params=()):
        if sql.strip().upper() == "BEGIN IMMEDIATE":
            # The pool connection already owns a PostgreSQL transaction.
            return CompatCursor()
        return CompatCursor(self.connection.execute(_postgres_sql(sql), params))

    def executemany(self, sql, rows):
        cursor = self.connection.cursor()
        cursor.executemany(_postgres_sql(sql), rows)
        return CompatCursor(cursor)

    def executescript(self, script):
        for statement in script.split(";"):
            if statement.strip():
                self.connection.execute(statement)


class PostgresStore(PlaceRepository, RecommendationRepository, UserRepository, InteractionRepository):
    dialect = "postgres"
    manages_schema = True

    def __init__(self, database_url, *, min_size=1, max_size=10):
        if not database_url:
            raise ValueError("DATABASE_URL is required for PostgreSQL storage")
        self.pool = ConnectionPool(
            conninfo=database_url,
            min_size=min_size,
            max_size=max_size,
            kwargs={"row_factory": dict_row},
            open=True,
        )
        self.pool.wait()
        self._migrate()

    def _migrate(self):
        migration_dir = Path(__file__).resolve().parents[2] / "migrations"
        with self.pool.connection() as connection:
            # Serialize startup migrations when more than one AI replica starts.
            connection.execute(
                "SELECT pg_advisory_xact_lock(hashtext('datn_n7_ai_schema_migrations'))"
            )
            connection.execute("""CREATE TABLE IF NOT EXISTS ai_schema_migrations (
                version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())""")
            applied = {row["version"] for row in connection.execute(
                "SELECT version FROM ai_schema_migrations").fetchall()}
            for path in sorted(migration_dir.glob("*.up.sql")):
                version = path.name.removesuffix(".up.sql")
                if version in applied:
                    continue
                for statement in path.read_text(encoding="utf-8").split(";"):
                    if statement.strip():
                        connection.execute(statement)
                connection.execute(
                    "INSERT INTO ai_schema_migrations(version) VALUES (%s)", (version,))

    @contextmanager
    def connection(self):
        with self.pool.connection() as connection:
            with connection.transaction():
                yield CompatConnection(connection)

    def ping(self):
        with self.pool.connection() as connection:
            connection.execute("SELECT 1").fetchone()

    def close(self):
        self.pool.close()
