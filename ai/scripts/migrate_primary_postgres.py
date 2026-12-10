"""Explicit, non-destructive migration of legacy AI state into primary PostgreSQL.

Run while the old AI process is stopped. SQLite is opened read-only; never used
by the new service. Existing PostgreSQL records win on conflict.
"""
import argparse
import os
import json
import sqlite3
from pathlib import Path
import psycopg
from psycopg import sql

TABLES = ('reviews','impressions','recommendation_interactions','search_evaluations',
          'place_vectors','trips','trip_previews','trip_preview_history','demo_saved_trips',
          'trip_conversations','indexing_versions','chat_turn_replays')

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--legacy', required=True)
    parser.add_argument('--routes')
    args = parser.parse_args()
    with psycopg.connect(os.environ['AI_DATABASE_URL']) as pg:
        pg.execute('SELECT pg_advisory_xact_lock(823092148)')
        for migration in sorted((Path(__file__).resolve().parents[1]/'migrations').glob('*.sql')):
            pg.execute(migration.read_text(encoding='utf-8'))
        old = sqlite3.connect(Path(args.legacy).resolve().as_uri()+'?mode=ro', uri=True)
        try:
            available = {r[0] for r in old.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            def transfer(source, table, target=None, columns=None):
                columns = columns or [r[1] for r in source.execute('PRAGMA table_info('+table+')')]
                target = target or table
                query = sql.SQL('INSERT INTO ai_service.{} ({}) VALUES ({}) ON CONFLICT DO NOTHING').format(
                    sql.Identifier(target),sql.SQL(',').join(map(sql.Identifier,columns)),
                    sql.SQL(',').join(sql.Placeholder() for _ in columns))
                rows=source.execute('SELECT '+','.join(columns)+' FROM '+table)
                total=0
                with pg.cursor() as cursor:
                    while batch:=rows.fetchmany(200):
                        cursor.executemany(query,batch);total+=len(batch)
                print(f'{table} -> {target}: {total} source rows', flush=True)
            transfer(old,'places','place_embeddings',['id','vector','content_hash','model','indexed'])
            for table in TABLES:
                if table in available: transfer(old,table)
            old.row_factory = sqlite3.Row
            for table in ('events','exposures','users'):
                if table not in available: continue
                rows = old.execute('SELECT rowid AS legacy_rowid,* FROM '+table)
                with pg.cursor() as cursor:
                    cursor.executemany('INSERT INTO ai_service.legacy_archive VALUES(%s,%s,%s) ON CONFLICT DO NOTHING',
                        [(table,row['legacy_rowid'],json.dumps(dict(row),ensure_ascii=False)) for row in rows])
            if args.routes and Path(args.routes).exists():
                route=sqlite3.connect(Path(args.routes).resolve().as_uri()+'?mode=ro',uri=True)
                try:transfer(route,'route_pairs')
                finally:route.close()
            report_dir=Path(args.legacy).resolve().parent/'module-evaluations'
            reports=0
            for file in report_dir.glob('*.json'):
                data=json.loads(file.read_text(encoding='utf-8'))
                pg.execute('INSERT INTO ai_service.module_evaluation_reports VALUES(%s,%s,%s) ON CONFLICT DO NOTHING',
                    (file.stem,data.get('updated_at') or data.get('completed_at') or data.get('created_at') or '',json.dumps(data,ensure_ascii=False)))
                reports+=1
            print(f'module_evaluation_reports: {reports} source reports',flush=True)
        finally:old.close()
    print('Migration committed; primary catalog remains authoritative; legacy files unchanged', flush=True)

if __name__ == '__main__': main()
