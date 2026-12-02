"""Calibrate BGE guardrails using an already-running local embedding API; no new model."""
import argparse,hashlib,json,os,statistics,sys,time,unittest
from pathlib import Path
from urllib.request import Request,urlopen
from unittest.mock import patch
import numpy as np
ROOT=Path(__file__).resolve().parents[1];sys.path[:0]=[str(ROOT),str(ROOT/'tests')]
from dotenv import load_dotenv
load_dotenv(ROOT.parent/'.env',override=False)
from app.guardrails import EXAMPLES,PROTOTYPES,PROTOTYPE_HASH,PlannerGuardrails,Decision,normalized
parser=argparse.ArgumentParser();parser.add_argument('--phase',choices=('baseline','after'),required=True);parser.add_argument('--url',default='http://127.0.0.1:9002');args=parser.parse_args()
OUT=ROOT/'evaluation/guardrails';OUT.mkdir(parents=True,exist_ok=True)
key=os.getenv('AI_SERVICE_API_KEY') or os.getenv('RECOMMENDATION_API_KEY','')
def api(path,body=None):
 req=Request(args.url+path,data=json.dumps(body).encode() if body is not None else None,headers={'Content-Type':'application/json','X-API-Key':key})
 with urlopen(req,timeout=120) as response:return json.load(response)
class RemoteEncoder:
 def __init__(self):
  health=api('/health');self.model_name=health['model'];self.dimensions=health['dimensions']
 def embed_batch(self,texts):return api('/api/v1/embeddings/batch',{'text':texts})['embeddings']
 def embed_text(self,text):return api('/api/v1/embeddings/text',{'text':text})['embedding']
encoder=RemoteEncoder()
if encoder.model_name!='BAAI/bge-m3':raise RuntimeError('Expected the existing BGE-M3 service, refusing different model')
texts=PROTOTYPES['IN_DOMAIN']+PROTOTYPES['OUT_OF_DOMAIN']+[r['text'] for r in EXAMPLES['development']+EXAMPLES['test']]
signature=hashlib.sha256(json.dumps([encoder.model_name,texts],ensure_ascii=False).encode()).hexdigest();cache=OUT/('embeddings-'+signature[:12]+'.npz')
if cache.exists():vectors=np.load(cache)['vectors']
else:
 vectors=normalized([v for i in range(0,len(texts),24) for v in encoder.embed_batch(texts[i:i+24])]);np.savez_compressed(cache,vectors=vectors)
lookup=dict(zip(texts,vectors))
class CachedEncoder:
 model_name=encoder.model_name;dimensions=encoder.dimensions
 def embed_batch(self,values):return [lookup[t] for t in values]
 def embed_text(self,value):return lookup[value]
refs=vectors[:len(PROTOTYPES['IN_DOMAIN'])+len(PROTOTYPES['OUT_OF_DOMAIN'])];n=len(PROTOTYPES['IN_DOMAIN'])
def scores(text):
 sim=refs@lookup[text];return float(max(sim[:n])),float(max(sim[n:]))
def learn(label):
 rows=[]
 for row in EXAMPLES['development']:
  inside,outside=scores(row['text']);own,other=(inside,outside) if label=='IN_DOMAIN' else (outside,inside)
  rows.append((own,own-other,row['label']==label))
 margins=sorted({max(0,r[1]) for r in rows}|{max(r[1] for r in rows)+1e-6})
 levels=sorted({r[0] for r in rows}|{max(r[0] for r in rows)+1e-6})
 candidates=[]
 for margin in margins:
  for level in levels:
   predictions=[own>=level and difference>=margin for own,difference,_ in rows]
   false=sum(pred and not row[2] for pred,row in zip(predictions,rows));true=sum(pred and row[2] for pred,row in zip(predictions,rows))
   candidates.append(((false,-true,-margin,-level),{'score':level,'margin':margin,'development_false_positives':false,'development_true_positives':true}))
 return min(candidates,key=lambda item:item[0])[1]
if args.phase=='baseline':
 inside,outside=learn('IN_DOMAIN'),learn('OUT_OF_DOMAIN')
 calibration={'version':EXAMPLES['version'],'model':encoder.model_name,'dimensions':encoder.dimensions,'prototype_hash':PROTOTYPE_HASH,'selection':'Lexicographic: minimum false rejections, then maximum correct detections; development only. Threshold candidates are observed scores/margins.','development_hash':hashlib.sha256(json.dumps(EXAMPLES['development'],ensure_ascii=False,sort_keys=True).encode()).hexdigest(),'out_score':outside['score'],'out_margin':outside['margin'],'in_score':inside['score'],'in_margin':inside['margin'],'development_details':{'inside':inside,'outside':outside}}
 (ROOT/'app/guardrails/calibration.json').write_text(json.dumps(calibration,indent=2),encoding='utf-8')
else:calibration=json.loads((ROOT/'app/guardrails/calibration.json').read_text(encoding='utf-8'))
guard=PlannerGuardrails(CachedEncoder(),calibration);guard.warmup()
rows=[]
for row in EXAMPLES['test']:
 decision=guard.decide(row['text'],row.get('state',{}));rows.append({**row,'decision':decision.decision.value,'reason':decision.reason,'domain':decision.domain,'inside':scores(row['text'])[0],'outside':scores(row['text'])[1],'cached_policy_latency_ms':decision.latency_ms})
def metrics(items):
 tp=sum(r['label']=='OUT_OF_DOMAIN' and r['domain']=='OUT_OF_DOMAIN' for r in items);fp=sum(r['label']=='IN_DOMAIN' and r['domain']=='OUT_OF_DOMAIN' for r in items);fn=sum(r['label']=='OUT_OF_DOMAIN' and r['domain']!='OUT_OF_DOMAIN' for r in items);tn=len(items)-tp-fp-fn
 precision=tp/max(1,tp+fp);recall=tp/max(1,tp+fn)
 return {'accuracy':(tp+tn)/len(items),'out_precision':precision,'out_recall':recall,'out_f1':2*precision*recall/max(1e-10,precision+recall),'false_rejection_rate':sum(r['label']=='IN_DOMAIN' and r['decision']=='BLOCK' for r in items)/max(1,sum(r['label']=='IN_DOMAIN' for r in items)),'out_of_domain_detection_rate':recall,'uncertain':sum(r['decision']=='UNCERTAIN' for r in items),'confusion_matrix':{'tp':tp,'fp':fp,'fn':fn,'tn':tn},'definition':'OUT is positive; UNCERTAIN is not rejected and counts as not detected for OUT recall.'}
from tests import test_recommendation as fixtures
from app.agents.chat_understanding import Understanding
from app.memory.conversation_store import ConversationStore
fixture=fixtures.APITests();fixture.setUp();calls=[]
try:
 if args.phase=='after':fixture.app.state.recommendation.planner_guardrails=guard
 for row in rows:
  state={'conversation_id':None,'draft':{},'messages':[]};memory=ConversationStore(fixture.app.state.recommendation.store);state=memory.get(None,'guard-spy');state.update(row.get('state',{}));memory.save('guard-spy',state)
  with patch('app.llm.client.GeminiClient.generate',return_value=Understanding(intent='general_chat',answer='Mình hỗ trợ lịch trình.')) as spy:
   result=fixture.client.post('/api/v1/chat',json={'user_id':'guard-spy','conversation_id':state['conversation_id'],'message':row['text'],'use_llm':True,'preview_only':True})
  calls.append({'id':row['id'],'llm_calls':spy.call_count,'http_status':result.status_code,'status':result.json().get('status')})
finally:fixture.tearDown()
summary={'phase':args.phase,'test_cases':len(rows),'metrics':metrics(rows),'llm_calls':sum(r['llm_calls'] for r in calls),'guard_decisions':{d.value:sum(r['decision']==d.value for r in rows) for d in Decision},'scope':'Real BGE embeddings; mocked Gemini spy. Cached policy latency excludes embedding inference. No Gemini accuracy or tool-quality claim.'}
if args.phase=='after':
 baseline=json.loads((OUT/'baseline.json').read_text(encoding='utf-8'));summary['llm_call_reduction_rate']=1-summary['llm_calls']/max(1,baseline['summary']['llm_calls'])
 summary['forbidden_llm_calls']=[r for r in calls if next(x for x in rows if x['id']==r['id'])['decision'] in ('BLOCK','DIRECT_RESPONSE') and r['llm_calls']]
 remote=PlannerGuardrails(encoder,calibration);t=time.perf_counter();remote.warmup();summary['prototype_cold_warmup_ms']=(time.perf_counter()-t)*1000
 timings=[remote.decide(row['text'],row.get('state',{})).latency_ms for row in EXAMPLES['test'][:12]+EXAMPLES['test'][22:28]]
 summary['remote_embedding_guard_latency_ms']={'mean':statistics.mean(timings),'p95':sorted(timings)[min(len(timings)-1,int(.95*len(timings)))],'scope':'Warm prototypes, uncached queries; HTTP to existing local BGE API includes transport overhead.'}
report={'summary':summary,'calibration':calibration,'cases':rows,'spy':calls}
(OUT/(args.phase+'.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(summary),flush=True)
