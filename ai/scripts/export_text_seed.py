"""Export matched text vectors/catalog without application users, sessions or secrets."""
import hashlib
import json
import os
import sqlite3
import sys
from pathlib import Path
from datetime import datetime,timezone
from urllib.request import urlopen
from qdrant_client import QdrantClient
from app.database.sqlite import Store
from app.modules.semantic_search.vector_repository import PlaceVectorRepository


def main(folder):
    folder=Path(folder);folder.mkdir(parents=True,exist_ok=True)
    data=folder/'seed-data';data.mkdir(exist_ok=True)
    source=sqlite3.connect(os.getenv('RECOMMENDATION_DB_PATH','data/recommendation.sqlite3'))
    source.row_factory=sqlite3.Row
    rows=[dict(r) for r in source.execute('SELECT * FROM places') if json.loads(r['data']).get('active')]
    ids={r['id'] for r in rows}
    if any(not r['indexed'] for r in rows):raise RuntimeError('Unindexed catalog entries; export aborted')
    collection=os.getenv('RECOMMENDATION_COLLECTION','documents_bge_m3')
    q=QdrantClient(url=os.getenv('QDRANT_URL','http://qdrant:6333'))
    info=q.get_collection(collection);version=q.info().version
    if info.points_count!=len(rows):raise RuntimeError('Qdrant/catalog count mismatch')
    for offset in range(0,len(rows),100):
        batch=rows[offset:offset+100]
        points=q.retrieve(collection,ids=[PlaceVectorRepository.point_id(r['id']) for r in batch],with_payload=True)
        if {p.payload.get('place_id') for p in points}!={r['id'] for r in batch}:raise RuntimeError('Qdrant/catalog IDs mismatch')
    snap=q.create_snapshot(collection_name=collection,wait=True)
    target=folder/'documents_bge_m3.snapshot'
    with urlopen(os.getenv('QDRANT_URL','http://qdrant:6333')+'/collections/'+collection+'/snapshots/'+snap.name,timeout=600) as response,target.open('wb') as out:
        while chunk:=response.read(1024*1024):out.write(chunk)
    seed=Store(data/'recommendation.sqlite3');review_count=0
    with seed.connection() as dest:
        dest.executemany('INSERT INTO places(id,data,vector,content_hash,model,indexed) VALUES (?,?,?,?,?,?)',[(r['id'],r['data'],r['vector'],r['content_hash'],r['model'],1) for r in rows])
        reviews=[tuple(r) for r in source.execute('SELECT id,place_id,data FROM reviews') if r['place_id'] in ids]
        dest.executemany('INSERT INTO reviews(id,place_id,data) VALUES (?,?,?)',reviews);review_count=len(reviews)
        tables=[r[0] for r in dest.execute("SELECT name FROM sqlite_master WHERE type='table'")]
        empty={name:dest.execute('SELECT COUNT(*) FROM "'+name+'"').fetchone()[0] for name in tables if name not in ('places','reviews')}
        if any(empty.values()):raise RuntimeError('Unexpected non-catalog data in seed')
    conn=sqlite3.connect(data/'recommendation.sqlite3');conn.execute('PRAGMA wal_checkpoint(TRUNCATE)');conn.execute('PRAGMA journal_mode=DELETE');integrity=conn.execute('PRAGMA integrity_check').fetchone()[0];conn.close()
    if integrity!='ok':raise RuntimeError('SQLite integrity check failed')
    with (folder/'catalog.jsonl').open('w',encoding='utf-8') as out:
        for r in rows:out.write(json.dumps(json.loads(r['data']),ensure_ascii=False)+'\n')
    manifest={'created_at':datetime.now(timezone.utc).isoformat(),'collection':collection,'qdrant_version':version,'places':len(rows),'public_reviews':review_count,
        'models':sorted({r['model'] for r in rows}),'vector_name':os.getenv('RECOMMENDATION_VECTOR_NAME','dense'),'vector_dimensions':1024,
        'scope':'TEXT ONLY. No image embeddings. No user/profile/interaction/session/trip data or API keys.',
        'empty_application_tables':empty,'sqlite_integrity':integrity,
        'sha256':{str(f.relative_to(folder)):hashlib.sha256(f.read_bytes()).hexdigest() for f in (target,data/'recommendation.sqlite3',folder/'catalog.jsonl')}}
    (folder/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({k:v for k,v in manifest.items() if k not in ('sha256','empty_application_tables')},ensure_ascii=False))
    q.close();source.close()

if __name__=='__main__':main(sys.argv[1])
