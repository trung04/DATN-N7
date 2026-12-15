"""Copy existing Qdrant points unchanged; never loads an embedding model."""
import argparse
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from dotenv import dotenv_values
from qdrant_client import QdrantClient, models


def plain(value):
    if hasattr(value, 'model_dump'):
        return plain(value.model_dump())
    if isinstance(value, dict):
        return {k:plain(v) for k,v in value.items()}
    if isinstance(value, (list, tuple)):
        return [plain(v) for v in value]
    return value


def same_vectors(a, b):
    a, b = plain(a), plain(b)
    if isinstance(a, dict):
        return isinstance(b, dict) and a.keys() == b.keys() and all(same_vectors(a[k],b[k]) for k in a)
    if isinstance(a, list):
        return isinstance(b, list) and len(a) == len(b) and all(same_vectors(x,y) for x,y in zip(a,b))
    if isinstance(a, (int,float)):
        return isinstance(b, (int,float)) and math.isclose(a,b,rel_tol=1e-6,abs_tol=1e-7)
    return a == b


def copy_collection(source, target, name, report):
    info = source.get_collection(name)
    before = source.count(name, exact=True).count
    params = info.config.params
    if not target.collection_exists(name):
        target.create_collection(name, vectors_config=params.vectors,
            sparse_vectors_config=params.sparse_vectors, on_disk_payload=params.on_disk_payload)
    copied, offset = 0, None
    while True:
        points, offset = source.scroll(name, limit=128, offset=offset, with_payload=True, with_vectors=True)
        if points:
            target.upsert(name, wait=True, points=[models.PointStruct(id=p.id,vector=p.vector,payload=p.payload) for p in points])
            actual = {str(p.id):p for p in target.retrieve(name,ids=[p.id for p in points],with_payload=True,with_vectors=True)}
            for p in points:
                other = actual.get(str(p.id))
                if other is None or other.payload != p.payload or not same_vectors(p.vector,other.vector):
                    raise RuntimeError('Point verification failed; source is unchanged')
            copied += len(points)
            print(f'{name}: {copied}/{before} copied and verified',flush=True)
        if offset is None:
            break
    for field, index in info.payload_schema.items():
        target.create_payload_index(name,field,field_schema=getattr(index,'params',None) or index.data_type,wait=True)
    after = target.count(name,exact=True).count
    source_after = source.count(name,exact=True).count
    if before != source_after or after != copied or copied != before:
        raise RuntimeError('Collection count changed during copy; do not cut over')
    report.append({'collection':name,'source_count':before,'cloud_count':after,'verified_points':copied,
        'payload_and_vectors_verified':True,'payload_indexes':list(info.payload_schema)})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--env-file',default='.env')
    parser.add_argument('--source-url',default='http://127.0.0.1:6335')
    parser.add_argument('--apply',action='store_true')
    parser.add_argument('--report',default='outputs/qdrant-cloud-migration/verification.json')
    args = parser.parse_args()
    env = dotenv_values(args.env_file)
    url, key = env.get('QDRANT_URL'), env.get('QDRANT_API_KEY')
    if not url or not url.startswith('https://') or not key:
        raise SystemExit('Configure Cloud HTTPS QDRANT_URL and QDRANT_API_KEY in the private env file')
    source = QdrantClient(url=args.source_url,timeout=60)
    target = QdrantClient(url=url,api_key=key,timeout=90)
    try:
        names = sorted(c.name for c in source.get_collections().collections)
        # Preflight all collections before any Cloud writes. Never overwrite a populated target.
        for name in names:
            if target.collection_exists(name) and target.count(name,exact=True).count:
                raise SystemExit('Cloud target collection is not empty: '+name)
            print(f'{name}: source={source.count(name,exact=True).count}',flush=True)
        if not args.apply:
            print('Read-only preflight complete; pass --apply to copy.')
            return
        report=[]
        for name in names:
            copy_collection(source,target,name,report)
        path=Path(args.report)
        path.parent.mkdir(parents=True,exist_ok=True)
        (path.parent/'.gitignore').write_text('*\n',encoding='utf-8')
        path.write_text(json.dumps({'completed_at':datetime.now(timezone.utc).isoformat(),
            'reembedding':False,'source_deleted':False,'collections':report},indent=2),encoding='utf-8')
        print('SUCCESS: all points, vectors and payloads verified; source unchanged.',flush=True)
    finally:
        source.close()
        target.close()


if __name__ == '__main__':
    main()
