"""Opt-in live RabbitMQ -> BGE -> Qdrant canary, always deletes its own place.

Requires --run-live. Never edits an existing place or indexes the whole catalog.
Credentials are loaded from env; only the UUID of this test is written to report.
"""
import argparse
import json
import os
from pathlib import Path
import sys
import time
import uuid
from urllib.error import HTTPError,URLError
from urllib.request import Request,urlopen
import psycopg
from psycopg.conninfo import make_conninfo
from psycopg.rows import dict_row
from dotenv import load_dotenv

ROOT=Path(__file__).resolve().parents[2]
def main():
    parser=argparse.ArgumentParser();parser.add_argument('--run-live',action='store_true');parser.add_argument('--db-host');parser.add_argument('--api',default='http://127.0.0.1:9002');parser.add_argument('--qdrant',default='http://127.0.0.1:6335');args=parser.parse_args()
    if not args.run_live:parser.error('Explicit --run-live is required')
    load_dotenv(ROOT/'.env',override=False)
    dsn=os.getenv('INDEXING_DATABASE_URL') or os.environ['AI_DATABASE_URL']
    if args.db_host:dsn=make_conninfo(dsn,host=args.db_host,port=5432)
    key=os.getenv('AI_SERVICE_API_KEY') or os.getenv('RECOMMENDATION_API_KEY','')
    pid=str(uuid.uuid4());checks=[];deleted=False
    report=ROOT/'outputs/indexing-implementation/live-smoke.json'
    def save():report.write_text(json.dumps({'place_id':pid,'checks':checks,'cleaned_up':deleted},ensure_ascii=False,indent=2,default=str),encoding='utf-8')
    def log(name,**data):
        checks.append({'check':name,**data});save();print(name,json.dumps(data,ensure_ascii=False,default=str),flush=True)
    def api(path,body=None):
        req=Request(args.api+path,data=json.dumps(body).encode() if body is not None else None,headers={'X-API-Key':key,'Content-Type':'application/json'})
        with urlopen(req,timeout=120) as r:return json.load(r)
    def wait():
        deadline=time.monotonic()+150
        while time.monotonic()<deadline:
            rows=db.execute('SELECT event_id,place_id,revision,operation,index_status,last_error_code FROM ai_indexing.outbox WHERE backend_place_id=%s ORDER BY revision DESC LIMIT 1',(pid,)).fetchall()
            if rows and rows[0]['index_status'] in ('SUCCEEDED','SUPERSEDED'):return rows[0]
            if rows and rows[0]['index_status']=='DEAD':raise RuntimeError('Canary indexing DEAD: '+str(rows[0]['last_error_code']))
            time.sleep(1)
        raise TimeoutError('Canary indexing did not finish')
    def cached():
        row=db.execute('SELECT result FROM ai_service.indexing_versions WHERE resource=%s',('TEXT:'+pid,)).fetchone()
        return json.loads(row['result'])
    def point_present(collection,point_id):
        req=Request(args.qdrant+'/collections/'+collection+'/points/'+point_id,headers={'api-key':os.getenv('QDRANT_API_KEY','')})
        try:
            with urlopen(req,timeout=10) as r:return json.load(r)['result'] is not None
        except HTTPError as exc:
            if exc.code==404:return False
            raise
    deadline=time.monotonic()+90
    while True:
        try:api('/ready');break
        except (URLError,TimeoutError):
            if time.monotonic()>deadline:raise
            time.sleep(2)
    collection=api('/api/v1/recommendation/status')['collection']
    with psycopg.connect(dsn,autocommit=True,row_factory=dict_row,connect_timeout=10) as db:
        try:
            db.execute("""INSERT INTO public.places(id,name,city,description,latitude,longitude,status,source_type,source_provider)
              VALUES(%s,%s,'Đà Nẵng','Kiểm thử kỹ thuật indexing text, không phải địa điểm du lịch thật.',16.06,108.24,'ACTIVE','MANUAL','INDEXING_SMOKE')""",(pid,'[Indexing smoke test '+pid[:8]+']'))
            first=wait();initial=cached();point=initial['point_id']
            assert initial['indexed'] and initial['dimensions']==1024 and point_present(collection,point)
            log('CREATE',event_id=first['event_id'],revision=first['revision'],model=initial['model'],dimensions=initial['dimensions'])
            db.execute('UPDATE public.places SET average_rating=4.5,review_count=1 WHERE id=%s',(pid,))
            metadata=wait();after=cached()
            assert after['reused_embedding'] and after['content_hash']==initial['content_hash']
            log('METADATA_REUSES_EMBEDDING',revision=metadata['revision'])
            db.execute("UPDATE public.places SET description='Nội dung kiểm thử thay đổi để xác minh tạo lại vector BGE-M3.' WHERE id=%s",(pid,))
            updated=wait();after=cached()
            assert after['content_hash']!=initial['content_hash'] and not after['reused_embedding']
            log('TEXT_UPDATE_REEMBEDS',revision=updated['revision'])
            replay=api('/api/v1/indexing/sync',{'event_id':str(updated['event_id']),'place_id':pid,'revision':updated['revision']})
            assert replay['replayed'] and replay['timings_ms']=={}
            log('DUPLICATE_REPLAY_NO_EMBEDDING')
            stale=api('/api/v1/indexing/sync',{'event_id':str(first['event_id']),'place_id':pid,'revision':first['revision']})
            assert stale['status']=='SUPERSEDED'
            log('STALE_EVENT_SUPERSEDED')
            db.execute('UPDATE public.places SET deleted_at=clock_timestamp() WHERE id=%s',(pid,));removed=wait()
            assert not point_present(collection,point)
            log('SOFT_DELETE_REMOVES_VECTOR',revision=removed['revision'])
            db.execute('UPDATE public.places SET deleted_at=NULL WHERE id=%s',(pid,));restored=wait()
            assert point_present(collection,point)
            log('REACTIVATE_RESTORES_VECTOR',revision=restored['revision'])
            db.execute('DELETE FROM public.places WHERE id=%s',(pid,));hard=wait()
            assert not point_present(collection,point)
            deleted=True;log('HARD_DELETE_REMOVES_VECTOR',revision=hard['revision'])
            samples=db.execute('SELECT status,api_ms,embedding_ms,qdrant_write_ms,end_to_end_ms FROM ai_indexing.attempts WHERE event_id IN (SELECT event_id FROM ai_indexing.outbox WHERE backend_place_id=%s) ORDER BY id',(pid,)).fetchall()
            assert len(samples)>=6 and all(row['api_ms'] is not None for row in samples)
            log('TIMINGS_RECORDED',attempts=len(samples),samples=samples)
        finally:
            exists=db.execute('SELECT id FROM public.places WHERE id=%s',(pid,)).fetchone()
            if exists:
                db.execute('DELETE FROM public.places WHERE id=%s',(pid,))
                try:wait();deleted=True
                finally:save()
            else:deleted=True;save()
    print('Live canary complete; no canary place left in catalog.',flush=True)

if __name__=='__main__':main()
