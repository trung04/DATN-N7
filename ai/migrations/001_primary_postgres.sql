CREATE SCHEMA IF NOT EXISTS ai_service;
SET search_path TO ai_service,public;
CREATE TABLE IF NOT EXISTS legacy_archive(source_table TEXT,source_rowid BIGINT,data TEXT NOT NULL,PRIMARY KEY(source_table,source_rowid));
CREATE TABLE IF NOT EXISTS place_embeddings(id TEXT PRIMARY KEY, vector TEXT, content_hash TEXT, model TEXT, indexed INTEGER NOT NULL DEFAULT 0);

                CREATE TABLE IF NOT EXISTS reviews (
                    id TEXT PRIMARY KEY, place_id TEXT NOT NULL, data TEXT NOT NULL);

                CREATE INDEX IF NOT EXISTS review_place ON reviews(place_id);

                CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, preferences TEXT NOT NULL);

                CREATE TABLE IF NOT EXISTS impressions (
                    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, occurred_at TEXT NOT NULL, data TEXT NOT NULL);

                CREATE TABLE IF NOT EXISTS recommendation_interactions (
                    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, place_id TEXT NOT NULL,
                    occurred_at TEXT NOT NULL, data TEXT NOT NULL);

                CREATE INDEX IF NOT EXISTS recommendation_interactions_user_time
                    ON recommendation_interactions(user_id,occurred_at,id);

                CREATE TABLE IF NOT EXISTS search_evaluations (
                    id TEXT PRIMARY KEY, created_at TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL);

                CREATE TABLE IF NOT EXISTS place_vectors (
                    place_id TEXT NOT NULL, model TEXT NOT NULL, vector TEXT NOT NULL,
                    PRIMARY KEY (place_id, model));

                CREATE INDEX IF NOT EXISTS place_vectors_model ON place_vectors(model);

                CREATE TABLE IF NOT EXISTS trips (
                    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, version INTEGER NOT NULL,
                    request TEXT NOT NULL, result TEXT NOT NULL, updated_at TEXT NOT NULL);
                CREATE INDEX IF NOT EXISTS trip_user ON trips(user_id);
            ;
CREATE TABLE IF NOT EXISTS trip_previews(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,version INTEGER NOT NULL,data TEXT NOT NULL,expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS trip_preview_history(draft_id TEXT,user_id TEXT,version INTEGER,data TEXT NOT NULL,PRIMARY KEY(draft_id,user_id,version));
CREATE TABLE IF NOT EXISTS demo_saved_trips(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,name TEXT NOT NULL,version INTEGER NOT NULL,draft_id TEXT NOT NULL,draft_version INTEGER NOT NULL,data TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(user_id,draft_id));
CREATE INDEX IF NOT EXISTS demo_trips_owner ON demo_saved_trips(user_id,updated_at);
CREATE TABLE IF NOT EXISTS chat_turn_locks(user_id TEXT,conversation_id TEXT,owner TEXT,expires DOUBLE PRECISION,PRIMARY KEY(user_id,conversation_id));
CREATE TABLE IF NOT EXISTS chat_turn_replays(user_id TEXT,request_id TEXT,digest TEXT,response TEXT,expires DOUBLE PRECISION,PRIMARY KEY(user_id,request_id));
CREATE TABLE IF NOT EXISTS chat_turn_rate(user_id TEXT,minute INTEGER,count INTEGER,PRIMARY KEY(user_id,minute));
CREATE TABLE IF NOT EXISTS route_pairs(key TEXT PRIMARY KEY,seconds DOUBLE PRECISION,meters DOUBLE PRECISION,expires_at DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS route_pair_expiry ON route_pairs(expires_at);
CREATE TABLE IF NOT EXISTS indexing_versions (resource TEXT PRIMARY KEY,revision INTEGER NOT NULL,kind TEXT NOT NULL,result TEXT);
CREATE TABLE IF NOT EXISTS trip_conversations(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,data TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0);
