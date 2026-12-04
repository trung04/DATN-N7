"""Run reusable unittest audit; mock regression is NOT an LLM quality benchmark."""
import argparse,inspect,json,statistics,sys,time,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(ROOT),str(ROOT/'tests')]
parser=argparse.ArgumentParser();parser.add_argument('--phase',default='after');parser.add_argument('--modules',default='',help='Optional comma-separated unittest modules for focused regression');args=parser.parse_args()
class Result(unittest.TextTestResult):
    def startTest(self,test):
        super().startTest(test);self.started=time.perf_counter();self.current={'test_id':test.id(),'initial_state':'See fixture setUp and test source','input_sequence':'See source','expected_intent':None,'expected_requirements':None,'expected_tool_calls':None,'expected_state_changes':None,'expected_business_constraints':'Assertions in test source','llm_mode':'mock_or_offline','severity':'High' if any(x in test.id() for x in ('owner','security','concurrent','invalid','mandatory','required')) else 'Medium'}
        try:
            method=getattr(test,test._testMethodName);self.current['source']=inspect.getsourcefile(method);self.current['source_line']=inspect.getsourcelines(method)[1];self.current['assertions']=inspect.getsource(method)
        except (TypeError,OSError,AttributeError):pass
    def record(self,status,detail=None):
        self.current.update(status=status,latency_ms=round((time.perf_counter()-self.started)*1000,3),actual_result=detail or status);records.append(self.current)
    def addSuccess(self,test):super().addSuccess(test);self.record('PASS')
    def addFailure(self,test,err):super().addFailure(test,err);self.record('FAIL',self._exc_info_to_string(err,test))
    def addError(self,test,err):super().addError(test,err);self.record('ERROR',self._exc_info_to_string(err,test))
    def addSkip(self,test,reason):super().addSkip(test,reason);self.record('SKIP',reason)
records=[]
suite=(unittest.defaultTestLoader.loadTestsFromNames(args.modules.split(',')) if args.modules
       else unittest.defaultTestLoader.discover(str(ROOT/'tests')))
result=unittest.TextTestRunner(verbosity=1,resultclass=Result).run(suite)
latencies=sorted(r['latency_ms'] for r in records);eligible=[r for r in records if r['status']!='SKIP']
summary={'phase':args.phase,'total':len(records),'passed':sum(r['status']=='PASS' for r in records),'failed':len(result.failures),'errors':len(result.errors),'skipped':len(result.skipped),'regression_pass_rate':sum(r['status']=='PASS' for r in eligible)/max(1,len(eligible)),'average_test_runtime_ms':statistics.mean(latencies) if latencies else None,'p95_test_runtime_ms':latencies[min(len(latencies)-1,int(len(latencies)*.95))] if latencies else None,'not_measured':['live intent/extraction accuracy','task success on real catalog','end-user latency','token usage','distributed multi-host concurrency','real PostgreSQL/Redis outages'],'note':'Test runtimes are not chatbot API latency. Mock test pass rate is not LLM accuracy.'}
out=ROOT/'evaluation'/'planner-audit';out.mkdir(parents=True,exist_ok=True)
(out/(args.phase+'.json')).write_text(json.dumps({'summary':summary,'cases':records},ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(summary),flush=True)
sys.exit(0 if result.wasSuccessful() else 1)
