"""Read-only verification of a completed or running cleaned catalog import."""
import argparse
import hashlib
import json
from pathlib import Path
import sys

import psycopg
from dotenv import dotenv_values
from qdrant_client import QdrantClient

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from app.modules.recommendation.place_document import clean_text
from app.modules.semantic_search.vector_repository import PlaceVectorRepository


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--folder',default='outputs/cleaned-catalog-import')
    parser.add_argument('--require-complete',action='store_true')
    args=parser.parse_args()
    env=dotenv_values(Path(__file__).resolve().parents[2]/'.env')
    folder=Path(args.folder);rows=json.loads((folder/'places.json').read_text(encoding='utf-8'))
    expected={p['place_id']:p for p in rows};ids=list(expected)
    with psycopg.connect(host=env['WEB_DATABASE_HOST'],port=env['WEB_DATABASE_PORT'],dbname=env['WEB_DATABASE_NAME'],user=env['WEB_DATABASE_USER'],password=env['WEB_DATABASE_PASSWORD'],connect_timeout=15) as db:
        web=dict(db.execute('SELECT id::text,description FROM public.places WHERE id=ANY(%s::uuid[]) AND deleted_at IS NULL',(ids,)).fetchall())
    with psycopg.connect(env['AI_DATABASE_URL'],connect_timeout=15) as db:
        ai=dict(db.execute('SELECT id,data FROM ai_service.place_catalog WHERE id=ANY(%s)',(ids,)).fetchall())
        sql_vectors=db.execute('SELECT count(*) FROM ai_service.place_embeddings WHERE vector IS NOT NULL').fetchone()[0]
        indexed=db.execute('SELECT count(*) FROM ai_service.place_embeddings WHERE id=ANY(%s) AND indexed=1',(ids,)).fetchone()[0]
    assert set(web)==set(ai)==set(expected)
    assert all(web[pid]==ai[pid]['description']==expected[pid]['description'] and ai[pid]['place_id']==pid for pid in expected)
    assert sql_vectors==0
    client=QdrantClient(url=env['QDRANT_URL'],api_key=env['QDRANT_API_KEY'],timeout=120)
    collection=env.get('RECOMMENDATION_COLLECTION','documents_bge_m3')
    vector_name=env.get('RECOMMENDATION_VECTOR_NAME','dense');model='BAAI/bge-m3:1024:description-v1'
    cloud=set();offset=None
    while True:
        points,offset=client.scroll(collection,limit=128,offset=offset,with_payload=True,with_vectors=[vector_name])
        for p in points:
            d=p.payload;pid=d['place_id'];assert pid in expected
            assert str(p.id)==PlaceVectorRepository.point_id(pid)
            assert d['model']==model and d['embedding_source']=='description'
            assert d['content_hash']==hashlib.sha256((model+clean_text(expected[pid]['description'])).encode()).hexdigest()
            assert len(p.vector[vector_name])==1024
            assert abs(sum(x*x for x in p.vector[vector_name])-1)<0.002
            cloud.add(pid)
        if offset is None:break
    result={'source_places':len(rows),'web_places_verified':len(web),'ai_places_verified':len(ai),
            'identical_ids_and_descriptions':True,'postgres_vectors':sql_vectors,'indexed_metadata':indexed,
            'qdrant_vectors_verified':len(cloud),'embedding_input':'description only','complete':set(expected)==cloud and indexed==len(rows)}
    (folder/'verification.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
    print(json.dumps(result),flush=True)
    client.close()
    if args.require_complete:assert result['complete'],'Indexing has not completed yet'


if __name__=='__main__':main()
