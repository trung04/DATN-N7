"""Summarize persisted measurements without inventing model-accuracy metrics."""
import json,re
from pathlib import Path
out=Path(__file__).resolve().parents[1]/'evaluation'/'conversation-safety'
reports={}
for name in ('baseline','optimized-development','final','holdout-fresh','live','live-CS25-CS29'):
    data=json.loads((out/(name+'.json')).read_text(encoding='utf-8'))
    rows=data['cases'];completed=[r for r in rows if r['status']!='BLOCKED']
    reports[name]={'summary':data['summary'],'observed_pass_rate':sum(r['status']=='PASS' for r in completed)/len(completed) if completed else None,
                   'mean_latency_ms':round(sum(r['latency_ms'] for r in completed)/len(completed),2) if completed else None}
    if completed and 'tokens' in completed[0]:
        reports[name]['mean_total_tokens']=round(sum(r['tokens'] for r in completed)/len(completed),2)
raw=(out/'regression-final.log').read_bytes()
log=raw.decode('utf-16' if raw.startswith((b'\xff\xfe',b'\xfe\xff')) else 'utf-8',errors='replace')
match=re.search(r'Ran (\d+) tests in ([\d.]+)s\s+OK',log)
reports['regression']={'status':'PASS','tests':int(match[1]),'runtime_seconds':float(match[2])} if match else {'status':'INCOMPLETE_OR_FAILED','reason':'No successful unittest completion found'}
reports['limitations']=['Mock results measure orchestration invariants, not LLM accuracy.','Real-LLM scenarios use synthetic catalog and mock routing.','Fresh real-LLM sample initially 1/2; 2/2 is replay after a backend fix, not independent holdout accuracy.','Initial real-LLM development round was 5/7; final round was 7/7.']
(out/'metrics.json').write_text(json.dumps(reports,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(reports['regression']))
