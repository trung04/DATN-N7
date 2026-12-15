"""PostgreSQL persistence in the application's primary database.

Catalog facts and preferences are read from public backend tables. AI-owned state
lives in ai_service; vector caches retain existing Qdrant identifiers.
"""
import json
import re
from contextlib import contextmanager
import psycopg
from psycopg.rows import dict_row
from .repositories.place_repository import PlaceRepository
from .repositories.user_repository import UserRepository
from .repositories.interaction_repository import InteractionRepository
from .repositories.recommendation_repository import RecommendationRepository
from .repositories.evaluation_repository import EvaluationRepository
from app.core.exceptions import Conflict, NotFound


class Row(dict):
    def __iter__(self): return iter(self.values())
    def __getitem__(self, key):
        return list(self.values())[key] if isinstance(key, int) else super().__getitem__(key)


class Cursor:
    def __init__(self, cursor): self.cursor = cursor
    @property
    def rowcount(self): return self.cursor.rowcount
    def fetchone(self):
        row = self.cursor.fetchone()
        return Row(row) if row is not None else None
    def fetchall(self): return [Row(row) for row in self.cursor.fetchall()]
    def __iter__(self): return iter(self.fetchall())


class Connection:
    """Preserve repository parameter binding while adapting a small SQL dialect."""
    def __init__(self, db): self.db = db
    def execute(self, query, params=()):
        if query.lstrip().upper().startswith(('CREATE TABLE', 'CREATE INDEX')):
            # Schema is provisioned by a versioned migration, never by web requests.
            return None
        if query == 'BEGIN IMMEDIATE':
            query = "SELECT pg_advisory_xact_lock(hashtext('ai_service.demo_save'))"
        ignore = 'INSERT OR IGNORE' in query
        query = query.replace('INSERT OR IGNORE', 'INSERT')
        if ignore: query += ' ON CONFLICT DO NOTHING'
        query = query.replace("json_extract(data,'$.diagnostics.mode')", "(data::jsonb #>> '{diagnostics,mode}')")
        query = query.replace('ORDER BY rowid DESC', 'ORDER BY occurred_at DESC,id DESC' if 'impressions' in query else 'ORDER BY created_at DESC,id DESC')
        query = query.replace('SET count=count+1 WHERE count<', 'SET count=chat_turn_rate.count+1 WHERE chat_turn_rate.count<')
        query = query.replace('?', '%s')
        return Cursor(self.db.execute(query, params))
    def executemany(self, query, params):
        with self.db.cursor() as cursor: cursor.executemany(query.replace('?', '%s'), params)
    def executescript(self, script):
        for statement in script.split(';'):
            if statement.strip(): self.execute(statement)


class PostgresStore(PlaceRepository, UserRepository, InteractionRepository, RecommendationRepository, EvaluationRepository):
    dialect = 'postgres'
    schema = 'ai_service'
    vector_storage = None

    def places(self):
        rows = super().places()
        return self.vector_storage.hydrate(rows) if self.vector_storage else rows

    def get_place_vectors(self, model):
        return self.vector_storage.get_vectors(model) if self.vector_storage else super().get_place_vectors(model)

    def save_place_vectors(self, model, vectors):
        if self.vector_storage:
            self.vector_storage.save_vectors(model, vectors)
        else:
            super().save_place_vectors(model, vectors)
    def __init__(self, dsn):
        self._dsn = dsn
        with self.connection() as db:
            if not db.execute("SELECT to_regclass('ai_service.place_embeddings') AS ready").fetchone()['ready']:
                raise RuntimeError('Apply AI PostgreSQL migration before starting the service')
    @contextmanager
    def connection(self):
        try:
            with psycopg.connect(self._dsn, row_factory=dict_row, connect_timeout=10,
                                 options=f'-c search_path={self.schema},public -c statement_timeout=30000') as db:
                yield Connection(db)
        except psycopg.Error as error:
            raise ConnectionError('AI persistence unavailable') from error

    def preferences(self, user_id):
        with self.connection() as db:
            rows = db.execute("""SELECT c.name FROM public.travel_preference_categories p
                JOIN public.place_categories c ON c.id=p.place_category_id AND c.deleted_at IS NULL
                WHERE p.travel_preference_user_id::text=? AND p.deleted_at IS NULL
                UNION SELECT t.name FROM public.travel_preference_topics p
                JOIN public.topics t ON t.id=p.topic_id AND t.deleted_at IS NULL
                WHERE p.travel_preference_user_id::text=? AND p.deleted_at IS NULL""", (user_id,user_id))
            return [row['name'] for row in rows]
    def set_preferences(self, user_id, preferences):
        raise Conflict('Update preferences through the backend profile API')

    def canonical_place_id(self, place_id):
        with self.connection() as db:
            row=db.execute("""SELECT CASE WHEN source_provider='AI_CATALOG' THEN coalesce(provider_place_id,id::text) ELSE id::text END AS ai_id
                FROM public.places WHERE id::text=? OR (source_provider='AI_CATALOG' AND provider_place_id=?)
                ORDER BY (id::text=?) DESC LIMIT 1""", (place_id,place_id,place_id)).fetchone()
        if not row: raise NotFound('Place not found in primary backend catalog')
        return row['ai_id']

    def catalog_counts(self, model):
        with self.connection() as db:
            row=db.execute('SELECT count(*) AS total,count(*) FILTER(WHERE indexed=0 OR model IS DISTINCT FROM ? OR content_hash IS NULL) AS pending FROM places',(model,)).fetchone()
        return row['total'],row['pending']

    def place(self, place_id):
        row = super().place(self.canonical_place_id(place_id))
        return self.vector_storage.hydrate([row])[0] if self.vector_storage else row

    def interactions(self, user_id):
        events = super().interactions(user_id)
        if not re.fullmatch(r'[0-9a-fA-F-]{36}', user_id):
            return events
        # Favorites are authoritative in backend tables, even if another client
        # toggled them without emitting an AI tracking event.
        events = [event for event in events if event['action'] != 'favorite']
        with self.connection() as db:
            favorites = db.execute("""SELECT f.id::text,f.created_at,
                CASE WHEN p.source_provider='AI_CATALOG' THEN coalesce(p.provider_place_id,p.id::text) ELSE p.id::text END AS place_id
                FROM public.user_favorites f JOIN public.places p ON p.id=f.target_id
                WHERE f.user_id::text=? AND f.target_type='PLACE' AND p.deleted_at IS NULL AND p.status='ACTIVE'""", (user_id,))
            for row in favorites:
                events.append({'event_id':'backend-favorite:'+row['id'],'place_id':row['place_id'],
                    'action':'favorite','active':True,'occurred_at':row['created_at'].isoformat()})
        return sorted(events, key=lambda event: (event['occurred_at'],event['event_id']))

    def save_place_embedding(self, place_id, data, vector, digest, model):
        # Incoming indexing data cannot create/overwrite a second factual catalog.
        self.place(place_id)
        with self.connection() as db:
            db.execute("""INSERT INTO place_embeddings(id,vector,content_hash,model,indexed)
                VALUES(?,?,?,?,0) ON CONFLICT(id) DO UPDATE SET vector=excluded.vector,
                content_hash=excluded.content_hash,model=excluded.model,indexed=0""",
                (place_id, None if self.vector_storage else json.dumps(vector), digest, model))
    def indexing_place(self,item):
        return json.loads(self.place(item.place_id)['data'])
    def mark_place_indexed(self, place_id):
        with self.connection() as db: db.execute('UPDATE place_embeddings SET indexed=1 WHERE id=?', (place_id,))
    def deactivate_index(self, place_id):
        canonical=self.canonical_place_id(place_id)
        self.invalidate_place_index(canonical)
    def invalidate_place_index(self,canonical):
        """Invalidate an already-canonical ID even after its source row is deleted."""
        with self.connection() as db: db.execute('UPDATE place_embeddings SET indexed=0 WHERE id=?', (canonical,))


class PostgresFixtureStore(PlaceRepository, UserRepository, InteractionRepository, RecommendationRepository, EvaluationRepository):
    """Isolated benchmark fixtures; never write synthetic places into public."""
    dialect = 'postgres'
    connection = PostgresStore.connection
    def __init__(self, dsn):
        import uuid
        from pathlib import Path
        self._dsn=dsn
        self.schema='ai_fixture_'+uuid.uuid4().hex
        migration=(Path(__file__).resolve().parents[2]/'migrations/001_primary_postgres.sql').read_text(encoding='utf-8')
        with psycopg.connect(dsn) as db:
            db.execute(migration.replace('ai_service',self.schema))
            db.execute('CREATE TABLE places(id TEXT PRIMARY KEY,data TEXT NOT NULL,vector TEXT,content_hash TEXT,model TEXT,indexed INTEGER NOT NULL DEFAULT 0)')
    def close(self):
        from psycopg import sql
        if not re.fullmatch(r'ai_fixture_[a-f0-9]{32}',self.schema):
            raise RuntimeError('Invalid isolated fixture schema')
        with psycopg.connect(self._dsn) as db:
            db.execute(sql.SQL('DROP SCHEMA {} CASCADE').format(sql.Identifier(self.schema)))
