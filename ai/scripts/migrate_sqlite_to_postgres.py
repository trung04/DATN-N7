"""Idempotently migrate legacy AI state from a SQLite snapshot to AI PostgreSQL."""

import argparse
import json
import os
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path

TABLES = {
    "places": ("id", "data", "vector", "content_hash", "model", "indexed"),
    "reviews": ("id", "place_id", "data"),
    "users": ("id", "preferences"),
    "impressions": ("id", "user_id", "occurred_at", "data"),
    "recommendation_interactions": ("id", "user_id", "place_id", "occurred_at", "data"),
    "trip_previews": ("id", "user_id", "version", "data", "expires_at"),
    "trips": ("id", "user_id", "version", "request", "result", "updated_at"),
    "demo_saved_trips": ("id", "user_id", "name", "version", "draft_id", "draft_version", "data", "updated_at"),
    "trip_conversations": ("id", "user_id", "data"),
}


def existing_tables(db):
    return {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}


def remap_rows(table, rows, mapping, *, mark_pending_index):
    if not mapping and not (table == "places" and mark_pending_index):
        return rows
    mapping = mapping or {}
    result = []
    for original in rows:
        row = list(original)
        if table == "places":
            source_id = row[0]
            if mapping:
                if source_id not in mapping:
                    raise ValueError(f"Missing canonical mapping for place {source_id}")
                row[0] = mapping[source_id]
                document = json.loads(row[1])
                document["place_id"] = row[0]
                row[1] = json.dumps(document, ensure_ascii=False)
            if mark_pending_index:
                row[5] = 0
        elif table in ("reviews", "recommendation_interactions"):
            source_id = row[1] if table == "reviews" else row[2]
            if source_id not in mapping:
                raise ValueError(f"Missing canonical mapping for referenced place {source_id}")
            target_index = 1 if table == "reviews" else 2
            row[target_index] = mapping[source_id]
            data_index = 2 if table == "reviews" else 4
            document = json.loads(row[data_index])
            if "place_id" in document:
                document["place_id"] = mapping[source_id]
            row[data_index] = json.dumps(document, sort_keys=table == "recommendation_interactions",
                                         ensure_ascii=False)
        result.append(row)
    return result


def rows_for(db, table, columns, *, reuse_vectors, include_demo_state,
             mapping=None, mark_pending_index=False):
    if table in ("trips", "demo_saved_trips") and not include_demo_state:
        return []
    query = f'SELECT {",".join(columns)} FROM "{table}"'
    params = ()
    if table == "trip_previews":
        query += " WHERE expires_at>?"
        params = (datetime.now(timezone.utc).isoformat(),)
    rows = [list(row) for row in db.execute(query, params)]
    if table == "places" and not reuse_vectors:
        for row in rows:
            row[2:6] = [None, None, None, 0]
    return remap_rows(table, rows, mapping, mark_pending_index=mark_pending_index)


def migrate(sqlite_path, database_url, *, apply, reuse_vectors=False, include_demo_state=False,
            mapping=None, mark_pending_index=False, batch_size=500):
    source = sqlite3.connect(f"{sqlite_path.resolve().as_uri()}?mode=ro", uri=True)
    try:
        tables = existing_tables(source)
        if mapping and "places" in tables:
            source_ids = {row[0] for row in source.execute("SELECT id FROM places")}
            if set(mapping) != source_ids:
                raise ValueError(
                    f"Mapping/source ID mismatch: mapping={len(mapping)} source={len(source_ids)}")
            for canonical_id in mapping.values():
                parsed = uuid.UUID(canonical_id)
                if parsed.version != 4 or str(parsed) != canonical_id.casefold():
                    raise ValueError(f"Canonical place ID is not a normalized UUID v4: {canonical_id}")
        batches = {
            table: rows_for(source, table, columns, reuse_vectors=reuse_vectors,
                            include_demo_state=include_demo_state, mapping=mapping,
                            mark_pending_index=mark_pending_index)
            for table, columns in TABLES.items() if table in tables
        }
    finally:
        source.close()
    counts = {table: len(rows) for table, rows in batches.items()}
    if not apply:
        return counts
    from app.database.postgres import PostgresStore
    target = PostgresStore(database_url)
    try:
        for table, rows in batches.items():
            if not rows:
                continue
            columns = TABLES[table]
            placeholders = ",".join("?" for _ in columns)
            updates = ",".join(f"{column}=excluded.{column}" for column in columns[1:])
            for start in range(0, len(rows), batch_size):
                with target.connection() as db:
                    db.executemany(
                        f'INSERT INTO "{table}" ({",".join(columns)}) VALUES ({placeholders}) '
                        f'ON CONFLICT ({columns[0]}) DO UPDATE SET {updates}',
                        rows[start:start + batch_size])
    finally:
        target.close()
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sqlite", type=Path)
    parser.add_argument("--database-url", default=os.getenv("DATABASE_URL"))
    parser.add_argument("--apply", action="store_true", help="Write data; default is read-only dry run")
    parser.add_argument("--reuse-place-vectors", action="store_true",
                        help="Copy vectors only after model/hash/dimension audit")
    parser.add_argument("--include-demo-state", action="store_true")
    parser.add_argument("--place-id-map", type=Path,
                        help="Verified mapping produced by reconcile_seed_catalog.py")
    parser.add_argument("--mark-pending-index", action="store_true",
                        help="Set imported places indexed=0 until Qdrant reconciliation succeeds")
    parser.add_argument("--batch-size", type=int, default=500)
    args = parser.parse_args()
    if not args.sqlite.is_file():
        parser.error("SQLite snapshot does not exist")
    if args.apply and not args.database_url:
        parser.error("DATABASE_URL or --database-url is required with --apply")
    if args.batch_size < 1 or args.batch_size > 5000:
        parser.error("--batch-size must be between 1 and 5000")
    mapping = None
    if args.place_id_map:
        if not args.place_id_map.is_file():
            parser.error("Place ID mapping does not exist")
        mapping = json.loads(args.place_id_map.read_text(encoding="utf-8"))["mapping"]
        if len(mapping) != len(set(mapping.values())):
            parser.error("Canonical mapping must be one-to-one")
    counts = migrate(args.sqlite, args.database_url, apply=args.apply,
                     reuse_vectors=args.reuse_place_vectors,
                     include_demo_state=args.include_demo_state, mapping=mapping,
                     mark_pending_index=args.mark_pending_index,
                     batch_size=args.batch_size)
    mode = "applied" if args.apply else "dry-run"
    print(f"Migration {mode}: " + ", ".join(f"{table}={count}" for table, count in counts.items()))


if __name__ == "__main__":
    main()
