"""Seed the local backend from the AI catalog; no embeddings, LLM or image downloads.

Only missing places are inserted. Original AI IDs stay in provider_place_id.
Backend UUID v4 IDs are deterministic where an AI ID is not a valid UUID v4.
"""
import argparse
import collections
import hashlib
import json
import math
import subprocess
import unicodedata
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit, parse_qs


def docker(*args, **kwargs):
    return subprocess.run(['docker', *args], check=True, capture_output=True, **kwargs)


def inspect(name):
    return json.loads(docker('inspect', name).stdout)[0]


def stable_id(value):
    return str(uuid.UUID(bytes=hashlib.sha256(value.encode()).digest()[:16], version=4))


def folded(value):
    text=unicodedata.normalize('NFD',value.casefold().replace('đ','d'))
    return ' '.join(''.join(c for c in text if unicodedata.category(c)!='Mn').split())


def strings(value, maximum=None):
    if not isinstance(value,list):return []
    return list(dict.fromkeys(s.strip() for s in value if isinstance(s,str) and s.strip() and (maximum is None or len(s.strip())<=maximum)))


def seed(apply=False):
    ai=inspect('datn-n7-ai-1');pg=inspect('datn-n7-postgres-1')
    assert ai['Config']['Labels'].get('com.docker.compose.project')=='datn-n7'
    assert pg['Config']['Labels'].get('com.docker.compose.project')=='datn-n7'
    env=dict(s.split('=',1) for s in pg['Config']['Env'] if '=' in s)
    assert env['POSTGRES_DB']=='tourism_db','Refusing another database'
    def query(sql):
        return docker('exec','-i','datn-n7-postgres-1','psql','-X','-q','-v','ON_ERROR_STOP=1',
                      '-U',env['POSTGRES_USER'],'-d',env['POSTGRES_DB'],'-At',input=sql.encode()).stdout.decode()
    code="import sqlite3; c=sqlite3.connect('file:/app/data/recommendation.sqlite3?mode=ro',uri=True); print('['+','.join(r[0] for r in c.execute('SELECT data FROM places ORDER BY id'))+']')"
    places=json.loads(docker('exec','datn-n7-ai-1','python','-c',code).stdout)
    assert places,'Empty AI catalog'
    existing=json.loads(query("SELECT coalesce(json_object_agg(provider_place_id,id),'{}') FROM places WHERE provider_place_id IS NOT NULL;"))
    existing_topics=json.loads(query("SELECT coalesce(json_agg(json_build_object('code',code,'name',name)),'[]') FROM topics WHERE deleted_at IS NULL;"))
    topic_codes={folded(t['name']):t['code'] for t in existing_topics}
    weekday=dict(zip(('mon','tue','wed','thu','fri','sat','sun'),('monday','tuesday','wednesday','thursday','friday','saturday','sunday')))
    mapping=[];rows=[];seen=set();stats=collections.Counter()
    for place in places:
        original=place['place_id']
        try:
            parsed=uuid.UUID(original)
            pid=str(parsed) if parsed.version==4 else stable_id('ai-place:'+original)
        except ValueError:pid=stable_id('ai-place:'+original)
        pid=existing.get(original,pid)
        assert pid not in seen,'Two AI IDs map to one backend ID'
        seen.add(pid);stats['preserved_uuid_v4' if original.replace('-','').lower()==pid.replace('-','') else 'mapped_ids']+=1
        mapping.append({'ai_place_id':original,'backend_place_id':pid})
        name=place['name'].strip();assert name and len(name)<=200
        address=place.get('address');assert address is None or len(address)<=500
        lat,lon=place.get('latitude'),place.get('longitude')
        if lat is not None or lon is not None:
            assert lat is not None and lon is not None and math.isfinite(lat) and math.isfinite(lon) and -90<=lat<=90 and -180<=lon<=180
        opening={}
        if place.get('opening_hours'):opening['display']=place['opening_hours']
        weekly=place.get('weekly_opening_hours')
        if weekly:opening['weekly']={weekday.get(k,k):v for k,v in weekly.items()}
        urls=[]
        for url in [place.get('image_url'),*strings(place.get('image_urls'))]:
            if not isinstance(url,str) or url in urls:continue
            parsed=urlsplit(url)
            if parsed.scheme not in ('http','https') or not parsed.netloc or parsed.username or parsed.password or set(parse_qs(parsed.query))&{'key','api_key','access_token'}:
                stats['skipped_image_urls']+=1;continue
            urls.append(url)
        stats['places_with_images']+=bool(urls);stats['image_links']+=len(urls)
        kind={'Hotel':'HOTEL','Restaurant':'RESTAURANT','Attraction':'ATTRACTION'}[place['place_type']]
        cats=[{'code':kind,'name':{'HOTEL':'Khách sạn','RESTAURANT':'Nhà hàng','ATTRACTION':'Điểm tham quan'}[kind]}]
        for label in strings(place.get('categories'),120):
            cats.append({'code':'AI_CAT_'+hashlib.sha256(folded(label).encode()).hexdigest()[:24],'name':label})
        topics=[]
        for label in strings(place.get('tags'),120):
            key=folded(label);topics.append({'code':topic_codes.get(key,'AI_TAG_'+hashlib.sha256(key.encode()).hexdigest()[:24]),'name':label})
        source=place.get('source')
        contact=place.get('contact') or {}
        rows.append({'id':pid,'ai_id':original,'name':name,'description':place.get('description'),'address':address,
                     'city':place.get('city'),'latitude':lat,'longitude':lon,'status':'ACTIVE' if place.get('active',True) else 'INACTIVE',
                     'rating':place.get('rating') or 0,'review_count':place.get('review_count') or 0,
                     'opening':opening or None,'duration':place.get('duration_minutes'),
                     'amenities':strings(place.get('amenities')),'best_times':strings(place.get('best_visit_times')),
                     'suitable_for':strings([*strings(place.get('suitable_for')),*strings(place.get('travel_styles'))]),
                     'phone':contact.get('phone'),'website':contact.get('website'),
                     'source_type':source if source in ('MANUAL','CRAWLED','PROVIDER') else 'PROVIDER',
                     'categories':cats,'topics':topics,'images':[{'url':u,'id':stable_id('ai-image:'+u),'order':i+1} for i,u in enumerate(urls)],
                     'price':place.get('price')})
    stats.update(total=len(rows),active=sum(r['status']=='ACTIVE' for r in rows),inactive=sum(r['status']=='INACTIVE' for r in rows))
    report={'database':'tourism_db','source':'AI places catalog only','at':datetime.now(timezone.utc).isoformat(),'statistics':dict(stats),'applied':False}
    print(json.dumps(report,ensure_ascii=True),flush=True)
    if not apply:return report
    payload=json.dumps(rows,ensure_ascii=True,allow_nan=False).replace("'","''")
    sql="""BEGIN;
SET LOCAL standard_conforming_strings=on;
SELECT pg_advisory_xact_lock(hashtext('seed_backend_ai_catalog'));
CREATE TEMP TABLE seed_ai(p jsonb) ON COMMIT DROP;
INSERT INTO seed_ai SELECT value FROM jsonb_array_elements('"""+payload+"""'::jsonb);
CREATE TEMP TABLE seed_new ON COMMIT DROP AS WITH added AS (
INSERT INTO places(id,name,description,address,city,country_code,timezone,latitude,longitude,status,
 average_rating,review_count,provider_place_id,opening_times,estimated_visit_duration_minutes,
 amenities,best_visit_times,suitable_for,contact_phone,contact_website,source_type,source_provider,last_refreshed_at)
SELECT (p->>'id')::uuid,p->>'name',p->>'description',p->>'address',p->>'city','VN','Asia/Ho_Chi_Minh',
 (p->>'latitude')::numeric,(p->>'longitude')::numeric,p->>'status',(p->>'rating')::numeric,
 (p->>'review_count')::integer,p->>'ai_id',nullif(p->'opening','null'::jsonb),(p->>'duration')::integer,
 ARRAY(SELECT jsonb_array_elements_text(p->'amenities')),ARRAY(SELECT jsonb_array_elements_text(p->'best_times')),
 ARRAY(SELECT jsonb_array_elements_text(p->'suitable_for')),p->>'phone',p->>'website',p->>'source_type','AI_CATALOG',now()
FROM seed_ai ON CONFLICT DO NOTHING RETURNING id) SELECT id FROM added;
CREATE TEMP TABLE seed_categories ON COMMIT DROP AS SELECT (p->>'id')::uuid place_id,c->>'code' code,c->>'name' name
 FROM seed_ai JOIN seed_new ON seed_new.id=(p->>'id')::uuid CROSS JOIN LATERAL jsonb_array_elements(p->'categories') c;
INSERT INTO place_categories(code,name) SELECT DISTINCT ON(code) code,name FROM seed_categories
 ON CONFLICT(code) WHERE deleted_at IS NULL DO NOTHING;
INSERT INTO place_category_mappings(place_id,place_category_id)
 SELECT DISTINCT s.place_id,c.id FROM seed_categories s JOIN place_categories c ON c.code=s.code AND c.deleted_at IS NULL
 ON CONFLICT DO NOTHING;
CREATE TEMP TABLE seed_topics ON COMMIT DROP AS SELECT (p->>'id')::uuid place_id,t->>'code' code,t->>'name' name
 FROM seed_ai JOIN seed_new ON seed_new.id=(p->>'id')::uuid CROSS JOIN LATERAL jsonb_array_elements(p->'topics') t;
INSERT INTO topics(code,name) SELECT DISTINCT ON(code) code,name FROM seed_topics
 ON CONFLICT(code) WHERE deleted_at IS NULL DO NOTHING;
INSERT INTO place_topics(place_id,topic_id) SELECT DISTINCT s.place_id,t.id FROM seed_topics s
 JOIN topics t ON t.code=s.code AND t.deleted_at IS NULL ON CONFLICT DO NOTHING;
CREATE TEMP TABLE seed_images ON COMMIT DROP AS SELECT (p->>'id')::uuid place_id,p->>'name' name,
 (i->>'id')::uuid image_id,i->>'url' url,(i->>'order')::integer image_order
 FROM seed_ai JOIN seed_new ON seed_new.id=(p->>'id')::uuid CROSS JOIN LATERAL jsonb_array_elements(p->'images') i;
INSERT INTO images(id,storage_provider,image_url,alt_text,source_provider)
 SELECT DISTINCT ON(url) image_id,'EXTERNAL',url,left(name,255),'AI_CATALOG' FROM seed_images
 ON CONFLICT DO NOTHING;
INSERT INTO place_images(place_id,image_id,image_order) SELECT s.place_id,i.id,s.image_order FROM seed_images s
 JOIN images i ON i.image_url=s.url AND i.deleted_at IS NULL ON CONFLICT DO NOTHING;
INSERT INTO reference_prices(place_id,cost_type,min_price,max_price,currency,pricing_unit,price_source)
 SELECT (p->>'id')::uuid,'AI_REFERENCE',(p->'price'->>'min_price')::numeric,(p->'price'->>'max_price')::numeric,
 p->'price'->>'currency','UNKNOWN','AI_CATALOG' FROM seed_ai JOIN seed_new ON seed_new.id=(p->>'id')::uuid
 WHERE p->'price' IS NOT NULL AND p->'price'<>'null'::jsonb;
SELECT json_build_object('inserted',count(*)) FROM seed_new;
COMMIT;
"""
    result=query(sql)
    inserted=json.loads(next(line for line in result.splitlines() if line.startswith('{')))['inserted']
    report.update(applied=True,inserted=inserted,skipped_existing=len(rows)-inserted)
    target=Path(__file__).resolve().parents[1]/'data'/'backend-seed';target.mkdir(parents=True,exist_ok=True)
    (target/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    (target/'id-map.json').write_text(json.dumps(mapping,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(report,ensure_ascii=True),flush=True)
    return report


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--apply',action='store_true')
    args=parser.parse_args()
    try:seed(args.apply)
    except subprocess.CalledProcessError as error:
        # psql stderr contains errors, not the stdin catalog or database credentials.
        print((error.stderr or b'').decode('utf-8',errors='replace')[-2000:])
        raise SystemExit(error.returncode)
