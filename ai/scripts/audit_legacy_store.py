"""Read-only inventory for a legacy AI SQLite database and optional Qdrant collection."""

import argparse
import json
import sqlite3
from contextlib import closing
from pathlib import Path
from urllib.parse import urlsplit


KNOWN_TABLES = (
    "places", "reviews", "users", "impressions", "recommendation_interactions",
    "trip_previews", "trips", "demo_saved_trips", "trip_conversations",
)


def sqlite_inventory(path):
    uri = f"{Path(path).resolve().as_uri()}?mode=ro"
    with closing(sqlite3.connect(uri, uri=True)) as db:
        tables = {row[0] for row in db.execute(
            "SELECT name FROM sqlite_master WHERE type='table'")}
        result = {"path": str(Path(path).resolve()), "tables": {}}
        for table in KNOWN_TABLES:
            if table not in tables:
                continue
            result["tables"][table] = {"rows": db.execute(
                f'SELECT COUNT(*) FROM "{table}"').fetchone()[0]}
        if "places" in tables:
            models = [dict(zip(("model", "rows", "indexed"), row)) for row in db.execute(
                "SELECT COALESCE(model,''),COUNT(*),SUM(CASE WHEN indexed=1 THEN 1 ELSE 0 END) "
                "FROM places GROUP BY model ORDER BY model")]
            dimensions = {}
            for model, vector in db.execute(
                    "SELECT model,vector FROM places WHERE vector IS NOT NULL ORDER BY id LIMIT 100"):
                try:
                    dimension = len(json.loads(vector))
                except (TypeError, ValueError):
                    dimension = "invalid"
                dimensions.setdefault(model or "", set()).add(dimension)
            result["places"] = {
                "models": models,
                "sample_dimensions": {key: sorted(value, key=str) for key, value in dimensions.items()},
            }
        return result


def qdrant_inventory(url, collection):
    from qdrant_client import QdrantClient
    client = QdrantClient(url=url)
    info = client.get_collection(collection)
    vectors = info.config.params.vectors
    parsed = urlsplit(url)
    origin = f"{parsed.scheme}://{parsed.hostname}"
    if parsed.port:
        origin += f":{parsed.port}"
    return {
        # Never echo credentials that may have been embedded in a legacy URL.
        "origin": origin,
        "collection": collection,
        "points_count": info.points_count,
        "status": str(info.status),
        "vectors": str(vectors),
        "payload_fields": sorted(info.payload_schema),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sqlite", type=Path)
    parser.add_argument("--qdrant-url")
    parser.add_argument("--collection", default="documents_bge_m3")
    args = parser.parse_args()
    if not args.sqlite.is_file():
        parser.error("SQLite snapshot does not exist")
    report = {"sqlite": sqlite_inventory(args.sqlite)}
    if args.qdrant_url:
        report["qdrant"] = qdrant_inventory(args.qdrant_url, args.collection)
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
