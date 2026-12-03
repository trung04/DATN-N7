"""Focused regression for executable constraints, independent of LLM wording."""
import copy
import json
import unittest
from unittest.mock import patch
from tests import test_recommendation as fixtures
from app.modules.trip_planner.schemas import TripRequest
from app.modules.trip_planner.candidate_generator import CandidateGenerator
from app.modules.trip_planner.input_gate import check_inputs
from app.modules.trip_planner.schedule_validator import schedule_route
from app.modules.trip_planner.requirement_extractor import RequirementExtractor
from app.modules.module_evaluation.trip_constraints_runner import summarize


class ConstraintTests(unittest.TestCase):
    setUp=fixtures.APITests.setUp
    tearDown=fixtures.APITests.tearDown
    seed=fixtures.APITests.seed

    def request(self,**kw):
        return TripRequest(user_id='u',city='Đà Nẵng',start_date='2026-12-01',days=1,preferences=['biển'],**kw)

    def test_unknown_price_is_not_free_and_hard_required_never_relaxed(self):
        self.seed(fixtures.place('free',price={'is_free':True,'min_price':0,'max_price':0,'currency':'VND'}),fixtures.place('unknown'))
        req=self.request(free_only=True)
        items=CandidateGenerator(self.app.state.recommendation).generate(req)
        self.assertEqual([x['place']['place_id'] for x in items],['free'])
        with self.assertRaises(ValueError):CandidateGenerator(self.app.state.recommendation).generate(self.request(free_only=True,required_place_ids=['unknown']))

    def test_soft_dislike_does_not_remove_mandatory_place(self):
        self.seed(fixtures.place('temple',name='Chùa fixture',tags=['chùa']))
        req=self.request(avoided_preferences=['chùa'],required_place_ids=['temple'])
        self.assertEqual(CandidateGenerator(self.app.state.recommendation).generate(req)[0]['place']['place_id'],'temple')
        with self.assertRaises(ValueError):CandidateGenerator(self.app.state.recommendation).generate(self.request(excluded_preferences=['chùa'],required_place_ids=['temple']))

    def test_minimum_dwell_survives_short_catalog_duration(self):
        candidate={'place':fixtures.place('p',duration_minutes=20),'score':1,'required':True}
        matrix={'source':'fixture','estimated':True,'warnings':[],'minutes':[[0]],'kilometers':[[0]]}
        plan=schedule_route([0],1,self.request(min_visit_minutes=90,breaks=[]),[candidate],matrix,None)
        self.assertEqual(plan['activities'][0]['duration_minutes'],90)

    def test_walking_leg_limit_includes_return_to_hotel(self):
        p=fixtures.place('p',duration_minutes=30)
        cs=[{'place':p,'score':1,'required':True}]
        matrix={'source':'fixture','estimated':True,'warnings':[],'minutes':[[0,5],[5,0]],'kilometers':[[0,.6],[.4,0]]}
        req=self.request(transport='walking',max_leg_distance_km=.5,start_location={'latitude':16,'longitude':108},return_to_start=True)
        self.assertIsNone(schedule_route([0],1,req,cs,matrix,1))
        matrix['kilometers'][0][1]=.4
        self.assertIsNotNone(schedule_route([0],1,req,cs,matrix,1))

    def test_scoped_windows_merge_without_losing_other_days(self):
        context={'city':'Đà Nẵng','days':3,'start_date':'2026-12-01','day_windows':{'1':{'start':'15:00','end':'18:00'}}}
        result=RequirementExtractor(self.app.state.recommendation.store).extract('Đổi giờ ngày cuối',context,fields_override={'day_windows':{3:{'start':'09:00','end':'11:00'}}})
        self.assertEqual(result['draft']['day_windows']['1'],context['day_windows']['1'])
        self.assertEqual(result['draft']['day_windows']['3']['end'],'11:00')

    def test_unsupported_requirement_persists_until_explicitly_resolved(self):
        old={'city':'Đà Nẵng','unresolved_constraints':['xe lăn cần xác minh']}
        result=RequirementExtractor(self.app.state.recommendation.store).extract('01/12/2026',old,fields_override={'start_date':'2026-12-01'})
        self.assertEqual(result['draft']['unresolved_constraints'],old['unresolved_constraints'])
        self.assertIsNotNone(check_inputs('',result['draft'],{}))

    def test_unimplemented_and_blocked_do_not_raise_success_rate(self):
        rows=[{'status':'PASS','checks':[]},{'status':'NOT_IMPLEMENTED','checks':[]},{'status':'BLOCKED','checks':[]}]
        self.assertEqual(summarize(rows)['task_success_rate'],1/80)

    def test_rest_hours_are_not_day_hours_or_meal_hours(self):
        context={'daily_window':{'start':'08:00','end':'22:00'}}
        data=RequirementExtractor(self.app.state.recommendation.store).extract('Nghỉ trưa từ 12h đến 14h',context,fields_override={'meal_windows':{'lunch':{'start':'12:00','end':'14:00'}}})
        self.assertEqual(data['draft']['daily_window'],context['daily_window'])
        self.assertEqual(data['draft']['breaks'],[{'start':'12:00','end':'14:00'}])
        self.assertNotIn('meal_windows',data['fields'])

    def test_vague_time_change_cannot_invent_a_clock(self):
        context={'daily_window':{'start':'08:00','end':'22:00'}}
        data=RequirementExtractor(self.app.state.recommendation.store).extract('Tôi muốn bắt đầu muộn hơn',context,fields_override={'daily_window':{'start':'10:00','end':'22:00'}})
        self.assertEqual(data['draft']['daily_window'],context['daily_window'])
        self.assertTrue(data['draft']['unresolved_constraints'])

    def test_origin_limit_requires_an_actual_hotel_location(self):
        draft={'max_origin_minutes':5}
        self.assertIsNotNone(check_inputs('',draft,{}))
        with self.assertRaises(ValueError):self.request(max_origin_minutes=5)

    def test_origin_limit_checks_directed_matrix_not_each_leg(self):
        cs=[{'place':fixtures.place(str(i),duration_minutes=30),'score':1,'required':False} for i in range(2)]
        matrix={'source':'fixture','estimated':True,'warnings':[],'minutes':[[0,1,1],[1,0,1],[1,9,0]],'kilometers':[[0,.1,.1],[.1,0,.1],[.1,.1,0]]}
        req=self.request(max_origin_minutes=5,start_location={'latitude':16,'longitude':108})
        self.assertIsNone(schedule_route([0,1],1,req,cs,matrix,2))

    def test_split_daily_windows_preserve_both_sessions(self):
        data=RequirementExtractor(self.app.state.recommendation.store).extract('Chỉ đi từ 9h đến 11h và 15h đến 18h',fields_override={})
        self.assertEqual(data['draft']['daily_window'],{'start':'09:00','end':'18:00'})
        self.assertEqual(data['draft']['breaks'],[{'start':'11:00','end':'15:00'}])

    def test_day_cap_edit_preserves_every_other_day(self):
        from app.workflows.draft_planning_workflow import DraftPlanningWorkflow
        from app.memory.conversation_store import ConversationStore
        from app.agents.chat_understanding import Understanding
        self.seed(*(fixtures.place(str(i),duration_minutes=45) for i in range(9)))
        svc=self.app.state.recommendation
        req=TripRequest(user_id='u',city='Đà Nẵng',start_date='2026-12-01',days=3,preferences=['biển'],duration_focus=[],stops_per_day=3)
        old=DraftPlanningWorkflow(svc).create(req)
        memory=ConversationStore(svc.store);conv=memory.get(None,'u')
        conv.update(draft=old['request'],draft_plan_id=old['draft_id']);memory.save('u',conv)
        decision=Understanding(intent='replanning',fields={'day_stop_limits':{2:2}})
        with patch('app.agents.chat_understanding.understand',return_value=decision):
            response=self.client.post('/api/v1/chat',json={'user_id':'u','message':'Giảm riêng ngày thứ hai còn 2 điểm','conversation_id':conv['conversation_id'],'use_llm':True,'preview_only':True})
        data=response.json()
        self.assertEqual(data['status'],'preview_updated',data)
        self.assertEqual(len(data['trip']['days'][1]['activities']),2)
        self.assertEqual(data['trip']['days'][0],old['result']['days'][0])
        self.assertEqual(data['trip']['days'][2],old['result']['days'][2])

    def test_remove_category_retains_all_other_places(self):
        from app.workflows.draft_planning_workflow import DraftPlanningWorkflow
        from app.memory.conversation_store import ConversationStore
        from app.agents.chat_understanding import Understanding
        self.seed(*(fixtures.place(str(i),name=('Chùa ' if i%3==0 else 'Biển ')+str(i),tags=['chùa'] if i%3==0 else ['biển'],duration_minutes=45) for i in range(9)))
        svc=self.app.state.recommendation
        req=TripRequest(user_id='u',city='Đà Nẵng',start_date='2026-12-01',days=3,preferences=['biển'],duration_focus=[],stops_per_day=3)
        old=DraftPlanningWorkflow(svc).create(req)
        memory=ConversationStore(svc.store);conv=memory.get(None,'u');conv.update(draft=old['request'],draft_plan_id=old['draft_id']);memory.save('u',conv)
        decision=Understanding(intent='replanning',fields={'excluded_preferences':['chùa']})
        with patch('app.agents.chat_understanding.understand',return_value=decision):
            response=self.client.post('/api/v1/chat',json={'user_id':'u','message':'Loại các điểm chùa','conversation_id':conv['conversation_id'],'use_llm':True,'preview_only':True})
        data=response.json();self.assertEqual(data['status'],'preview_updated',data)
        retained={a['place_id'] for d in old['result']['days'] for a in d['activities'] if int(a['place_id'])%3}
        self.assertEqual({a['place_id'] for d in data['trip']['days'] for a in d['activities']},retained)
