"""Verify saved results and bundle explicit evaluation artifacts, never env files."""
import csv,hashlib,json,sys,zipfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from app.modules.search_evaluation.metrics import ranking_metrics
ROOT=Path(__file__).resolve().parents[2]
DATA=ROOT/'ai/evaluation/datasets/place-search-v2-120'
RESULTS=ROOT/'ai/evaluation/results/place-search-v2-120'
OUT=ROOT/'outputs/search-evaluation-120'

def main():
    manifest=json.loads((DATA/'manifest.json').read_text(encoding='utf-8'))
    for name,expected in manifest['files_sha256'].items():
        assert hashlib.sha256((DATA/name).read_bytes()).hexdigest()==expected,('source changed',name)
    queries=[json.loads(x) for x in (DATA/'queries.jsonl').read_text(encoding='utf-8').splitlines()]
    judgments={q['query_id']:{} for q in queries}
    with (DATA/'judgments.csv').open(encoding='utf-8-sig',newline='') as f:
        for row in csv.DictReader(f):
            assert row['place_id'] not in judgments[row['query_id']]
            judgments[row['query_id']][row['place_id']]=int(row['grade'])
    total=0;errors=[]
    for method in ('bm25','bge','hybrid'):
        runs=[json.loads(x) for x in (RESULTS/method/'runs.jsonl').read_text(encoding='utf-8').splitlines()]
        runs=list({(r['query_id'],r['repeat']):r for r in runs}.values())
        assert len({r['query_id'] for r in runs})==120
        for r in runs:
            total+=1
            if r['error']:errors.append({'method':method,'query_id':r['query_id'],'error':r['error']})
            for k in (5,10,20):
                expected=ranking_metrics(r['ids'],judgments[r['query_id']],k)
                assert expected==r['metrics'][str(k)],(method,r['query_id'],k)
    check={'status':'verified','queries':len(queries),'judgment_count':sum(map(len,judgments.values())),
           'requests':total,'request_errors':errors,'source_hashes_unchanged':True,'all_request_metrics_recomputed':True,
           'label_status':'draft silver; not human reviewed'}
    (OUT/'verification.json').write_text(json.dumps(check,indent=2),encoding='utf-8')
    output=OUT/'Bo_danh_gia_Search_120.zip'
    with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        for p in DATA.iterdir():
            if p.is_file():z.write(p,'dataset/'+p.name)
        for p in RESULTS.rglob('*'):
            if p.is_file():z.write(p,'results/'+str(p.relative_to(RESULTS)).replace('\\','/'))
        for name in ('Danh_gia_Search_120_truy_van.xlsx','Bao_cao_Search_120.html','KET_QUA.md','verification.json'):
            path=OUT/name
            assert path.exists(),name
            z.write(path,name)
        for relative in ('ai/scripts/evaluate_search120.py','ai/scripts/snapshot_search_catalog.py',
                         'ai/evaluation/search120_queries.py','ai/evaluation/metrics.py',
                         'ai/app/modules/search_evaluation/metrics.py'):
            p=ROOT/relative;z.write(p,'code/'+relative)
    print(json.dumps({**check,'zip_bytes':output.stat().st_size},ensure_ascii=True))

if __name__=='__main__':main()
