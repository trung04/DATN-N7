"""Isolated subprocess: real LLM, deterministic local business fixtures, no ORS calls."""
import io
import json
import os
import sys
import tempfile
import time
from datetime import datetime,timezone
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
from qdrant_client import QdrantClient
from app.main import create_app
from app.agents.chat_understanding import Understanding
from app.llm import client as llm
from app.memory.conversation_store import ConversationStore
from app.tools.tool_registry import ToolRegistry
from .cases import LLM_CASES
from .metrics import slot_counts,llm_summary,at_path
from .planner import corpus

class TinyEmbedding:
    model_name='isolated-tool-fixture';dimensions=4;device='cpu';max_text_length=8000
    def embed_text(self,text):
        from app.core.vectors import normalize
        return normalize([1+text.count('biển'),1+text.count('chùa'),1+text.count('ẩm thực'),1]).tolist()
    def embed_batch(self,texts):return [self.embed_text(t) for t in texts]

class FixedDate(datetime):
    @classmethod
    def now(cls,tz=None):return cls(2026,11,24,10,tzinfo=tz or timezone.utc)

def save(path,data):
    now=datetime.now(timezone.utc).isoformat()
    try:old=json.loads(path.read_text(encoding='utf-8'))
    except (OSError,ValueError):old={}
    data.setdefault('created_at',old.get('created_at',now));data['updated_at']=now
    if data.get('status')!='running':data.setdefault('completed_at',now)
    temp=path.with_suffix('.tmp');temp.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8');temp.replace(path)

def run(path):
    os.environ.update(RECOMMENDATION_API_KEY='',RECOMMENDATION_COLLECTION='llm_evaluation_fixture',TRIP_BACKEND_URL='')
    rows=[];consecutive_errors=0;last=0
    with tempfile.TemporaryDirectory() as tmp:
        qdrant=QdrantClient(':memory:');app=create_app(embedding=TinyEmbedding(),qdrant=qdrant,db_path=tmp+'/fixture.sqlite')
        with TestClient(app) as client:
            client.post('/api/v1/places/batch',json={'places':corpus()})
            for c in LLM_CASES:
                time.sleep(max(0,6-(time.monotonic()-last)));last=time.monotonic()
                store=ConversationStore(app.state.recommendation.store);conv=store.get(None,'benchmark');conv['draft']=dict(c['context']);store.save('benchmark',conv)
                decisions=[];usage=[];calls=[];error=None;reply={}
                original_generate=llm.GeminiClient.generate;original_open=llm.urlopen;original_execute=ToolRegistry.execute
                def generate(self,system,message,schema):
                    result=original_generate(self,system,message,schema)
                    if isinstance(result,Understanding):decisions.append(result.model_dump(mode='json',exclude_none=True))
                    return result
                def open_url(*args,**kwargs):
                    with original_open(*args,**kwargs) as response:raw=response.read(1_000_001)
                    usage.append(json.loads(raw).get('usageMetadata',{}));return io.BytesIO(raw)
                def execute(self,name,args):
                    calls.append({'name':name,'args':args});return original_execute(self,name,args)
                def matrix(points,*args):
                    n=len(points);return {'source':'mock_routing','estimated':False,'warnings':[],
                        'minutes':[[0 if i==j else 5 for j in range(n)] for i in range(n)],
                        'kilometers':[[0 if i==j else 1 for j in range(n)] for i in range(n)]}
                start=time.perf_counter()
                try:
                    with patch.object(llm.GeminiClient,'generate',generate),patch.object(llm,'urlopen',open_url),patch.object(ToolRegistry,'execute',execute),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=matrix),patch('app.modules.trip_planner.input_gate.datetime',FixedDate),patch('app.agents.chat_understanding.datetime',FixedDate):
                        response=client.post('/api/v1/chat',json={'user_id':'benchmark','conversation_id':conv['conversation_id'],'message':c['input'],'use_llm':True,'preview_only':True})
                    reply=response.json()
                    if response.status_code!=200 or reply.get('status')=='temporarily_unavailable':error='provider_or_execution_unavailable'
                except Exception:error='execution_error'
                latency=(time.perf_counter()-start)*1000
                decision=decisions[-1] if decisions else {};fields=decision.get('fields',{})
                intent=reply.get('intent') or decision.get('intent') or ('general_chat' if reply.get('result',{}).get('answer') else None)
                counts=slot_counts(c['slots'],fields,c['context'])
                tool_ok=(not calls) if not c['tool'] else (any(call['name']==c['tool'] and all(at_path(call['args'],key)==v for key,v in c['params'].items()) for call in calls) and all(call['name']==c['tool'] for call in calls))
                if c['tool']=='optimize_trip':tool_ok &= len(calls)==1
                answer=reply.get('message') or reply.get('result',{}).get('answer','')
                state=store.get(conv['conversation_id'],'benchmark')['draft']
                status_ok=not c['status'] or reply.get('status')==c['status']
                answer_ok=bool(answer or reply.get('trip')) and (not c['answer_contains'] or c['answer_contains'] in answer)
                success=not error and intent==c['intent'] and counts['fp']==0 and counts['fn']==0 and tool_ok and status_ok and answer_ok
                rows.append({'id':c['id'],'input':c['input'],'gold':c,'intent':intent,'entities':fields,'state':state,
                    'tool_calls':calls,'response':answer,'status':reply.get('status'),'slots':counts,'intent_correct':intent==c['intent'],
                    'tool_correct':tool_ok,'success':success,'tokens':None if error and not usage else sum(u.get('totalTokenCount',0) for u in usage),
                    'usage':usage,'latency_ms':latency,'error':error})
                consecutive_errors=consecutive_errors+1 if error else 0
                data={'kind':'llm','status':'running','rows':rows,'summary':llm_summary(rows,len(LLM_CASES)),
                    'scope':'Gemini thật; công cụ chạy trên corpus/vector fixture và routing mock trong process riêng, không tác động catalog thật.',
                    'definitions':'Slot F1 micro trên atom field/value chuẩn hóa bỏ dấu; chỉ slot nghiệp vụ, bỏ context echo không đổi. Tool accuracy kiểm tra tên + tham số gold. Task success yêu cầu intent, slot, tool, status và câu trả lời đều đúng. Token tính cả lượt bypass=0; latency không gồm khoảng giãn 6s giữa test.',
                    'fixed_date':'2026-11-24','model':os.getenv('GEMINI_MODEL'),'targets_are_not_results':True}
                save(path,data)
                if consecutive_errors>=3:break
        qdrant.close()
    data['status']='completed' if len(rows)==len(LLM_CASES) else 'partial';save(path,data)

if __name__=='__main__':run(Path(sys.argv[1]))
