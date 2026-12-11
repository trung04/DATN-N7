"""Shared route matrix cache (30-day default TTL) and request-scoped provider override."""
from contextlib import contextmanager
from contextvars import ContextVar
import hashlib
import json
import time
from app.core.config import env

DEFAULT_ROUTE_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60  # 30 days (2,592,000s)
MAX_ROUTE_CACHE_TTL_SECONDS = 90 * 24 * 60 * 60  # 90 days upper bound

_routing_provider_override: ContextVar[str | None] = ContextVar(
    'trip_routing_provider_override',
    default=None,
)


def current_routing_provider() -> str | None:
    return _routing_provider_override.get()


@contextmanager
def routing_provider_scope(provider: str | None):
    if not provider or provider == 'configured':
        yield
        return
    token = _routing_provider_override.set(provider)
    try:
        yield
    finally:
        _routing_provider_override.reset(token)


def route_cache_ttl_seconds() -> int:
    raw = env('TRIP_ROUTE_CACHE_TTL_SECONDS') or env('ORS_CACHE_TTL_SECONDS')
    try:
        parsed = int(raw) if raw is not None and str(raw).strip() else DEFAULT_ROUTE_CACHE_TTL_SECONDS
    except ValueError:
        parsed = DEFAULT_ROUTE_CACHE_TTL_SECONDS
    return min(MAX_ROUTE_CACHE_TTL_SECONDS, max(60, parsed))


def route_pair_key(prefix: str, transport: str, origin: list[float], destination: list[float]) -> str:
    return hashlib.sha256(
        json.dumps([prefix, transport, origin, destination], separators=(',', ':')).encode()
    ).hexdigest()


def ensure_route_pairs_schema(db) -> None:
    db.execute('CREATE TABLE IF NOT EXISTS route_pairs(key TEXT PRIMARY KEY,seconds REAL,meters REAL,expires_at REAL NOT NULL)')
    db.execute('CREATE INDEX IF NOT EXISTS route_pair_expiry ON route_pairs(expires_at)')


def load_cached_pairs(store, wanted: list[str], now: float) -> dict[str, tuple[float | None, float | None]]:
    hits: dict[str, tuple[float | None, float | None]] = {}
    if not store or not wanted:
        return hits
    with store.connection() as db:
        ensure_route_pairs_schema(db)
        for start in range(0, len(wanted), 500):
            batch = wanted[start:start + 500]
            placeholders = ','.join('?' for _ in batch)
            for key, seconds, meters in db.execute(
                f'SELECT key,seconds,meters FROM route_pairs WHERE key IN ({placeholders}) AND expires_at>?',
                (*batch, now),
            ):
                hits[key] = (seconds, meters)
    return hits


def save_cached_pairs(store, values: list[tuple[str, float | None, float | None, float]], now: float | None = None) -> None:
    if not store or not values:
        return
    cutoff = time.time() if now is None else now
    with store.connection() as db:
        ensure_route_pairs_schema(db)
        db.executemany(
            'INSERT INTO route_pairs VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET seconds=excluded.seconds,meters=excluded.meters,expires_at=excluded.expires_at',
            values,
        )
        db.execute('DELETE FROM route_pairs WHERE expires_at<?', (cutoff,))
