"""Resumable workbook upsert through the running AI API, with backup and durable status."""
import json
import os
import sqlite3
import sys
import time
import hashlib
from datetime import datetime,timezone
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.error import URLError
from import_excel import load_data
from app.modules.recommendation.schemas import PlaceData
from app.modules.semantic_search.vector_repository import PlaceVectorRepository
from qdrant_client import QdrantClient


def run(folder):
    folder=Path(folder);folder.mkdir(parents=True,exist_ok=True)
    status_path=folder/'status.json'
    status=json.loads(status_path.read_text()) if status_path.exists() else {'status':'preparing','processed':0,'saved':0,'pending':0,'started_at':datetime.now(timezone.utc).isoformat()}
    def save():
        status['updated_at']=datetime.now(timezone.utc).isoformat()
        tmp=status_path.with_suffix('.tmp');tmp.write_text(json.dumps(status,ensure_ascii=False,indent=2),encoding='utf-8');tmp.replace(status_path)
    save()
    try:
        db=sqlite3.connect(os.getenv('RECOMMENDATION_DB_PATH','data/recommendation.sqlite3'),timeout=60);db.row_factory=sqlite3.Row
        if not (folder/'catalog-before.sqlite3').exists():
            backup=sqlite3.connect(folder/'catalog-before.sqlite3');db.backup(backup);backup.close()
        prepared=folder/'prepared.json'
        if prepared.exists():items=json.loads(prepared.read_text(encoding='utf-8'))
        else:
            diagnostics={};places,reviews,errors=load_data(folder/'source.xlsx',diagnostics=diagnostics)
            place_errors=[e for e in errors if e['sheet']=='Địa điểm chung']
            if place_errors:raise ValueError('Workbook contains invalid place rows; no import started')
            (folder/'quarantined-rows.json').write_text(json.dumps(errors,ensure_ascii=False,indent=2),encoding='utf-8')
            old={r['id']:json.loads(r['data']) for r in db.execute('SELECT id,data FROM places')}
            items=[]
            for p in places:
                incoming=p.model_dump(mode='json',exclude_unset=True)
                previous=old.get(p.place_id,{})
                # Columns absent from the workbook must not reset curated metadata
                # or reactivate a previously disabled place.
                item={**previous,**incoming}
                if previous:item['active']=previous['active']
                items.append(PlaceData.model_validate(item).model_dump(mode='json'))
            prepared.write_text(json.dumps(items,ensure_ascii=False),encoding='utf-8')
            status.update(total=len(items),existing_ids=sum(p['place_id'] in old for p in items),new_ids=sum(p['place_id'] not in old for p in items),
                merged_duplicate_rows=diagnostics.get('merged_duplicate_rows',[]),quarantined_reviews=len(errors),valid_reviews_available=len(reviews),
                workbook_sha256=hashlib.sha256((folder/'source.xlsx').read_bytes()).hexdigest())
        headers={'Content-Type':'application/json','X-API-Key':os.getenv('RECOMMENDATION_API_KEY','')}
        def api(path,data=None):
            request=Request('http://127.0.0.1:9000/api/v1/'+path,data=json.dumps(data,ensure_ascii=False).encode() if data is not None else None,headers=headers)
            with urlopen(request,timeout=1800) as response:return json.load(response)
        current=api('recommendation/status');status.update(collection=current['collection'],model=current['embedding_model'],status='indexing');save()
        for offset in range(status['processed'],len(items),10):
            batch=items[offset:offset+10]
            for attempt in range(3):
                try:result=api('places/batch',{'places':batch});break
                except (TimeoutError,URLError,ConnectionError):
                    if attempt==2:raise
                    time.sleep(2)
            if result['pending_index']:raise RuntimeError('Qdrant write pending; rerun this job to retry the current batch')
            status.update(processed=offset+len(batch),saved=offset+len(batch));save()
        status.update(status='verifying');save()
        q=QdrantClient(url=os.getenv('QDRANT_URL','http://qdrant:6333'));missing=[];mismatch=[]
        for offset in range(0,len(items),100):
            batch=items[offset:offset+100]
            points=q.retrieve(current['collection'],ids=[PlaceVectorRepository.point_id(p['place_id']) for p in batch],with_payload=True,with_vectors=True)
            found={p.payload.get('place_id'):p for p in points}
            for item in batch:
                point=found.get(item['place_id'])
                if not point:missing.append(item['place_id']);continue
                vector=point.vector.get(current['vector_name'],[]) if isinstance(point.vector,dict) else []
                if len(vector)!=1024 or point.payload.get('model')!=current['embedding_model'] or point.payload.get('city')!=item['city'].casefold():mismatch.append(item['place_id'])
        q.close()
        counts={}
        for r in db.execute('SELECT data FROM places'):
            p=json.loads(r[0])
            if p['active']:counts[p['city']]=counts.get(p['city'],0)+1
        status.update(status='completed' if not missing and not mismatch else 'verification_failed',missing_ids=missing,mismatched_ids=mismatch,
            verified=len(items)-len(missing)-len(mismatch),active_catalog_by_city=counts,completed_at=datetime.now(timezone.utc).isoformat())
        save();db.close()
    except Exception as exc:
        status.update(status='failed',error_type=type(exc).__name__,error=str(exc)[:500]);save();raise

if __name__=='__main__':run(sys.argv[1])
