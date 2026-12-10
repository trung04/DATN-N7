"""One resource lock shared by every API replica, not just one Python process."""
from contextlib import contextmanager
from fastapi import HTTPException

@contextmanager
def resource_lock(store,resource):
    if getattr(store,'dialect',None)!='postgres':
        # Explicit SQLite/in-memory fixtures retain the service's RLock.
        yield
        return
    with store.connection() as db:
        db.execute("SET LOCAL lock_timeout='10s'")
        db.execute("SELECT pg_advisory_xact_lock(hashtextextended(?,0))",('indexing:'+resource,))
        yield
