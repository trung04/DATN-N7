"""Copy a consistent remote AI database snapshot into LOCAL standby only.

Remote access is strictly read-only. Local writes made during fallback are NOT
merged: refuse to overwrite local conversations unless explicitly requested.
No vectors are created and Qdrant is never changed.
"""
import argparse
import json
from pathlib import Path
import psycopg
from psycopg import sql
from dotenv import dotenv_values


def main(args):
    root=Path(__file__).resolve().parents[2];env=dotenv_values(root/'.env')
    local_env=dotenv_values(root/'outputs/ai-local-backup/local.env')
    with (psycopg.connect(env['AI_DATABASE_URL'],connect_timeout=5,
            options='-c default_transaction_read_only=on -c statement_timeout=60000') as remote,
         psycopg.connect(local_env['AI_BACKUP_DATABASE_URL'],connect_timeout=5) as local):
        assert remote.info.host=='100.66.44.84' and remote.info.dbname=='tourism_ai'
        assert local.info.host=='127.0.0.1' and local.info.port==5434 and local.info.dbname=='tourism_ai'
        remote.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
        tables=remote.execute("SELECT schemaname,tablename FROM pg_tables WHERE schemaname IN ('public','ai_service','ai_indexing') ORDER BY 1,2").fetchall()
        tables=[t for t in tables if t!=('ai_service','standby_control')]
        assert tables
        # Do not silently discard state generated while the remote server was down.
        state=local.execute('SELECT count(*) FROM ai_service.trip_conversations').fetchone()[0]
        if state and not args.replace_local_state:
            raise RuntimeError('Local standby has conversations. Export/reconcile them before using --replace-local-state.')
        for schema,table in tables:
            src=remote.execute('SELECT column_name,data_type,udt_name FROM information_schema.columns WHERE table_schema=%s AND table_name=%s ORDER BY ordinal_position',(schema,table)).fetchall()
            dst=local.execute('SELECT column_name,data_type,udt_name FROM information_schema.columns WHERE table_schema=%s AND table_name=%s ORDER BY ordinal_position',(schema,table)).fetchall()
            assert src==dst,('Schema mismatch',schema,table)
        if not args.apply:
            print(json.dumps({'remote_tables':len(tables),'local_conversations':state,'mode':'validation only'}));return
        # Stop the local AI application before --apply, so state is not written concurrently.
        local.execute('SET LOCAL lock_timeout=\'5s\'')
        local.execute(sql.SQL('TRUNCATE {} RESTART IDENTITY').format(sql.SQL(',').join(sql.Identifier(s,t) for s,t in tables)))
        counts={}
        for schema,table in tables:
            name=sql.Identifier(schema,table)
            with (remote.cursor().copy(sql.SQL('COPY {} TO STDOUT').format(name)) as source,
                  local.cursor().copy(sql.SQL('COPY {} FROM STDIN').format(name)) as target):
                for block in source:target.write(block)
            count=local.execute(sql.SQL('SELECT count(*) FROM {}').format(name)).fetchone()[0]
            assert count==remote.execute(sql.SQL('SELECT count(*) FROM {}').format(name)).fetchone()[0]
            counts[schema+'.'+table]=count
        # Restore sequence positions, including identity sequences used by job attempts.
        seqs=remote.execute("SELECT schemaname,sequencename,last_value FROM pg_sequences WHERE schemaname IN ('public','ai_service','ai_indexing')").fetchall()
        for schema,name,value in seqs:
            if value is not None:local.execute('SELECT setval(%s::regclass,%s,true)',(f'{schema}.{name}',value))
        local.execute("INSERT INTO ai_service.standby_control VALUES('ready','true') ON CONFLICT(key) DO UPDATE SET value=excluded.value")
        local.execute("INSERT INTO ai_service.standby_control VALUES('source','remote repeatable-read snapshot') ON CONFLICT(key) DO UPDATE SET value=excluded.value")
        report={'tables':len(tables),'counts':counts,'source_read_only':True}
        (root/'outputs/ai-local-backup/sync-report.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print('Local AI standby snapshot committed; remote database unchanged.')


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--apply',action='store_true')
    p.add_argument('--replace-local-state',action='store_true')
    main(p.parse_args())
