"""Opt-in integration tests for an AI database with no web-table dependencies."""
import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch
import uuid
from datetime import datetime,timezone

@unittest.skipUnless(os.getenv('INDEXING_TEST_DATABASE_URL'),'Requires PostgreSQL test DSN')
class AIOnlyDatabaseTests(unittest.TestCase):
    def setUp(self):
        import psycopg
        from app.database.standalone_postgres import StandalonePostgresStore
        from tests.test_recommendation import FakeEmbedding
        from app.modules.recommendation.service import RecommendationService
        from qdrant_client import QdrantClient
        self.dsn=os.environ['INDEXING_TEST_DATABASE_URL'];self.schema='ai_only_test_'+uuid.uuid4().hex;self.jobs='ai_jobs_test_'+uuid.uuid4().hex
        migration=(Path(__file__).resolve().parents[1]/'migrations/standalone/001_ai_only.sql').read_text(encoding='utf-8').replace('ai_service',self.schema).replace('ai_indexing',self.jobs)
        with psycopg.connect(self.dsn) as db:db.execute(migration)
        self.store=StandalonePostgresStore(self.dsn,self.schema);self.encoder=FakeEmbedding();self.qdrant=QdrantClient(':memory:')
        self.service=RecommendationService(self.store,self.encoder,self.qdrant,collection='fixture-standalone')
        self.guard=patch('sqlite3.connect',side_effect=AssertionError('SQLite is forbidden'));self.guard.start()
    def tearDown(self):
        import psycopg
        from psycopg import sql
        self.guard.stop();self.qdrant.close()
        with psycopg.connect(self.dsn) as db:
            for schema in (self.jobs,self.schema):
                assert schema.startswith(('ai_only_test_','ai_jobs_test_'))
                db.execute(sql.SQL('DROP SCHEMA {} CASCADE').format(sql.Identifier(schema)))
    def seed(self,pid='p'):
        from app.modules.recommendation.schemas import PlaceData
        p=PlaceData(place_id=pid,name='Bãi biển thử nghiệm',city='Đà Nẵng',place_type='Attraction',latitude=16.06,longitude=108.24,rating=4.5,review_count=20)
        return self.service.upsert_places([p],return_embeddings=True)
    def test_catalog_can_create_update_reuse_and_tombstone_without_backend(self):
        from app.modules.recommendation.schemas import PlaceData
        self.seed();calls=self.encoder.calls
        p=PlaceData.model_validate_json(self.store.place('p')['data']);p.rating=4.8
        result=self.service.upsert_places([p],return_embeddings=True)
        self.assertTrue(result['items'][0]['reused_embedding']);self.assertEqual(calls,self.encoder.calls)
        self.store.invalidate_place_index('p')
        self.assertFalse(json.loads(self.store.place('p')['data'])['active'])
    def test_external_alias_resolves_without_web_place_table(self):
        self.seed();external=str(uuid.uuid4())
        with self.store.connection() as db:db.execute('UPDATE place_catalog SET backend_place_id=? WHERE id=?',(external,'p'))
        self.assertEqual(self.store.place(external)['id'],'p')
    def test_preferences_and_history_work_for_external_user_ids(self):
        from app.modules.recommendation.schemas import InteractionEvent
        self.seed();user=str(uuid.uuid4());self.store.set_preferences(user,['biển'])
        self.assertEqual(self.store.preferences(user),['biển'])
        event=InteractionEvent(event_id='event',place_id='p',action='favorite',active=True,occurred_at=datetime.now(timezone.utc))
        self.store.save_interaction(user,event)
        self.assertEqual(self.store.interactions(user)[0]['action'],'favorite')
    def test_search_and_recommendation_use_own_catalog(self):
        from app.modules.semantic_search.text_search import PlaceSearchService
        from app.modules.semantic_search.schemas import PlaceSearchRequest
        from app.modules.recommendation.schemas import RecommendationRequest
        self.seed()
        result=PlaceSearchService(self.service).search(PlaceSearchRequest(query='biển',method='bm25',infer_filters=False))
        self.assertTrue(result['results'])
        rec=self.service.recommend(RecommendationRequest(user_id='external',mode='content_rating'))
        self.assertTrue(rec['recommendations'])
    def test_conversation_retains_cas_and_ownership(self):
        from app.memory.conversation_store import ConversationStore
        from app.core.exceptions import NotFound
        memory=ConversationStore(self.store);conv=memory.get(None,'external');conv['draft']={'city':'Đà Nẵng','days':2};memory.save('external',conv)
        loaded=memory.get(conv['conversation_id'],'external');self.assertEqual(loaded['draft']['days'],2)
        with self.assertRaises(NotFound):memory.get(conv['conversation_id'],'other')
    def test_no_auth_payment_or_booking_fields_and_no_public_view_dependency(self):
        with self.store.connection() as db:
            columns=[r['column_name'] for r in db.execute('SELECT column_name FROM information_schema.columns WHERE table_schema=?',(self.schema,))]
            self.assertFalse({'password','password_hash','email','phone_number','payment_id','booking_id'}&set(columns))
            view=db.execute('SELECT pg_get_viewdef(?::regclass) AS definition',(self.schema+'.places',)).fetchone()['definition']
            self.assertNotIn('public.',view)
    def test_minimal_chat_creates_draft_with_only_ai_database(self):
        from fastapi.testclient import TestClient
        from app.main import create_app
        from tests.test_recommendation import place
        from app.modules.recommendation.schemas import PlaceData
        for i in range(4):self.service.upsert_places([PlaceData(**place(str(i)))])
        def matrix(points,*args,**kwargs):
            n=len(points);return {'source':'fixture','estimated':False,'warnings':[],
                'minutes':[[0 if i==j else 5 for j in range(n)] for i in range(n)],'kilometers':[[0 if i==j else 1 for j in range(n)] for i in range(n)]}
        with patch.dict(os.environ,{'AI_DATABASE_MODE':'standalone','RECOMMENDATION_API_KEY':'','RECOMMENDATION_COLLECTION':'fixture-standalone','TRIP_ROUTING_PROVIDER':'configured','TRIP_ORS_MODE':'auto','ORS_API_KEY':''}),patch('app.main.create_store',return_value=self.store),patch('app.database.factory.create_store',return_value=self.store),patch('app.modules.trip_planner.route_matrix.RouteMatrix.build',side_effect=matrix),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=matrix):
            app=create_app(embedding=self.encoder,qdrant=self.qdrant)
            with TestClient(app) as client:
                response=client.post('/api/v1/chat',json={'user_id':'external','preview_only':True,'use_llm':False,'message':'Lập lịch Đà Nẵng 1 ngày cho 2 người'})
                self.assertEqual(response.status_code,200,response.text)
                self.assertEqual(response.json()['status'],'preview_created',response.json())
                from app.tools.tool_registry import ToolRegistry
                draft=response.json()['trip'];registry=ToolRegistry(self.service,'external',save_authorized=True)
                saved=registry.execute('save_trip',{'draft_id':draft['draft_id'],'name':'AI-owned saved trip'})
                read=registry.execute('get_trip_details',{'trip_id':saved['id'],'saved':True})
                self.assertEqual(read['id'],saved['id'])

if __name__=='__main__':unittest.main()
