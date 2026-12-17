"""Vector persistence in Qdrant; PostgreSQL retains only indexing metadata."""
import hashlib
import json
import threading
import time
from qdrant_client import models


class QdrantVectors:
    def __init__(self, repository, model):
        self.repository, self.model = repository, model
        self._cache = {}
        self._lock = threading.RLock()

    def hydrate(self, rows):
        with self._lock:
            return self._hydrate(rows)

    def _hydrate(self, rows):
        rows = [dict(row) for row in rows]
        eligible = {r['id']: r for r in rows if r.get('model') == self.model and r.get('content_hash') and r.get('indexed')}
        for row in rows:
            row['vector'] = None
        now=time.monotonic()
        self._cache={k:v for k,v in self._cache.items() if now-v[0]<300}
        if len(self._cache)>12000:
            self._cache=dict(sorted(self._cache.items(),key=lambda item:item[1][0],reverse=True)[:12000])
        ids=[]
        for pid,row in eligible.items():
            key=(pid,row['content_hash'],self.model)
            cached=self._cache.get(key)
            if cached:row['vector']=cached[1]
            else:ids.append(pid)
        repo = self.repository
        for start in range(0, len(ids), 512):
            found = repo.qdrant.retrieve(repo.collection, ids=[repo.point_id(pid) for pid in ids[start:start + 512]],
                with_payload=['place_id','model','active','content_hash'], with_vectors=[repo.vector_name])
            for point in found:
                payload = point.payload or {}
                row = eligible.get(payload.get('place_id'))
                if row is None or str(point.id) != repo.point_id(row['id']) or payload.get('model') != self.model or not payload.get('active'):
                    continue
                if payload.get('content_hash') and payload['content_hash'] != row['content_hash']:
                    continue
                vector = (point.vector or {}).get(repo.vector_name) if isinstance(point.vector, dict) else None
                if vector is not None:
                    row['vector'] = json.dumps(vector)
                    self._cache[(row['id'],row['content_hash'],self.model)]=(time.monotonic(),row['vector'])
        return rows

    def _auxiliary(self, model):
        return self.repository.collection + '_aux_' + hashlib.sha256(model.encode()).hexdigest()[:16]

    def get_vectors(self, model):
        collection, client = self._auxiliary(model), self.repository.qdrant
        if not client.collection_exists(collection):
            return {}
        result, offset = {}, None
        while True:
            points, offset = client.scroll(collection, limit=128, offset=offset, with_payload=True, with_vectors=True)
            for point in points:
                if (point.payload or {}).get('model') == model:
                    result[point.payload['place_id']] = point.vector
            if offset is None:
                return result

    def save_vectors(self, model, vectors):
        if not vectors:
            return
        collection, client = self._auxiliary(model), self.repository.qdrant
        if not client.collection_exists(collection):
            client.create_collection(collection, vectors_config=models.VectorParams(
                size=len(next(iter(vectors.values()))), distance=models.Distance.COSINE))
        items = list(vectors.items())
        for start in range(0, len(items), 128):
            client.upsert(collection, wait=True, points=[models.PointStruct(
                id=self.repository.point_id(pid), vector=vector, payload={'place_id':pid,'model':model}
            ) for pid, vector in items[start:start + 128]])
