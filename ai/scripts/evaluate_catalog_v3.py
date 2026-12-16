"""New frozen-catalog evaluation. Silver labels precede ranking; no tuning.

Runs in the existing AI container with cached BGE, local AI PostgreSQL, Qdrant
Cloud and no Mapbox. Evaluation vectors are a one-off snapshot, not serving.
"""
import argparse,asyncio,copy,csv,hashlib,json,math,statistics,sys,time
from collections import Counter,defaultdict
from datetime import datetime,timedelta,timezone
from pathlib import Path
from types import SimpleNamespace
import numpy as np

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'ai'));sys.path.insert(0,str(ROOT/'ai/scripts'))
from evaluation.search120_queries import make_queries,label,fold
from evaluation.recommendation120_dataset import FAMILIES,GROUPS,stable_ids,concept_grades
from app.modules.search_evaluation.metrics import ranking_metrics,percentile


def dump(path,value):path.write_text(json.dumps(value,ensure_ascii=False,indent=2,default=str),encoding='utf-8')
def jsonl(path,rows):path.write_text(''.join(json.dumps(r,ensure_ascii=False,default=str)+'\n' for r in rows),encoding='utf-8')
def csvwrite(path,rows):
    if not rows:return
    fields=list(dict.fromkeys(k for r in rows for k in r))
    with path.open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fields,extrasaction='ignore');w.writeheader();w.writerows(rows)


def build_search(folder,catalog):
    queries=make_queries(catalog);cities=['Đà Nẵng','Hội An','Huế'];seen=Counter();entity={}
    for q in queries:
        if q['target_name']:
            if q['category']=='entity':
                city=cities[seen['entity']%3];seen['entity']+=1
                candidates=sorted((p for p in catalog if p['city']==city and p['place_type']==q['filters']['place_type']),key=lambda p:(-p['review_count'],p['place_id']))
                p=candidates[seen[city]%len(candidates)];seen[city]+=1
                entity[q['family']]=(city,p['name'])
            city,name=entity[q['family']]
            q['query']=name if q['category']=='entity' else fold(name)
            if q['category']=='noisy' and q['family']%3==1:
                words=q['query'].split();j=max(range(len(words)),key=lambda x:len(words[x]));word=words[j]
                if len(word)>3:words[j]=word[0]+word[2:]
                q['query']=' '.join(words)
            q['target_name']=name;q['filters']['city']=city
        else:
            city=cities[q['family']%3];q['filters']['city']=city
            q['query']=q['query'].replace('Đà Nẵng',city)
        q['dataset_version']='catalog-v3-7599'
    judgments={};counts=Counter()
    with (folder/'search-judgments.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f);w.writerow(['query_id','place_id','grade','label_source'])
        for q in queries:
            grades={p['place_id']:label(q,p)[0] for p in catalog if p['city']==q['filters']['city'] and p['place_type']==q['filters']['place_type']}
            judgments[q['query_id']]=grades
            q['relevant_total']=sum(g>=2 for g in grades.values());q['judgment_count']=len(grades)
            for pid,g in grades.items():w.writerow([q['query_id'],pid,g,'silver independent concept rules']);counts[g]+=1
    jsonl(folder/'search-queries.jsonl',queries)
    csvwrite(folder/'search-queries.csv',[{**q,'filters':json.dumps(q['filters'],ensure_ascii=False)} for q in queries])
    return queries,judgments,counts


def build_recommendation(folder,catalog):
    concept={c:concept_grades(catalog,c) for c,_,_ in FAMILIES};byid={p['place_id']:p for p in catalog}
    from app.modules.recommendation.eligibility import display_identity
    now=datetime(2026,12,16,0,0,tzinfo=timezone.utc);cases=[];judgments={};counts=Counter()
    cities=['Đà Nẵng','Hội An','Huế']
    with (folder/'recommendation-judgments.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f);w.writerow(['case_id','place_id','grade','label_source'])
        for family,(name,text,kind) in enumerate(FAMILIES):
            peers=[p for p in FAMILIES if p[2]==kind];other=peers[(peers.index((name,text,kind))+1)%len(peers)]
            for gi,group in enumerate(GROUPS):
                city=cities[(family+gi)%3];cid=f'R{family+1:02d}-{group}'
                scope=[p['place_id'] for p in catalog if p['city']==city and p['place_type']==kind]
                positive=stable_ids([pid for pid in scope if concept[name][pid]>=2],cid)
                old=stable_ids([pid for pid in scope if concept[other[0]][pid]>=2 and concept[name][pid]<2],cid+'old')
                # Reserve relevant items for evaluation. Sparse histories stay sparse; no fabricated signal.
                hist=positive[:min(4,max(0,len(positive)//2))]
                history_ids=(old[:4] if group=='changed_preferences' else hist) if group!='cold' else []
                targets=[name];preferences=[] if group=='history_only' else [text]
                if group=='multi_interest':targets=[name,other[0]];preferences=[text,other[1]];history_ids=list(dict.fromkeys(hist[:2]+old[:2]))
                identities={display_identity(byid[pid]) for pid in history_ids}
                partition={pid for pid in scope if display_identity(byid[pid]) in identities}
                events=[]
                for i,pid in enumerate(history_ids):
                    for action in ('view','favorite','save'):
                        e={'event_id':f'{cid}-{pid}-{action}','place_id':pid,'action':action,'occurred_at':(now-timedelta(days=1)).isoformat()}
                        if action!='view':e['active']=True
                        events.append(e)
                negative=[];explicit=[]
                if group=='negative':
                    rest=[pid for pid in positive if pid not in partition];negative=rest[:2];explicit=rest[2:3]
                    for i,pid in enumerate(negative):events.append({'event_id':f'{cid}-negative-{i}','place_id':pid,'action':'rating','rating':1.,'occurred_at':now.isoformat()})
                grades={pid:max(concept[t][pid] for t in targets) for pid in scope if pid not in partition|set(negative+explicit)}
                case={'case_id':cid,'family':family,'cohort':group,'split':'validation' if family%5==0 else 'test','filters':{'city':city,'place_type':kind},
                      'preferences':preferences,'target_concepts':targets,'history':events,'history_partition_ids':sorted(partition),
                      'negative_ids':negative,'explicit_excluded_ids':explicit,'relevant_total':sum(g>=2 for g in grades.values()),
                      'sparse_history':group!='cold' and not bool(history_ids)}
                cases.append(case);judgments[cid]=grades
                for pid,g in grades.items():w.writerow([cid,pid,g,'silver independent concept rules']);counts[g]+=1
    jsonl(folder/'recommendation-profiles.jsonl',cases)
    csvwrite(folder/'recommendation-profiles.csv',[{**c,'history':json.dumps(c['history'],ensure_ascii=False),'filters':json.dumps(c['filters'],ensure_ascii=False)} for c in cases])
    return cases,judgments,concept,counts


class CaseStore:
    """Only history is simulated; catalog/ANN/metadata remain real production adapters."""
    def __init__(self,base,case):self.base,self.case=base,case
    def __getattr__(self,name):return getattr(self.base,name)
    def interactions(self,user_id):return self.case['history']
    def preferences(self,user_id):return self.case['preferences']
    def recent_personalized(self,*args):return []


def metrics_for(ids,grades,ks=(5,10,20)):
    return {str(k):ranking_metrics(ids,grades,k) for k in ks}


def summarize(runs):
    output=[]
    for method in sorted({r['method'] for r in runs}):
        for group in ('all','test','validation'):
            subset=[r for r in runs if r['method']==method and (group=='all' or r['split']==group)]
            for k in (5,10,20):
                valid=[r for r in subset if r['status']=='OK'];row={'method':method,'split':group,'k':k,'attempted':len(subset),'ok':len(valid),'failed':len(subset)-len(valid)}
                for m in ('precision','recall','mrr','ndcg','ild','preference_coverage','exclusion_violations'):
                    values=[r['metrics'][str(k)][m] for r in valid if r['metrics'][str(k)].get(m) is not None]
                    row[m]=statistics.mean(values) if values else None;row[m+'_n']=len(values)
                row['latency_mean_ms']=statistics.mean(r['latency_ms'] for r in valid) if valid else None
                row['latency_p95_ms']=percentile([r['latency_ms'] for r in valid],.95)
                output.append(row)
    return output


async def main(args):
    import os,torch
    torch.set_num_threads(4);torch.set_num_interop_threads(1)
    os.environ['MAPBOX_ENABLED']='false';os.environ['TRIP_ROUTING_PROVIDER']='osrm'
    folder=Path(args.output).resolve();folder.mkdir(parents=True,exist_ok=True);(folder/'.gitignore').write_text('*\n')
    from app.main import create_app
    app=create_app()
    async with app.router.lifespan_context(app):
        rec=app.state.recommendation
        with rec.store.connection() as db:catalog=[r[0] for r in db.execute('SELECT data FROM place_catalog ORDER BY id')]
        assert len(catalog)==7599
        raw=''.join(json.dumps(p,ensure_ascii=False,sort_keys=True)+'\n' for p in catalog)
        (folder/'catalog.jsonl').write_text(raw,encoding='utf-8')
        queries,qrels,searchcounts=build_search(folder,catalog)
        cases,rqrels,concept,recocounts=build_recommendation(folder,catalog)
        manifest={'created_at':datetime.now(timezone.utc).isoformat(),'catalog_count':len(catalog),'catalog_sha256':hashlib.sha256(raw.encode()).hexdigest(),
            'cities':dict(Counter(p['city'] for p in catalog)),'search_queries':len(queries),'search_city_distribution':dict(Counter(q['filters']['city'] for q in queries)),
            'search_judgments':sum(searchcounts.values()),'search_grades':dict(searchcounts),
            'recommendation_profiles':len(cases),'recommendation_city_distribution':dict(Counter(c['filters']['city'] for c in cases)),
            'recommendation_judgments':sum(recocounts.values()),'recommendation_grades':dict(recocounts),'history_events':sum(len(c['history']) for c in cases),
            'sparse_history_cases':[c['case_id'] for c in cases if c['sparse_history']],
            'label_type':'SILVER, rule-generated before ranking, no human adjudication','threshold':2,
            'model':rec.model,'mapbox_enabled':False,'no_tuning':True,
            'notes':['No old metrics reused. Labels are independent lexical concept evidence and can bias lexical methods.',
                     'No relevant-label queries have undefined Recall/MRR and are reported separately with explicit denominators.',
                     'User histories are simulated and partitioned from evaluation candidates by display identity.',
                     'No model or prompt tuning. Report test split separately; validation split is untouched by selection.']}
        dump(folder/'manifest.json',manifest);print('DATASET '+json.dumps(manifest,ensure_ascii=True),flush=True)
        if args.prepare_only:return
        from app.modules.semantic_search.text_search import PlaceSearchService
        from app.modules.semantic_search.schemas import PlaceSearchRequest
        path=folder/'search-runs.jsonl';runs=[json.loads(x) for x in path.read_text().splitlines()] if path.exists() else []
        done={(r['case_id'],r['method']) for r in runs}
        for method in ('bm25','bge','hybrid'):
            # Fixed warmup is excluded from metric latency; labels are never sent to retrieval.
            PlaceSearchService(rec).search(PlaceSearchRequest(query=queries[0]['query'],filters=queries[0]['filters'],infer_filters=False,method=method,limit=20))
            for q in queries:
                if (q['query_id'],method) in done:continue
                tick=time.perf_counter();r={'case_id':q['query_id'],'method':method,'split':q['split'],'city':q['filters']['city'],'status':'OK'}
                try:
                    response=PlaceSearchService(rec).search(PlaceSearchRequest(query=q['query'],filters=q['filters'],infer_filters=False,method=method,limit=20))
                    ids=[p['place_id'] for p in response['results']];r.update(ids=ids,metrics=metrics_for(ids,qrels[q['query_id']]),retrieval=response['retrieval'])
                except Exception as exc:r.update(status='ERROR',error=type(exc).__name__+': '+str(exc)[:200],metrics={})
                r['latency_ms']=(time.perf_counter()-tick)*1000;runs.append(r)
                with path.open('a',encoding='utf-8') as f:f.write(json.dumps(r,ensure_ascii=False)+'\n')
                print(f"SEARCH {method} {q['query_id']} {r['status']} {r['latency_ms']:.0f}ms",flush=True)
            dump(folder/'search-summary.json',summarize(runs));csvwrite(folder/'search-metrics.csv',summarize(runs))
        # A one-off vector snapshot is solely for baseline scoring/ILD evaluation.
        vectors={};offset=None
        while True:
            points,offset=rec.content.qdrant.scroll(rec.content.collection,limit=512,offset=offset,with_payload=['place_id','model'],with_vectors=[rec.content.vector_name])
            for p in points:
                if p.payload.get('model')==rec.model:vectors[p.payload['place_id']]=np.asarray(p.vector[rec.content.vector_name],dtype=np.float32)
            if offset is None:break
        catalog_ids={p['place_id'] for p in catalog}
        audit={'valid_model_vectors':len(set(vectors)&catalog_ids),'catalog_places':len(catalog),
               'missing_or_wrong_model_ids':sorted(catalog_ids-set(vectors)),
               'unexpected_cloud_ids':sorted(set(vectors)-catalog_ids),
               'policy':'Do not repair or relabel during evaluation; BGE baseline omits missing vectors, TF-IDF retains catalog candidates.'}
        dump(folder/'vector-audit.json',audit)
        vectors={pid:v for pid,v in vectors.items() if pid in catalog_ids}
        np.savez_compressed(folder/'vectors.npz',ids=np.array(list(vectors)),vectors=np.stack(list(vectors.values())))
        from sklearn.feature_extraction.text import TfidfVectorizer
        from app.modules.recommendation.place_document import place_document
        from app.modules.semantic_search.text_utils import folded,STOPWORDS
        from app.modules.recommendation.profiles import build_explicit_profile
        from app.modules.recommendation.schemas import RecommendationRequest
        from app.modules.recommendation.eligibility import display_identity
        texts=sorted({t for c in cases for t in c['preferences']})
        cached={t:rec.embedding.embed_text(t) for t in texts}
        encoder=SimpleNamespace(embed_text=lambda t:cached[t])
        tfidf=TfidfVectorizer(preprocessor=folded,token_pattern=r'\b\w+\b',stop_words=sorted(STOPWORDS),ngram_range=(1,2),sublinear_tf=True)
        tf=tfidf.fit_transform([place_document(p) for p in catalog]);positions={p['place_id']:i for i,p in enumerate(catalog)}
        matrix=np.stack([vectors.get(p['place_id'],np.zeros(1024,dtype=np.float32)) for p in catalog]);byid={p['place_id']:p for p in catalog}
        path=folder/'recommendation-runs.jsonl';rruns=[json.loads(x) for x in path.read_text().splitlines()] if path.exists() else []
        done={(r['case_id'],r['method']) for r in rruns}
        for method in ('tfidf','bge_content','bge_rating','behavior_guarded_mmr'):
            for case in cases:
                if (case['case_id'],method) in done:continue
                tick=time.perf_counter();r={'case_id':case['case_id'],'method':method,'split':case['split'],'cohort':case['cohort'],'city':case['filters']['city'],'status':'OK'}
                try:
                    cstore=CaseStore(rec.store,case);svc=copy.copy(rec);svc.store=cstore
                    exclusions=case['history_partition_ids']+case['negative_ids']+case['explicit_excluded_ids']
                    req=RecommendationRequest(user_id='eval-'+case['case_id'],preferences=case['preferences'],**case['filters'],
                        exclude_place_ids=exclusions,limit=20,mode='auto' if method=='behavior_guarded_mmr' else 'content_rating',refresh_variety=False)
                    if method in ('bge_rating','behavior_guarded_mmr'):
                        result=svc.recommend(req,now=datetime(2026,12,16,1,0,tzinfo=timezone.utc),log=False)
                        ids=[p['place_id'] for p in result['recommendations']];r['retrieval']=result['retrieval']
                    elif not case['preferences']:ids=[]
                    else:
                        if method=='tfidf':scores=np.asarray((tf@tfidf.transform(case['preferences']).T).toarray()).max(axis=1)
                        else:
                            profile=build_explicit_profile(encoder,req,cstore,3);top=max(profile.weights) or 1
                            scores=np.stack([matrix@v-.2*(1-w/top) for v,w in zip(profile.groups,profile.weights)]).max(axis=0)
                        candidates=sorted((pid for pid in rqrels[case['case_id']] if method=='tfidf' or pid in vectors),key=lambda pid:(-float(scores[positions[pid]]),pid));ids=[];seen=set()
                        for pid in candidates:
                            identity=display_identity(byid[pid])
                            if identity in seen:continue
                            seen.add(identity);ids.append(pid)
                            if len(ids)==20:break
                    m=metrics_for(ids,rqrels[case['case_id']])
                    for k in (5,10,20):
                        selected=ids[:k]
                        known=[pid for pid in selected if pid in vectors]
                        mat=np.stack([vectors[pid] for pid in known]) if known else None
                        m[str(k)]['ild']=float(((1-np.clip(mat@mat.T,-1,1))/2)[np.triu_indices(len(known),1)].mean()) if len(known)>1 else None
                        m[str(k)]['ild_vector_coverage']=len(known)/len(selected) if selected else None
                        m[str(k)]['preference_coverage']=sum(any(concept[t][pid]>=2 for pid in selected) for t in case['target_concepts'])/len(case['target_concepts'])
                        m[str(k)]['exclusion_violations']=sum(pid in exclusions for pid in selected)
                    r.update(ids=ids,metrics=m)
                except Exception as exc:r.update(status='ERROR',error=type(exc).__name__+': '+str(exc)[:200],metrics={})
                r['latency_ms']=(time.perf_counter()-tick)*1000;rruns.append(r)
                with path.open('a',encoding='utf-8') as f:f.write(json.dumps(r,ensure_ascii=False)+'\n')
                print(f"RECOMMENDATION {method} {case['case_id']} {r['status']} {r['latency_ms']:.0f}ms",flush=True)
            dump(folder/'recommendation-summary.json',summarize(rruns));csvwrite(folder/'recommendation-metrics.csv',summarize(rruns))
        print('SEARCH + RECOMMENDATION COMPLETE',flush=True)
        import resource
        dump(folder/'resources.json',{'process_peak_rss_mb':resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024,
            'device':rec.embedding.device,'vram_mb':0 if rec.embedding.device=='cpu' else None,
            'scope':'Peak of the complete isolated evaluation process including loaded BGE, vector snapshot and TF-IDF; not per-method RAM or Qdrant Cloud RAM.'})


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--output',required=True);p.add_argument('--prepare-only',action='store_true')
    asyncio.run(main(p.parse_args()))
