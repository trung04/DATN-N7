"""Production persistence is PostgreSQL; SQLite is an explicit test fixture only."""
import os

def create_store(test_path=None):
    dsn = os.environ.get('AI_DATABASE_URL', '').strip()
    if test_path is not None:
        if dsn:
            from .postgres import PostgresFixtureStore
            return PostgresFixtureStore(dsn)
        from .sqlite import Store
        return Store(test_path)
    if not dsn:
        raise RuntimeError('AI_DATABASE_URL is required; production does not fall back to SQLite')
    from .postgres import PostgresStore
    return PostgresStore(dsn)
