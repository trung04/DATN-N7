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
    mode=os.environ.get('AI_DATABASE_MODE','backend')
    if mode=='standalone':
        from .standalone_postgres import StandalonePostgresStore
        return StandalonePostgresStore(dsn)
    if mode!='backend':raise ValueError('AI_DATABASE_MODE must be backend or standalone')
    from .postgres import PostgresStore
    return PostgresStore(dsn)
