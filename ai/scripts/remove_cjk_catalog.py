"""Remove catalog names containing CJK scripts from this project's stores only.

Backups are local under ai/data/catalog-cleanups (Git ignored). No model/API generation.
"""
import collections
import json
import subprocess
import uuid
from datetime import datetime,timezone
from pathlib import Path
from qdrant_client import QdrantClient,models

RANGES=[(0x1100,0x11ff),(0x2e80,0x2fd5),(0x3040,0x318f),(0x31a0,0x31bf),(0x31f0,0x31ff),
        (0x3400,0x4dbf),(0x4e00,0x9fff),(0xa960,0xa97f),(0xac00,0xd7ff),(0xf900,0xfaff),
        (0xff66,0xff9f),(0x1b000,0x1b16f),(0x20000,0x323af)]


def foreign_name(value):
    return isinstance(value,str) and any(a<=ord(c)<=b for c in value for a,b in RANGES)


def run(*args,input=None):
    result=subprocess.run(args,input=input,capture_output=True)
    if result.returncode:raise RuntimeError(result.stderr.decode(errors='replace')[-2000:])
    return result.stdout


def inspect(name):return json.loads(run('docker','inspect',name))[0]


def pg(sql):
    return run('docker','exec','-i','datn-n7-postgres-1','psql','-X','-q','-v','ON_ERROR_STOP=1',
               '-U','tourism','-d','tourism_db','-At',input=sql.encode()).decode()


def scroll(q,name):
    offset=None
    while True:
        points,offset=q.scroll(name,limit=256,offset=offset,with_payload=True,with_vectors=False)
        yield from points
        if offset is None:break


def main():
    states={name:inspect(name) for name in ('datn-n7-ai-1','datn-n7-backend-1','datn-n7-postgres-1','datn-n7-qdrant-1')}
    assert all(x['Config']['Labels'].get('com.docker.compose.project')=='datn-n7' for x in states.values())
    q=QdrantClient(url='http://127.0.0.1:6335')
    code="import sqlite3,json; c=sqlite3.connect('file:/app/data/recommendation.sqlite3?mode=ro',uri=True); print('['+','.join(r[0] for r in c.execute('SELECT data FROM places'))+']')"
    catalog=json.loads(run('docker','exec','datn-n7-ai-1','python','-c',code))
    backend=json.loads(pg("SELECT coalesce(json_agg(row_to_json(p)),'[]') FROM places p;"))
    ids={p['place_id'] for p in catalog if foreign_name(p['name'])}
    selected=[p for p in backend if foreign_name(p['name']) or (p['source_provider']=='AI_CATALOG' and p['provider_place_id'] in ids)]
    ids.update(p['provider_place_id'] for p in selected if p['source_provider']=='AI_CATALOG' and p['provider_place_id'])
    all_points={c.name:list(scroll(q,c.name)) for c in q.get_collections().collections}
    for points in all_points.values():
        for point in points:
            if foreign_name((point.payload or {}).get('name')):
                value=(point.payload or {}).get('place_id')
                if isinstance(value,str):ids.add(value)
    pgids=[str(uuid.UUID(p['id'])) for p in selected]
    if not ids and not pgids:print('No matching catalog places remain.');return
    values=','.join("'"+pid+"'" for pid in pgids) or 'NULL'
    references=json.loads(pg(f"SELECT json_build_object('active_stops',(SELECT count(*) FROM stopovers s JOIN itineraries i ON i.id=s.itinerary_id WHERE s.place_id IN ({values}) AND s.deleted_at IS NULL AND i.deleted_at IS NULL),'hotels',(SELECT count(*) FROM hotels WHERE place_id IN ({values})));"))
    assert references=={'active_stops':0,'hotels':0},'Active business references require separate handling'
    aliases=set(ids)
    for value in ids:
        aliases.add(str(uuid.uuid5(uuid.NAMESPACE_URL,'tourism-place:'+value)))
        try:aliases.add(str(uuid.UUID(value)))
        except ValueError:pass
    point_ids={name:[p.id for p in points if foreign_name((p.payload or {}).get('name')) or
                    (p.payload or {}).get('place_id') in ids or str(p.id) in aliases] for name,points in all_points.items()}
    folder=Path(__file__).resolve().parents[1]/'data'/'catalog-cleanups'/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    folder.mkdir(parents=True)
    def save(name,value):(folder/name).write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf-8')
    save('manifest.json',{'criterion':'Any Han/Hiragana/Katakana/Hangul/Bopomofo character in place name, including mixed names',
                          'ai_ids':sorted(ids),'postgres_ids':pgids,'qdrant_points':point_ids,'references':references})
    backups={'places':selected}
    for table in ('place_category_mappings','place_topics','place_images','reference_prices','stopovers'):
        backups[table]=json.loads(pg(f"SELECT coalesce(json_agg(row_to_json(t)),'[]') FROM {table} t WHERE place_id IN ({values});"))
    backups['user_favorites']=json.loads(pg(f"SELECT coalesce(json_agg(row_to_json(t)),'[]') FROM user_favorites t WHERE target_type='PLACE' AND target_id IN ({values});"))
    save('postgres-backup.json',backups)
    for name,points in point_ids.items():
        if points:save('qdrant-'+name+'.json',[p.model_dump(mode='json') for p in q.retrieve(name,ids=points,with_payload=True,with_vectors=True)])
    print(json.dumps({'selected_postgres':len(pgids),'selected_ai_ids':len(ids),'qdrant':{k:len(v) for k,v in point_ids.items()},'backup':str(folder)},ensure_ascii=True),flush=True)
    stopped=[]
    try:
        for name in ('datn-n7-backend-1','datn-n7-ai-1'):
            if states[name]['State']['Running']:
                run('docker','stop',name);stopped.append(name)
        for name,points in point_ids.items():
            if points:q.delete(name,points_selector=models.PointIdsList(points=points),wait=True)
        helper='''import sqlite3,json,re
from pathlib import Path
ids=IDS
c=sqlite3.connect('/app/data/recommendation.sqlite3');c.row_factory=sqlite3.Row;c.execute('PRAGMA foreign_keys=ON')
slots=','.join('?' for _ in ids);backup={};counts={}
tables=[r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")]
with c:
 c.execute('BEGIN IMMEDIATE')
 for table in tables:
  if table=='places' or not re.fullmatch(r'[a-z_]+',table):continue
  columns={r[1] for r in c.execute('PRAGMA table_info("'+table+'")')}
  if 'place_id' in columns:
   backup[table]=[dict(r) for r in c.execute('SELECT * FROM "'+table+'" WHERE place_id IN ('+slots+')',ids)]
 backup['places']=[dict(r) for r in c.execute('SELECT * FROM places WHERE id IN ('+slots+')',ids)]
 print(json.dumps({'backup':backup}))
 for table in backup:
  if table!='places':counts[table]=c.execute('DELETE FROM "'+table+'" WHERE place_id IN ('+slots+')',ids).rowcount
 counts['places']=c.execute('DELETE FROM places WHERE id IN ('+slots+')',ids).rowcount
print(json.dumps({'deleted':counts,'remaining':c.execute('SELECT count(*) FROM places').fetchone()[0]}))
'''.replace('IDS',repr(sorted(ids)),1)
        raw=run('docker','run','--rm','-i','--volumes-from','datn-n7-ai-1','--entrypoint','python','datn-n7-ai:local','-',input=helper.encode())
        results=[json.loads(line) for line in raw.decode().splitlines()]
        save('sqlite-backup.json',results[0]['backup'])
        sql=f'''BEGIN;
SELECT pg_advisory_xact_lock(hashtext('remove_cjk_catalog'));
UPDATE stopovers s SET place_id=NULL,custom_name=p.name,custom_address=p.address,
 latitude=coalesce(s.latitude,p.latitude),longitude=coalesce(s.longitude,p.longitude),updated_at=now()
FROM places p,itineraries i WHERE s.place_id=p.id AND i.id=s.itinerary_id
 AND p.id IN ({values}) AND i.deleted_at IS NOT NULL;
DELETE FROM user_favorites WHERE target_type='PLACE' AND target_id IN ({values});
DELETE FROM place_images WHERE place_id IN ({values});
DELETE FROM place_topics WHERE place_id IN ({values});
DELETE FROM place_category_mappings WHERE place_id IN ({values});
DELETE FROM reference_prices WHERE place_id IN ({values});
DELETE FROM places WHERE id IN ({values});
COMMIT;'''
        pg(sql)
        save('result.json',{'deleted_postgres_places':len(pgids),'sqlite':results[1],
                            'deleted_qdrant_points':{k:len(v) for k,v in point_ids.items()}})
        print(json.dumps({'deleted_postgres':len(pgids),'sqlite':results[1],
                          'qdrant_deleted':{k:len(v) for k,v in point_ids.items()}}),flush=True)
    finally:
        for name in reversed(stopped):run('docker','start',name)
        q.close()


if __name__=='__main__':main()
