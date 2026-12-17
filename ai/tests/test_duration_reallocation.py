import copy
import unittest
from app.modules.trip_planner.schemas import TripRequest
from app.modules.trip_planner.visit_duration import prepare_durations,fit_durations


class DurationReallocationTests(unittest.TestCase):
    def request(self,**kwargs):
        return TripRequest(user_id='u',city='Đà Nẵng',start_date='2099-12-01',days=1,
                           visit_duration_mode='adaptive',rebalance_visit_durations=True,**kwargs)

    def candidates(self):
        return [{'place':{'place_id':str(i),'name':str(i),'place_type':'Attraction','duration_minutes':60},
                 'score':score} for i,score in enumerate((1.,0.))]

    @staticmethod
    def schedule(route,day,req,cs,matrix,anchor):
        total=sum(cs[i]['visit_minutes'] for i in route)
        return {'total':total} if total<=100 else None

    def test_shortens_lower_priority_estimates_first_without_mutating_candidates(self):
        req=self.request();cs=prepare_durations(req,self.candidates());before=copy.deepcopy(cs)
        result,local=fit_durations([0,1],1,req,cs,None,None,self.schedule)
        self.assertIsNotNone(result)
        self.assertEqual(local[1]['visit_minutes'],30)
        self.assertGreater(local[0]['visit_minutes'],local[1]['visit_minutes'])
        self.assertEqual(cs,before)

    def test_explicit_and_catalog_specific_durations_are_not_shortened(self):
        req=self.request(duration_overrides={'0':80});cs=self.candidates()
        cs[1]['place']['duration_minutes']=75
        cs=prepare_durations(req,cs)
        result,local=fit_durations([0,1],1,req,cs,None,None,self.schedule)
        self.assertIsNone(result)
        self.assertEqual([c['visit_minutes'] for c in local],[80,75])

    def test_existing_non_refinement_schedule_does_not_change(self):
        req=self.request().model_copy(update={'rebalance_visit_durations':False})
        cs=prepare_durations(req,self.candidates())
        result,local=fit_durations([0,1],1,req,cs,None,None,self.schedule)
        self.assertIsNone(result);self.assertEqual(local,cs)

    def test_user_minimum_is_preserved_even_if_infeasible(self):
        req=self.request(min_visit_minutes=60);cs=prepare_durations(req,self.candidates())
        result,local=fit_durations([0,1],1,req,cs,None,None,self.schedule)
        self.assertIsNone(result)
        self.assertTrue(all(c['visit_minutes']>=60 for c in local))
