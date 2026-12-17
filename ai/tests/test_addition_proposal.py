import copy
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from app.core.exceptions import PlanningInfeasible, Conflict
from app.workflows.addition_proposal import propose_addition
from app.tools.llm_selection import selection_scope, bind_selection, check_selection


class AdditionProposalTests(unittest.TestCase):
    def test_relaxing_pace_keeps_numeric_user_limits_and_locked_hours(self):
        from app.workflows.addition_proposal import _relax_pace_budget
        from app.modules.trip_planner.schemas import TripRequest
        request=TripRequest.model_validate(self.old['request'])
        request.travel_pace='balanced';request.max_daily_activity_minutes=360
        relaxed=_relax_pace_budget(request,1,{},'Thêm quán ăn')
        self.assertGreater(relaxed.activity_limit(1),360)
        self.assertEqual(relaxed.activity_limit(2),360)
        self.assertIsNone(_relax_pace_budget(request,1,{'messages':[{'role':'user','text':'Tối đa 6 giờ hoạt động mỗi ngày'}]},'Thêm quán ăn'))
        self.assertIsNone(_relax_pace_budget(request,1,{},'Thêm quán ăn, giữ nguyên khung giờ'))

    def test_exact_catalog_name_can_be_added_when_missing_from_search_top_results(self):
        name='Cocochill Hoi An – Coconut Village & Basket Boat'
        self.rec.store=SimpleNamespace(catalog_names=lambda:[{'place_id':'new','name':name,'city':'Đà Nẵng','active':True}])
        self.registry.return_value.execute.return_value={'results':[{'place_id':'unrelated','name':'Điểm khác'}]}
        result=self.propose(name,addition_kind='venue',addition_place_name=name)
        self.assertEqual(result['status'],'proposal_ready',result)
        self.assertEqual(self.conv['edit_proposal']['edit']['add_place_ids'],['new'])

    def test_named_venue_is_not_substituted_with_an_unrelated_search_result(self):
        self.registry.return_value.execute.return_value={'results':[{'place_id':'new','name':'Quán khác'}]}
        result=self.propose('Madame Lân',addition_kind='venue',addition_place_name='Madame Lân')
        self.assertEqual(result['status'],'needs_clarification')
        self.engine.return_value.edit.assert_not_called()
        self.assertNotIn('edit_proposal',self.conv)

    def test_ambiguous_named_venue_requires_choice_instead_of_picking_rank_one(self):
        self.registry.return_value.execute.return_value={'results':[{'place_id':'a','name':'Chùa Linh Ứng Sơn Trà'},{'place_id':'b','name':'Chùa Linh Ứng Ngũ Hành Sơn'}]}
        result=self.propose('Chùa Linh Ứng',addition_kind='venue',addition_place_name='Chùa Linh Ứng')
        self.assertEqual(result['status'],'needs_clarification')
        self.assertIn('Ngũ Hành Sơn',result['message'])
        self.engine.return_value.edit.assert_not_called()

    def test_unchanged_date_echo_is_not_misread_as_a_new_constraint(self):
        from datetime import date
        self.assertEqual(self.propose(start_date=date(2099,12,1))['status'],'proposal_ready')

    def test_dining_experience_searches_restaurants_and_merges_existing_interests(self):
        self.conv['planning_assumptions']={'daily_window':self.old['request']['daily_window']}
        self.old['request']['preferences']=['biển']
        self.propose('ẩm thực',addition_kind='experience',addition_place_type='Restaurant',preferences=['ẩm thực'])
        name,args=self.registry.return_value.execute.call_args.args
        self.assertEqual(name,'search_places')
        self.assertEqual(args['request']['filters']['place_type'],'Restaurant')
        proposed=__import__('json').loads(self.engine.return_value.edit.call_args.args[0]['request'])
        self.assertEqual(proposed['preferences'],['biển','ẩm thực'])

    def test_native_escaped_venue_text_is_normalized_before_retrieval(self):
        from app.modules.trip_planner.requirement_extractor import RequirementFields
        self.assertEqual(RequirementFields(add_text=r'qu\u00e1n \u0103n').add_text,'quán ăn')

    def setUp(self):
        from app.modules.trip_planner.schemas import TripRequest
        request=TripRequest(user_id='owner',city='Đà Nẵng',start_date='2099-12-01',days=2)
        self.old = {'version': 2, 'request': request.model_dump(mode='json'), 'result': {'days': [
            {'day': 1, 'activities': [{'place_id': 'old-1', 'name': 'Điểm cũ'}]},
            {'day': 2, 'activities': [{'place_id': 'old-2', 'name': 'Điểm ngày 2'}]}]}}
        self.before = copy.deepcopy(self.old)
        self.body = SimpleNamespace(draft_id='draft', user_id='owner', expected_version=2, message='Đề xuất thêm một quán ăn hải sản, chưa áp dụng')
        self.conv = {'draft_plan_id': 'draft'}
        self.rec = SimpleNamespace(store=object())
        self.patches = [patch('app.workflows.addition_proposal.TripDraftRepository'),
                        patch('app.workflows.addition_proposal.ConversationStore'),
                        patch('app.workflows.addition_proposal.ToolRegistry'),
                        patch('app.workflows.addition_proposal.PlanningEngine'),
                        patch('app.workflows.addition_proposal.assert_plan_valid')]
        self.repo, self.memory, self.registry, self.engine, self.validator = [p.start() for p in self.patches]
        self.addCleanup(lambda: [p.stop() for p in reversed(self.patches)])
        self.repo.return_value.get.return_value = self.old
        self.registry.return_value.execute.return_value = {'results': [{'place_id': 'new'}], 'recommendations': [{'place_id': 'new'}]}
        trial = copy.deepcopy(self.old['result'])
        trial['days'][0]['activities'].append({'place_id': 'new', 'name': 'Điểm mới'})
        self.engine.return_value.edit.return_value = (request, trial)

    def propose(self, query='quán ăn hải sản', **fields):
        return propose_addition(self.rec, self.body, self.conv, {'add_text': query, **fields})

    def test_food_uses_search_and_only_stages_versioned_addition(self):
        self.assertEqual(self.propose()['status'], 'proposal_ready')
        self.assertEqual(self.registry.return_value.execute.call_args.args[0], 'search_places')
        self.assertEqual(self.conv['edit_proposal']['kind'], 'addition')
        self.assertEqual(self.conv['edit_proposal']['version'], 2)
        self.assertEqual(self.conv['edit_proposal']['edit']['remove_place_ids'], [])
        self.assertEqual(self.old, self.before)
        self.repo.return_value.update.assert_not_called()

    def test_experience_uses_recommendation(self):
        self.body.message='Đề xuất thêm một điểm tham quan biển, chưa áp dụng'
        self.assertEqual(self.propose('biển')['status'], 'proposal_ready')
        self.assertEqual(self.registry.return_value.execute.call_args.args[0], 'recommend_places')

    def test_provisional_hours_extend_only_after_current_window_fails(self):
        from app.modules.trip_planner.schemas import TripRequest
        self.conv['planning_assumptions']={'daily_window':self.old['request']['daily_window']}
        trial=copy.deepcopy(self.engine.return_value.edit.return_value[1])
        def edit(stored,day,change):
            request=TripRequest.model_validate_json(stored['request'])
            if day not in request.day_windows:raise PlanningInfeasible('No spare time')
            self.assertEqual(request.day_windows[day].end,'19:00')
            self.assertEqual(request.max_daily_activity_minutes,self.old['request']['max_daily_activity_minutes'])
            return request,trial
        self.engine.return_value.edit.side_effect=edit
        result=self.propose(modification_day=1)
        self.assertEqual(result['status'],'proposal_ready')
        self.assertIn('19:00',result['message'])
        self.assertEqual(self.old,self.before)

    def test_explicit_instruction_to_keep_hours_prevents_extension(self):
        from app.modules.trip_planner.schemas import TripRequest
        self.body.message='Thêm quán chay, giữ nguyên khung giờ tham quan'
        def edit(stored,day,change):
            request=TripRequest.model_validate_json(stored['request'])
            self.assertEqual(request.daily_window.model_dump(),self.old['request']['daily_window'])
            self.assertEqual(request.day_windows,{})
            raise PlanningInfeasible('No spare time')
        self.engine.return_value.edit.side_effect=edit
        self.assertEqual(self.propose()['status'],'needs_clarification')
        self.assertNotIn('edit_proposal',self.conv)

    def test_unknown_legacy_hours_are_conservative_and_not_assumed_provisional(self):
        from app.workflows.addition_proposal import explicit_window
        from app.modules.trip_planner.schemas import TripRequest
        request=TripRequest.model_validate(self.old['request'])
        self.assertTrue(explicit_window({},request))
        self.assertFalse(explicit_window({'planning_assumptions':{'daily_window':{}}},request,1))

    def test_infeasible_additions_do_not_modify_or_leave_proposal(self):
        self.engine.return_value.edit.side_effect=PlanningInfeasible('no room')
        self.assertEqual(self.propose()['status'], 'needs_clarification')
        self.assertNotIn('edit_proposal',self.conv)
        self.assertEqual(self.old,self.before)
        self.assertEqual(self.engine.return_value.edit.call_count,6)

    def test_confirmed_hours_can_extend_and_disclose_new_window(self):
        from app.modules.trip_planner.schemas import TripRequest
        trial=copy.deepcopy(self.engine.return_value.edit.return_value[1])
        def edit(stored,day,change):
            request=TripRequest.model_validate_json(stored['request'])
            if day not in request.day_windows:raise PlanningInfeasible('No spare time')
            self.assertEqual(request.day_windows[day].end,'19:00')
            return request,trial
        self.engine.return_value.edit.side_effect=edit
        result=self.propose(modification_day=1)
        self.assertEqual(result['status'],'proposal_ready')
        pending=self.conv['edit_proposal']
        self.assertIn('18:00',pending['window_change'])
        self.assertIn('19:00',pending['window_change'])
        self.assertIn(pending['window_change'],pending['result']['warnings'])
        self.assertEqual(self.engine.return_value.edit.call_count,2)
        self.assertEqual(self.old,self.before)

    def test_extension_is_bounded_and_preserves_explicit_activity_cap(self):
        from app.workflows.addition_proposal import _extend_window
        from app.modules.trip_planner.schemas import TripRequest,TimeWindow
        request=TripRequest.model_validate(self.old['request'])
        request.daily_window=TimeWindow(start='08:00',end='21:30')
        changed=_extend_window(request,1,120)
        self.assertEqual(changed.day_windows[1].end,'22:00')
        self.assertEqual(changed.day_windows[1].start,'08:00')
        self.assertEqual(changed.max_daily_activity_minutes,request.max_daily_activity_minutes)
        self.assertEqual(changed.day_windows.keys(),{1})
        self.assertIsNone(_extend_window(changed,1))

    def test_other_days_must_remain_identical(self):
        self.engine.return_value.edit.return_value[1]['days'][1]['activities']=[]
        self.assertEqual(self.propose(modification_day=1)['status'],'needs_clarification')
        self.assertNotIn('edit_proposal',self.conv)

    def test_stale_version_does_not_retrieve(self):
        self.body.expected_version=1
        self.assertEqual(self.propose()['status'],'needs_clarification')
        self.registry.return_value.execute.assert_not_called()

    def test_invalid_day_does_not_retrieve(self):
        self.assertEqual(self.propose(modification_day=3)['status'],'needs_clarification')
        self.registry.return_value.execute.assert_not_called()

    def test_readonly_proposal_can_search_but_cannot_apply(self):
        with selection_scope():
            bind_selection('propose_itinerary_change','propose')
            check_selection('search_places');check_selection('recommend_places')
            with self.assertRaises(Conflict):check_selection('modify_itinerary')

if __name__=='__main__':unittest.main()
