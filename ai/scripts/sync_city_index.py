"""Synchronize an existing AI city catalog through the running API; no data generation."""
import hashlib
import json
import os
import sqlite3
import time
import uuid
from datetime import datetime,timezone
from pathlib import Path
from urllib.request import Request,urlopen
from app.modules.recommendation.place_document import place_document
from app.modules.semantic_search.vector_repository import PlaceVectorRepository
from qdrant_client import QdrantClient


def main():
    city='Đà Nẵng';started=time.monotonic()
    root=Path(os.getenv('RECOMMENDATION_DB_PATH','data/recommendation.sqlite3'))
    directory=root.parent/'indexing-runs'/str(uuid.uuid4());directory.mkdir(parents=True)
    db=sqlite3.connect(root);db.row_factory=sqlite3.Row
    records=[dict(r) for r in db.execute('SELECT id,data,vector,content_hash,model,indexed FROM places')]
    chosen=[r for r in records if (p:=json.loads(r['data']))['city'].casefold()==city.casefold() and p['active']]
    inactive=[r['id'] for r in records if (p:=json.loads(r['data']))['city'].casefold()==city.casefold() and not p['active']]
    (directory/'catalog-snapshot.json').write_text(json.dumps([json.loads(r['data']) for r in chosen],ensure_ascii=False),encoding='utf-8')
    headers={'Content-Type':'application/json','X-API-Key':os.getenv('RECOMMENDATION_API_KEY','')}
    def api(path,data=None):
        request=Request('http://127.0.0.1:9000/api/v1/'+path,headers=headers,data=json.dumps(data).encode() if data is not None else None)
        with urlopen(request,timeout=180) as response:return json.load(response)
    report={'city':city,'started_at':datetime.now(timezone.utc).isoformat(),'selected':len(chosen),'skipped_inactive':len(inactive),'saved':0,'pending':0,'failed_ids':[],'batches':[]}
    status=api('recommendation/status');report.update(collection=status['collection'],model=status['embedding_model'],vector_name=status['vector_name'])
    report['valid_cached_vectors']=sum(bool(r['vector'] and r['model']==status['embedding_model'] and r['content_hash']==hashlib.sha256((status['embedding_model']+place_document(json.loads(r['data']))).encode()).hexdigest()) for r in chosen)
    def save():
        (directory/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    save()
    for offset in range(0,len(chosen),50):
        batch=chosen[offset:offset+50];begin=time.monotonic()
        try:
            result=api('places/batch',{'places':[json.loads(r['data']) for r in batch]})
            report['saved']+=result['saved'];report['pending']+=result['pending_index']
            report['failed_ids']+=[r['place_id'] for r in result['items'] if not r['indexed']]
            report['batches'].append({'offset':offset,'saved':result['saved'],'pending':result['pending_index'],'seconds':round(time.monotonic()-begin,3)})
        except Exception as exc:
            report['failed_ids']+=[r['id'] for r in batch]
            report['batches'].append({'offset':offset,'error_type':type(exc).__name__})
        save();print(f"Synced {min(offset+50,len(chosen))}/{len(chosen)}; failures={len(report['failed_ids'])}",flush=True)
    q=QdrantClient(url=os.getenv('QDRANT_URL','http://qdrant:6333'))
    missing=[];mismatched=[]
    for offset in range(0,len(chosen),100):
        batch=chosen[offset:offset+100]
        points=q.retrieve(report['collection'],ids=[PlaceVectorRepository.point_id(r['id']) for r in batch],with_payload=True,with_vectors=True)
        found={p.payload.get('place_id'):p for p in points}
        for r in batch:
            p=found.get(r['id']);latest=db.execute('SELECT vector,indexed FROM places WHERE id=?',(r['id'],)).fetchone()
            if p is None:missing.append(r['id']);continue
            vector=p.vector.get(report['vector_name'],[]) if isinstance(p.vector,dict) else []
            local=json.loads(latest['vector'])
            if p.payload.get('city')!=city.casefold() or not p.payload.get('active') or p.payload.get('model')!=report['model'] or len(vector)!=1024 or not latest['indexed'] or max((abs(a-b) for a,b in zip(vector,local)),default=1)>1e-5:mismatched.append(r['id'])
    report.update(verified=len(chosen)-len(missing)-len(mismatched),missing_ids=missing,mismatched_ids=mismatched,seconds=round(time.monotonic()-started,3),completed_at=datetime.now(timezone.utc).isoformat())
    report['search_checks']=[]
    for method in ('bge','bm25','hybrid'):
        result=api('search/places',{'method':method,'query':'biển và địa điểm tham quan','filters':{'city':city},'limit':5})
        report['search_checks'].append({'method':method,'returned':len(result['results']),'all_correct_city':all(p['city'].casefold()==city.casefold() for p in result['results'])})
    save();print(json.dumps({k:v for k,v in report.items() if k!='batches'},ensure_ascii=False));print('REPORT_PATH='+str(directory/'report.json'))
    q.close();db.close()
    if report['failed_ids'] or missing or mismatched:raise SystemExit(1)

if __name__=='__main__':main()
