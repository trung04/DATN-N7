"""Idempotently migrate legacy AI state from a SQLite snapshot to AI PostgreSQL."""

import argparse
import os
import sqlite3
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


def rows_for(db, table, columns, *, reuse_vectors, include_demo_state):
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
    return rows


def migrate(sqlite_path, database_url, *, apply, reuse_vectors=False, include_demo_state=False):
    source = sqlite3.connect(f"{sqlite_path.resolve().as_uri()}?mode=ro", uri=True)
    try:
        tables = existing_tables(source)
        batches = {
            table: rows_for(source, table, columns, reuse_vectors=reuse_vectors,
                            include_demo_state=include_demo_state)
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
        with target.connection() as db:
            for table, rows in batches.items():
                if not rows:
                    continue
                columns = TABLES[table]
                placeholders = ",".join("?" for _ in columns)
                updates = ",".join(f"{column}=excluded.{column}" for column in columns[1:])
                db.executemany(
                    f'INSERT INTO "{table}" ({",".join(columns)}) VALUES ({placeholders}) '
                    f'ON CONFLICT ({columns[0]}) DO UPDATE SET {updates}', rows)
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
    args = parser.parse_args()
    if not args.sqlite.is_file():
        parser.error("SQLite snapshot does not exist")
    if args.apply and not args.database_url:
        parser.error("DATABASE_URL or --database-url is required with --apply")
    counts = migrate(args.sqlite, args.database_url, apply=args.apply,
                     reuse_vectors=args.reuse_place_vectors,
                     include_demo_state=args.include_demo_state)
    mode = "applied" if args.apply else "dry-run"
    print(f"Migration {mode}: " + ", ".join(f"{table}={count}" for table, count in counts.items()))


if __name__ == "__main__":
    main()
