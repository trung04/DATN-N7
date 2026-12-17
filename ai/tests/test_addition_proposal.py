import copy
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from app.core.exceptions import PlanningInfeasible, Conflict
from app.workflows.addition_proposal import propose_addition
from app.tools.llm_selection import selection_scope, bind_selection, check_selection


class AdditionProposalTests(unittest.TestCase):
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

    def test_only_provisional_hours_can_extend_after_current_window_fails(self):
        from app.modules.trip_planner.schemas import TripRequest
        self.conv['planning_assumptions']={'daily_window':self.old['request']['daily_window']}
        trial=copy.deepcopy(self.engine.return_value.edit.return_value[1])
        def edit(stored,day,change):
            request=TripRequest.model_validate_json(stored['request'])
            if day not in request.day_windows:raise PlanningInfeasible('No spare time')
            self.assertEqual(request.day_windows[day].end,'22:00')
            self.assertEqual(request.max_daily_activity_minutes,self.old['request']['max_daily_activity_minutes'])
            return request,trial
        self.engine.return_value.edit.side_effect=edit
        result=self.propose(modification_day=1)
        self.assertEqual(result['status'],'proposal_ready')
        self.assertIn('22:00',result['message'])
        self.assertEqual(self.old,self.before)

    def test_confirmed_hours_never_extend_when_no_addition_fits(self):
        from app.modules.trip_planner.schemas import TripRequest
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
        self.assertLessEqual(self.engine.return_value.edit.call_count,3)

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
