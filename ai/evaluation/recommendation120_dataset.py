"""120 simulated recommendation cases. Gold intent is fixed before ranking."""
import csv,hashlib,json
from collections import Counter
from datetime import datetime,timezone,timedelta
from pathlib import Path
from evaluation.search120_queries import label,fold
from app.modules.recommendation.eligibility import display_identity

FAMILIES=[
 ('beach','biển, bãi tắm','Attraction'),('temple','chùa, tâm linh','Attraction'),
 ('museum','bảo tàng','Attraction'),('park','công viên','Attraction'),
 ('mountain','núi, ngắm cảnh trên cao','Attraction'),('cave','hang động','Attraction'),
 ('seafood','hải sản','Restaurant'),('vegan','món chay','Restaurant'),('coffee','cà phê','Restaurant'),
 ('mi_quang','mì Quảng','Restaurant'),('banh_xeo','bánh xèo','Restaurant'),('banh_mi','bánh mì','Restaurant'),
 ('pizza','pizza, món Ý','Restaurant'),('korean','món Hàn Quốc','Restaurant'),
 ('japanese','món Nhật, sushi','Restaurant'),('vietnamese','món Việt','Restaurant'),
 ('pool','khách sạn có hồ bơi','Hotel'),('spa','khách sạn có spa','Hotel'),
 ('gym','khách sạn có phòng tập','Hotel'),('homestay','homestay','Hotel'),
]
GROUPS=('cold','aligned','history_only','changed_preferences','negative','multi_interest')

def stable_ids(values,salt):
    return sorted(values,key=lambda pid:hashlib.sha256((salt+':'+pid).encode()).hexdigest())

def concept_grades(catalog,concept):
    return {p['place_id']:label({'target_name':None,'criteria':[concept]},p)[0] for p in catalog}

def build(folder):
    folder=Path(folder);raw=(folder/'catalog.jsonl').read_bytes()
    catalog=[json.loads(x) for x in raw.decode('utf-8').splitlines()]
    grades={concept:concept_grades(catalog,concept) for concept,_,_ in FAMILIES}
    cases=[];byid={p['place_id']:p for p in catalog}
    # Preserve the event clock when refining the same frozen study protocol.
    manifest_path=folder/'manifest.json'
    now=datetime.fromisoformat(json.loads(manifest_path.read_text(encoding='utf-8'))['created_at']) if manifest_path.exists() else datetime.now(timezone.utc)
    grade_rows=[];history_rows=[]
    for family,(concept,text,kind) in enumerate(FAMILIES):
        peers=[x for x in FAMILIES if x[2]==kind];other=peers[(peers.index((concept,text,kind))+1)%len(peers)]
        second,second_text,_=other
        scope=[p['place_id'] for p in catalog if p['city']=='Đà Nẵng' and p['place_type']==kind]
        positive=stable_ids([pid for pid in scope if grades[concept][pid]>=2],concept)
        prior=stable_ids([pid for pid in scope if grades[second][pid]>=2 and grades[concept][pid]<2],second+':old')
        # If topics overlap, use still-relevant other-topic items and disclose it.
        if len(prior)<3:prior=stable_ids([pid for pid in scope if grades[second][pid]>=2],second+':old')
        assert len(positive)>=6 and len(prior)>=2,(concept,len(positive),len(prior))
        hist_a=positive[:4];hist_b=[pid for pid in prior if pid not in hist_a][:4]
        assert len(hist_b)>=2,(concept,second)
        history_pool=set(hist_a+hist_b)
        held_names={display_identity(byid[pid]) for pid in history_pool}
        # Conservative name-group holdout, not a claim that all branches are
        # the same real-world entity. It prevents duplicate-name leakage.
        history_pool.update(pid for pid in scope if display_identity(byid[pid]) in held_names)
        negative_ids=[pid for pid in positive if pid not in history_pool][:2]
        explicit_ids=[pid for pid in positive if pid not in history_pool and pid not in negative_ids][:1]
        assert len(negative_ids)==2 and len(explicit_ids)==1
        split='validation' if family%5==0 else 'test'
        def events(ids,case_id):
            result=[]
            for i,pid in enumerate(ids):
                actions=[('view',None,None),('favorite',True,None),('save',True,None),('rating',None,5.)]
                action,active,rating=actions[i%4]
                row={'event_id':f'{case_id}-event-{i}','place_id':pid,'action':action,
                     'occurred_at':(now-timedelta(days=30-i)).isoformat()}
                if active is not None:row['active']=active
                if rating is not None:row['rating']=rating
                result.append(row)
                if i==0:
                    for repeat in range(2):result.append({**row,'event_id':row['event_id']+f'-repeat-{repeat}'})
            return result
        for group in GROUPS:
            cid=f'R{family+1:02d}-{group}';target=[concept]
            preferences=[] if group=='history_only' else [text]
            hist=[] if group=='cold' else events(hist_b if group=='changed_preferences' else hist_a,cid)
            explicit_excluded=[];negative=[]
            if group=='multi_interest':
                target=[concept,second];preferences=[text,second_text];hist=events(hist_a[:2]+hist_b[:2],cid)
            if group=='negative':
                negative=negative_ids;explicit_excluded=explicit_ids
                for i,pid in enumerate(negative):
                    # Earlier positive signal must not override the latest low rating.
                    hist.extend([{'event_id':f'{cid}-neg-fav-{i}','place_id':pid,'action':'favorite','active':True,'occurred_at':(now-timedelta(days=2)).isoformat()},
                        {'event_id':f'{cid}-neg-rating-{i}','place_id':pid,'action':'rating','rating':float(i+1),'occurred_at':(now-timedelta(days=1)).isoformat()}])
            forbidden=set(explicit_excluded+negative)
            candidates=[pid for pid in scope if pid not in history_pool and pid not in forbidden]
            qrels={pid:max(grades[c][pid] for c in target) for pid in candidates}
            assert any(g>=2 for g in qrels.values()),cid
            case={'case_id':cid,'family':family,'cohort':group,'split':split,
                'preferences':preferences,'target_concepts':target,'filters':{'city':'Đà Nẵng','place_type':kind},
                'history':hist,'history_partition_ids':sorted(history_pool),
                'explicit_excluded_ids':explicit_excluded,'negative_ids':negative,
                'relevant_total':sum(g>=2 for g in qrels.values()),'candidate_count':len(candidates),
                'history_source_concept':second if group=='changed_preferences' else concept,
                'history_matches_new_interest':sum(grades[concept][pid]>=2 for pid in hist_b) if group=='changed_preferences' else None}
            cases.append(case)
            grade_rows.extend({'case_id':cid,'place_id':pid,'grade':g,'review_status':'draft_silver'} for pid,g in qrels.items())
            history_rows.extend({**e,'case_id':cid,'place_name':byid[e['place_id']]['name']} for e in hist)
    assert len(cases)==120 and Counter(c['cohort'] for c in cases)==dict.fromkeys(GROUPS,20)
    (folder/'profiles.jsonl').write_text(''.join(json.dumps(c,ensure_ascii=False)+'\n' for c in cases),encoding='utf-8')
    with (folder/'judgments.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=['case_id','place_id','grade','review_status']);w.writeheader();w.writerows(grade_rows)
    with (folder/'interactions.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=['case_id','event_id','place_id','place_name','action','active','rating','occurred_at'],extrasaction='ignore');w.writeheader();w.writerows(history_rows)
    manifest={'version':'recommendation-v2-120','created_at':now.isoformat(),'catalog_count':len(catalog),
      'profiles':120,'families':20,'cohorts':dict(Counter(c['cohort'] for c in cases)),
      'splits':dict(Counter(c['split'] for c in cases)),'judgment_count':len(grade_rows),
      'grade_counts':dict(Counter(r['grade'] for r in grade_rows)),
      'history_events':len(history_rows),'history_actions':dict(Counter(e['action'] for e in history_rows)),
      'label_status':'draft_silver_simulated_profiles_NOT_real_users','binary_relevance_threshold':2,
      'history_protocol':'per-family history anchors <=8 plus all same normalized-name/city/type IDs held out conservatively; never recommend history pool; same pool excluded for cold and all variants. Does not assert real-world entity identity.',
      'ground_truth':'fixed target concepts before retrieval; multi-interest OR graded max; changed-preference labels reflect NEW explicit interests; history-only target never passed to content-only methods.',
      'tuning_protocol':'four families (24 profiles) validation; sixteen families (96 profiles) test. Select parameters only on validation; same family never crosses splits.',
      'limitations':['Simulated behavior generated from silver intent labels, not real-user feedback.',
         'Rule-based catalog evidence may miss paraphrases/context or inherit catalog errors; human review required.',
         'All profiles filter Da Nang and venue type; not a test of filter inference.',
         'Uses existing deployed BGE vectors; vector_audit.json discloses metadata differences with current catalog.',
         'This is offline in-process full-candidate ranking, not an HTTP/ANN performance benchmark.']}
    manifest['files_sha256']={name:hashlib.sha256((folder/name).read_bytes()).hexdigest() for name in ('catalog.jsonl','profiles.jsonl','judgments.csv','interactions.csv','vectors.npz')}
    (folder/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(manifest,ensure_ascii=True),flush=True)
    return cases,grades

def load(folder):
    folder=Path(folder);cases=[json.loads(x) for x in (folder/'profiles.jsonl').read_text(encoding='utf-8').splitlines()]
    qrels={c['case_id']:{} for c in cases}
    with (folder/'judgments.csv').open(encoding='utf-8-sig',newline='') as f:
        for r in csv.DictReader(f):qrels[r['case_id']][r['place_id']]=int(r['grade'])
    return cases,qrels
