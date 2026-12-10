"""Report persistence: PostgreSQL in production; JSON artifacts for CLI exchange."""
import json
from datetime import datetime,timezone
from pathlib import Path
from app.core.config import env

def root():
    base=env('AI_DATA_DIR') or str(Path(env('RECOMMENDATION_DB_PATH','data/legacy')).parent)
    path=Path(base)/'module-evaluations';path.mkdir(parents=True,exist_ok=True)
    return path

def save(path,data):
    now=datetime.now(timezone.utc).isoformat()
    try:old=json.loads(path.read_text(encoding='utf-8'))
    except (OSError,ValueError):old={}
    data.setdefault('created_at',old.get('created_at',now));data['updated_at']=now
    if data.get('status')!='running':data.setdefault('completed_at',now)
    encoded=json.dumps(data,ensure_ascii=False,indent=2)
    if env('AI_DATABASE_URL'):
        from app.database.factory import create_store
        with create_store().connection() as db:
            db.execute('INSERT INTO module_evaluation_reports VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at,data=excluded.data',
                       (path.stem,now,encoded))
    temp=path.with_suffix('.tmp');temp.write_text(encoded,encoding='utf-8');temp.replace(path)

def read_reports():
    if env('AI_DATABASE_URL'):
        from app.database.factory import create_store
        with create_store().connection() as db:
            rows=db.execute('SELECT id,data,updated_at FROM module_evaluation_reports ORDER BY updated_at DESC,id LIMIT 30').fetchall()
        return [(r['id'],json.loads(r['data']),r['updated_at']) for r in rows]
    result=[]
    for path in sorted(root().glob('*.json'),key=lambda p:p.stat().st_mtime,reverse=True)[:30]:
        try:result.append((path.stem,json.loads(path.read_text(encoding='utf-8')),datetime.fromtimestamp(path.stat().st_mtime,timezone.utc).isoformat()))
        except (OSError,ValueError):continue
    return result

def read_report(id):
    if env('AI_DATABASE_URL'):
        from app.database.factory import create_store
        with create_store().connection() as db:
            row=db.execute('SELECT data FROM module_evaluation_reports WHERE id=?',(str(id),)).fetchone()
        return json.loads(row['data']) if row else None
    path=root()/(str(id)+'.json')
    return json.loads(path.read_text(encoding='utf-8')) if path.exists() else None
