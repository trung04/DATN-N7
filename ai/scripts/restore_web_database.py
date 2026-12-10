"""Restore the verified pre-separation archive into a NEW web database only."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import psycopg
from psycopg import sql
from psycopg.conninfo import make_conninfo,conninfo_to_dict
from dotenv import load_dotenv

ROOT=Path(__file__).resolve().parents[2]
def main():
    load_dotenv(ROOT/'.env');directory=ROOT/'outputs/ai-database-migration'
    manifest=json.loads((directory/'backup-manifest.json').read_text(encoding='utf-8'))
    file=Path(manifest['backup_file']);h=hashlib.sha256()
    with file.open('rb') as f:
        while chunk:=f.read(1024*1024):h.update(chunk)
    if h.hexdigest()!=manifest['sha256']:raise RuntimeError('Backup checksum mismatch')
    name='tourism_web_db';dsn=make_conninfo(os.environ['AI_DATABASE_URL'],host='127.0.0.1',port=5432)
    with psycopg.connect(dsn,autocommit=True) as db:
        current=db.execute('SELECT current_database()').fetchone()[0]
        if current==name:raise RuntimeError('Refusing to restore into the AI database')
        if db.execute('SELECT 1 FROM pg_database WHERE datname=%s',(name,)).fetchone():
            raise RuntimeError('Target database exists; will not overwrite it')
        collate,ctype=db.execute('SELECT datcollate,datctype FROM pg_database WHERE datname=current_database()').fetchone()
        db.execute(sql.SQL('CREATE DATABASE {} TEMPLATE template0 LC_COLLATE {} LC_CTYPE {}').format(sql.Identifier(name),sql.Literal(collate),sql.Literal(ctype)))
    command=['docker','exec','datn-n7-postgres-1','pg_restore','--exit-on-error','--single-transaction','--no-owner','--no-acl','-U',conninfo_to_dict(dsn)['user'],'-d',name,manifest['container_file']]
    restored=subprocess.run(command,capture_output=True)
    if restored.returncode:
        (directory/'web-restore-error.log').write_bytes(restored.stderr)
        raise RuntimeError('Restore failed; AI database unchanged. See private error log')
    with psycopg.connect(make_conninfo(dsn,dbname=name)) as db:
        # The backup includes AI schemas. Remove them from WEB only; CASCADE
        # removes the legacy outbox triggers attached to the restored web tables.
        assert db.execute('SELECT current_database()').fetchone()[0]==name
        db.execute('DROP SCHEMA ai_service CASCADE')
        db.execute('DROP SCHEMA ai_indexing CASCADE')
        places=db.execute('SELECT count(*) FROM public.places').fetchone()[0]
        users=db.execute('SELECT count(*) FROM public.users').fetchone()[0]
        assert places>0 and users>0
    result={'web_database':name,'source_backup_sha256':manifest['sha256'],'places':places,'users':users,'ai_database_unchanged':current,'ai_schemas_in_web':False}
    (directory/'web-restore-result.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
    print(json.dumps(result))

if __name__=='__main__':main()
