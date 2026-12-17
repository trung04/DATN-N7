"""Import validated Excel places into existing web/AI schemas, with shared IDs.

No DDL, reviews, image downloads, LLM calls, or vector columns are written.
Run without --apply first. Credentials are read only from the root .env.
"""
import argparse
import hashlib
import json
import sys
import uuid
from collections import Counter, defaultdict
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb
from dotenv import dotenv_values

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts.import_excel import load_data
from app.modules.recommendation.embedding_document import clean_text, validate_encoding


def stable_id(value):
    return str(uuid.UUID(bytes=hashlib.sha256(value.encode()).digest()[:16], version=4))


def fingerprint(db, table):
    return db.execute(f"SELECT count(*),md5(coalesce(string_agg(row_to_json(t)::text,'|' ORDER BY row_to_json(t)::text),'')) FROM public.{table} t").fetchone()


def run(args):
    root = Path(__file__).resolve().parents[2]
    env = dotenv_values(root / '.env')
    folder = Path(args.output).resolve()
    folder.mkdir(parents=True, exist_ok=True)
    (folder / '.gitignore').write_text('*\n')
    places, _, errors = load_data(args.file, places_only=True)
    assert not errors, errors[:10]
    assert places
    for p in places:
        assert p.description and len(clean_text(p.description)) <= 8000
        validate_encoding(p.description)
        assert not p.address or len(p.address) <= 500
        assert p.duration_minutes is None or 5 <= p.duration_minutes <= 1440
    web_args = dict(host=env['WEB_DATABASE_HOST'], port=env['WEB_DATABASE_PORT'],
                    dbname=env['WEB_DATABASE_NAME'], user=env['WEB_DATABASE_USER'],
                    password=env['WEB_DATABASE_PASSWORD'], connect_timeout=15)
    assert (web_args['host'], str(web_args['port']), web_args['dbname']) == ('100.104.98.76','5432','tourism_db')
    with psycopg.connect(**web_args) as web, psycopg.connect(env['AI_DATABASE_URL'], connect_timeout=15) as ai:
        assert ai.info.host == '100.66.44.84' and ai.info.dbname == 'tourism_ai' and ai.info.port == 5433
        web.execute("SET LOCAL lock_timeout='10s'")
        web.execute("SELECT pg_advisory_xact_lock(hashtext('cleaned-dual-catalog-import'))")
        protected_tables = ('hotels','hotel_owners','rooms','bookings','booking_rooms','users','itineraries')
        protected = {t: fingerprint(web,t) for t in protected_tables}
        old = web.execute("SELECT id::text,provider_place_id,source_record_id,source_provider,deleted_at FROM places").fetchall()
        partners = {r[0] for r in web.execute('SELECT DISTINCT place_id::text FROM hotels WHERE place_id IS NOT NULL')}
        original = defaultdict(set)
        for pid, provider, sourceid, source, deleted in old:
            if source in ('SERPAPI_GOOGLE_MAPS','CLEANED_EXCEL','AI_CATALOG','CLEANED_TEXT_EXCEL'):
                for key in (provider,sourceid):
                    if key: original[key].add(pid)
        existing_ids = {r[0] for r in old}
        rows, mapping, seen = [], [], set()
        for p in places:
            raw = p.place_id
            candidates = original.get(raw,set())
            assert len(candidates) <= 1, ('Ambiguous existing source ID',raw,sorted(candidates))
            pid = next(iter(candidates)) if candidates else stable_id('ai-place:'+raw)
            assert pid not in partners, ('Refusing to overwrite partner place',pid)
            assert pid not in seen, ('Multiple input rows map to same UUID',pid)
            if pid in existing_ids and not candidates:
                assert any(r[0]==pid and r[3] in ('SERPAPI_GOOGLE_MAPS','CLEANED_EXCEL','AI_CATALOG','CLEANED_TEXT_EXCEL') for r in old)
            seen.add(pid)
            d=p.model_dump(mode='json');d.update(place_id=pid,source='CLEANED_EXCEL')
            rows.append(d);mapping.append({'source_record_id':raw,'place_id':pid})
        report={'source_file':Path(args.file).name,'source_sha256':hashlib.sha256(Path(args.file).read_bytes()).hexdigest(),
                'places':len(rows),'cities':dict(Counter(p['city'] for p in rows)),
                'types':dict(Counter(p['place_type'] for p in rows)),
                'matched_existing':sum(x['place_id'] in existing_ids for x in mapping),
                'new_places':sum(x['place_id'] not in existing_ids for x in mapping),
                'embedding_input':'description only','embedding_model':'BAAI/bge-m3',
                'protected_before':protected,'applied':False}
        (folder/'places.json').write_text(json.dumps(rows,ensure_ascii=False),encoding='utf-8')
        (folder/'id-map.json').write_text(json.dumps(mapping,ensure_ascii=False),encoding='utf-8')
        (folder/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps({k:v for k,v in report.items() if not k.startswith('protected')},ensure_ascii=True),flush=True)
        if not args.apply:
            web.rollback();ai.rollback();return
        columns='id,name,description,address,city,country_code,timezone,latitude,longitude,status,average_rating,review_count,provider_place_id,source_record_id,source_type,source_provider,source_categories,source_data_status,opening_times,estimated_visit_duration_minutes,amenities,best_visit_times,suitable_for,last_refreshed_at'
        updates=','.join(f'{x}=excluded.{x}' for x in columns.split(',') if x not in ('id','last_refreshed_at'))
        sql=f"INSERT INTO public.places({columns}) VALUES({','.join(['%s']*23)},now()) ON CONFLICT(id) DO UPDATE SET {updates},last_refreshed_at=now(),updated_at=now(),deleted_at=NULL"
        values=[]
        for p,m in zip(rows,mapping):
            opening={'display':p['opening_hours']} if p.get('opening_hours') else None
            values.append((p['place_id'],p['name'],p['description'],p['address'],p['city'],'VN','Asia/Ho_Chi_Minh',p['latitude'],p['longitude'],'ACTIVE',p['rating'] or 0,p['review_count'],m['source_record_id'],m['source_record_id'],'PROVIDER','CLEANED_EXCEL',p['categories'],p.get('data_status'),Jsonb(opening) if opening else None,p['duration_minutes'],p['amenities'],p['best_visit_times'],p['suitable_for']))
        with web.cursor() as cur:cur.executemany(sql,values)
        ids=[p['place_id'] for p in rows]
        cats=dict(web.execute("SELECT code,id FROM place_categories WHERE deleted_at IS NULL").fetchall())
        kind={'Hotel':'HOTEL','Restaurant':'RESTAURANT','Attraction':'ATTRACTION'}
        web.execute('UPDATE place_category_mappings SET deleted_at=now() WHERE place_id=ANY(%s::uuid[]) AND deleted_at IS NULL',(ids,))
        with web.cursor() as cur:
            cur.executemany("INSERT INTO place_category_mappings(id,place_id,place_category_id) VALUES(%s,%s,%s) ON CONFLICT(id) DO UPDATE SET deleted_at=NULL",
                [(stable_id('cleaned-category:'+p['place_id']),p['place_id'],cats[kind[p['place_type']]]) for p in rows])
        # Restore only current source image links. Keep old image rows and partner data intact.
        web.execute('UPDATE place_images SET deleted_at=now() WHERE place_id=ANY(%s::uuid[]) AND deleted_at IS NULL',(ids,))
        image_rows={};links=[]
        existing_images=dict(web.execute('SELECT image_url,id::text FROM images WHERE deleted_at IS NULL AND image_url IS NOT NULL').fetchall())
        for p in rows:
            urls=list(dict.fromkeys(u for u in [p.get('image_url'),*p.get('image_urls',[])] if u and u.startswith(('https://','http://'))))
            for i,url in enumerate(urls,1):
                iid=existing_images.get(url) or stable_id('cleaned-image:'+url)
                if url not in existing_images:image_rows[iid]=(iid,url,p['name'])
                links.append((stable_id('cleaned-image-link:'+p['place_id']+':'+url),p['place_id'],iid,i))
        with web.cursor() as cur:
            cur.executemany("INSERT INTO images(id,storage_provider,image_url,alt_text,source_provider) VALUES(%s,'EXTERNAL',%s,%s,'CLEANED_EXCEL') ON CONFLICT(id) DO NOTHING",image_rows.values())
            cur.executemany("INSERT INTO place_images(id,place_id,image_id,image_order) VALUES(%s,%s,%s,%s) ON CONFLICT(id) DO UPDATE SET deleted_at=NULL,image_order=excluded.image_order",links)
        with ai.cursor() as cur:
            cur.executemany("INSERT INTO ai_service.place_catalog(id,backend_place_id,revision,data) VALUES(%s,%s,1,%s) ON CONFLICT(id) DO UPDATE SET backend_place_id=excluded.backend_place_id,data=excluded.data,revision=place_catalog.revision+1 WHERE place_catalog.data IS DISTINCT FROM excluded.data",
                [(p['place_id'],p['place_id'],Jsonb(p)) for p in rows])
        assert {t:fingerprint(web,t) for t in protected_tables}==protected, 'Protected records changed; rolling back'
        assert web.execute('SELECT count(*) FROM places WHERE id=ANY(%s::uuid[]) AND deleted_at IS NULL',(ids,)).fetchone()[0]==len(rows)
        assert ai.execute('SELECT count(*) FROM ai_service.place_catalog WHERE id=ANY(%s)',(ids,)).fetchone()[0]==len(rows)
        # Commit durable catalog first; rerunning completes either side idempotently after interruption.
        web.commit();ai.commit()
        report.update(applied=True,images=len(image_rows),image_links=len(links),protected_unchanged=True)
        (folder/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
        print('WEB + AI catalogs committed; protected data unchanged.',flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('file');parser.add_argument('--output',default='outputs/cleaned-catalog-import')
    parser.add_argument('--apply',action='store_true')
    run(parser.parse_args())
