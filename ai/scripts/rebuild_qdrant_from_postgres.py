"""Rebuild a canonical Qdrant collection from audited vectors in AI PostgreSQL."""

import argparse
import hashlib
import json
import math
import os
from types import SimpleNamespace

from qdrant_client import QdrantClient, models

from app.database.postgres import PostgresStore
from app.modules.recommendation.place_document import place_document
from app.modules.semantic_search.vector_repository import PlaceVectorRepository


def chunks(values, size):
    for start in range(0, len(values), size):
        yield values[start:start + size]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database-url", default=os.getenv("DATABASE_URL"))
    parser.add_argument("--qdrant-url", default=os.getenv("QDRANT_URL"))
    parser.add_argument("--collection", default=os.getenv(
        "RECOMMENDATION_COLLECTION", "documents_bge_m3_canonical_v1"))
    parser.add_argument("--vector-name", default=os.getenv("RECOMMENDATION_VECTOR_NAME", "dense"))
    parser.add_argument("--batch-size", type=int, default=100)
    args = parser.parse_args()
    if not args.database_url or not args.qdrant_url:
        parser.error("DATABASE_URL and QDRANT_URL are required")
    if args.batch_size < 1 or args.batch_size > 1000:
        parser.error("--batch-size must be between 1 and 1000")

    store = PostgresStore(args.database_url)
    client = QdrantClient(url=args.qdrant_url)
    try:
        rows = store.places()
        if not rows:
            raise ValueError("AI PostgreSQL contains no places")
        models_found = {row["model"] for row in rows}
        if len(models_found) != 1 or None in models_found:
            raise ValueError(f"Expected one audited embedding model, got {models_found}")
        model = next(iter(models_found))
        dimensions = None
        expected_ids = set()
        for row in rows:
            place = json.loads(row["data"])
            if place.get("place_id") != row["id"]:
                raise ValueError(f"Canonical ID mismatch for {row['id']}")
            expected_hash = hashlib.sha256((model + place_document(place, 8000)).encode()).hexdigest()
            if row["content_hash"] != expected_hash:
                raise ValueError(f"Content hash mismatch for {row['id']}")
            vector = json.loads(row["vector"] or "null")
            if not isinstance(vector, list) or not vector:
                raise ValueError(f"Missing audited vector for {row['id']}")
            if not row["content_hash"] or any(
                    isinstance(value, bool) or not isinstance(value, (int, float))
                    or not math.isfinite(value) for value in vector):
                raise ValueError(f"Invalid audited vector metadata for {row['id']}")
            dimensions = dimensions or len(vector)
            if len(vector) != dimensions:
                raise ValueError(f"Vector dimension mismatch for {row['id']}")
            norm = math.sqrt(sum(value * value for value in vector))
            if abs(norm - 1.0) > 1e-3:
                raise ValueError(f"Vector is not normalized for {row['id']}")
            point_id = PlaceVectorRepository.point_id(row["id"])
            expected_ids.add(point_id)

        repository = PlaceVectorRepository(
            client, SimpleNamespace(dimensions=dimensions), args.collection, args.vector_name)
        repository.ensure_collection()
        for batch in chunks(rows, args.batch_size):
            points = []
            for row in batch:
                place = json.loads(row["data"])
                points.append(models.PointStruct(
                    id=PlaceVectorRepository.point_id(row["id"]),
                    vector={args.vector_name: json.loads(row["vector"])},
                    payload=PlaceVectorRepository.payload(place, model),
                ))
            client.upsert(collection_name=args.collection, wait=True, points=points)

        actual_ids = set()
        offset = None
        while True:
            points, offset = client.scroll(
                collection_name=args.collection, limit=500, offset=offset,
                with_payload=False, with_vectors=False)
            actual_ids.update(str(point.id) for point in points)
            if offset is None:
                break
        if actual_ids != expected_ids:
            raise ValueError(
                f"Qdrant reconciliation failed: expected={len(expected_ids)} actual={len(actual_ids)}")

        for batch in chunks(sorted(row["id"] for row in rows), 500):
            with store.connection() as db:
                db.executemany("UPDATE places SET indexed=1 WHERE id=?", [(item,) for item in batch])
        print(json.dumps({
            "collection": args.collection, "vector_name": args.vector_name,
            "model": model, "dimensions": dimensions, "points": len(actual_ids),
        }, ensure_ascii=False))
    finally:
        client.close()
        store.close()


if __name__ == "__main__":
    main()
