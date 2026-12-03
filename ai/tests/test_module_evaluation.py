import unittest
from app.modules.module_evaluation.metrics import slot_counts,llm_summary
from app.modules.module_evaluation.planner import run
from tests import test_recommendation as fixtures

class MetricTests(unittest.TestCase):
    def test_micro_f1_counts_missing_and_hallucinated_slots(self):
        c=slot_counts({'city':'Đà Nẵng','days':3},{'city':'Da Nang','party_size':2},{})
        self.assertEqual(c,{'tp':1,'fp':1,'fn':1})
        r={'slots':c,'intent_correct':True,'tool_correct':False,'success':False,'tokens':100,'latency_ms':20,'error':None}
        s=llm_summary([r],1);self.assertEqual(s['slot_f1'],.5);self.assertEqual(s['task_success_rate'],0)
    def test_context_echo_is_not_an_extra_new_slot(self):
        self.assertEqual(slot_counts({'days':2},{'days':2,'city':'Đà Nẵng'},{'city':'Đà Nẵng'})['fp'],0)
    def test_unknown_provider_usage_is_not_counted_as_zero_tokens(self):
        rows=[{'slots':{'tp':1,'fp':0,'fn':0},'intent_correct':True,'tool_correct':True,'success':True,'tokens':100,'latency_ms':10,'error':None},
              {'slots':{'tp':0,'fp':0,'fn':1},'intent_correct':False,'tool_correct':False,'success':False,'tokens':None,'latency_ms':20,'error':'provider'}]
        self.assertEqual(llm_summary(rows,2)['average_token_usage'],100)
    def test_planner_compares_same_cases_and_separates_infeasible_case(self):
        result=run(fixtures.FakeEmbedding())
        self.assertEqual(len(result['rows']),18)
        self.assertEqual(len(result['summary']),3)
        for method in result['summary']:
            self.assertEqual(method['feasibility_rate'],1)
            self.assertEqual(method['task_success_rate'],1)
        for r in result['rows']:
            self.assertGreaterEqual(r['preference_coverage'],0);self.assertLessEqual(r['preference_coverage'],1)

class EvaluationAPITests(unittest.TestCase):
    setUp=fixtures.APITests.setUp
    tearDown=fixtures.APITests.tearDown
    def test_saved_history_only_reads_existing_reports(self):
        import tempfile
        import uuid
        from pathlib import Path
        from unittest.mock import patch
        from app.modules.module_evaluation import router
        with tempfile.TemporaryDirectory() as directory:
            report_id=str(uuid.uuid4())
            data={'kind':'planner','status':'completed','summary':[],
                  'rows':[{'task_success':True},{'task_success':False}]}
            router.save(Path(directory)/(report_id+'.json'),data)
            with patch.object(router,'root',return_value=Path(directory)), patch.object(router.subprocess,'run') as runner:
                items=self.client.get('/api/v1/module-evaluations').json()['items']
                self.assertEqual(len(items),1)
                self.assertEqual(items[0]['case_count'],2)
                self.assertEqual(items[0]['passed'],1)
                self.assertTrue(items[0]['saved_at'])
                saved=self.client.get('/api/v1/module-evaluations/'+report_id).json()
                self.assertEqual(saved['rows'],data['rows'])
                runner.assert_not_called()
    def test_page_cases_and_access_control(self):
        self.assertEqual(self.client.get('/planner-evaluation').status_code,200)
        d=self.client.get('/api/v1/module-evaluations/cases').json()
        self.assertEqual(len(d['llm']),20);self.assertEqual(len(d['planner']),6)
        from unittest.mock import patch
        with patch.dict('os.environ',{'RECOMMENDATION_API_KEY':'test-secret'}):
            self.assertEqual(self.client.get('/api/v1/module-evaluations').status_code,401)
