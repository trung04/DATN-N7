-- Fresh AI-only PostgreSQL database. Does not create/read any web tables.
CREATE SCHEMA IF NOT EXISTS ai_service;
SET search_path TO ai_service,pg_catalog;
CREATE TABLE IF NOT EXISTS schema_migrations(version text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE IF NOT EXISTS place_catalog(
  id text PRIMARY KEY,
  backend_place_id text,
  revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
  data jsonb NOT NULL CHECK(jsonb_typeof(data)='object' AND data->>'place_id'=id)
);
CREATE INDEX IF NOT EXISTS place_catalog_external ON place_catalog(backend_place_id);
CREATE TABLE IF NOT EXISTS place_embeddings(id text PRIMARY KEY,vector text,content_hash text,model text,indexed integer NOT NULL DEFAULT 0 CHECK(indexed IN (0,1)));
CREATE OR REPLACE VIEW places AS
  SELECT p.id,p.data::text AS data,e.vector,e.content_hash,e.model,coalesce(e.indexed,0) AS indexed
  FROM place_catalog p LEFT JOIN place_embeddings e ON e.id=p.id;
CREATE TABLE IF NOT EXISTS user_profiles(user_id text PRIMARY KEY,preferences jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(preferences)='array'));
CREATE OR REPLACE VIEW users AS SELECT user_id AS id,preferences::text AS preferences FROM user_profiles;
CREATE TABLE IF NOT EXISTS reviews(id text PRIMARY KEY,place_id text NOT NULL,data text NOT NULL);
CREATE INDEX IF NOT EXISTS review_place ON reviews(place_id);
CREATE TABLE IF NOT EXISTS recommendation_interactions(id text PRIMARY KEY,user_id text NOT NULL,place_id text NOT NULL,occurred_at text NOT NULL,data text NOT NULL);
CREATE INDEX IF NOT EXISTS recommendation_interactions_user_time ON recommendation_interactions(user_id,occurred_at,id);
CREATE TABLE IF NOT EXISTS impressions(id text PRIMARY KEY,user_id text NOT NULL,occurred_at text NOT NULL,data text NOT NULL);
CREATE INDEX IF NOT EXISTS impressions_user_time ON impressions(user_id,occurred_at,id);
CREATE TABLE IF NOT EXISTS place_vectors(place_id text NOT NULL,model text NOT NULL,vector text NOT NULL,PRIMARY KEY(place_id,model));
CREATE INDEX IF NOT EXISTS place_vectors_model ON place_vectors(model);
CREATE TABLE IF NOT EXISTS search_evaluations(id text PRIMARY KEY,created_at text NOT NULL,version integer NOT NULL,data text NOT NULL);
CREATE TABLE IF NOT EXISTS module_evaluation_reports(id text PRIMARY KEY,updated_at text NOT NULL,data text NOT NULL);
CREATE TABLE IF NOT EXISTS trips(id text PRIMARY KEY,user_id text NOT NULL,version integer NOT NULL,request text NOT NULL,result text NOT NULL,updated_at text NOT NULL);
CREATE INDEX IF NOT EXISTS trip_user ON trips(user_id);
CREATE TABLE IF NOT EXISTS trip_conversations(id text PRIMARY KEY,user_id text NOT NULL,data text NOT NULL,revision integer NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS conversation_user ON trip_conversations(user_id);
CREATE TABLE IF NOT EXISTS trip_previews(id text PRIMARY KEY,user_id text NOT NULL,version integer NOT NULL,data text NOT NULL,expires_at text NOT NULL);
CREATE INDEX IF NOT EXISTS preview_user ON trip_previews(user_id);
CREATE TABLE IF NOT EXISTS trip_preview_history(draft_id text,user_id text,version integer,data text NOT NULL,PRIMARY KEY(draft_id,user_id,version));
CREATE TABLE IF NOT EXISTS demo_saved_trips(id text PRIMARY KEY,user_id text NOT NULL,name text NOT NULL,version integer NOT NULL,draft_id text NOT NULL,draft_version integer NOT NULL,data text NOT NULL,updated_at text NOT NULL,UNIQUE(user_id,draft_id));
CREATE INDEX IF NOT EXISTS demo_trips_owner ON demo_saved_trips(user_id,updated_at);
CREATE TABLE IF NOT EXISTS chat_turn_locks(user_id text,conversation_id text,owner text,expires double precision,PRIMARY KEY(user_id,conversation_id));
CREATE TABLE IF NOT EXISTS chat_turn_replays(user_id text,request_id text,digest text,response text,expires double precision,PRIMARY KEY(user_id,request_id));
CREATE TABLE IF NOT EXISTS chat_turn_rate(user_id text,minute integer,count integer,PRIMARY KEY(user_id,minute));
CREATE TABLE IF NOT EXISTS route_pairs(key text PRIMARY KEY,seconds double precision,meters double precision,expires_at double precision NOT NULL);
CREATE INDEX IF NOT EXISTS route_pair_expiry ON route_pairs(expires_at);
CREATE TABLE IF NOT EXISTS indexing_versions(resource text PRIMARY KEY,revision bigint NOT NULL,kind text NOT NULL,result text);

-- AI job ledger: external UUIDs are references, never foreign keys to a web DB.
CREATE SCHEMA IF NOT EXISTS ai_indexing;
CREATE TABLE IF NOT EXISTS ai_indexing.place_revisions(place_id text PRIMARY KEY,backend_place_id uuid NOT NULL,revision bigint NOT NULL CHECK(revision>0),operation text NOT NULL CHECK(operation IN ('TEXT_UPSERT','TEXT_DELETE')),updated_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE IF NOT EXISTS ai_indexing.outbox(
 event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),place_id text NOT NULL,backend_place_id uuid NOT NULL,revision bigint NOT NULL,
 operation text NOT NULL CHECK(operation IN ('TEXT_UPSERT','TEXT_DELETE')),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 publish_status text NOT NULL DEFAULT 'PENDING' CHECK(publish_status IN ('PENDING','PUBLISHED')),
 publish_attempts integer NOT NULL DEFAULT 0,next_publish_at timestamptz NOT NULL DEFAULT clock_timestamp(),lease_token uuid,lease_until timestamptz,published_at timestamptz,
 index_status text NOT NULL DEFAULT 'PENDING' CHECK(index_status IN ('PENDING','PROCESSING','RETRY','SUCCEEDED','SUPERSEDED','DEAD')),
 processing_attempts integer NOT NULL DEFAULT 0,processing_lease_until timestamptz,processing_attempt_id bigint,first_received_at timestamptz,completed_at timestamptz,last_error_code text,
 UNIQUE(place_id,revision)
);
CREATE INDEX IF NOT EXISTS outbox_publish_due ON ai_indexing.outbox(next_publish_at,created_at) WHERE publish_status='PENDING';
CREATE INDEX IF NOT EXISTS outbox_index_state ON ai_indexing.outbox(index_status,created_at);
CREATE TABLE IF NOT EXISTS ai_indexing.attempts(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,event_id uuid NOT NULL REFERENCES ai_indexing.outbox(event_id),started_at timestamptz NOT NULL DEFAULT clock_timestamp(),finished_at timestamptz,status text NOT NULL DEFAULT 'PROCESSING',error_code text,queue_wait_ms double precision,api_ms double precision,preprocess_ms double precision,embedding_ms double precision,qdrant_write_ms double precision,end_to_end_ms double precision,replayed boolean NOT NULL DEFAULT false);
CREATE INDEX IF NOT EXISTS attempts_event_finished ON ai_indexing.attempts(event_id,finished_at);

CREATE OR REPLACE FUNCTION ai_indexing.emit(pid text,backend_id uuid,kind text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE next_revision bigint; legacy bigint; eid uuid;
BEGIN
 SELECT coalesce(max(revision),0) INTO legacy FROM ai_service.indexing_versions WHERE resource='TEXT:'||pid;
 INSERT INTO ai_indexing.place_revisions(place_id,backend_place_id,revision,operation) VALUES(pid,backend_id,legacy+1,kind)
 ON CONFLICT(place_id) DO UPDATE SET revision=greatest(ai_indexing.place_revisions.revision,legacy)+1,backend_place_id=excluded.backend_place_id,operation=excluded.operation,updated_at=clock_timestamp()
 RETURNING revision INTO next_revision;
 INSERT INTO ai_indexing.outbox(place_id,backend_place_id,revision,operation) VALUES(pid,backend_id,next_revision,kind) RETURNING event_id INTO eid;
 RETURN eid;
END $$;
CREATE OR REPLACE FUNCTION ai_indexing.enqueue_place(backend_id uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE p record;
BEGIN
 SELECT id,data INTO p FROM ai_service.place_catalog WHERE backend_place_id=backend_id::text OR id=backend_id::text ORDER BY (data->>'active'='true') DESC,revision DESC,id LIMIT 1;
 IF FOUND THEN PERFORM ai_indexing.emit(p.id,backend_id,CASE WHEN p.data->>'active'='true' THEN 'TEXT_UPSERT' ELSE 'TEXT_DELETE' END); END IF;
END $$;
