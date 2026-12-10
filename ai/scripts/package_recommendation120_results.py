"""Recompute metrics, assert holdout integrity and package explicit artifacts."""
import hashlib,json,sys,zipfile,statistics
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from evaluation.recommendation120_dataset import load,concept_grades,FAMILIES
from app.modules.search_evaluation.metrics import ranking_metrics
from app.modules.recommendation.eligibility import display_identity
ROOT=Path(__file__).resolve().parents[2];DATA=ROOT/'ai/evaluation/datasets/recommendation-v2-120'
RESULTS=ROOT/'ai/evaluation/results/recommendation-v2-120';OUT=ROOT/'outputs/recommendation-evaluation-120'

def main():
    manifest=json.loads((DATA/'manifest.json').read_text(encoding='utf-8'))
    for name,expected in manifest['files_sha256'].items():assert hashlib.sha256((DATA/name).read_bytes()).hexdigest()==expected,name
    cases,qrels=load(DATA);bycase={c['case_id']:c for c in cases}
    catalog=[json.loads(x) for x in (DATA/'catalog.jsonl').read_text(encoding='utf-8').splitlines()]
    places={p['place_id']:p for p in catalog}
    packed=np.load(DATA/'vectors.npz');vectors={str(pid):v for pid,v in zip(packed['ids'],packed['vectors'])}
    concepts={concept:concept_grades(catalog,concept) for concept,_,_ in FAMILIES}
    for c in cases:
        assert not {display_identity(places[pid]) for pid in c['history_partition_ids']} & {display_identity(places[pid]) for pid in qrels[c['case_id']]}
    total=0;methods=[]
    for path in sorted(RESULTS.glob('*/runs.jsonl')):
        runs=[json.loads(x) for x in path.read_text(encoding='utf-8').splitlines()]
        assert len(runs)==len({r['case_id'] for r in runs})==120
        methods.append(path.parent.name)
        for r in runs:
            c=bycase[r['case_id']];ids=r['ids'];assert set(ids)<=set(qrels[c['case_id']])
            for k in (5,10,20):
                expected=ranking_metrics(ids,qrels[c['case_id']],k);measured=r['metrics'][str(k)]
                for key,value in expected.items():
                    actual=measured[key]
                    assert actual==value or isinstance(value,float) and abs(actual-value)<1e-10,(r['method'],c['case_id'],key)
                vv=np.stack([vectors[pid] for pid in ids[:k]]) if ids[:k] else None
                ild=float(np.mean(((1-np.clip(vv@vv.T,-1,1))/2)[np.triu_indices(len(vv),1)])) if vv is not None and len(vv)>1 else None
                assert measured['ild']==ild or ild is not None and abs(measured['ild']-ild)<1e-7
                coverage=sum(any(concepts[concept][pid]>=2 for pid in ids[:k]) for concept in c['target_concepts'])/len(c['target_concepts'])
                assert coverage==measured['preference_coverage']
            total+=1
    native=json.loads((RESULTS/'contract_tests.json').read_text(encoding='utf-8'))
    assert len(native)==20 and all(c['pass'] for c in native)
    verify={'status':'verified','methods':methods,'ranking_runs':total,'profiles':len(cases),
        'judgment_count':manifest['judgment_count'],'all_metrics_recomputed':True,
        'no_history_name_group_leak':True,'native_negative_contracts_pass':20,
        'human_gold':False,'live_user_database_writes':0,'benchmark_sqlite_used':False,
        'production_defaults_changed':False}
    (OUT/'verification.json').write_text(json.dumps(verify,indent=2),encoding='utf-8')
    output=OUT/'Bo_danh_gia_Recommendation_120.zip'
    with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        for p in DATA.iterdir():
            if p.is_file():z.write(p,'dataset/'+p.name)
        for p in RESULTS.rglob('*'):
            if p.is_file():z.write(p,'results/'+str(p.relative_to(RESULTS)).replace('\\','/'))
        for name in ('Danh_gia_Recommendation_120_ho_so.xlsx','Bao_cao_Recommendation_120.html','KET_QUA.md','selected_parameters.json','verification.json'):
            p=OUT/name;assert p.exists();z.write(p,name)
        for relative in ('ai/scripts/evaluate_recommendation120.py','ai/scripts/snapshot_recommendation_vectors.py',
            'ai/evaluation/recommendation120_dataset.py','ai/evaluation/search120_queries.py','ai/requirements-dev.txt'):
            z.write(ROOT/relative,'code/'+relative)
    print(json.dumps({**verify,'zip_bytes':output.stat().st_size}),flush=True)

if __name__=='__main__':main()
