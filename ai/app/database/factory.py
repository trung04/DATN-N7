"""Production persistence is PostgreSQL; SQLite is an explicit test fixture only."""
import os
import threading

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
        fallback=os.environ.get('AI_DATABASE_FALLBACK_URL','').strip()
        if not fallback:return StandalonePostgresStore(dsn)
        return _standalone_with_backup(dsn,fallback,StandalonePostgresStore)
    if mode!='backend':raise ValueError('AI_DATABASE_MODE must be backend or standalone')
    from .postgres import PostgresStore
    return PostgresStore(dsn)


_standalone_selection=None
_standalone_lock=threading.Lock()

def _standalone_with_backup(primary,fallback,store_type):
    """Pin one database for the process; never retry a transaction on another DB."""
    import logging
    import psycopg
    from psycopg.conninfo import make_conninfo
    global _standalone_selection
    with _standalone_lock:
        key=(primary,fallback)
        if _standalone_selection and _standalone_selection[0]==key:
            return store_type(_standalone_selection[1])
        timeout=max(1,min(10,int(os.environ.get('AI_DATABASE_CONNECT_TIMEOUT','3'))))
        primary=make_conninfo(primary,connect_timeout=timeout)
        try:
            with psycopg.connect(primary) as db:db.execute('SELECT 1')
        except psycopg.OperationalError as exc:
            # A reachable but unauthorised/missing DB is configuration, not an outage.
            if getattr(exc,'sqlstate',None):raise
            store=store_type(fallback)
            with store.connection() as db:
                ready=db.execute("SELECT value FROM standby_control WHERE key='ready'").fetchone()
                if not ready or ready[0]!='true':raise RuntimeError('Local standby has not been verified')
            _standalone_selection=(key,fallback)
            logging.getLogger(__name__).warning('AI database unavailable; verified local standby selected for this process. Automatic failback disabled.')
            return store
        store=store_type(primary)
        _standalone_selection=(key,primary)
        return store
