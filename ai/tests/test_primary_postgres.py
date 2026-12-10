"""Legacy backend-connected PostgreSQL tests; standalone coverage is in test_ai_only_database.

Uses unique AI state IDs; deletes only its own records. No LLM, embedding, ORS
or catalog writes. Run explicitly, not in offline default test discovery.
"""
import json
import os
import unittest
import uuid
from datetime import datetime, timezone
from unittest.mock import patch

@unittest.skipUnless(os.environ.get('AI_DATABASE_URL') and os.environ.get('AI_DATABASE_MODE','backend')=='backend',
                    'Legacy shared-backend tests require AI_DATABASE_URL and AI_DATABASE_MODE=backend')
class PrimaryPostgresTests(unittest.TestCase):
    def setUp(self):
        self.guard = patch('sqlite3.connect', side_effect=AssertionError('SQLite must never be opened'))
        self.guard.start()
        from app.database.factory import create_store
        self.store = create_store()
        self.user = 'pg-test-'+str(uuid.uuid4())
        self.ids = []
        self.evaluation_ids = []
        self.report_ids = []
    def tearDown(self):
        with self.store.connection() as db:
            for table in ('trip_conversations','trip_previews','trip_preview_history','chat_turn_rate','chat_turn_locks','chat_turn_replays','recommendation_interactions','impressions','demo_saved_trips'):
                db.execute(f'DELETE FROM {table} WHERE user_id=?', (self.user,))
            for evaluation_id in self.evaluation_ids:
                db.execute('DELETE FROM search_evaluations WHERE id=?',(evaluation_id,))
            for report_id in self.report_ids:
                db.execute('DELETE FROM module_evaluation_reports WHERE id=?',(report_id,))
        self.guard.stop()

    def test_catalog_is_a_view_of_primary_backend(self):
        with self.store.connection() as db:
            kind = db.execute("SELECT relkind FROM pg_class WHERE oid='ai_service.places'::regclass").fetchone()[0]
            self.assertEqual(kind,'v')
            original=db.execute("SELECT id::text,name,CASE WHEN source_provider='AI_CATALOG' THEN coalesce(provider_place_id,id::text) ELSE id::text END AS ai_id FROM public.places WHERE deleted_at IS NULL LIMIT 1").fetchone()
        actual=json.loads(self.store.place(original['ai_id'])['data'])
        self.assertEqual(actual['name'], original['name'])

    def test_user_preferences_are_from_backend_view(self):
        with self.store.connection() as db:
            kind=db.execute("SELECT relkind FROM pg_class WHERE oid='ai_service.users'::regclass").fetchone()[0]
            self.assertEqual(kind,'v')
            user=db.execute('SELECT id,preferences FROM ai_service.users LIMIT 1').fetchone()
        self.assertEqual(sorted(self.store.preferences(user['id'])),sorted(json.loads(user['preferences'])))

    def test_evaluation_roundtrip_rejects_stale_version(self):
        from app.core.exceptions import Conflict
        eid=str(uuid.uuid4());self.evaluation_ids.append(eid)
        data={'id':eid,'created_at':datetime.now(timezone.utc).isoformat(),'version':1,
              'query':'test','corpus':[{'place_id':'scope-place'}],'labels':{}}
        self.store.create_evaluation(data)
        saved=self.store.save_evaluation_labels(eid,1,{'scope-place':3})
        self.assertEqual(saved['labels'],{'scope-place':3})
        with self.assertRaises(Conflict): self.store.save_evaluation_labels(eid,1,{'scope-place':0})
        self.assertEqual(self.store.evaluation(eid)['labels'],{'scope-place':3})

    def test_interaction_roundtrip_and_idempotency(self):
        from app.modules.recommendation.schemas import InteractionEvent
        place=self.store.places()[0]['id']
        event=InteractionEvent(event_id=str(uuid.uuid4()),place_id=place,action='view',occurred_at=datetime.now(timezone.utc))
        self.assertTrue(self.store.save_interaction(self.user,event))
        self.assertFalse(self.store.save_interaction(self.user,event))
        self.assertEqual(self.store.interactions(self.user)[0]['place_id'],place)

    def test_conversation_compare_and_swap_and_ownership(self):
        from app.memory.conversation_store import ConversationStore
        from app.core.exceptions import Conflict,NotFound
        memory=ConversationStore(self.store)
        initial=memory.get(None,self.user);initial['draft']={'city':'Da Nang','days':3}
        memory.save(self.user,initial)
        a=memory.get(initial['conversation_id'],self.user)
        b=memory.get(initial['conversation_id'],self.user)
        a['draft']['days']=4;memory.save(self.user,a)
        with self.assertRaises(Conflict): memory.save(self.user,b)
        self.assertEqual(memory.get(initial['conversation_id'],self.user)['draft']['days'],4)
        with self.assertRaises(NotFound): memory.get(initial['conversation_id'],'other-user')

    def test_chat_turn_replay_and_lock_cleanup(self):
        from app.memory.chat_execution import ChatExecution
        from app.workflows.chat_workflow import UnifiedChatRequest
        body=UnifiedChatRequest(user_id=self.user,message='hello',request_id=str(uuid.uuid4()),use_llm=False)
        calls=[]
        def execute(): calls.append(1);return {'status':'answered','message':'test'}
        a=ChatExecution(self.store).run(body,execute)
        b=ChatExecution(self.store).run(body,execute)
        self.assertEqual(a,b);self.assertEqual(len(calls),1)

    def test_recent_recommendations_json_and_order(self):
        result={'request_id':str(uuid.uuid4()),'user_id':self.user,'recommendations':[],
                'diagnostics':{'mode':'personalized_mmr'}}
        now=datetime.now(timezone.utc).isoformat()
        self.store.save_recommendation(result,now)
        self.assertEqual(self.store.recent_personalized(self.user,now),[result])

    def test_no_sqlite_fallback_without_dsn(self):
        from app.database.factory import create_store
        with patch.dict(os.environ,{'AI_DATABASE_URL':''}):
            with self.assertRaises(RuntimeError): create_store()

    def test_online_evaluation_fixture_also_uses_postgres(self):
        from app.database.factory import create_store
        fixture=create_store('explicit-benchmark-fixture')
        try:
            with fixture.connection() as db:
                db.execute('INSERT INTO users VALUES(?,?)',('fixture-user','["beach"]'))
            self.assertEqual(fixture.preferences('fixture-user'),['beach'])
            self.assertNotEqual(fixture.schema,'public')
        finally:fixture.close()

    def test_report_remains_readable_after_json_artifact_removed(self):
        import tempfile
        from pathlib import Path
        from app.modules.module_evaluation.report_store import save,read_report
        rid=str(uuid.uuid4());self.report_ids.append(rid)
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/(rid+'.json')
            save(path,{'kind':'planner','status':'completed','rows':[]})
            path.unlink()
            self.assertEqual(read_report(rid)['status'],'completed')

    def test_fixture_http_index_and_recommend_without_sqlite(self):
        from app.main import create_app
        from fastapi.testclient import TestClient
        from qdrant_client import QdrantClient
        class Encoder:
            model_name='pg-fixture-test';dimensions=4;max_text_length=8000;device='cpu'
            def embed_text(self,text):return [1.,0.,0.,0.]
            def embed_batch(self,texts):return [self.embed_text(text) for text in texts]
        with patch.dict(os.environ,{'RECOMMENDATION_API_KEY':''}):
            with TestClient(create_app(embedding=Encoder(),qdrant=QdrantClient(':memory:'),db_path='isolated-fixture')) as client:
                response=client.post('/api/v1/places/batch',json={'places':[{'place_id':'pg-fixture-place','name':'Beach park','place_type':'Attraction','city':'Fixture City','rating':4.5,'review_count':10}]})
                self.assertEqual(response.status_code,200,response.text)
                response=client.post('/api/v1/recommendations',json={'user_id':'fixture-user','mode':'auto','preferences':['beach']})
                self.assertEqual(response.status_code,200,response.text)
                self.assertEqual(response.json()['recommendations'][0]['place_id'],'pg-fixture-place')
                response=client.post('/api/v1/recommendations',json={'user_id':'fixture-user','query':'khách sạn có hồ bơi','infer_place_type':True})
                self.assertEqual(response.status_code,200,response.text)
                self.assertEqual(response.json()['recommendations'],[])
                response=client.post('/api/v1/recommendations',json={'user_id':'fixture-user','query':'khách sạn có hồ bơi','infer_place_type':True,'place_type':'Attraction'})
                self.assertEqual(response.status_code,200,response.text)
                self.assertEqual(response.json()['recommendations'][0]['place_type'],'Attraction')

    def test_preview_save_version_and_owner(self):
        from app.database.repositories.demo_trip_repository import DemoTripRepository
        from app.core.exceptions import Conflict,NotFound
        from datetime import timedelta
        draft_id=str(uuid.uuid4())
        data={'version':1,'request':{'city':'Da Nang'},'result':{'days':[]}}
        with self.store.connection() as db:
            db.execute('INSERT INTO trip_previews VALUES(?,?,?,?,?)',
                (draft_id,self.user,1,json.dumps(data),(datetime.now(timezone.utc)+timedelta(hours=1)).isoformat()))
        repo=DemoTripRepository(self.store)
        result=repo.save(self.user,draft_id,1,'Persistence test')
        self.assertEqual(repo.get(result['id'],self.user)['version'],1)
        self.assertEqual(repo.save(self.user,draft_id,1,'Persistence test')['id'],result['id'])
        with self.assertRaises(Conflict):repo.save(self.user,draft_id,2,'Wrong version')
        with self.assertRaises(NotFound):repo.get(result['id'],'other-user')
        repo.delete(result['id'],self.user,1)

    def test_ors_cache_does_not_call_sqlite_or_provider(self):
        from app.modules.trip_planner.standalone_ors import StandaloneOrs
        import hashlib,time
        locations=[{'latitude':1.123456789,'longitude':2.987654321},{'latitude':1.123456788,'longitude':2.987654322}]
        coordinates=[[p['longitude'],p['latitude']] for p in locations]
        ors=StandaloneOrs()
        values=[]
        for i,j in ((0,1),(1,0)):
            key=hashlib.sha256(json.dumps([ors.base,'driving-car',coordinates[i],coordinates[j]],separators=(',',':')).encode()).hexdigest()
            values.append((key,120.0,1000.0,time.time()+3600))
        try:
            with self.store.connection() as db:db.executemany('INSERT INTO route_pairs VALUES(?,?,?,?)',values)
            with patch.object(ors,'table',side_effect=AssertionError('Must use PostgreSQL route cache')):
                result=ors.build(locations,'driving')
            self.assertIsInstance(result,dict)
        finally:
            with self.store.connection() as db:
                for value in values:db.execute('DELETE FROM route_pairs WHERE key=?',(value[0],))

if __name__=='__main__': unittest.main()
