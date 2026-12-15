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
              ON CONFLICT(id) DO UPDATE SET vector=excluded.vector,content_hash=excluded.content_hash,model=excluded.model,indexed=0""",(place_id,None if self.vector_storage else json.dumps(vector),digest,model))

    def invalidate_place_index(self,canonical):
        with self.connection() as db:
            db.execute("UPDATE place_catalog SET data=jsonb_set(data,'{active}','false'::jsonb) WHERE id=?",(canonical,))
            db.execute('UPDATE place_embeddings SET indexed=0 WHERE id=?',(canonical,))

    def record_index_revision(self,canonical,revision):
        with self.connection() as db:
            db.execute('UPDATE place_catalog SET revision=greatest(revision,?) WHERE id=?',(revision,canonical))

    def sync_catalog_place(self,backend_place_id,revision,operation,place_data=None,external_place_id=None):
        """Upsert/deactivate one place in place_catalog and enqueue an outbox event atomically."""
        if operation not in ('TEXT_UPSERT','TEXT_DELETE'):
            raise ValueError('Unsupported catalog sync operation')
        if operation=='TEXT_UPSERT' and not isinstance(place_data,dict):
            raise ValueError('TEXT_UPSERT requires place payload')
        with self.connection() as db:
            if external_place_id:
                existing=db.execute("""SELECT id,revision FROM place_catalog
                  WHERE backend_place_id=? OR id=? OR id=?
                  ORDER BY (backend_place_id=?) DESC,(id=?) DESC,revision DESC,id LIMIT 1""",
                  (backend_place_id,backend_place_id,external_place_id,backend_place_id,backend_place_id)).fetchone()
            else:
                existing=db.execute("""SELECT id,revision FROM place_catalog
                  WHERE backend_place_id=? OR id=?
                  ORDER BY (backend_place_id=?) DESC,(id=?) DESC,revision DESC,id LIMIT 1""",
                  (backend_place_id,backend_place_id,backend_place_id,backend_place_id)).fetchone()
            canonical_id=existing['id'] if existing else (external_place_id or backend_place_id)
            if existing and revision < existing['revision']:
                return {'status':'SUPERSEDED','place_id':canonical_id,'backend_place_id':backend_place_id,'revision':existing['revision'],'event_id':None}
            if operation=='TEXT_UPSERT':
                payload={**place_data,'place_id':canonical_id,'active':True}
                db.execute("""INSERT INTO place_catalog(id,backend_place_id,revision,data) VALUES(?,?,?,?::jsonb)
                  ON CONFLICT(id) DO UPDATE SET backend_place_id=excluded.backend_place_id,
                    revision=greatest(place_catalog.revision,excluded.revision),data=excluded.data""",
                  (canonical_id,backend_place_id,revision,json.dumps(payload,ensure_ascii=False)))
            else:
                if not existing:
                    return {'status':'NOOP','place_id':canonical_id,'backend_place_id':backend_place_id,'revision':revision,'event_id':None}
                db.execute("""UPDATE place_catalog SET backend_place_id=?,revision=greatest(revision,?),
                  data=jsonb_set(data,'{active}','false'::jsonb) WHERE id=?""",
                  (backend_place_id,revision,canonical_id))
            legacy_row=db.execute("SELECT coalesce(max(revision),0) AS r FROM indexing_versions WHERE resource=?",('TEXT:'+canonical_id,)).fetchone()
            stream_row=db.execute("SELECT revision FROM ai_indexing.place_revisions WHERE place_id=?",(canonical_id,)).fetchone()
            legacy_rev=int(legacy_row['r']) if legacy_row else 0
            stream_rev=int(stream_row['revision']) if stream_row else 0
            next_rev=max(legacy_rev,stream_rev,revision)
            if stream_row and next_rev<=stream_rev:
                next_rev=stream_rev+1
            elif legacy_rev and next_rev<=legacy_rev:
                next_rev=legacy_rev+1
            db.execute("""INSERT INTO ai_indexing.place_revisions(place_id,backend_place_id,revision,operation)
              VALUES(?,?::uuid,?,?) ON CONFLICT(place_id) DO UPDATE SET
                backend_place_id=excluded.backend_place_id,revision=excluded.revision,
                operation=excluded.operation,updated_at=clock_timestamp()""",
              (canonical_id,backend_place_id,next_rev,operation))
            event_row=db.execute("""INSERT INTO ai_indexing.outbox(place_id,backend_place_id,revision,operation)
              VALUES(?,?::uuid,?,?) RETURNING event_id""",
              (canonical_id,backend_place_id,next_rev,operation)).fetchone()
            return {'status':'ENQUEUED','place_id':canonical_id,'backend_place_id':backend_place_id,
                    'revision':next_rev,'operation':operation,'event_id':str(event_row['event_id'])}

    def catalog_counts(self,model):
        with self.connection() as db:
            row=db.execute("SELECT count(*) AS total,count(*) FILTER(WHERE indexed=0 OR model IS DISTINCT FROM ? OR content_hash IS NULL) AS pending FROM places WHERE data::jsonb->>'active'='true'",(model,)).fetchone()
        return row['total'],row['pending']
