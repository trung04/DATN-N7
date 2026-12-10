import unittest
import json
from pathlib import Path
from unittest.mock import patch
from tests import test_recommendation as fixtures


class BenchmarkResultsTests(unittest.TestCase):
    setUp=fixtures.APITests.setUp
    tearDown=fixtures.APITests.tearDown

    def test_frozen_reports_load_without_model_inference(self):
        with patch.object(self.embedding,'embed_text',side_effect=AssertionError('Do not rerun benchmark')):
            response=self.client.get('/api/v1/search-evaluations/reports/benchmark')
        self.assertEqual(response.status_code,200,response.text)
        data=response.json();self.assertTrue(data['same_dataset'])
        self.assertTrue({'bm25','bge','hybrid'} <= {r['method'] for r in data['reports']})
        for report in data['reports']:
            self.assertEqual(report['query_count'],36)
            self.assertEqual({r['k'] for r in report['quality_metrics'] if r['category']=='all'},{5,10,20})
            self.assertIn('rss_sampled_peak_mib',report['resources'])
            self.assertIn('p95',report['latency_ms'])

    def test_demo_can_load_benchmark_script(self):
        self.assertIn('benchmark-results.js',self.client.get('/evaluation').text)
        response=self.client.get('/demo-assets/benchmark-results.js')
        self.assertEqual(response.status_code,200)
        self.assertIn('viewBenchmarkResults',response.text)

    def test_recommendation_report_and_demo_script(self):
        with patch.object(self.embedding,'embed_text',side_effect=AssertionError('Read saved measurements only')):
            response=self.client.get('/api/v1/search-evaluations/reports/recommendation-benchmark')
        self.assertEqual(response.status_code,200,response.text)
        report=response.json()['report']
        self.assertEqual(report['profile_count'],44)
        self.assertEqual(len(report['reports']),5)
        self.assertEqual(sum(r['successful_requests'] for r in report['reports']),660)
        self.assertIn('recommendation-results.js',self.client.get('/evaluation').text)
        self.assertEqual(self.client.get('/demo-assets/recommendation-results.js').status_code,200)

    def test_optimization_report_is_optional_and_separate_from_original_scope(self):
        read_text=Path.read_text
        optimization={'test_profiles':17,'repeats':3,'reports':[],
                      'selection':{'parameters':{}},'paired_comparisons':[]}
        def read(path,*args,**kwargs):
            return json.dumps(optimization) if path.name=='guarded-summary.json' else read_text(path,*args,**kwargs)
        with patch.object(Path,'is_file',return_value=True),patch.object(Path,'read_text',autospec=True,side_effect=read):
            response=self.client.get('/api/v1/search-evaluations/reports/recommendation-benchmark')
        self.assertEqual(response.status_code,200,response.text)
        data=response.json()
        self.assertEqual(data['optimization']['test_profiles'],17)
        self.assertEqual(data['report']['profile_count'],44)
        self.assertEqual(len(data['report']['reports']),5)
