-- Additive deployment: no changes to existing backend source or table columns.
-- Install in one transaction. No historical catalog is enqueued automatically.
CREATE SCHEMA IF NOT EXISTS ai_indexing;
CREATE TABLE IF NOT EXISTS ai_indexing.place_revisions (
    place_id text PRIMARY KEY,
    backend_place_id uuid NOT NULL,
    revision bigint NOT NULL CHECK (revision > 0),
    operation text NOT NULL CHECK (operation IN ('TEXT_UPSERT','TEXT_DELETE')),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS ai_indexing.outbox (
    event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    place_id text NOT NULL,
    backend_place_id uuid NOT NULL,
    revision bigint NOT NULL,
    operation text NOT NULL CHECK (operation IN ('TEXT_UPSERT','TEXT_DELETE')),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    publish_status text NOT NULL DEFAULT 'PENDING' CHECK (publish_status IN ('PENDING','PUBLISHED')),
    publish_attempts integer NOT NULL DEFAULT 0,
    next_publish_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    lease_token uuid,
    lease_until timestamptz,
    published_at timestamptz,
    index_status text NOT NULL DEFAULT 'PENDING' CHECK (index_status IN ('PENDING','PROCESSING','RETRY','SUCCEEDED','SUPERSEDED','DEAD')),
    processing_attempts integer NOT NULL DEFAULT 0,
    processing_lease_until timestamptz,
    processing_attempt_id bigint,
    first_received_at timestamptz,
    completed_at timestamptz,
    last_error_code text,
    UNIQUE(place_id,revision)
);
CREATE INDEX IF NOT EXISTS outbox_publish_due ON ai_indexing.outbox(next_publish_at,created_at) WHERE publish_status='PENDING';
CREATE INDEX IF NOT EXISTS outbox_index_state ON ai_indexing.outbox(index_status,created_at);
CREATE TABLE IF NOT EXISTS ai_indexing.attempts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_id uuid NOT NULL REFERENCES ai_indexing.outbox(event_id),
    started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    finished_at timestamptz,
    status text NOT NULL DEFAULT 'PROCESSING',
    error_code text,
    queue_wait_ms double precision,
    api_ms double precision,
    preprocess_ms double precision,
    embedding_ms double precision,
    qdrant_write_ms double precision,
    end_to_end_ms double precision,
    replayed boolean NOT NULL DEFAULT false
);

CREATE OR REPLACE FUNCTION ai_indexing.identity_for(p jsonb) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN p->>'source_provider'='AI_CATALOG'
      THEN coalesce(p->>'provider_place_id',p->>'id') ELSE p->>'id' END
$$;

CREATE OR REPLACE FUNCTION ai_indexing.emit(pid text, backend_id uuid, kind text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE next_revision bigint; legacy bigint := 0; eid uuid;
BEGIN
    -- Preserve compatibility with vectors/commands indexed before this pipeline.
    IF to_regclass('ai_service.indexing_versions') IS NOT NULL THEN
        EXECUTE 'SELECT coalesce(max(revision),0) FROM ai_service.indexing_versions WHERE resource=$1'
          INTO legacy USING 'TEXT:'||pid;
    END IF;
    INSERT INTO ai_indexing.place_revisions(place_id,backend_place_id,revision,operation)
      VALUES(pid,backend_id,legacy+1,kind)
      ON CONFLICT(place_id) DO UPDATE SET
        revision=greatest(ai_indexing.place_revisions.revision,legacy)+1,
        backend_place_id=excluded.backend_place_id, operation=excluded.operation,updated_at=clock_timestamp()
      RETURNING revision INTO next_revision;
    INSERT INTO ai_indexing.outbox(place_id,backend_place_id,revision,operation)
      VALUES(pid,backend_id,next_revision,kind) RETURNING event_id INTO eid;
    RETURN eid;
END $$;

CREATE OR REPLACE FUNCTION ai_indexing.enqueue_place(backend_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE p jsonb;
BEGIN
    SELECT to_jsonb(row) INTO p FROM public.places row WHERE row.id=backend_id;
    IF p IS NOT NULL THEN
      PERFORM ai_indexing.emit(ai_indexing.identity_for(p),backend_id,
        CASE WHEN p->>'deleted_at' IS NOT NULL OR p->>'status' IS DISTINCT FROM 'ACTIVE'
          THEN 'TEXT_DELETE' ELSE 'TEXT_UPSERT' END);
    END IF;
END $$;

CREATE OR REPLACE FUNCTION ai_indexing.place_changed() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE before_id text; after_id text;
BEGIN
    IF TG_OP='UPDATE' AND
      (to_jsonb(OLD)-ARRAY['updated_at','catalog_version','search_document','location','last_refreshed_at']) =
      (to_jsonb(NEW)-ARRAY['updated_at','catalog_version','search_document','location','last_refreshed_at']) THEN
        RETURN NEW;
    END IF;
    IF TG_OP IN ('DELETE','UPDATE') THEN before_id:=ai_indexing.identity_for(to_jsonb(OLD)); END IF;
    IF TG_OP IN ('INSERT','UPDATE') THEN after_id:=ai_indexing.identity_for(to_jsonb(NEW)); END IF;
    IF TG_OP='DELETE' OR (TG_OP='UPDATE' AND before_id IS DISTINCT FROM after_id) THEN
        PERFORM ai_indexing.emit(before_id,OLD.id,'TEXT_DELETE');
    END IF;
    IF TG_OP<>'DELETE' THEN PERFORM ai_indexing.enqueue_place(NEW.id); RETURN NEW; END IF;
    RETURN OLD;
END $$;

CREATE OR REPLACE FUNCTION ai_indexing.relation_changed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='UPDATE' AND (to_jsonb(OLD)-'updated_at')=(to_jsonb(NEW)-'updated_at') THEN RETURN NEW; END IF;
    IF TG_OP IN ('DELETE','UPDATE') THEN PERFORM ai_indexing.enqueue_place(OLD.place_id); END IF;
    IF TG_OP='INSERT' OR (TG_OP='UPDATE' AND NEW.place_id IS DISTINCT FROM OLD.place_id) THEN
        PERFORM ai_indexing.enqueue_place(NEW.place_id);
    END IF;
    RETURN coalesce(NEW,OLD);
END $$;

CREATE OR REPLACE FUNCTION ai_indexing.label_changed() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE pid uuid; rid uuid;
BEGIN
    IF TG_OP='UPDATE' AND (to_jsonb(OLD)-'updated_at')=(to_jsonb(NEW)-'updated_at') THEN RETURN NEW; END IF;
    rid:=coalesce(NEW.id,OLD.id);
    IF TG_TABLE_NAME='place_categories' THEN
        FOR pid IN SELECT DISTINCT place_id FROM public.place_category_mappings WHERE place_category_id=rid ORDER BY place_id
          LOOP PERFORM ai_indexing.enqueue_place(pid); END LOOP;
    ELSIF TG_TABLE_NAME='topics' THEN
        FOR pid IN SELECT DISTINCT place_id FROM public.place_topics WHERE topic_id=rid ORDER BY place_id
          LOOP PERFORM ai_indexing.enqueue_place(pid); END LOOP;
    ELSE
        FOR pid IN SELECT DISTINCT place_id FROM public.place_images WHERE image_id=rid ORDER BY place_id
          LOOP PERFORM ai_indexing.enqueue_place(pid); END LOOP;
    END IF;
    RETURN coalesce(NEW,OLD);
END $$;

DROP TRIGGER IF EXISTS ai_text_index_place ON public.places;
CREATE TRIGGER ai_text_index_place AFTER INSERT OR UPDATE OR DELETE ON public.places
  FOR EACH ROW EXECUTE FUNCTION ai_indexing.place_changed();
DO $$ DECLARE t text; BEGIN
    FOREACH t IN ARRAY ARRAY['place_category_mappings','place_topics','reference_prices','place_images'] LOOP
      IF to_regclass('public.'||t) IS NOT NULL THEN
        EXECUTE format('DROP TRIGGER IF EXISTS ai_text_index_relation ON public.%I',t);
        EXECUTE format('CREATE TRIGGER ai_text_index_relation AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION ai_indexing.relation_changed()',t);
      END IF;
    END LOOP;
    FOREACH t IN ARRAY ARRAY['place_categories','topics','images'] LOOP
      IF to_regclass('public.'||t) IS NOT NULL THEN
        EXECUTE format('DROP TRIGGER IF EXISTS ai_text_index_label ON public.%I',t);
        EXECUTE format('CREATE TRIGGER ai_text_index_label AFTER UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION ai_indexing.label_changed()',t);
      END IF;
    END LOOP;
END $$;
