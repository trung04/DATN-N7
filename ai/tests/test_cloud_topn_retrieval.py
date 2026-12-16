"""Contract checks: cloud mode must never read the full vector catalog."""
import json
import unittest
from datetime import datetime,timezone
from unittest.mock import patch
import test_recommendation as fixtures
from app.modules.semantic_search.text_search import PlaceSearchService
from app.modules.semantic_search.schemas import PlaceSearchRequest
from app.modules.recommendation.schemas import RecommendationRequest
from app.modules.trip_planner.candidate_generator import CandidateGenerator
from app.modules.trip_planner.schemas import TripRequest


class RemoteStore:
    def __init__(self,base):
        self.base=base;self.rows={r['id']:r for r in base.places()};self.lookups=[]
    def __getattr__(self,name):return getattr(self.base,name)
    def places(self):raise AssertionError('Full catalog read in cloud retrieval')
    def places_by_ids(self,ids,*,vectors=False):
        ids=list(ids);self.lookups.append((ids,vectors))
        return [{**self.rows[pid],**({} if vectors else {'vector':None})} for pid in ids if pid in self.rows]
    def catalog_cities(self):return sorted({json.loads(r['data'])['city'] for r in self.rows.values()})
    def catalog_names(self):return [json.loads(r['data']) for r in self.rows.values()]
    def search_documents(self):return [json.loads(r['data']) for r in self.rows.values()]
    def quality_candidates(self,request,limit=100):return self.places_by_ids(list(self.rows)[:limit])
    def rating_priors(self):return {}


class CloudTopNTests(unittest.TestCase):
    tearDown=fixtures.APITests.tearDown
    seed=fixtures.APITests.seed
    def setUp(self):
        fixtures.APITests.setUp(self)
        self.seed(fixtures.place('beach',name='Beach',description='Quiet beach',rating=4.8),
                  fixtures.place('pool',name='Pool hotel',place_type='Hotel',amenities=['Bể bơi'],rating=4.9),
                  fixtures.place('wrong',city='Huế',name='Beach Hue'),
                  fixtures.place('low',name='Beach low',rating=2))
        self.service=self.app.state.recommendation
        self.service.store=RemoteStore(self.service.store);self.service.remote_retrieval=True

    def test_bge_queries_qdrant_without_full_catalog_or_vector_download(self):
        with (patch.object(self.service.store,'search_documents',side_effect=AssertionError('Dense needs no lexical catalog')),
             patch.object(self.qdrant,'query_points',wraps=self.qdrant.query_points) as query,
             patch.object(self.qdrant,'retrieve',wraps=self.qdrant.retrieve) as retrieve):
            result=PlaceSearchService(self.service).search(PlaceSearchRequest(query='beach',method='bge',infer_filters=False,
                filters={'city':'Đà Nẵng','place_type':'Attraction','min_rating':4},limit=5))
        self.assertEqual([r['place_id'] for r in result['results']],['beach'])
        self.assertEqual(result['retrieval'],'qdrant_topn_bge')
        self.assertFalse(query.call_args.kwargs['with_vectors']);retrieve.assert_not_called()
        self.assertTrue(all(not vectors for _,vectors in self.service.store.lookups))

    def test_hybrid_preserves_keyword_exact_match_and_exclusions(self):
        result=PlaceSearchService(self.service).search(PlaceSearchRequest(query='Pool hotel',method='hybrid',infer_filters=False,
            filters={'city':'Đà Nẵng','place_type':'Hotel','amenities':['Bể bơi']},limit=5))
        self.assertEqual(result['results'][0]['place_id'],'pool')
        self.assertTrue(result['results'][0]['exact_name_match'])
        self.assertEqual(result['retrieval'],'qdrant_bge_bm25_rrf')

    def test_cloud_failure_never_falls_back_to_full_vector_scan(self):
        with patch.object(self.service.content,'candidate_hits',side_effect=RuntimeError('Cloud unavailable')):
            with self.assertRaises(RuntimeError):
                PlaceSearchService(self.service).search(PlaceSearchRequest(query='beach',method='bge',infer_filters=False))

    def test_recommendation_fetches_only_bounded_ids(self):
        result=self.service.recommend(RecommendationRequest(user_id='u',preferences=['biển'],city='Đà Nẵng',
            place_type='Attraction',exclude_place_ids=['low'],mode='personalized_mmr',refresh_variety=False),log=False)
        ids={r['place_id'] for r in result['recommendations']}
        self.assertEqual(ids,{'beach'})
        self.assertEqual(result['retrieval'],'qdrant_topn')
        self.assertTrue(any(vectors for _,vectors in self.service.store.lookups))

    def test_negative_history_is_excluded_and_positive_history_is_targeted(self):
        events=[{'place_id':'low','action':'rating','rating':1,'occurred_at':'2026-01-01T00:00:00+00:00','event_id':'bad'},
                {'place_id':'beach','action':'favorite','active':True,'occurred_at':'2026-01-02T00:00:00+00:00','event_id':'good'}]
        with patch.object(self.service.store,'interactions',return_value=events):
            result=self.service.recommend(RecommendationRequest(user_id='u',preferences=['biển'],city='Đà Nẵng',
                place_type='Attraction',mode='auto',refresh_variety=False),now=datetime(2026,12,16,tzinfo=timezone.utc),log=False)
        self.assertNotIn('low',{p['place_id'] for p in result['recommendations']})
        self.assertTrue(result['diagnostics']['history_available'])
        self.assertEqual(self.service.store.lookups[0],(['beach'],True))

    def test_planner_uses_bounded_candidates_and_keeps_explicit_selection(self):
        request=TripRequest(user_id='u',city='Đà Nẵng',days=1,start_date='2099-12-20',preferences=['biển'],
            required_place_ids=['beach'],selected_place_ids=['beach'],excluded_place_ids=['low'],
            duration_focus=['biển'],visit_duration_mode='adaptive')
        result=CandidateGenerator(self.service).generate(request)
        self.assertEqual([p['place']['place_id'] for p in result],['beach'])
        self.assertTrue(result[0]['required'])

    def test_conflicting_required_and_excluded_place_is_still_rejected(self):
        with self.assertRaises(ValueError):
            request=TripRequest(user_id='u',city='Đà Nẵng',days=1,start_date='2099-12-20',
                required_place_ids=['beach'],excluded_place_ids=['beach'])
            CandidateGenerator(self.service).generate(request)
