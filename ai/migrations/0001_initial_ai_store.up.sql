CREATE TABLE IF NOT EXISTS places (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    vector TEXT,
    content_hash TEXT,
    model TEXT,
    indexed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS reviews (
    id TEXT PRIMARY KEY,
    place_id TEXT NOT NULL REFERENCES places(id),
    data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS review_place ON reviews(place_id);

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    preferences TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS impressions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    occurred_at TEXT NOT NULL,
    data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS impressions_user_time ON impressions(user_id, occurred_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS recommendation_interactions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    place_id TEXT NOT NULL,
    occurred_at TEXT NOT NULL,
    data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS recommendation_interactions_user_time
    ON recommendation_interactions(user_id, occurred_at, id);

CREATE TABLE IF NOT EXISTS trip_previews (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    data TEXT NOT NULL,
    expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS trip_previews_owner_expiry ON trip_previews(user_id, expires_at);

CREATE TABLE IF NOT EXISTS trips (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    request TEXT NOT NULL,
    result TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS trip_user ON trips(user_id);

CREATE TABLE IF NOT EXISTS demo_saved_trips (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    version INTEGER NOT NULL,
    draft_id TEXT NOT NULL,
    draft_version INTEGER NOT NULL,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(user_id, draft_id)
);
CREATE INDEX IF NOT EXISTS demo_trips_owner ON demo_saved_trips(user_id, updated_at);

CREATE TABLE IF NOT EXISTS trip_conversations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    data TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS catalog_sync_checkpoints (
    source TEXT PRIMARY KEY,
    catalog_version BIGINT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS index_jobs (
    event_id TEXT PRIMARY KEY,
    place_id TEXT NOT NULL,
    catalog_version BIGINT NOT NULL,
    operation TEXT NOT NULL CHECK (operation IN ('upsert', 'delete')),
    status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'completed', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    next_attempt_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS index_jobs_claim
    ON index_jobs(status, next_attempt_at, created_at);

CREATE TABLE IF NOT EXISTS routing_cache (
    cache_key TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    profile TEXT NOT NULL,
    origin JSONB NOT NULL,
    destination JSONB NOT NULL,
    options_hash TEXT NOT NULL,
    duration_seconds DOUBLE PRECISION,
    distance_meters DOUBLE PRECISION,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS routing_cache_expiry ON routing_cache(expires_at);
