"""Persist actual per-case failures and latency; never convert unsupported cases to PASS."""
import argparse,json,sys,time,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path[:0]=[str(ROOT),str(ROOT/'tests')]
from tests.test_conversation_safety_matrix import CASES,ConversationSafetyMatrix

parser=argparse.ArgumentParser();parser.add_argument('--split',choices=['development','holdout','holdout-fresh','all'],default='development');parser.add_argument('--name',default='baseline')
args=parser.parse_args();rows=[]
for cid,split,kind,text in CASES:
    if args.split!='all' and args.split!=split:continue
    result=unittest.TestResult();start=time.perf_counter()
    ConversationSafetyMatrix('test_'+cid).run(result)
    failures=[trace for _,trace in result.failures+result.errors]
    rows.append({'id':cid,'split':split,'group':kind,'input':text,'status':'FAIL' if failures else 'PASS',
                 'latency_ms':round((time.perf_counter()-start)*1000,2),'failure':failures[0] if failures else None})
    print(cid,rows[-1]['status'],flush=True)
out=ROOT/'evaluation'/'conversation-safety';out.mkdir(exist_ok=True,parents=True)
summary={status:sum(r['status']==status for r in rows) for status in ('PASS','FAIL')}
(out/(args.name+'.json')).write_text(json.dumps({'scope':'Mock LLM and ORS; actual orchestration, planner, validation and isolated storage. Not a measurement of LLM language accuracy.','summary':summary,'cases':rows},ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(summary))
