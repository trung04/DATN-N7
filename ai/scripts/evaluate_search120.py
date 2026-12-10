"""Reproducible silver-label evaluation on the frozen current catalog.

Never tunes labels using retrieval results. No LLM calls and no index writes.
"""
import argparse,csv,hashlib,json,statistics,sys,time
from collections import Counter,defaultdict
from datetime import datetime,timezone
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
sys.path.insert(0,str(Path(__file__).resolve().parent))
from evaluation.search120_queries import make_queries,label,CONCEPTS,fold
from app.modules.search_evaluation.metrics import ranking_metrics,percentile
from snapshot_search_catalog import OUT,ROOT,api

RESULTS=ROOT/'ai/evaluation/results/place-search-v2-120'
KS=(5,10,20)
LIVE=False

def write_csv(path,rows,fields):
    with path.open('w',encoding='utf-8-sig',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=fields,extrasaction='ignore');writer.writeheader();writer.writerows(rows)

def build():
    raw=(OUT/'catalog_snapshot.jsonl').read_bytes()
    catalog=[json.loads(line) for line in raw.decode('utf-8').splitlines()]
    queries=make_queries(catalog)
    assert Counter(q['category'] for q in queries)=={'simple':25,'multi':25,'paraphrase':25,'entity':15,'noisy':15,'no_evidence':15}
    all_judgments=[];counts=Counter()
    with (OUT/'judgments.csv').open('w',encoding='utf-8-sig',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=['query_id','place_id','grade','review_status','place_name','rationale']);writer.writeheader()
        for q in queries:
            positive=0;scope=0
            for p in catalog:
                if fold(p['city'])!=fold(q['filters']['city']) or p['place_type']!=q['filters']['place_type']:continue
                grade,reason=label(q,p);counts[grade]+=1;scope+=1;positive+=grade>=2
                writer.writerow({'query_id':q['query_id'],'place_id':p['place_id'],'grade':grade,
                    'review_status':'draft_silver','place_name':p['name'],'rationale':reason})
            q['relevant_total']=positive;q['judgment_count']=scope;q['answerable']=bool(positive)
    (OUT/'queries.jsonl').write_text(''.join(json.dumps(q,ensure_ascii=False)+'\n' for q in queries),encoding='utf-8')
    flat=[{**q,**q['filters'],'criteria':json.dumps(q['criteria'],ensure_ascii=False)} for q in queries]
    write_csv(OUT/'queries.csv',flat,['query_id','query','city','place_type','category','family','split','criteria','target_name','relevant_total','judgment_count','answerable'])
    manifest={'version':'place-search-v2-120','created_at':datetime.now(timezone.utc).isoformat(),
      'corpus_count':len(catalog),'corpus_sha256':hashlib.sha256(raw).hexdigest(),
      'query_count':len(queries),'categories':dict(Counter(q['category'] for q in queries)),
      'splits':dict(Counter(q['split'] for q in queries)),
      'label_status':'draft_silver_NOT_human_gold','labeler':'independent concept rules v2.1; accent-preserving evidence, word boundaries, local negation; no ranking inputs',
      'binary_relevance_threshold':2,'grades':dict(counts),'judgment_count':sum(counts.values()),
      'answerable_queries':sum(q['answerable'] for q in queries),
      'no_evidence_queries':[q['query_id'] for q in queries if not q['answerable']],
      'relevance_scope':'all active snapshot places satisfying explicit query city/type filters; exhaustive rule labels, not pooling',
      'split_policy':'concept/entity family kept together; deterministic family modulo 5; no tuning performed',
      'limitations':['Automatically assigned silver labels, not independent human gold judgments.',
        'Absence of catalog evidence is not proof a real venue lacks a feature.',
        'Lexical concept rules may bias results toward lexical methods; semantic paraphrases share concept labels.',
        'All 120 queries specify Da Nang city and venue type; this benchmark does not assess filter inference or other cities.',
        'Recall is exact against these exhaustive rule-generated labels, not verified real-world relevance.',
        'Recall/MRR undefined without grade>=2; nDCG undefined only if no positive gain. Denominators are reported separately.',
        'No parameter or label tuning using test outcomes.']}
    manifest['files_sha256']={name:hashlib.sha256((OUT/name).read_bytes()).hexdigest() for name in ('catalog_snapshot.jsonl','queries.jsonl','judgments.csv')}
    (OUT/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
    (OUT/'concepts.json').write_text(json.dumps(CONCEPTS,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(manifest,ensure_ascii=True),flush=True)

def load():
    queries=[json.loads(line) for line in (OUT/'queries.jsonl').read_text(encoding='utf-8').splitlines()]
    judgments=defaultdict(dict)
    with (OUT/'judgments.csv').open(encoding='utf-8-sig',newline='') as f:
        for r in csv.DictReader(f):judgments[r['query_id']][r['place_id']]=int(r['grade'])
    return queries,judgments

def run(method,repeats):
    queries,judgments=load();folder=RESULTS/method;folder.mkdir(parents=True,exist_ok=True)
    if LIVE:
        print(f'{method.upper()} evaluation: {len(queries)} queries | K=5,10,20 | {repeats} repeat(s)',flush=True)
        print(f'Results directory: {RESULTS}',flush=True)
        print('Checking AI service and warming up retrieval...',flush=True)
    path=folder/'runs.jsonl';existing=[]
    if path.exists():existing=[json.loads(line) for line in path.read_text(encoding='utf-8').splitlines() if line.strip()]
    done={(r['query_id'],r['repeat']) for r in existing if not r.get('error')}
    # Warm only a fixed existing query; warm-up is excluded from metric latency.
    try:
        api('/api/v1/search/places',{'query':queries[0]['query'],'filters':queries[0]['filters'],'infer_filters':False,'limit':20,'method':method})
    except Exception as exc:
        if not LIVE:raise
        from urllib.error import HTTPError,URLError
        if isinstance(exc,HTTPError):
            message=f'AI service returned HTTP {exc.code}. Check service readiness and API-key configuration.'
        elif isinstance(exc,(URLError,ConnectionError,TimeoutError)):
            message='Cannot connect to AI service at http://127.0.0.1:9002. Start the AI service and retry.'
        else:
            message=f'Warm-up failed ({type(exc).__name__}). Check AI service logs.'
        raise SystemExit(message+' No measured queries were executed.') from None
    if LIVE:print('Warm-up complete. Starting measured requests.\n',flush=True)
    with path.open('a',encoding='utf-8') as f:
        for i,q in enumerate(queries):
            for repeat in range(1,repeats+1):
                if (q['query_id'],repeat) in done:continue
                if LIVE:print(f'[{i+1:03d}/{len(queries)}] {q["query_id"]} | {q["query"]}',flush=True)
                start=time.perf_counter();error=None;result={}
                try:
                    result=api('/api/v1/search/places',{'query':q['query'],'filters':q['filters'],
                        'infer_filters':False,'method':method,'limit':max(KS)})
                    if method=='minilm' and result.get('retrieval')!='local_exact_minilm':
                        raise ValueError('Expected pure MiniLM retrieval, refusing mixed or fallback results')
                    ids=[r['place_id'] for r in result['results']]
                    assert len(ids)==len(set(ids))
                    if any(pid not in judgments[q['query_id']] for pid in ids):raise ValueError('Result outside frozen labeled scope')
                except Exception as exc:error=type(exc).__name__;ids=[]
                elapsed=(time.perf_counter()-start)*1000
                row={'method':method,'query_id':q['query_id'],'repeat':repeat,'category':q['category'],'split':q['split'],
                    'latency_ms':elapsed,'error':error,'ids':ids,'retrieval':result.get('retrieval'),'model':result.get('model'),
                    'warnings':result.get('warnings',[]),'results':result.get('results',[]),
                    'metrics':{str(k):ranking_metrics(ids,judgments[q['query_id']],k) for k in KS}}
                f.write(json.dumps(row,ensure_ascii=False)+'\n');f.flush()
                if LIVE:
                    m=row['metrics']['10']
                    fmt=lambda value:'N/A' if value is None else f'{value:.4f}'
                    print(f'  {"ERROR: "+error if error else "OK"} | returned={len(ids)} | latency={elapsed:.2f} ms | P@10={fmt(m["precision"])} R@10={fmt(m["recall"])} MRR@10={fmt(m["mrr"])} nDCG@10={fmt(m["ndcg"])}',flush=True)
            if not LIVE and (i+1)%5==0:print(f'{method}: {i+1}/120 queries',flush=True)
    summarize()

def summarize():
    queries,judgments=load();combined=[];details=[];no_result=[]
    for method in ('bm25','bge','hybrid','minilm'):
        path=RESULTS/method/'runs.jsonl'
        if not path.exists():continue
        unique={}
        for line in path.read_text(encoding='utf-8').splitlines():
            r=json.loads(line);unique[(r['query_id'],r['repeat'])]=r
        runs=list(unique.values());byq=defaultdict(list)
        for r in runs:
            # Always evaluate the frozen current qrels, not stale cached scores.
            r['metrics']={str(k):ranking_metrics(r['ids'],judgments[r['query_id']],k) for k in KS}
            byq[r['query_id']].append(r)
        for q in queries:
            if q['query_id'] not in byq:continue
            rr=byq[q['query_id']]
            for k in KS:
                data={'method':method,'query_id':q['query_id'],'query':q['query'],'category':q['category'],
                    'split':q['split'],'answerable':q['answerable'],'relevant_total':q['relevant_total'],'k':k,
                    'latency_ms':statistics.mean(r['latency_ms'] for r in rr),'errors':sum(bool(r['error']) for r in rr)}
                for metric in ('precision','recall','mrr','ndcg'):
                    values=[r['metrics'][str(k)][metric] for r in rr if r['metrics'][str(k)][metric] is not None]
                    data[metric]=statistics.mean(values) if values else None
                details.append(data)
        for group_name,predicate in [('all',lambda q:True),('answerable',lambda q:q['answerable']),
            ('test',lambda q:q['split']=='test'),('validation',lambda q:q['split']=='validation')]+[(c,lambda q,c=c:q['category']==c) for c in ('simple','multi','paraphrase','entity','noisy','no_evidence')]:
            ids={q['query_id'] for q in queries if predicate(q)}
            group_runs=[r for r in runs if r['query_id'] in ids]
            if not group_runs:continue
            for k in KS:
                dd=[r for r in details if r['method']==method and r['query_id'] in ids and r['k']==k]
                record={'method':method,'group':group_name,'k':k,'query_count':len(dd),
                    'answerable_count':sum(r['answerable'] for r in dd),'requests':len(group_runs),
                    'errors':sum(bool(r['error']) for r in group_runs),
                    'latency_mean_ms':statistics.mean(r['latency_ms'] for r in group_runs),
                    'latency_p95_ms':percentile([r['latency_ms'] for r in group_runs],.95)}
                for metric in ('precision','recall','mrr','ndcg'):
                    values=[r[metric] for r in dd if r[metric] is not None]
                    record[metric]=statistics.mean(values) if values else None
                    record[metric+'_n']=len(values)
                combined.append(record)
        negative=[r for r in runs if not judgments[r['query_id']] or not any(g>=2 for g in judgments[r['query_id']].values())]
        if negative:no_result.append({'method':method,'requests':len(negative),
            'empty_result_rate':sum(not r['ids'] and not r['error'] for r in negative)/len(negative),
            'nonempty_unsupported_rate':sum(bool(r['ids']) for r in negative)/len(negative)})
    RESULTS.mkdir(parents=True,exist_ok=True)
    report={'generated_at':datetime.now(timezone.utc).isoformat(),'provisional_labels':True,
        'runtime_health':api('/health'),'runtime_ready':api('/ready'),
        'dataset_manifest':json.loads((OUT/'manifest.json').read_text(encoding='utf-8')),
        'precision_denominator':'K, including queries with no known relevant venue',
        'macro_averaging':'average repeats within query, then equal weight per query; recall/MRR undefined without grade>=2; nDCG undefined only without positive graded gain',
        'measurement_conditions':'one measured request per query/method in this run; methods may overlap in time, so observed latency is not an isolated performance comparison',
        'summary':combined,'no_result_behavior':no_result}
    (RESULTS/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    if combined:write_csv(RESULTS/'metrics.csv',combined,list(combined[0]))
    if details:write_csv(RESULTS/'per_query.csv',details,list(details[0]))
    if LIVE:
        for method in sorted({r['method'] for r in combined}):
            print(f'\n{method.upper()} | measured results | queries with relevant labels',flush=True)
            print(f'{"Top-K":<10}{"Precision@K":>15}{"Recall@K":>15}{"MRR@K":>15}{"nDCG@K":>15}',flush=True)
            print('-'*70,flush=True)
            for r in combined:
                if r['method']==method and r['group']=='answerable':
                    values=['N/A' if r[name] is None else f'{r[name]:.4f}'.replace('.',',') for name in ('precision','recall','mrr','ndcg')]
                    print(f'{"Top-"+str(r["k"]):<10}'+''.join(f'{v:>15}' for v in values),flush=True)
            errors=sum(r['errors'] for r in combined if r['method']==method and r['group']=='all' and r['k']==10)
            print(f'Request errors: {errors}. Values above are from this run, not the archived report.',flush=True)
        print(f'\nSaved results: {RESULTS}',flush=True)
    else:
        print(json.dumps({'completed_methods':sorted({r['method'] for r in combined}),
            'top10_answerable':[r for r in combined if r['group']=='answerable' and r['k']==10]},ensure_ascii=True),flush=True)

def regrade_saved_runs():
    _,judgments=load()
    label_hash=hashlib.sha256((OUT/'judgments.csv').read_bytes()).hexdigest()
    for method in ('bm25','bge','hybrid','minilm'):
        path=RESULTS/method/'runs.jsonl'
        if not path.exists():continue
        rows=[]
        for line in path.read_text(encoding='utf-8').splitlines():
            r=json.loads(line);new={str(k):ranking_metrics(r['ids'],judgments[r['query_id']],k) for k in KS}
            if new!=r['metrics']:r.setdefault('pre_label_fix_metrics',r['metrics'])
            r['metrics']=new;r['judgments_sha256']=label_hash;rows.append(r)
        path.write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in rows),encoding='utf-8')

if __name__=='__main__':
    if hasattr(sys.stdout,'reconfigure'):sys.stdout.reconfigure(encoding='utf-8')
    parser=argparse.ArgumentParser();parser.add_argument('--build',action='store_true');parser.add_argument('--method',choices=['bm25','bge','hybrid','minilm']);parser.add_argument('--repeats',type=int,default=3);parser.add_argument('--summarize',action='store_true');parser.add_argument('--regrade',action='store_true');parser.add_argument('--live',action='store_true',help='New isolated run with per-query terminal progress; leaves archived results unchanged');args=parser.parse_args()
    if args.repeats<1:parser.error('--repeats must be at least 1')
    if args.live:
        if not args.method or args.build or args.regrade or args.summarize:parser.error('--live requires --method and cannot be combined with --build, --regrade or --summarize')
        LIVE=True
        RESULTS=ROOT/'outputs'/('search-live-'+datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ'))
    if args.build:build()
    if args.method:run(args.method,args.repeats)
    if args.regrade:regrade_saved_runs()
    if args.summarize:summarize()
