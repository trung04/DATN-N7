"""Opt-in live smoke test; creates only owned temporary AI records, then cleans them."""
import argparse
import json
import os
from pathlib import Path
import time
import uuid
from datetime import datetime,timezone
from urllib.request import Request,urlopen
from dotenv import load_dotenv
import psycopg
from psycopg.conninfo import make_conninfo
from psycopg.rows import dict_row

ROOT=Path(__file__).resolve().parents[2]
def main():
    parser=argparse.ArgumentParser();parser.add_argument('--run-live',action='store_true');parser.add_argument('--db-host',default='127.0.0.1');args=parser.parse_args()
    if not args.run_live:parser.error('--run-live required')
    load_dotenv(ROOT/'.env');key=os.getenv('AI_SERVICE_API_KEY') or os.getenv('RECOMMENDATION_API_KEY','')
    dsn=make_conninfo(os.environ['AI_DATABASE_URL'],host=args.db_host,port=5432)
    owner=str(uuid.uuid4());poi=str(uuid.uuid4());checks=[]
    output=ROOT/'outputs/ai-database-migration/live-verification.json'
    def api(path,body=None,method=None):
        request=Request('http://127.0.0.1:9002'+path,data=json.dumps(body,ensure_ascii=False).encode() if body is not None else None,
            headers={'X-API-Key':key,'Content-Type':'application/json'},method=method)
        with urlopen(request,timeout=180) as response:return json.load(response)
    def passed(name,**info):
        checks.append({'check':name,**info});output.write_text(json.dumps(checks,ensure_ascii=False,indent=2,default=str),encoding='utf-8');print(name,info,flush=True)
    with psycopg.connect(dsn,row_factory=dict_row,autocommit=True) as db:
        original=db.execute('SELECT count(*) AS n FROM ai_service.place_catalog').fetchone()['n']
        assert db.execute("SELECT count(*) AS n FROM pg_tables WHERE schemaname='public'").fetchone()['n']==0
        try:
            assert api('/ready')['status']=='ready';passed('AI_READY')
            search=api('/api/v1/search/places',{'query':'biển','method':'hybrid','infer_filters':False,'limit':3})
            assert search['results'];passed('HYBRID_SEARCH',results=len(search['results']))
            api('/api/v1/users/'+owner+'/preferences',{'preferences':['biển']},'PUT')
            assert api('/api/v1/users/'+owner+'/preferences')['preferences']==['biển'];passed('AI_USER_PREFERENCES')
            ref=search['results'][0]['place_id']
            api('/api/v1/users/'+owner+'/interactions',{'event_id':str(uuid.uuid4()),'place_id':ref,'action':'view','occurred_at':datetime.now(timezone.utc).isoformat()})
            rec=api('/api/v1/recommendations',{'user_id':owner,'mode':'auto','limit':3})
            assert rec['recommendations'];passed('PERSONALIZED_RECOMMENDATION',results=len(rec['recommendations']))
            chat=api('/api/v1/chat',{'user_id':owner,'message':'Lập lịch Đà Nẵng 1 ngày cho 2 người, thích biển, tối đa 2 điểm',
                 'preview_only':True,'use_llm':False,'context':{'candidate_limit':10}})
            assert chat['status']=='preview_created',chat.get('message')
            passed('CHAT_PLANNER',days=len(chat['trip']['days']))
            saved=api('/api/v1/demo/trips',{'user_id':owner,'draft_id':chat['trip']['draft_id'],'expected_draft_version':chat['trip']['version'],'name':'AI-only smoke'})
            assert saved['id'];passed('SAVE_AI_TRIP')
            command={'kind':'TEXT_UPSERT','resource_id':poi,'place_id':poi,'revision':1,
                'place':{'place_id':poi,'name':'[Temporary AI-only indexing verification]','city':'Đà Nẵng','place_type':'Attraction','latitude':16.06,'longitude':108.24,'description':'Dữ liệu kiểm thử kỹ thuật sẽ được xóa tự động.'}}
            indexed=api('/api/v1/indexing/apply',command);assert indexed['status']=='SUCCEEDED';passed('INDEPENDENT_TEXT_INDEXING',dimensions=indexed['dimensions'])
            db.execute('SELECT ai_indexing.enqueue_place(%s)',(poi,))
            deadline=time.monotonic()+90
            while True:
                job=db.execute('SELECT index_status FROM ai_indexing.outbox WHERE backend_place_id=%s ORDER BY revision DESC LIMIT 1',(poi,)).fetchone()
                if job and job['index_status']=='SUCCEEDED':break
                if time.monotonic()>deadline:raise TimeoutError('AI-only queue processing failed')
                time.sleep(1)
            passed('AI_OWNED_RABBITMQ_JOB')
        finally:
            exists=db.execute('SELECT id FROM ai_service.place_catalog WHERE id=%s',(poi,)).fetchone()
            if exists:
                latest=db.execute('SELECT revision FROM ai_service.indexing_versions WHERE resource=%s',('TEXT:'+poi,)).fetchone()
                api('/api/v1/indexing/apply',{'kind':'TEXT_DELETE','resource_id':poi,'place_id':poi,'revision':latest['revision']+1 if latest else 1})
                db.execute('DELETE FROM ai_service.place_catalog WHERE id=%s',(poi,));db.execute('DELETE FROM ai_service.place_embeddings WHERE id=%s',(poi,))
            for table in ('demo_saved_trips','trip_preview_history','trip_previews','trip_conversations','chat_turn_locks','chat_turn_replays','chat_turn_rate','recommendation_interactions','impressions','user_profiles'):
                db.execute('DELETE FROM ai_service.'+table+' WHERE user_id=%s',(owner,))
            assert db.execute('SELECT count(*) AS n FROM ai_service.place_catalog').fetchone()['n']==original
            passed('TEMPORARY_RECORDS_CLEANED',catalog=original)

if __name__=='__main__':main()
