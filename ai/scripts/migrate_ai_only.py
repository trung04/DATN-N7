"""Create AI-only schema or convert a shared database with explicit verified backup.

No DROP runs without --drop-web, exact database confirmation and a backup manifest.
The full conversion is one PostgreSQL transaction; original catalog hashes must match.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from datetime import datetime,timezone
import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from psycopg.conninfo import make_conninfo,conninfo_to_dict
from dotenv import load_dotenv

ROOT=Path(__file__).resolve().parents[2]
MIGRATION=ROOT/'ai/migrations/standalone/001_ai_only.sql'
VERSION='standalone-ai-001'

def digest_file(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        while chunk:=f.read(1024*1024):h.update(chunk)
    return h.hexdigest()

def save(path,value):path.write_text(json.dumps(value,ensure_ascii=False,indent=2,default=str)+'\n',encoding='utf-8')

def catalog_digest(db):
    h=hashlib.sha256();count=0
    for row in db.execute('SELECT id,data FROM ai_service.places ORDER BY id'):
        h.update(json.dumps([row['id'],json.loads(row['data'])],ensure_ascii=False,sort_keys=True,separators=(',',':')).encode());count+=1
    return {'rows':count,'sha256':h.hexdigest()}

def inventory(db):
    tables=db.execute("""SELECT n.nspname AS schema,c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='public' AND c.relkind IN ('r','p') AND NOT EXISTS
       (SELECT 1 FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e') ORDER BY 1,2""").fetchall()
    return {'database':db.execute('SELECT current_database() AS name').fetchone()['name'],
        'web_tables_to_drop':[r['schema']+'.'+r['name'] for r in tables],
        'catalog':catalog_digest(db),
        'ai_tables':[r['tablename'] for r in db.execute("SELECT tablename FROM pg_tables WHERE schemaname='ai_service' ORDER BY tablename")],
        'extensions':[r['extname'] for r in db.execute('SELECT extname FROM pg_extension ORDER BY extname')]}

def install_fresh(db):
    if db.execute("SELECT to_regclass('public.places') AS present").fetchone()['present']:
        raise RuntimeError('Shared web catalog detected; use backed-up conversion, not fresh install')
    db.execute(MIGRATION.read_text(encoding='utf-8'))
    checksum=digest_file(MIGRATION)
    existing=db.execute('SELECT checksum FROM ai_service.schema_migrations WHERE version=%s',(VERSION,)).fetchone()
    if existing and existing['checksum']!=checksum:raise RuntimeError('Applied AI migration checksum changed')
    db.execute('INSERT INTO ai_service.schema_migrations(version,checksum) VALUES(%s,%s) ON CONFLICT DO NOTHING',(VERSION,checksum))

def convert(db,plan):
    """Caller supplies a transaction and checked backup. No external calls here."""
    db.execute("SET LOCAL lock_timeout='10s'")
    db.execute('SELECT pg_advisory_xact_lock(823092149)')
    before=inventory(db)
    if before['database']!=plan['database'] or before['web_tables_to_drop']!=plan['web_tables_to_drop'] or before['catalog']!=plan['catalog']:
        raise RuntimeError('Database changed since the conversion plan; regenerate backup/plan')
    state_counts={r['tablename']:db.execute(sql.SQL('SELECT count(*) AS n FROM ai_service.{}').format(sql.Identifier(r['tablename']))).fetchone()['n']
      for r in db.execute("SELECT tablename FROM pg_tables WHERE schemaname='ai_service' AND tablename<>'legacy_archive'")}
    db.execute("""CREATE TEMP TABLE ai_catalog_snapshot ON COMMIT DROP AS SELECT v.id,p.id::text AS backend_place_id,v.data::jsonb AS data
       FROM ai_service.places v JOIN public.places p ON v.id=CASE WHEN p.source_provider='AI_CATALOG' THEN coalesce(p.provider_place_id,p.id::text) ELSE p.id::text END
       WHERE p.deleted_at IS NULL""")
    snapshot_count=db.execute('SELECT count(*) AS n FROM ai_catalog_snapshot').fetchone()['n']
    if snapshot_count!=before['catalog']['rows']:raise RuntimeError('Catalog identity mapping is ambiguous')
    db.execute('CREATE TEMP TABLE ai_profiles_snapshot ON COMMIT DROP AS SELECT id,preferences::jsonb AS preferences FROM ai_service.users')
    db.execute("""CREATE TEMP TABLE ai_favorites_snapshot ON COMMIT DROP AS SELECT
       'backend-favorite:'||f.id::text AS id,f.user_id::text AS user_id,
       CASE WHEN p.source_provider='AI_CATALOG' THEN coalesce(p.provider_place_id,p.id::text) ELSE p.id::text END AS place_id,f.created_at
       FROM public.user_favorites f JOIN public.places p ON p.id=f.target_id
       WHERE f.target_type='PLACE' AND p.deleted_at IS NULL AND p.status='ACTIVE'""")
    db.execute(MIGRATION.read_text(encoding='utf-8'))
    db.execute('INSERT INTO ai_service.place_catalog(id,backend_place_id,data) SELECT id,backend_place_id,data FROM ai_catalog_snapshot ON CONFLICT(id) DO UPDATE SET backend_place_id=excluded.backend_place_id,data=excluded.data')
    db.execute('INSERT INTO ai_service.user_profiles(user_id,preferences) SELECT id,preferences FROM ai_profiles_snapshot ON CONFLICT(user_id) DO UPDATE SET preferences=excluded.preferences')
    # Previously the primary adapter discarded UUID users' cached favorite events
    # and read authoritative web favorites. Materialize that same effective state.
    db.execute("DELETE FROM ai_service.recommendation_interactions WHERE user_id ~ '^[0-9a-fA-F-]{36}$' AND data::jsonb->>'action'='favorite'")
    db.execute("""INSERT INTO ai_service.recommendation_interactions(id,user_id,place_id,occurred_at,data)
      SELECT id,user_id,place_id,created_at::text,jsonb_build_object('event_id',id,'place_id',place_id,'action','favorite','active',true,'occurred_at',created_at)::text
      FROM ai_favorites_snapshot ON CONFLICT(id) DO UPDATE SET user_id=excluded.user_id,place_id=excluded.place_id,occurred_at=excluded.occurred_at,data=excluded.data""")
    if catalog_digest(db)!=before['catalog']:raise RuntimeError('Catalog contents changed while making AI-owned snapshot')
    # All app tables are listed explicitly; no arbitrary schema-wide DROP.
    names=[sql.Identifier(*name.split('.')) for name in plan['web_tables_to_drop']]
    if names:db.execute(sql.SQL('DROP TABLE {} CASCADE').format(sql.SQL(',').join(names)))
    db.execute('DROP TABLE IF EXISTS ai_service.legacy_archive')
    for name,args in (('place_changed',''),('relation_changed',''),('label_changed',''),('identity_for','jsonb')):
        db.execute(sql.SQL('DROP FUNCTION IF EXISTS ai_indexing.{}('+args+')').format(sql.Identifier(name)))
    # PostGIS serves web geography; AI uses plain coordinates and Qdrant geo payload.
    if 'postgis' in before['extensions']:db.execute('DROP EXTENSION postgis CASCADE')
    # Remove non-extension web views/functions/enums left behind by table drops.
    for row in db.execute("""SELECT c.relname,c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='public' AND c.relkind IN ('v','m') AND NOT EXISTS
       (SELECT 1 FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e')""").fetchall():
        kind=sql.SQL('MATERIALIZED VIEW') if row['relkind']=='m' else sql.SQL('VIEW')
        db.execute(sql.SQL('DROP {} IF EXISTS public.{} CASCADE').format(kind,sql.Identifier(row['relname'])))
    for row in db.execute("""SELECT p.oid::regprocedure::text AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
       WHERE n.nspname='public' AND p.prokind='f' AND NOT EXISTS
       (SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')""").fetchall():
        # regprocedure is server-produced, identifier-quoted SQL; no user text.
        db.execute(sql.SQL('DROP FUNCTION IF EXISTS {} CASCADE').format(sql.SQL(row['signature'])))
    for row in db.execute("SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typtype='e'").fetchall():
        db.execute(sql.SQL('DROP TYPE public.{} CASCADE').format(sql.Identifier(row['typname'])))
    if db.execute("SELECT count(*) AS n FROM pg_tables WHERE schemaname='public'").fetchone()['n']:
        raise RuntimeError('Unexpected non-AI tables remain; rolled back conversion')
    if catalog_digest(db)!=before['catalog']:raise RuntimeError('Catalog lost after web removal')
    retained={}
    for table,count in state_counts.items():
        current=db.execute(sql.SQL('SELECT count(*) AS n FROM ai_service.{}').format(sql.Identifier(table))).fetchone()['n']
        if table!='recommendation_interactions' and current!=count:raise RuntimeError('AI state count changed: '+table)
        retained[table]=current
    db.execute('ALTER TABLE ai_service.indexing_versions ALTER COLUMN revision TYPE bigint')
    db.execute('INSERT INTO ai_service.schema_migrations(version,checksum) VALUES(%s,%s) ON CONFLICT DO NOTHING',(VERSION,digest_file(MIGRATION)))
    return {'database':before['database'],'dropped_web_tables':plan['web_tables_to_drop'],'catalog':catalog_digest(db),
        'retained_ai_state':retained,'profiles':db.execute('SELECT count(*) AS n FROM ai_service.user_profiles').fetchone()['n'],
        'remaining_tables':db.execute("SELECT schemaname,tablename FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY 1,2").fetchall()}

def backup(dsn,directory,container):
    directory.mkdir(parents=True,exist_ok=True);(directory/'.gitignore').write_text('*\n',encoding='utf-8')
    with psycopg.connect(dsn,row_factory=dict_row) as db:plan=inventory(db)
    stamp=datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ');filename='before-ai-only-'+stamp+'.dump';remote='/tmp/'+filename
    user=conninfo_to_dict(dsn).get('user')
    subprocess.run(['docker','exec',container,'pg_dump','-U',user,'-d',plan['database'],'-Fc','--no-owner','--no-acl','-f',remote],check=True)
    target=directory/filename
    subprocess.run(['docker','cp',container+':'+remote,str(target)],check=True)
    # Read archive TOC without printing stored data/secrets.
    toc=subprocess.run(['docker','exec',container,'pg_restore','--list',remote],check=True,capture_output=True)
    if len(toc.stdout)<200 or target.stat().st_size<1000:raise RuntimeError('Backup verification failed')
    manifest={'database':plan['database'],'backup_file':str(target.resolve()),'sha256':digest_file(target),'size':target.stat().st_size,
        'container_file':remote,'created_at':datetime.now(timezone.utc).isoformat(),'plan':plan}
    save(directory/'backup-manifest.json',manifest);save(directory/'conversion-plan.json',plan)
    print('Verified backup:',target,'bytes=',manifest['size']);return manifest

def main():
    p=argparse.ArgumentParser();p.add_argument('action',choices=['plan','backup','fresh','convert']);p.add_argument('--db-host');p.add_argument('--output',default='outputs/ai-database-migration');p.add_argument('--container',default='datn-n7-postgres-1');p.add_argument('--drop-web',action='store_true');p.add_argument('--confirm-database');args=p.parse_args()
    load_dotenv(ROOT/'.env',override=False);dsn=os.environ['AI_DATABASE_URL']
    if args.db_host:dsn=make_conninfo(dsn,host=args.db_host,port=5432)
    directory=(ROOT/args.output).resolve()
    if not directory.is_relative_to(ROOT):p.error('Output must remain in this workspace')
    directory.mkdir(parents=True,exist_ok=True);(directory/'.gitignore').write_text('*\n',encoding='utf-8')
    if args.action=='backup':backup(dsn,directory,args.container);return
    with psycopg.connect(dsn,row_factory=dict_row) as db:
        if args.action=='plan':
            plan=inventory(db);save(directory/'conversion-plan.json',plan);print(json.dumps(plan,ensure_ascii=False,indent=2));return
        if args.action=='fresh':install_fresh(db);print('AI-only schema installed; no web data deleted.');return
        if not args.drop_web:p.error('convert requires --drop-web and the user-authorized exact database name')
        manifest=json.loads((directory/'backup-manifest.json').read_text(encoding='utf-8'))
        file=Path(manifest['backup_file'])
        if not file.is_file() or digest_file(file)!=manifest['sha256']:raise RuntimeError('Verified backup missing or changed')
        actual=db.execute('SELECT current_database() AS name').fetchone()['name']
        if args.confirm_database!=actual or actual!=manifest['database']:p.error('Database confirmation/backup does not match target')
        result=convert(db,manifest['plan'])
    save(directory/'conversion-result.json',result);print('Committed AI-only conversion. Catalog preserved:',result['catalog']['rows'])

if __name__=='__main__':main()
