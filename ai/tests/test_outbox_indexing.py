"""Offline worker contracts + opt-in PostgreSQL trigger tests in owned schemas."""
import copy
import json
import os
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import Mock,patch
import uuid
from app.indexing.worker import parse_event,handle,IndexFailure,invoke
from app.indexing.config import Config

def event():return {'schemaVersion':1,'eventId':str(uuid.uuid4()),'backendPlaceId':str(uuid.uuid4()),'placeId':'legacy-ai-id','revision':3,'operation':'TEXT_UPSERT','occurredAt':'2026-12-10T08:00:00+00:00'}

class WorkerContracts(unittest.TestCase):
    def setUp(self):
        self.config=Config('postgresql://test','amqps://test','http://ai:9000','test')
        self.broker=Mock();self.broker.retry='retry';self.broker.dead='dead';self.repo=Mock()
        self.repo.begin.return_value=(12,{'processing_attempts':1})
        self.method=SimpleNamespace(delivery_tag=7);self.raw=json.dumps(event()).encode()
    def test_only_text_events(self):
        for kind in ('IMAGE_UPSERT','IMAGE_DELETE','OTHER'):
            e=event();e['operation']=kind
            with self.assertRaises(ValueError):parse_event(json.dumps(e).encode())
    def test_invalid_event_types_and_extra_data(self):
        for changes in ({'revision':True},{'revision':0},{'revision':1.1},{'schemaVersion':True},{'schemaVersion':2},{'eventId':'x'},{'placeId':None},{'occurredAt':'2026-12-10'},{'secret':'no'}):
            e={**event(),**changes}
            with self.assertRaises((ValueError,TypeError)):parse_event(json.dumps(e).encode())
    def test_success_records_result_before_ack(self):
        sequence=[];self.repo.finish.side_effect=lambda *a,**k:sequence.append('saved')
        self.broker.channel.basic_ack.side_effect=lambda *a:sequence.append('ack')
        call=Mock(return_value={'status':'SUCCEEDED','timings_ms':{'EMBEDDING':12}})
        handle(self.broker,self.repo,self.config,self.method,self.raw,call)
        self.assertEqual(sequence,['saved','ack']);call.assert_called_once()
    def test_superseded_is_acknowledged_without_retry(self):
        handle(self.broker,self.repo,self.config,self.method,self.raw,Mock(return_value={'status':'SUPERSEDED'}))
        self.broker.publish.assert_not_called();self.broker.channel.basic_ack.assert_called_once_with(7)
        self.assertEqual(self.repo.finish.call_args.args[2],'SUPERSEDED')
    def test_transient_failure_is_confirmed_to_retry_before_ack(self):
        sequence=[];self.broker.publish.side_effect=lambda *a:sequence.append('publish')
        self.repo.finish.side_effect=lambda *a,**k:sequence.append('saved')
        self.broker.channel.basic_ack.side_effect=lambda *a:sequence.append('ack')
        handle(self.broker,self.repo,self.config,self.method,self.raw,Mock(side_effect=IndexFailure('AI_HTTP_503')))
        self.assertEqual(sequence,['publish','saved','ack']);self.assertEqual(self.broker.publish.call_args.args[2],'retry')
    def test_retry_publication_failure_never_acknowledges_original(self):
        self.broker.publish.side_effect=ConnectionError('test')
        with self.assertRaises(ConnectionError):handle(self.broker,self.repo,self.config,self.method,self.raw,Mock(side_effect=IndexFailure('AI_HTTP_503')))
        self.broker.channel.basic_ack.assert_not_called();self.repo.finish.assert_not_called()
    def test_retry_exhaustion_routes_to_dead_queue(self):
        self.repo.begin.return_value=(12,{'processing_attempts':5})
        handle(self.broker,self.repo,self.config,self.method,self.raw,Mock(side_effect=IndexFailure('AI_HTTP_503')))
        self.assertEqual(self.broker.publish.call_args.args[2],'dead');self.assertEqual(self.repo.finish.call_args.args[2],'DEAD')
    def test_auth_error_is_not_retried(self):
        handle(self.broker,self.repo,self.config,self.method,self.raw,Mock(side_effect=IndexFailure('AI_HTTP_401',False)))
        self.assertEqual(self.broker.publish.call_args.args[2],'dead')
    def test_terminal_duplicate_does_not_call_ai(self):
        for status in ('SUCCEEDED','SUPERSEDED','DEAD'):
            self.repo.begin.return_value=(None,{'index_status':status});call=Mock()
            handle(self.broker,self.repo,self.config,self.method,self.raw,call);call.assert_not_called()
    def test_concurrent_duplicate_waits_for_existing_lease(self):
        self.repo.begin.return_value=(None,{'index_status':'PROCESSING'});call=Mock()
        handle(self.broker,self.repo,self.config,self.method,self.raw,call)
        call.assert_not_called();self.broker.publish.assert_called_once();self.repo.finish.assert_not_called()
    def test_unregistered_event_is_rejected_without_ai(self):
        self.repo.begin.side_effect=ValueError('EVENT_NOT_REGISTERED');call=Mock()
        handle(self.broker,self.repo,self.config,self.method,self.raw,call)
        call.assert_not_called();self.broker.channel.basic_reject.assert_called_once_with(7,requeue=False)
    def test_malformed_message_never_reaches_database(self):
        handle(self.broker,self.repo,self.config,self.method,b'{broken')
        self.repo.begin.assert_not_called();self.broker.channel.basic_reject.assert_called_once()
    def test_config_rejects_redirectable_or_credential_origins(self):
        for url in ('file:///tmp/x','http://user:pass@ai','http://ai/path','http://ai?x=1'):
            with patch.dict(os.environ,{'INDEXING_DATABASE_URL':'postgresql://db','RABBITMQ_URL':'amqps://host','AI_SERVICE_API_KEY':'secret','INDEXING_AI_URL':url}):
                with self.assertRaises(ValueError):Config.load()
    def test_invalid_ai_response_is_not_treated_as_success(self):
        for response in ([],{'status':'SUCCEEDED','revision':2},{'status':'SUCCEEDED','revision':3,'timings_ms':{'EMBEDDING':-1}}):
            with patch('app.indexing.worker.build_opener') as opener:
                opener.return_value.open.return_value.__enter__.return_value.read.return_value=json.dumps(response).encode()
                with self.assertRaises(IndexFailure):invoke(self.config,event())
    def test_ai_schema_and_auth_errors_are_permanent(self):
        from urllib.error import HTTPError
        for status,retry in ((401,False),(403,False),(422,False),(429,True),(503,True)):
            with patch('app.indexing.worker.build_opener') as opener:
                opener.return_value.open.side_effect=HTTPError('http://ai',status,'test',{},None)
                with self.assertRaises(IndexFailure) as err:invoke(self.config,event())
                self.assertEqual(err.exception.retryable,retry)

@unittest.skipUnless(os.getenv('INDEXING_TEST_DATABASE_URL'),'Set INDEXING_TEST_DATABASE_URL for isolated PostgreSQL tests')
class PostgresTriggers(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import psycopg
        cls.db=psycopg.connect(os.environ['INDEXING_TEST_DATABASE_URL'],autocommit=True)
        cls.cat='it_cat_'+uuid.uuid4().hex;cls.idx='it_idx_'+uuid.uuid4().hex;cls.legacy='it_legacy_'+uuid.uuid4().hex
        cls.db.execute(f'CREATE SCHEMA {cls.cat}');cls.db.execute(f'CREATE SCHEMA {cls.legacy}')
        cls.db.execute(f'CREATE TABLE {cls.legacy}.indexing_versions(resource text,revision integer)')
        cls.db.execute(f'''CREATE TABLE {cls.cat}.places(id uuid PRIMARY KEY,name text,status text,description text,source_provider text,provider_place_id text,deleted_at timestamptz,updated_at timestamptz,catalog_version integer)''')
        for table in ('place_category_mappings','place_topics','reference_prices','place_images'):
            cls.db.execute(f'CREATE TABLE {cls.cat}.{table}(id uuid PRIMARY KEY,place_id uuid,place_category_id uuid,topic_id uuid,image_id uuid,deleted_at timestamptz,updated_at timestamptz)')
        for table in ('place_categories','topics','images'):
            cls.db.execute(f'CREATE TABLE {cls.cat}.{table}(id uuid PRIMARY KEY,name text,deleted_at timestamptz,updated_at timestamptz)')
        raw=(Path(__file__).resolve().parents[2]/'be/indexing/001_place_text_outbox.sql').read_text(encoding='utf-8')
        cls.sql=raw.replace('ai_indexing',cls.idx).replace('ai_service.',cls.legacy+'.').replace('public.',cls.cat+'.')
        cls.db.execute(cls.sql)
    @classmethod
    def tearDownClass(cls):
        # These identifiers are generated by this test; never user-provided schemas.
        for schema in (cls.idx,cls.cat,cls.legacy):
            assert schema.startswith(('it_idx_','it_cat_','it_legacy_')) and len(schema)<64
            cls.db.execute(f'DROP SCHEMA {schema} CASCADE')
        cls.db.close()
    def place(self,**changes):
        pid=uuid.uuid4();data={'name':'Fixture','status':'ACTIVE',**changes}
        self.db.execute(f'INSERT INTO {self.cat}.places(id,name,status,source_provider,provider_place_id) VALUES(%s,%s,%s,%s,%s)',(pid,data['name'],data['status'],data.get('source_provider'),data.get('provider_place_id')))
        return pid
    def events(self,pid):return self.db.execute(f'SELECT place_id,revision,operation FROM {self.idx}.outbox WHERE backend_place_id=%s ORDER BY created_at,event_id',(pid,)).fetchall()
    def repo(self):
        from contextlib import contextmanager
        from psycopg.rows import dict_row
        from app.indexing.repository import Repository
        repo=Repository(Config('unused','unused','http://ai','test'))
        owner=self
        class IsolatedConnection:
            def execute(self,query,params=()):
                cur=owner.db.cursor(row_factory=dict_row)
                cur.execute(query.replace('ai_indexing.',owner.idx+'.'),params)
                return cur
        @contextmanager
        def connection():
            with self.db.transaction():yield IsolatedConnection()
        repo.connection=connection
        return repo
    def test_create_and_update_capture_same_canonical_id(self):
        pid=self.place(source_provider='AI_CATALOG',provider_place_id='legacy-'+uuid.uuid4().hex)
        self.db.execute(f'UPDATE {self.cat}.places SET name=%s WHERE id=%s',('Changed',pid))
        es=self.events(pid);self.assertEqual(len(es),2);self.assertEqual(es[0][0],es[1][0]);self.assertEqual([e[1] for e in es],[1,2])
    def test_rollback_rolls_back_outbox(self):
        pid=uuid.uuid4()
        with self.assertRaisesRegex(RuntimeError,'rollback'):
            with self.db.transaction():
                self.db.execute(f'INSERT INTO {self.cat}.places(id,status) VALUES(%s,\'ACTIVE\')',(pid,));raise RuntimeError('rollback')
        self.assertFalse(self.events(pid))
    def test_soft_delete_and_reactivate_and_hard_delete(self):
        pid=self.place()
        self.db.execute(f'UPDATE {self.cat}.places SET deleted_at=clock_timestamp() WHERE id=%s',(pid,))
        self.db.execute(f'UPDATE {self.cat}.places SET deleted_at=NULL WHERE id=%s',(pid,))
        self.db.execute(f'DELETE FROM {self.cat}.places WHERE id=%s',(pid,))
        self.assertEqual([e[2] for e in self.events(pid)],['TEXT_UPSERT','TEXT_DELETE','TEXT_UPSERT','TEXT_DELETE'])
    def test_metadata_only_clock_bump_is_ignored(self):
        pid=self.place();self.db.execute(f'UPDATE {self.cat}.places SET updated_at=clock_timestamp(),catalog_version=100 WHERE id=%s',(pid,))
        self.assertEqual(len(self.events(pid)),1)
    def test_relation_and_shared_category_rename_emit_events(self):
        pid=self.place();category=uuid.uuid4()
        self.db.execute(f'INSERT INTO {self.cat}.place_categories(id,name) VALUES(%s,\'Beach\')',(category,))
        self.db.execute(f'INSERT INTO {self.cat}.place_category_mappings(id,place_id,place_category_id) VALUES(%s,%s,%s)',(uuid.uuid4(),pid,category))
        self.db.execute(f'UPDATE {self.cat}.place_categories SET name=\'Nature\' WHERE id=%s',(category,))
        self.assertEqual(len(self.events(pid)),3)
    def test_canonical_id_change_emits_old_tombstone(self):
        old='old-'+uuid.uuid4().hex;new='new-'+uuid.uuid4().hex
        pid=self.place(source_provider='AI_CATALOG',provider_place_id=old)
        self.db.execute(f'UPDATE {self.cat}.places SET provider_place_id=%s WHERE id=%s',(new,pid))
        es=self.events(pid);self.assertEqual([(e[0],e[2]) for e in es],[(old,'TEXT_UPSERT'),(old,'TEXT_DELETE'),(new,'TEXT_UPSERT')])
    def test_legacy_revision_is_respected(self):
        name='legacy-'+uuid.uuid4().hex
        self.db.execute(f'INSERT INTO {self.legacy}.indexing_versions VALUES(%s,50)',('TEXT:'+name,))
        pid=self.place(source_provider='AI_CATALOG',provider_place_id=name)
        self.assertEqual(self.events(pid)[0][1],51)
    def test_install_is_idempotent_without_reindex(self):
        before=self.db.execute(f'SELECT count(*) FROM {self.idx}.outbox').fetchone()[0]
        self.db.execute(self.sql)
        self.assertEqual(self.db.execute(f'SELECT count(*) FROM {self.idx}.outbox').fetchone()[0],before)
    def test_recover_lost_delivery_from_durable_outbox(self):
        pid=self.place()
        self.db.execute(f"UPDATE {self.idx}.outbox SET publish_status='PUBLISHED',published_at=clock_timestamp()-interval '10 minutes',index_status='RETRY' WHERE backend_place_id=%s",(pid,))
        self.assertGreaterEqual(self.repo().recover(),1)
        self.assertEqual(self.db.execute(f'SELECT publish_status FROM {self.idx}.outbox WHERE backend_place_id=%s',(pid,)).fetchone()[0],'PENDING')
    def test_recovery_does_not_flood_a_recent_republication(self):
        from psycopg.rows import dict_row
        pid=self.place();repo=self.repo()
        with self.db.cursor(row_factory=dict_row) as cur:
            row=cur.execute(f'SELECT * FROM {self.idx}.outbox WHERE backend_place_id=%s',(pid,)).fetchone()
        e=repo.envelope(row);attempt,_=repo.begin(e);repo.finish(e['eventId'],attempt,'RETRY',1,error='TEST')
        self.db.execute(f"UPDATE {self.idx}.attempts SET finished_at=clock_timestamp()-interval '10 minutes' WHERE event_id=%s",(row['event_id'],))
        self.db.execute(f"UPDATE {self.idx}.outbox SET publish_status='PUBLISHED',published_at=clock_timestamp()-interval '10 minutes' WHERE event_id=%s",(row['event_id'],))
        self.assertGreaterEqual(repo.recover(),1)
        claimed,token=repo.claim(1000);own=next(r for r in claimed if r['event_id']==row['event_id'])
        repo.published(own['event_id'],token);repo.recover()
        self.assertEqual(self.db.execute(f'SELECT publish_status FROM {self.idx}.outbox WHERE event_id=%s',(row['event_id'],)).fetchone()[0],'PUBLISHED')
    def test_worker_lease_and_attempt_fencing(self):
        from psycopg.rows import dict_row
        pid=self.place();repo=self.repo()
        with self.db.cursor(row_factory=dict_row) as cur:
            row=cur.execute(f'SELECT * FROM {self.idx}.outbox WHERE backend_place_id=%s',(pid,)).fetchone()
        e=repo.envelope(row);first,_=repo.begin(e);duplicate,_=repo.begin(e)
        self.assertIsNone(duplicate)
        self.db.execute(f"UPDATE {self.idx}.outbox SET processing_lease_until=clock_timestamp()-interval '1 second' WHERE event_id=%s",(row['event_id'],))
        second,_=repo.begin(e);self.assertNotEqual(first,second)
        repo.finish(e['eventId'],first,'SUCCEEDED',1,{'timings_ms':{}})
        self.assertEqual(self.db.execute(f'SELECT index_status FROM {self.idx}.outbox WHERE event_id=%s',(row['event_id'],)).fetchone()[0],'PROCESSING')
        repo.finish(e['eventId'],second,'SUCCEEDED',2,{'timings_ms':{'EMBEDDING':1}})
        self.assertIsNone(repo.begin(e)[0])
    def test_publisher_claim_lease_and_confirmation(self):
        from psycopg.rows import dict_row
        pid=self.place();repo=self.repo();rows,token=repo.claim(1000)
        row=next(r for r in rows if str(r['backend_place_id'])==str(pid))
        # A concurrent publisher cannot claim an unexpired lease.
        again,_=repo.claim(1000);self.assertNotIn(row['event_id'],[r['event_id'] for r in again])
        repo.published(row['event_id'],str(uuid.uuid4()))
        self.assertEqual(self.db.execute(f'SELECT publish_status FROM {self.idx}.outbox WHERE event_id=%s',(row['event_id'],)).fetchone()[0],'PENDING')
        repo.published(row['event_id'],token)
        self.assertEqual(self.db.execute(f'SELECT publish_status FROM {self.idx}.outbox WHERE event_id=%s',(row['event_id'],)).fetchone()[0],'PUBLISHED')

if __name__=='__main__':unittest.main()
