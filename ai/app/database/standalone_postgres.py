"""AI-owned PostgreSQL catalog and state; no SQL against the web database."""
import json
import re
from contextlib import contextmanager
import psycopg
from psycopg.rows import dict_row
from .postgres import PostgresStore,Connection
from .repositories.user_repository import UserRepository
from .repositories.interaction_repository import InteractionRepository
from app.core.exceptions import NotFound

class StandalonePostgresStore(PostgresStore):
    def __init__(self,dsn,schema='ai_service'):
        if not re.fullmatch(r'[a-z_][a-z0-9_]{0,62}',schema):raise ValueError('Invalid AI schema')
        self._dsn=dsn;self.schema=schema
        with self.connection() as db:
            if not db.execute('SELECT to_regclass(?) AS ready',(schema+'.place_catalog',)).fetchone()['ready']:
                raise RuntimeError('Apply standalone AI migration before starting the service')

    @contextmanager
    def connection(self):
        try:
            with psycopg.connect(self._dsn,row_factory=dict_row,connect_timeout=10,
                options=f'-c search_path={self.schema},pg_catalog -c statement_timeout=30000') as db:
                yield Connection(db)
        except psycopg.Error as exc:raise ConnectionError('AI persistence unavailable') from exc

    def canonical_place_id(self,place_id):
        with self.connection() as db:
            row=db.execute("""SELECT id FROM place_catalog WHERE id=? OR backend_place_id=?
              ORDER BY (id=?) DESC,(data->>'active'='true') DESC,revision DESC,id LIMIT 1""",(place_id,place_id,place_id)).fetchone()
        if not row:raise NotFound('Place not found in AI catalog')
        return row['id']

    def preferences(self,user_id):
        with self.connection() as db:row=db.execute('SELECT preferences FROM user_profiles WHERE user_id=?',(user_id,)).fetchone()
        return row['preferences'] if row else []

    def set_preferences(self,user_id,preferences):
        if not isinstance(preferences,list) or any(not isinstance(x,str) or not x.strip() for x in preferences):raise ValueError('Preferences must be nonempty text values')
        with self.connection() as db:
            db.execute('INSERT INTO user_profiles(user_id,preferences) VALUES(?,?::jsonb) ON CONFLICT(user_id) DO UPDATE SET preferences=excluded.preferences',(user_id,json.dumps(preferences,ensure_ascii=False)))

    def interactions(self,user_id):
        return InteractionRepository.interactions(self,user_id)

    def indexing_place(self,item):
        # Authenticated indexing commands, not LLM output, own the catalog facts.
        return item.model_dump(mode='json')

    def save_place_embedding(self,place_id,data,vector,digest,model):
        with self.connection() as db:
            db.execute('INSERT INTO place_catalog(id,data) VALUES(?,?::jsonb) ON CONFLICT(id) DO UPDATE SET data=excluded.data',(place_id,json.dumps(data,ensure_ascii=False)))
            db.execute("""INSERT INTO place_embeddings(id,vector,content_hash,model,indexed) VALUES(?,?,?,?,0)
              ON CONFLICT(id) DO UPDATE SET vector=excluded.vector,content_hash=excluded.content_hash,model=excluded.model,indexed=0""",(place_id,json.dumps(vector),digest,model))

    def invalidate_place_index(self,canonical):
        with self.connection() as db:
            db.execute("UPDATE place_catalog SET data=jsonb_set(data,'{active}','false'::jsonb) WHERE id=?",(canonical,))
            db.execute('UPDATE place_embeddings SET indexed=0 WHERE id=?',(canonical,))

    def record_index_revision(self,canonical,revision):
        with self.connection() as db:
            db.execute('UPDATE place_catalog SET revision=greatest(revision,?) WHERE id=?',(revision,canonical))

    def catalog_counts(self,model):
        with self.connection() as db:
            row=db.execute("SELECT count(*) AS total,count(*) FILTER(WHERE indexed=0 OR model IS DISTINCT FROM ? OR content_hash IS NULL) AS pending FROM places WHERE data::jsonb->>'active'='true'",(model,)).fetchone()
        return row['total'],row['pending']
