"""Resumable BGE-M3 batch indexing: description input only, vectors only in Qdrant.

Run inside the existing AI image to reuse its cached BGE-M3 weights.
Catalog import must have completed before this job starts.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sys
import time

import psycopg
from qdrant_client import QdrantClient, models

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from app.modules.recommendation.embedding_document import embedding_document,document_version
from app.modules.semantic_search.vector_repository import PlaceVectorRepository


def run(args):
    assert os.environ.get('AI_EMBEDDING_TEXT')=='description'
    assert document_version()=='description-v1'
    rows=json.loads(Path(args.catalog).read_text(encoding='utf-8'))
    collection=os.environ.get('RECOMMENDATION_COLLECTION','documents_bge_m3')
    vector_name=os.environ.get('RECOMMENDATION_VECTOR_NAME','dense')
    model_name=os.environ.get('MODEL_NAME','BAAI/bge-m3')
    assert model_name=='BAAI/bge-m3'
    model=f'{model_name}:1024:description-v1'
    texts={p['place_id']:embedding_document(p) for p in rows}
    digests={pid:hashlib.sha256((model+text).encode()).hexdigest() for pid,text in texts.items()}
    client=QdrantClient(url=os.environ['QDRANT_URL'],api_key=os.environ['QDRANT_API_KEY'],timeout=120)
    completed={}
    offset=None
    while True:
        points,offset=client.scroll(collection,limit=256,offset=offset,with_payload=['place_id','model','content_hash'],with_vectors=False)
        for p in points:
            payload=p.payload or {};pid=payload.get('place_id')
            if payload.get('model')==model and payload.get('content_hash')==digests.get(pid):completed[pid]=True
        if offset is None:break
    # Similar-length descriptions reduce padding without changing any input text.
    pending=sorted((p for p in rows if p['place_id'] not in completed),key=lambda p:len(texts[p['place_id']]))
    print(f'DESCRIPTION INDEX: total={len(rows)} already_uploaded={len(completed)} remaining={len(pending)}',flush=True)
    from app.modules.semantic_search.embedding_service import EmbeddingService
    import torch
    torch.set_num_threads(int(os.environ.get('TORCH_NUM_THREADS','8')))
    torch.set_num_interop_threads(1)
    encoder=EmbeddingService()
    assert encoder.dimensions==1024
    repo=PlaceVectorRepository(client,encoder,collection,vector_name)
    repo.ensure_collection()
    started=time.perf_counter()
    with psycopg.connect(os.environ['AI_DATABASE_URL'],connect_timeout=15) as db:
        assert db.info.host=='100.66.44.84' and db.info.dbname=='tourism_ai'
        def mark(items):
            with db.cursor() as cur:
                cur.executemany("INSERT INTO ai_service.place_embeddings(id,vector,content_hash,model,indexed) VALUES(%s,NULL,%s,%s,1) ON CONFLICT(id) DO UPDATE SET vector=NULL,content_hash=excluded.content_hash,model=excluded.model,indexed=1",
                    [(p['place_id'],digests[p['place_id']],model) for p in items])
            db.commit()
        mark([p for p in rows if p['place_id'] in completed])
        for start in range(0,len(pending),args.batch_size):
            batch=pending[start:start+args.batch_size]
            tick=time.perf_counter()
            vectors=encoder.embed_batch([texts[p['place_id']] for p in batch])
            points=[]
            for p,v in zip(batch,vectors):
                assert len(v)==1024
                payload={**p,'city':p['city'].casefold(),'model':model,'content_hash':digests[p['place_id']],
                         'embedding_source':'description','category_keys':[c.casefold() for c in p.get('categories',[])],
                         'budget_key':p['budget'].casefold() if p.get('budget') else None}
                if p['latitude'] is not None:payload['location']={'lat':p['latitude'],'lon':p['longitude']}
                points.append(models.PointStruct(id=repo.point_id(p['place_id']),vector={vector_name:v},payload=payload))
            for attempt in range(4):
                try:
                    client.upsert(collection,points=points,wait=True);break
                except Exception:
                    if attempt==3:raise
                    time.sleep(2**attempt)
            mark(batch)
            done=len(completed)+start+len(batch)
            print(f'{done}/{len(rows)} ({100*done/len(rows):.1f}%) batch={time.perf_counter()-tick:.2f}s elapsed={time.perf_counter()-started:.1f}s',flush=True)
        indexed=db.execute("SELECT count(*) FROM ai_service.place_embeddings WHERE id=ANY(%s) AND model=%s AND indexed=1 AND vector IS NULL",([p['place_id'] for p in rows],model)).fetchone()[0]
        assert indexed==len(rows)
    report={'places':len(rows),'indexed':indexed,'collection':collection,'dimensions':1024,'model':model,
            'embedding_input':'description only','postgres_vectors':0,'elapsed_seconds':round(time.perf_counter()-started,2),
            'qdrant_points':client.count(collection,exact=True).count}
    Path(args.report).write_text(json.dumps(report,indent=2),encoding='utf-8')
    print('COMPLETE '+json.dumps(report),flush=True)
    client.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('catalog');parser.add_argument('--batch-size',type=int,default=16)
    parser.add_argument('--report',default='index-report.json')
    run(parser.parse_args())
