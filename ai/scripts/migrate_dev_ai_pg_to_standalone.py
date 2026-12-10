"""One-time migration from dev AI Postgres (public.*) to dev-v3 standalone schema (ai_service.* + ai_indexing.*).

Preserves all place IDs, vectors, content_hashes, models, and indexed=1 flags so Qdrant requires zero re-indexing.
Safe to re-run (idempotent via ON CONFLICT DO NOTHING).
"""
import argparse
import os
from pathlib import Path
import psycopg


def migrate(dsn: str) -> dict[str, int]:
    sql_path = Path(__file__).resolve().parents[1] / 'migrations' / 'standalone' / '001_ai_only.sql'
    ddl = sql_path.read_text(encoding='utf-8')
    counts: dict[str, int] = {}
    with psycopg.connect(dsn, connect_timeout=10) as conn:
        with conn.transaction():
            conn.execute(ddl)
            if conn.execute("SELECT to_regclass('public.places')").fetchone()[0]:
                res = conn.execute("""
                    INSERT INTO ai_service.place_catalog(id, backend_place_id, revision, data)
                    SELECT id, id, 1, data::jsonb
                    FROM public.places
                    WHERE data IS NOT NULL
                    ON CONFLICT (id) DO NOTHING
                """)
                counts['place_catalog'] = res.rowcount
                res = conn.execute("""
                    INSERT INTO ai_service.place_embeddings(id, vector, content_hash, model, indexed)
                    SELECT id, vector, content_hash, model, coalesce(indexed, 0)
                    FROM public.places
                    ON CONFLICT (id) DO NOTHING
                """)
                counts['place_embeddings'] = res.rowcount
            if conn.execute("SELECT to_regclass('public.users')").fetchone()[0]:
                res = conn.execute("""
                    INSERT INTO ai_service.user_profiles(user_id, preferences)
                    SELECT id, CASE WHEN jsonb_typeof(preferences::jsonb) = 'array' THEN preferences::jsonb ELSE '[]'::jsonb END
                    FROM public.users
                    ON CONFLICT (user_id) DO NOTHING
                """)
                counts['user_profiles'] = res.rowcount
            for table, cols in [
                ('reviews', 'id, place_id, data'),
                ('recommendation_interactions', 'id, user_id, place_id, occurred_at, data'),
                ('impressions', 'id, user_id, occurred_at, data'),
                ('trips', 'id, user_id, version, request, result, updated_at'),
                ('trip_previews', 'id, user_id, version, data, expires_at'),
                ('trip_preview_history', 'draft_id, user_id, version, data'),
                ('demo_saved_trips', 'id, user_id, name, version, draft_id, draft_version, data, updated_at'),
            ]:
                if conn.execute("SELECT to_regclass(%s)", (f'public.{table}',)).fetchone()[0]:
                    res = conn.execute(
                        f"INSERT INTO ai_service.{table}({cols}) SELECT {cols} FROM public.{table} ON CONFLICT DO NOTHING"
                    )
                    counts[table] = res.rowcount
            if conn.execute("SELECT to_regclass('public.trip_conversations')").fetchone()[0]:
                has_rev = conn.execute("""
                    SELECT 1 FROM information_schema.columns
                    WHERE table_schema='public' AND table_name='trip_conversations' AND column_name='revision'
                """).fetchone()
                rev_expr = 'coalesce(revision, 0)' if has_rev else '0'
                res = conn.execute(f"""
                    INSERT INTO ai_service.trip_conversations(id, user_id, data, revision)
                    SELECT id, user_id, data, {rev_expr}
                    FROM public.trip_conversations
                    ON CONFLICT (id) DO NOTHING
                """)
                counts['trip_conversations'] = res.rowcount
    return counts


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--dsn', default=os.getenv('AI_DATABASE_URL') or os.getenv('DATABASE_URL', ''))
    args = parser.parse_args()
    if not args.dsn:
        raise SystemExit('Set --dsn or AI_DATABASE_URL')
    counts = migrate(args.dsn)
    print('Migrated public.* -> ai_service.*:', counts)


if __name__ == '__main__':
    main()
