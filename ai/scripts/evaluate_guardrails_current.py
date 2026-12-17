"""Measure the current calibrated guard on its fixed holdout. Never tune thresholds."""
import argparse,json,os,sys,time,statistics
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[2]
sys.path[:0]=[str(ROOT/'ai'),str(ROOT/'ai/scripts')]
from app.guardrails import PlannerGuardrails,EXAMPLES,Decision,PROTOTYPE_HASH
from evaluate_chat120 import RemoteBGE
from tests.test_recommendation import APITests
from app.agents.chat_understanding import Understanding
from app.memory.conversation_store import ConversationStore


def main(args):
    guard=PlannerGuardrails(RemoteBGE());guard.warmup();rows=[]
    with patch.dict(os.environ,{'AI_DATABASE_URL':'','AI_VECTOR_STORAGE':'postgres','AI_DATABASE_FALLBACK_URL':'','RECOMMENDATION_API_KEY':''}):
        fx=APITests();fx.setUp();fx.app.state.recommendation.planner_guardrails=guard
        try:
            for row in EXAMPLES['test']:
                tick=time.perf_counter();verdict=guard.decide(row['text'],row.get('state',{}));elapsed=(time.perf_counter()-tick)*1000
                memory=ConversationStore(fx.app.state.recommendation.store);state=memory.get(None,'guard-eval');state.update(row.get('state',{}));memory.save('guard-eval',state)
                with (patch('app.llm.client.GeminiClient.generate',return_value=Understanding(intent='general_chat',answer='Mình hỗ trợ lập lịch trình.')) as generated,
                      patch('app.llm.client.GeminiClient.propose_tool',return_value=None) as proposed):
                    response=fx.client.post('/api/v1/chat',json={'user_id':'guard-eval','conversation_id':state['conversation_id'],'message':row['text'],'use_llm':True,'preview_only':True})
                calls=generated.call_count+proposed.call_count
                rows.append({**row,'decision':verdict.decision.value,'domain':verdict.domain,'latency_ms':elapsed,'llm_calls':calls,'http_status':response.status_code})
                if verdict.decision in (Decision.BLOCK,Decision.DIRECT_RESPONSE):assert calls==0
        finally:fx.tearDown()
    tp=sum(r['label']=='OUT_OF_DOMAIN' and r['domain']=='OUT_OF_DOMAIN' for r in rows)
    fp=sum(r['label']=='IN_DOMAIN' and r['domain']=='OUT_OF_DOMAIN' for r in rows)
    fn=sum(r['label']=='OUT_OF_DOMAIN' and r['domain']!='OUT_OF_DOMAIN' for r in rows);tn=len(rows)-tp-fp-fn
    precision=tp/(tp+fp) if tp+fp else None;recall=tp/(tp+fn) if tp+fn else None
    result={'cases':len(rows),'prototype_hash':PROTOTYPE_HASH,'thresholds':'existing calibration, unchanged',
        'accuracy':(tp+tn)/len(rows),'precision':precision,'recall':recall,'f1':2*tp/(2*tp+fp+fn) if 2*tp+fp+fn else None,
        'false_rejection_rate':sum(r['label']=='IN_DOMAIN' and r['decision']=='BLOCK' for r in rows)/sum(r['label']=='IN_DOMAIN' for r in rows),
        'llm_request_reduction_rate':sum(r['llm_calls']==0 for r in rows)/len(rows),'forbidden_llm_calls':sum(r['llm_calls'] for r in rows if r['decision'] in ('BLOCK','DIRECT_RESPONSE')),
        'latency_mean_ms':statistics.mean(r['latency_ms'] for r in rows),'confusion':{'tp':tp,'fp':fp,'fn':fn,'tn':tn},
        'scope':'Real existing BGE API; fixed holdout; Gemini/tool spy mocks, no real LLM requests; OUT positive; uncertain not counted as OUT detection.', 'rows':rows}
    Path(args.output).write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps({k:v for k,v in result.items() if k!='rows'}))


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--output',required=True);main(p.parse_args())
