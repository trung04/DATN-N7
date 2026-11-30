"""Select the persistent AI store without leaking backend details into services."""

from app.database.sqlite import Store


def create_store(settings, *, sqlite_path=None):
    # Tests and one-off local callers can explicitly request an isolated SQLite file.
    if sqlite_path is not None:
        return Store(sqlite_path)
    if settings.database_backend == "sqlite":
        return Store(settings.db_path)
    if settings.database_backend == "postgres":
        from app.database.postgres import PostgresStore
        return PostgresStore(settings.database_url)
    raise ValueError(f"Unsupported AI database backend: {settings.database_backend}")
