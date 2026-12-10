"""Restore verified backup to a disposable database and rehearse conversion there."""
import json
import os
from pathlib import Path
import subprocess
import sys
import uuid
import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from psycopg.conninfo import make_conninfo,conninfo_to_dict
from dotenv import load_dotenv
from migrate_ai_only import ROOT,convert,inventory,save,digest_file

def main():
    load_dotenv(ROOT/'.env');directory=ROOT/'outputs/ai-database-migration'
    manifest=json.loads((directory/'backup-manifest.json').read_text(encoding='utf-8'))
    if digest_file(Path(manifest['backup_file']))!=manifest['sha256']:raise RuntimeError('Backup hash mismatch')
    dsn=make_conninfo(os.environ['AI_DATABASE_URL'],host='127.0.0.1',port=5432)
    name='ai_only_rehearsal_'+uuid.uuid4().hex
    primary=manifest['database'];assert name!=primary and name.startswith('ai_only_rehearsal_')
    admin=psycopg.connect(dsn,autocommit=True)
    try:
        # Keep the source locale: computed catalog views order topic/category
        # arrays by it. template0 avoids copying template1's stale locale stamp.
        collate,ctype=admin.execute('SELECT datcollate,datctype FROM pg_database WHERE datname=current_database()').fetchone()
        admin.execute(sql.SQL('CREATE DATABASE {} TEMPLATE template0 LC_COLLATE {} LC_CTYPE {}').format(sql.Identifier(name),sql.Literal(collate),sql.Literal(ctype)))
        result=subprocess.run(['docker','exec','datn-n7-postgres-1','pg_restore','--no-owner','--no-acl','-U',conninfo_to_dict(dsn)['user'],'-d',name,manifest['container_file']],capture_output=True)
        if result.returncode:
            (directory/'rehearsal-restore-error.log').write_bytes(result.stderr)
            raise RuntimeError('Rehearsal restore failed; original database unchanged')
        test_dsn=make_conninfo(dsn,dbname=name)
        with psycopg.connect(test_dsn,row_factory=dict_row) as db:
            plan=inventory(db)
            if plan['catalog']!=manifest['plan']['catalog']:raise RuntimeError('Restored catalog does not match backup')
            verification=convert(db,plan)
        sys.path.insert(0,str(ROOT/'ai'))
        from app.database.standalone_postgres import StandalonePostgresStore
        store=StandalonePostgresStore(test_dsn)
        rows=store.places();assert len(rows)==manifest['plan']['catalog']['rows']
        assert store.place(rows[0]['id'])['id']==rows[0]['id']
        store.set_preferences('rehearsal-external-user',['biển'])
        assert store.preferences('rehearsal-external-user')==['biển']
        save(directory/'rehearsal-result.json',{'passed':True,'database':name,'restored_and_converted':verification,'ai_store_readable':True,'sqlite_used':False})
        print('Rehearsal PASS: restored full backup, removed web tables in disposable DB, preserved',len(rows),'AI places.')
    finally:
        assert name.startswith('ai_only_rehearsal_') and name!=primary
        admin.execute(sql.SQL('DROP DATABASE IF EXISTS {} WITH (FORCE)').format(sql.Identifier(name)));admin.close()

if __name__=='__main__':main()
