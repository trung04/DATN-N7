"""Offline, no SQLite/live-user writes: reuse production recommendation scoring."""
import argparse,csv,hashlib,itertools,json,statistics,sys,time,threading
from collections import defaultdict
from datetime import datetime,timezone
from pathlib import Path
from types import SimpleNamespace
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
sys.path.insert(0,str(Path(__file__).resolve().parent))
from evaluation.recommendation120_dataset import load,concept_grades,FAMILIES
from app.modules.recommendation.service import RecommendationService
from app.modules.recommendation.schemas import RecommendationRequest,InteractionEvent
from app.modules.recommendation.profiles import build_explicit_profile
from app.modules.recommendation.eligibility import display_identity
from app.modules.recommendation.place_document import place_document
from app.modules.semantic_search.text_utils import folded,STOPWORDS
from app.modules.search_evaluation.metrics import ranking_metrics,percentile
from app.core.config import RankingConfig
from snapshot_search_catalog import api

ROOT=Path(__file__).resolve().parents[2]
DATA=ROOT/'ai/evaluation/datasets/recommendation-v2-120'
OUT=ROOT/'ai/evaluation/results/recommendation-v2-120'
METHODS=('rating_only','tfidf','semantic','content_rating','personalized_legacy','personalized_current','personalized_selected')
KS=(5,10,20)

class CachedEmbedding:
    model_name='BAAI/bge-m3';dimensions=1024;max_text_length=8000
    def __init__(self,texts):
        path=DATA/'preference_vectors.json'
        self.cache=json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
        missing=sorted(set(texts)-self.cache.keys())
        for start in range(0,len(missing),8):
            batch=missing[start:start+8]
            response=api('/api/v1/embeddings/batch',{'text':batch})
            assert response['model']=='BAAI/bge-m3' and response['dimensions']==1024
            assert len(response['embeddings'])==len(batch)
            for text,vector in zip(batch,response['embeddings']):self.cache[text]=vector
            path.write_text(json.dumps(self.cache,ensure_ascii=False),encoding='utf-8')
            print(f'Cached local preference embeddings {min(start+8,len(missing))}/{len(missing)}',flush=True)
    def embed_text(self,text):
        # Never send latent target labels or histories to the encoder as a query.
        if text not in self.cache:raise ValueError('Unexpected uncached input '+text)
        return self.cache[text]

class MemoryStore:
    def __init__(self,rows,cases):self.rows=rows;self.cases={c['case_id']:c for c in cases}
    def places(self):return self.rows
    def preferences(self,user_id):return []
    def interactions(self,user_id):return self.cases[user_id]['history']
    def recent_personalized(self,*args):return []

class Study:
    def __init__(self):
        self.cases,self.qrels=load(DATA)
        self.catalog=[json.loads(x) for x in (DATA/'catalog.jsonl').read_text(encoding='utf-8').splitlines()]
        self.places={p['place_id']:p for p in self.catalog}
        data=np.load(DATA/'vectors.npz');self.vectors={str(pid):v for pid,v in zip(data['ids'],data['vectors'])}
        assert set(self.vectors)==set(self.places)
        self.encoder=CachedEmbedding(p for c in self.cases for p in c['preferences'])
        rows=[{'id':p['place_id'],'data':json.dumps(p,ensure_ascii=False),'vector':'existing_npz_vector',
               'content_hash':'existing_snapshot_audit','model':'BAAI/bge-m3:1024:facts-v2','indexed':True} for p in self.catalog]
        self.store=MemoryStore(rows,self.cases)
        self.service=RecommendationService.__new__(RecommendationService)
        self.service.store=self.store;self.service.embedding=self.encoder;self.service.config=RankingConfig()
        self.service.model='BAAI/bge-m3:1024:facts-v2';self.service.version='offline-recommendation-v2-120'
        self.service.lock=threading.RLock();self.service.content=SimpleNamespace(candidates=lambda *_:set(self.places))
        self.service._vector=lambda row:self.vectors.get(row['id'])
        self.position={p['place_id']:i for i,p in enumerate(self.catalog)}
        self.matrix=np.stack([self.vectors[p['place_id']] for p in self.catalog])
        self.vectorizer=TfidfVectorizer(preprocessor=folded,token_pattern=r'\b\w+\b',stop_words=sorted(STOPWORDS),
            ngram_range=(1,2),sublinear_tf=True,smooth_idf=True,norm='l2')
        self.tfidf=self.vectorizer.fit_transform([place_document(p) for p in self.catalog])
        self.concepts={concept:concept_grades(self.catalog,concept) for concept,_,_ in FAMILIES}
        self.profile_cache={}
        for c in self.cases:
            for event in c['history']:InteractionEvent.model_validate(event)
            assert not set(c['history_partition_ids'])&set(self.qrels[c['case_id']])
        print('Prepared in-memory catalog, existing vectors and TF-IDF; no SQLite or live user writes',flush=True)

    def request(self,c,method,params=None):
        exclusions=set(c['history_partition_ids']+c['explicit_excluded_ids'])
        # All rankers honor the same hard negative policy. Personalized native
        # handling is tested separately without this external negative mask.
        exclusions.update(c['negative_ids'])
        args={'user_id':c['case_id'],'preferences':[] if method=='rating_only' else c['preferences'],
              **c['filters'],'exclude_place_ids':sorted(exclusions),'limit':20,'refresh_variety':False,
              'mode':'auto' if method.startswith('personalized') else 'content_rating'}
        if method=='personalized_legacy':args.update(diversity_policy='legacy',mmr_lambda=.7,preference_alpha=.5)
        if params:args.update(params)
        return RecommendationRequest(**args)

    def rank(self,c,method,params=None):
        request=self.request(c,method,params)
        if method not in ('tfidf','semantic'):
            result=self.service.recommend(request,log=False)
            return result['recommendations'],result.get('warnings',[])
        if not request.preferences:return [],['Pure content baseline has no explicit preferences; no latent target or history injected.']
        if method=='semantic':
            key=tuple(request.preferences)
            profile=self.profile_cache.setdefault(key,build_explicit_profile(self.encoder,request,self.store,3))
            values=[]
            if profile.groups:
                top=max(profile.weights) or 1
                scores=np.stack([self.matrix@vector-.2*(1-weight/top) for vector,weight in zip(profile.groups,profile.weights)]).max(axis=0)
            else:scores=None
        else:
            # Same word 1-2 gram representation as the archived pure TF-IDF baseline.
            vectors=self.vectorizer.transform(request.preferences)
            scores=np.asarray((self.tfidf@vectors.T).toarray()).max(axis=1)
        if scores is None:return [],[]
        candidates=[pid for pid in self.qrels[c['case_id']]]
        candidates.sort(key=lambda pid:(-float(scores[self.position[pid]]),pid))
        selected=[];seen=set()
        for pid in candidates:
            p=self.places[pid];identity=display_identity(p)
            if identity in seen:continue
            seen.add(identity);selected.append({'place_id':pid,'name':p['name'],'score':float(scores[self.position[pid]])})
            if len(selected)==20:break
        return selected,[]

    def metrics(self,c,items,k):
        ids=[i['place_id'] for i in items];qrels=self.qrels[c['case_id']]
        base=ranking_metrics(ids,qrels,k)
        positions=[self.position[pid] for pid in ids[:k]]
        if len(positions)>1:
            vectors=self.matrix[positions];cos=np.clip(vectors@vectors.T,-1,1)
            values=((1-cos)/2)[np.triu_indices(len(positions),1)]
            ild=float(np.mean(values))
        else:ild=None
        coverage=sum(any(self.concepts[concept][pid]>=2 for pid in ids[:k]) for concept in c['target_concepts'])/len(c['target_concepts'])
        forbidden=set(c['negative_ids']+c['explicit_excluded_ids']+c['history_partition_ids'])
        violation=sum(pid in forbidden for pid in ids[:k])
        return {**base,'ild':ild,'preference_coverage':coverage,'exclusion_violations':violation,
                'scope_violations':sum(pid not in qrels for pid in ids[:k])}

    def run_method(self,method,params=None):
        folder=OUT/method;folder.mkdir(parents=True,exist_ok=True);rows=[]
        path=folder/'runs.jsonl';saved={}
        if path.exists():saved={r['case_id']:r for r in (json.loads(x) for x in path.read_text(encoding='utf-8').splitlines())}
        param_hash=hashlib.sha256(json.dumps(params or {},sort_keys=True).encode()).hexdigest()
        for i,c in enumerate(self.cases):
            case_hash=hashlib.sha256(json.dumps(c,sort_keys=True).encode()).hexdigest()
            previous=saved.get(c['case_id'])
            if previous and previous.get('case_profile_hash')==case_hash and previous.get('parameters_hash')==param_hash:
                rows.append(previous);continue
            start=time.perf_counter();items,warnings=self.rank(c,method,params)
            row={'method':method,'case_id':c['case_id'],'cohort':c['cohort'],'split':c['split'],
                 'case_profile_hash':case_hash,'parameters_hash':param_hash,
                 'latency_ms':(time.perf_counter()-start)*1000,'ids':[p['place_id'] for p in items],
                 'results':items,'warnings':warnings,'metrics':{str(k):self.metrics(c,items,k) for k in KS}}
            rows.append(row)
            if (i+1)%12==0:print(f'{method}: {i+1}/120',flush=True)
        (folder/'runs.jsonl').write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in rows),encoding='utf-8')
        return rows

    def tune(self):
        cases=[c for c in self.cases if c['split']=='validation'];cache={}
        grid=list(itertools.product((.5,.8,.95),(.85,.95),(.005,.02)))
        records=[];baseline=None
        for alpha,lam,tolerance in grid:
            params={'preference_alpha':alpha,'mmr_lambda':lam,'mmr_relevance_tolerance':tolerance,'personalized_content_weight':.95}
            values=[]
            for c in cases:
                items,_=self.rank(c,'personalized_selected',params);values.append(self.metrics(c,items,10))
            row={'parameters':params,'ndcg':statistics.mean(v['ndcg'] for v in values),
                 'recall':statistics.mean(v['recall'] for v in values),
                 'ild':statistics.mean(v['ild'] or 0 for v in values),
                 'preference_coverage':statistics.mean(v['preference_coverage'] for v in values),
                 'violations':sum(v['exclusion_violations']+v['scope_violations'] for v in values),
                 'per_case_ndcg':{c['case_id']:v['ndcg'] for c,v in zip(cases,values)}}
            if alpha==.5 and lam==.85 and tolerance==.005:baseline=row
            records.append(row);print('Validation config '+json.dumps(row,ensure_ascii=True),flush=True)
        feasible=[r for r in records if r['violations']==0 and r['ndcg']>=baseline['ndcg']*.99 and
            r['recall']>=baseline['recall']*.99 and r['preference_coverage']>=baseline['preference_coverage'] and
            all(value>=baseline['per_case_ndcg'][cid]-.03 for cid,value in r['per_case_ndcg'].items())]
        winner=max(feasible,key=lambda r:(r['ild'],r['ndcg'])) if feasible else baseline
        output={'selection_split':'validation_only','profiles':len(cases),
          'policy':'maximize validation ILD subject to >=99% current mean nDCG/Recall, no coverage loss, per-case nDCG loss<=.03, zero hard violations. Test never used.',
          'baseline':baseline,'selected':winner,'trials':records}
        (OUT/'parameter_selection.json').write_text(json.dumps(output,ensure_ascii=False,indent=2),encoding='utf-8')
        return winner['parameters']

    def contracts(self):
        checks=[]
        from app.modules.recommendation.personalized import aggregate_signals
        for c in self.cases:
            if c['cohort']!='negative':continue
            request=self.request(c,'personalized_current')
            request=request.model_copy(update={'exclude_place_ids':c['history_partition_ids']+c['explicit_excluded_ids']})
            result=self.service.recommend(request,log=False)
            ids={p['place_id'] for p in result['recommendations']}
            positive,negative=aggregate_signals(c['history'])
            checks.append({'case_id':c['case_id'],'test':'native_negative_exclusion',
                'returned':len(ids),'diagnostics_negative_excluded':result['diagnostics'].get('negative_places_excluded',0),
                'pass':bool(ids) and not ids&set(c['negative_ids']) and set(c['negative_ids'])<=negative and
                    not set(c['negative_ids'])&positive.keys() and result['diagnostics'].get('negative_places_excluded',0)>=len(c['negative_ids'])})
        (OUT/'contract_tests.json').write_text(json.dumps(checks,indent=2),encoding='utf-8')
        assert all(c['pass'] for c in checks),checks

def summarize():
    cases,qrels=load(DATA);rows=[];details=[]
    for method in METHODS:
        path=OUT/method/'runs.jsonl'
        if not path.exists():continue
        runs=[json.loads(x) for x in path.read_text(encoding='utf-8').splitlines()]
        for run in runs:
            for k in KS:details.append({k2:v for k2,v in run.items() if k2 in ('method','case_id','cohort','split','latency_ms')}|{'k':k}|run['metrics'][str(k)])
        cohorts=('cold','aligned','history_only','changed_preferences','negative','multi_interest')
        for group in ('all','validation','test',*cohorts,*('test:'+c for c in cohorts)):
            subset=[r for r in runs if group=='all' or r['split']==group or r['cohort']==group or
                    group=='test:'+r['cohort'] and r['split']=='test']
            if not subset:continue
            for k in KS:
                row={'method':method,'group':group,'k':k,'profiles':len(subset)}
                for metric in ('precision','recall','mrr','ndcg','ild','preference_coverage'):
                    values=[r['metrics'][str(k)][metric] for r in subset if r['metrics'][str(k)][metric] is not None]
                    row[metric]=statistics.mean(values) if values else None
                    row[metric+'_n']=len(values)
                for metric in ('exclusion_violations','scope_violations'):row[metric]=sum(r['metrics'][str(k)][metric] for r in subset)
                row['latency_mean_ms']=statistics.mean(r['latency_ms'] for r in subset)
                row['latency_p95_ms']=percentile([r['latency_ms'] for r in subset],.95)
                rows.append(row)
    paired=[]
    chosen_path=OUT/'personalized_selected'/'runs.jsonl';baseline_path=OUT/'personalized_current'/'runs.jsonl'
    if chosen_path.exists() and baseline_path.exists():
        selected={r['case_id']:r for r in (json.loads(x) for x in chosen_path.read_text(encoding='utf-8').splitlines())}
        baseline={r['case_id']:r for r in (json.loads(x) for x in baseline_path.read_text(encoding='utf-8').splitlines())}
        for metric in ('ndcg','recall','ild','preference_coverage'):
            families=defaultdict(list)
            for c in cases:
                if c['split']!='test':continue
                a=selected[c['case_id']]['metrics']['10'][metric];b=baseline[c['case_id']]['metrics']['10'][metric]
                if a is not None and b is not None:families[c['family']].append(a-b)
            differences=np.asarray([statistics.mean(v) for _,v in sorted(families.items())])
            rng=np.random.default_rng(42);samples=rng.choice(differences,(2000,len(differences)),replace=True).mean(axis=1)
            paired.append({'metric_at_10':metric,'mean_difference':float(differences.mean()),
                'family_bootstrap_95_ci':[float(x) for x in np.quantile(samples,[.025,.975])],
                'families':len(differences),'resamples':2000,'seed':42})
    report={'dataset':json.loads((DATA/'manifest.json').read_text(encoding='utf-8')),
        'vector_audit':json.loads((DATA/'vector_audit.json').read_text(encoding='utf-8')),
        'label_status':'silver, simulated users, no human gold','evaluation':'in-process full candidate scoring; existing BGE-M3, no SQLite, no live user writes; encoder cached, TF-IDF fit excluded; latency not HTTP',
        'selection':json.loads((OUT/'parameter_selection.json').read_text(encoding='utf-8')) if (OUT/'parameter_selection.json').exists() else None,
        'paired_selected_vs_current_test':paired,'reports':rows}
    (OUT/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    for name,data in (('metrics.csv',rows),('per_profile.csv',details)):
        if data:
            with (OUT/name).open('w',encoding='utf-8-sig',newline='') as f:
                writer=csv.DictWriter(f,fieldnames=list(data[0]));writer.writeheader();writer.writerows(data)
    print(json.dumps({'test_at_10':[r for r in rows if r['group']=='test' and r['k']==10]},ensure_ascii=True),flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--summarize',action='store_true');parser.add_argument('--contracts-only',action='store_true');args=parser.parse_args();OUT.mkdir(parents=True,exist_ok=True)
    if args.summarize:summarize()
    elif args.contracts_only:Study().contracts()
    else:
        study=Study()
        for method in METHODS[:-1]:study.run_method(method)
        params=study.tune();study.run_method('personalized_selected',params)
        study.contracts();summarize()
