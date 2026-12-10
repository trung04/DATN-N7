"""Dataset integrity and generic behavioral/profile guards, no Gemini or new model."""
import json,unittest
from collections import Counter
from pathlib import Path
from types import SimpleNamespace
from datetime import datetime,timezone
import numpy as np
from evaluation.recommendation120_dataset import load,GROUPS
from app.modules.recommendation.personalized import aggregate_signals,build_personalized_profile,guarded_mmr
from app.modules.recommendation.profiles import InterestProfile
from app.modules.recommendation.schemas import RecommendationRequest,InteractionEvent
from app.modules.recommendation.eligibility import display_identity


class Recommendation120Tests(unittest.TestCase):
    def test_dataset_counts_family_split_and_no_history_leak(self):
        folder=Path(__file__).resolve().parents[1]/'evaluation/datasets/recommendation-v2-120'
        cases,qrels=load(folder)
        places={p['place_id']:p for p in (json.loads(x) for x in (folder/'catalog.jsonl').read_text(encoding='utf-8').splitlines())}
        self.assertEqual(len(cases),120)
        self.assertEqual(Counter(c['cohort'] for c in cases),dict.fromkeys(GROUPS,20))
        self.assertEqual(Counter(c['split'] for c in cases),{'validation':24,'test':96})
        self.assertEqual(len({c['case_id'] for c in cases}),120)
        for family in range(20):
            selected=[c for c in cases if c['family']==family]
            self.assertEqual(len({c['split'] for c in selected}),1)
            self.assertEqual(len({tuple(c['history_partition_ids']) for c in selected}),1)
        for c in cases:
            self.assertFalse(set(c['history_partition_ids'])&set(qrels[c['case_id']]))
            self.assertFalse({display_identity(places[pid]) for pid in c['history_partition_ids']} &
                             {display_identity(places[pid]) for pid in qrels[c['case_id']]})
            self.assertFalse(set(c['negative_ids']+c['explicit_excluded_ids'])&set(qrels[c['case_id']]))
            self.assertTrue(any(g>=2 for g in qrels[c['case_id']].values()))
            if c['cohort']=='history_only':self.assertEqual(c['preferences'],[])
            if c['cohort']=='cold':self.assertEqual(c['history'],[])
            for e in c['history']:InteractionEvent.model_validate(e)

    def test_repeat_view_cap_and_latest_negative_override(self):
        events=[{'place_id':'a','action':'view'} for _ in range(20)]
        positive,negative=aggregate_signals(events)
        self.assertEqual(positive['a'],2.)
        events.extend([{'place_id':'a','action':'save','active':True},
                       {'place_id':'a','action':'rating','rating':1.}])
        positive,negative=aggregate_signals(events)
        self.assertNotIn('a',positive);self.assertIn('a',negative)

    def test_cancelled_favorite_and_neutral_rating_not_positive(self):
        positive,negative=aggregate_signals([{'place_id':'a','action':'favorite','active':True},
            {'place_id':'a','action':'favorite','active':False},{'place_id':'a','action':'rating','rating':3.}])
        self.assertEqual(positive,{});self.assertEqual(negative,set())

    def test_alpha_controls_explicit_history_conflict_without_mutating_inputs(self):
        rows=[{'id':'old','data':json.dumps({'active':True})}]
        service=SimpleNamespace(_vector=lambda row:np.array([0.,1.]))
        event={'place_id':'old','action':'save','active':True,'event_id':'e',
               'occurred_at':'2026-01-01T00:00:00+00:00'}
        explicit=InterestProfile([np.array([1.,0.])],[1.])
        profile,_,info=build_personalized_profile(service,
            RecommendationRequest(user_id='u',preference_alpha=.95),explicit,rows,datetime.now(timezone.utc),[event])
        self.assertGreater(profile.score(np.array([1.,0.])),profile.score(np.array([0.,1.])))
        np.testing.assert_array_equal(explicit.groups[0],[1.,0.])
        self.assertTrue(info['history_available'])

    def test_guarded_mmr_does_not_pick_irrelevant_novel_item(self):
        items=[{'place_id':'a','score':.9,'content_score':.9},
               {'place_id':'b','score':.89,'content_score':.89},
               {'place_id':'unrelated','score':.88,'content_score':-.5}]
        vectors={'a':np.array([1.,0.]),'b':np.array([1.,0.]),'unrelated':np.array([0.,1.])}
        chosen=guarded_mmr(items,vectors,2,.1,.01)
        self.assertEqual({p['place_id'] for p in chosen},{'a','b'})
