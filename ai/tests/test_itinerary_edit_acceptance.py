"""V1 edit acceptance: actual planner/storage, mocked LLM and ORS, invariant assertions."""
import copy,json,unittest,os
from unittest.mock import patch
from app.agents.chat_understanding import Understanding
from app.agents.response_agent import GroundedResponse
from app.modules.trip_planner.schemas import TripRequest
from app.workflows.draft_planning_workflow import DraftPlanningWorkflow
from app.database.repositories.trip_draft_repository import TripDraftRepository
from app.database.repositories.demo_trip_repository import DemoTripRepository
from app.memory.conversation_store import ConversationStore
from app.tools.tool_registry import ToolRegistry
from tests import test_recommendation as fixtures


class ItineraryEditAcceptance(unittest.TestCase):
    def test_auto_addition_commits_extended_window_and_discloses_it(self):
        from app.modules.trip_planner.itinerary_optimizer import PlanningEngine
        from app.core.exceptions import PlanningInfeasible
        self.plan();before=self.snapshot()
        real_edit=PlanningEngine.edit
        def edit(engine,stored,day,change):
            request=TripRequest.model_validate_json(stored['request'])
            if day not in request.day_windows:raise PlanningInfeasible('No spare time')
            return real_edit(engine,stored,day,change)
        with patch('app.tools.tool_registry.recommend',return_value={'recommendations':[{'place_id':'9'}]}),patch.object(PlanningEngine,'edit',autospec=True,side_effect=edit):
            data=self.native_turn('propose_itinerary_change',{'fields':{'add_text':'Chùa Nam Hải','addition_kind':'venue','modification_day':1,'auto_apply_addition':True}})
        self.assertEqual(data['status'],'preview_updated',data)
        after=self.snapshot()
        self.assertEqual(after['request']['day_windows']['1'],{'start':'09:00','end':'21:00'})
        self.assertEqual(after['result']['days'][1:],before['result']['days'][1:])
        self.assertEqual(after['version'],before['version']+1)
        self.assertIn('21:00',data['message'])
        self.assertTrue(any('21:00' in warning for warning in after['result']['warnings']))

    def test_addition_can_apply_in_one_turn_without_pending_confirmation(self):
        self.plan();before=self.snapshot()
        with patch('app.tools.tool_registry.recommend',return_value={'recommendations':[{'place_id':'9'}]}):
            data=self.native_turn('propose_itinerary_change',{'fields':{'add_text':'tâm linh','addition_kind':'experience','preserve_existing_places':True,'auto_apply_addition':True}})
        self.assertEqual(data['status'],'preview_updated',data)
        self.assertEqual(self.snapshot()['version'],before['version']+1)
        self.assertIn('9',{a['place_id'] for d in data['trip']['days'] for a in d['activities']})
        self.assertNotIn('edit_proposal',self.state())
        self.assertNotIn('xác nhận',data['message'])

    def test_ui_addition_applies_without_llm_or_confirmation(self):
        self.plan();before=self.snapshot()
        message='Đề xuất thêm một điểm tham quan về tâm linh vào lịch trình hiện tại, áp dụng nếu phù hợp. Giữ các ràng buộc đã chốt và kiểm tra khung giờ trước khi đề xuất.'
        with patch('app.llm.client.GeminiClient.generate',side_effect=AssertionError('No LLM')) as llm, \
             patch('app.llm.client.GeminiClient.propose_tool',side_effect=AssertionError('No LLM')) as proposal, \
             patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix), \
             patch('app.tools.tool_registry.recommend',return_value={'recommendations':[{'place_id':'9'}]}):
            response=self.client.post('/api/v1/chat',json={'user_id':'u','message':message,'use_llm':True,'preview_only':True,
                'conversation_id':self.conv['conversation_id'],'draft_id':self.old['draft_id'],'expected_version':self.old['version']})
        data=response.json();self.assertEqual(data['status'],'preview_updated',data)
        self.assertEqual(self.snapshot()['version'],before['version']+1)
        self.assertNotIn('edit_proposal',self.state())
        llm.assert_not_called();proposal.assert_not_called()

    def test_experience_with_confirmed_hours_rebuilds_only_after_confirmation(self):
        self.plan();before=self.snapshot()
        with patch('app.tools.tool_registry.recommend',return_value={'recommendations':[{'place_id':'9'}]}):
            data=self.native_turn('propose_itinerary_change',{'fields':{'add_text':'tâm linh','addition_kind':'experience'}})
        self.assertEqual(data['status'],'proposal_ready',data)
        self.assertEqual(self.snapshot(),before)
        pending=self.state()['edit_proposal']
        self.assertEqual(pending['kind'],'experience_rebuild')
        self.assertEqual(pending['request']['daily_window'],before['request']['daily_window'])
        self.assertEqual(pending['request']['days'],3)
        self.assertIn('văn hóa',pending['request']['preferences'])
        self.assertIn('tâm linh',pending['request']['preferences'])
        self.assertIn('9',{a['place_id'] for d in pending['result']['days'] for a in d['activities']})
        data=self.native_turn('confirm_pending_change')
        self.assertEqual(data['status'],'preview_updated',data)
        self.assertEqual(self.snapshot()['version'],before['version']+1)
        self.assertEqual(self.snapshot()['result']['days'],pending['result']['days'])

    def test_provisional_hours_preserve_stops_and_do_not_rebuild(self):
        self.plan();before=self.snapshot()
        memory=ConversationStore(self.app.state.recommendation.store)
        conv=self.state();conv['planning_assumptions']={'daily_window':before['request']['daily_window']}
        memory.save('u',conv)
        with patch('app.tools.tool_registry.recommend',return_value={'recommendations':[{'place_id':'9'}]}), \
             patch('app.modules.trip_planner.itinerary_optimizer.PlanningEngine.build',side_effect=AssertionError('Do not rebuild provisional schedule')):
            data=self.native_turn('propose_itinerary_change',{'fields':{'add_text':'tâm linh','addition_kind':'experience'}})
        self.assertEqual(data['status'],'proposal_ready',data)
        pending=self.state()['edit_proposal']
        self.assertEqual(pending['kind'],'addition')
        before_ids={a['place_id'] for d in before['result']['days'] for a in d['activities']}
        after_ids={a['place_id'] for d in pending['result']['days'] for a in d['activities']}
        self.assertEqual(after_ids,before_ids|{'9'})
        self.assertEqual(self.snapshot(),before)

    def test_explicit_keep_all_overrides_experience_rebuild(self):
        self.plan();before=self.snapshot()
        with patch('app.tools.tool_registry.recommend',return_value={'recommendations':[{'place_id':'9'}]}), \
             patch('app.modules.trip_planner.itinerary_optimizer.PlanningEngine.build',side_effect=AssertionError('Must preserve stops')):
            data=self.native_turn('propose_itinerary_change',{'fields':{'add_text':'tâm linh','addition_kind':'experience','preserve_existing_places':True}})
        self.assertEqual(data['status'],'proposal_ready',data)
        self.assertEqual(self.state()['edit_proposal']['kind'],'addition')
        self.assertEqual(self.snapshot(),before)

    def test_new_trip_control_hands_off_to_creation_without_editing_old_plan(self):
        self.plan();before=self.snapshot()
        def create(workflow,body,**kwargs):
            preview=ToolRegistry(workflow.rec,body.user_id).execute('create_itinerary',{'request':self.old['request']})
            return {'conversation_id':body.conversation_id,'status':'preview_created','message':'Created','trip':preview['result']}
        with patch('app.workflows.draft_planning_workflow.DraftPlanningWorkflow.chat',autospec=True,side_effect=create), \
             patch.dict(os.environ,{'GEMINI_TOOL_CALLING':'true'}), \
             patch('app.llm.client.GeminiClient.propose_tool',return_value={'name':'continue_conversation','args':{'intent':'new_trip'}}):
            data=self.turn('Bắt đầu chuyến đi mới Đà Nẵng 2 ngày')
        self.assertEqual(data['status'],'preview_created',data)
        self.assertEqual(self.snapshot(),before)

    def test_first_turn_conflict_preserves_a_valid_conversation_identifier(self):
        from app.core.exceptions import Conflict
        from app.workflows.chat_workflow import ChatWorkflow
        with patch.object(ChatWorkflow,'_run',side_effect=Conflict('fixture conflict')):
            response=self.client.post('/api/v1/chat',json={'user_id':'u','message':'Lập lịch Đà Nẵng 2 ngày','use_llm':False,'preview_only':True})
        data=response.json()
        self.assertEqual(data['status'],'needs_clarification')
        self.assertTrue(data['conversation_id'])
        ConversationStore(self.app.state.recommendation.store).get(data['conversation_id'],'u')

    def test_ui_refinement_proposes_without_any_gemini_call(self):
        self.plan();before=self.snapshot()
        message='Đề xuất thêm một điểm tham quan về chùa, tâm linh vào lịch trình hiện tại, chưa áp dụng. Giữ các địa điểm đang có và kiểm tra khung giờ trước khi đề xuất.'
        with patch('app.llm.client.GeminiClient.generate',side_effect=AssertionError('No LLM for explicit refinement')) as generate, \
             patch('app.llm.client.GeminiClient.propose_tool',side_effect=AssertionError('No LLM for explicit refinement')) as propose, \
             patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix), \
             patch('app.tools.tool_registry.recommend',return_value={'recommendations':[{'place_id':'9'}]}):
            response=self.client.post('/api/v1/chat',json={'user_id':'u','message':message,'use_llm':True,'preview_only':True,
                'conversation_id':self.conv['conversation_id'],'draft_id':self.old['draft_id'],'expected_version':self.old['version']})
        self.assertEqual(response.status_code,200)
        data=response.json();self.assertEqual(data['status'],'proposal_ready',data.get('message'))
        self.assertEqual(self.snapshot(),before)
        generate.assert_not_called();propose.assert_not_called()

    def test_addition_proposal_preserves_plan_until_confirmed(self):
        self.plan()
        before=self.snapshot()
        with patch('app.tools.tool_registry.recommend',return_value={'recommendations':[{'place_id':'9'}]}):
            data=self.native_turn('propose_itinerary_change',{'fields':{'add_text':'điểm tham quan Chùa Nam Hải','modification_day':1}})
        self.assertEqual(data['status'],'proposal_ready',data)
        self.assertEqual(self.snapshot(),before)
        self.assertEqual(self.state()['edit_proposal']['kind'],'addition')
        data=self.native_turn('confirm_pending_change')
        self.unchanged_except(data,1)
        self.assertIn('9',{a['place_id'] for a in data['trip']['days'][0]['activities']})
        self.assertTrue({a['place_id'] for a in before['result']['days'][0]['activities']} <=
                        {a['place_id'] for a in data['trip']['days'][0]['activities']})

    setUp=fixtures.APITests.setUp
    tearDown=fixtures.APITests.tearDown
    seed=fixtures.APITests.seed

    def native_turn(self,name,args=None):
        with patch.dict(os.environ,{'GEMINI_TOOL_CALLING':'true'}),patch('app.llm.client.GeminiClient.propose_tool',return_value={'name':name,'args':args or {}}):
            return self.turn('Itinerary action',draft_id=self.old['draft_id'],expected_version=self.snapshot()['version'])

    def test_native_read_reoptimize_and_undo_preserve_days_and_constraints(self):
        self.plan();before=self.snapshot()
        data=self.native_turn('get_current_plan')
        self.assertEqual(data['status'],'preview_viewed')
        self.assertEqual(self.snapshot(),before)
        data=self.native_turn('reoptimize_itinerary',{'day':2})
        self.unchanged_except(data,2)
        after=self.snapshot()
        self.assertEqual(after['request'],before['request'])
        for a,b in zip(before['result']['days'],after['result']['days']):
            self.assertEqual({x['place_id'] for x in a['activities']},{x['place_id'] for x in b['activities']})
        restored=self.native_turn('undo_last_change')
        self.assertEqual(restored['status'],'preview_updated')
        self.assertEqual(self.snapshot()['version'],after['version']+1)
        self.assertEqual(self.snapshot()['result']['days'],before['result']['days'])
        self.assertEqual(self.state()['trip_summary'][1]['places'],[a['name'][:70] for a in before['result']['days'][1]['activities'][:4]])

    def test_native_reoptimization_retains_fill_day_count_above_default(self):
        self.plan()
        repo=TripDraftRepository(self.app.state.recommendation.store)
        request=TripRequest.model_validate({**self.old['request'],'stops_per_day':1,'fill_day':True})
        self.old=repo.put(request,self.old['result'],self.old['draft_id'],self.old['version'])
        before=self.snapshot()
        data=self.native_turn('reoptimize_itinerary',{'day':2})
        self.unchanged_except(data,2)
        self.assertEqual(len(data['trip']['days'][1]['activities']),3)
        self.assertEqual(self.snapshot()['request'],before['request'])

    def test_native_propose_confirm_cancel_are_separate_actions(self):
        self.plan();before=self.snapshot();target=self.first(2)
        args={'fields':{'modification_day':2,'remove_text':target['name'],'replacement_query':'Chùa Nam Hải'}}
        data=self.native_turn('propose_itinerary_change',args)
        self.assertEqual(data['status'],'proposal_ready',data)
        self.assertEqual(self.snapshot(),before)
        data=self.native_turn('cancel_pending_change')
        self.assertEqual(data['status'],'cancelled',data)
        self.assertEqual(self.snapshot(),before)
        data=self.native_turn('confirm_pending_change')
        self.assertEqual(data['status'],'needs_clarification',data)
        self.assertEqual(self.snapshot(),before)
        self.assertEqual(self.native_turn('propose_itinerary_change',args)['status'],'proposal_ready')
        data=self.native_turn('confirm_pending_change')
        self.unchanged_except(data,2)
        self.assertEqual(self.snapshot()['version'],before['version']+1)

    @staticmethod
    def matrix(points,*args):
        n=len(points);return {'source':'ors','estimated':False,'warnings':[],
            'minutes':[[0 if i==j else 5 for j in range(n)] for i in range(n)],
            'kilometers':[[0 if i==j else 1 for j in range(n)] for i in range(n)]}

    def plan(self,required=False,duration=45):
        names=['Chùa Linh Quang','Chùa An Long','Bãi biển Mỹ Khê','Công viên Biển Đông','Chùa Hải Hội',
               'Chùa Tịnh Quang','Chùa Tâm Giác','Café Bình Minh','Bãi biển Sơn Trà','Chùa Nam Hải','Café An Nhiên']
        self.seed(*(fixtures.place(str(i),name=name,duration_minutes=duration,opening_hours='08:00-22:00') for i,name in enumerate(names)))
        req=TripRequest(user_id='u',city='Đà Nẵng',start_date='2099-12-26',days=3,preferences=['văn hóa'],
            selected_place_ids=[str(i) for i in range(9)],stops_per_day=3,fill_day=False,duration_focus=[],
            daily_window={'start':'09:00','end':'20:00'},routing_provider='ors',allow_estimated_routes=False,
            max_daily_activity_minutes=1440 if duration>45 else 480,
            required_place_ids=['0'] if required else [])
        with patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            old=DraftPlanningWorkflow(self.app.state.recommendation).create(req)
        self.assertEqual([len(d['activities']) for d in old['result']['days']],[3,3,3])
        store=ConversationStore(self.app.state.recommendation.store);conv=store.get(None,'u')
        conv.update(draft=copy.deepcopy(old['request']),draft_plan_id=old['draft_id'],active_task='trip_planning');store.save('u',conv)
        self.old=old;self.conv=conv;return old,conv

    def snapshot(self):return TripDraftRepository(self.app.state.recommendation.store).get(self.old['draft_id'],'u')
    def state(self):return ConversationStore(self.app.state.recommendation.store).get(self.conv['conversation_id'],'u')
    def first(self,day=1):return self.old['result']['days'][day-1]['activities'][0]

    def turn(self,message,fields=None,intent='replanning',**kwargs):
        decision=Understanding(intent=intent,fields=fields or {},answer=kwargs.pop('answer',''),**kwargs.pop('understanding',{}))
        self.calls=[];original=ToolRegistry.execute
        def execute(reg,name,args):self.calls.append(name);return original(reg,name,args)
        def generate(client,system,payload,schema,**kwargs):
            if schema is Understanding:return decision
            if schema is GroundedResponse:return GroundedResponse(answer='Bạn xem bản lịch đã kiểm tra bên cạnh nhé.')
            raise AssertionError('Unexpected schema')
        matrix=kwargs.pop('matrix',self.matrix)
        with patch('app.llm.client.GeminiClient.generate',autospec=True,side_effect=generate), \
             patch.object(ToolRegistry,'execute',autospec=True,side_effect=execute), \
             patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=matrix):
            response=self.client.post('/api/v1/chat',json={'user_id':'u','conversation_id':self.conv['conversation_id'],
                'message':message,'use_llm':True,'preview_only':True,**kwargs})
        self.assertEqual(response.status_code,200,response.text);return response.json()

    def unchanged_except(self,data,day):
        self.assertEqual(data['status'],'preview_updated',data)
        for before,after in zip(self.old['result']['days'],data['trip']['days']):
            if before['day']!=day:self.assertEqual(after,before)
        self.assertEqual(len(data['trip']['days']),3)

    def test_remove_named_place_and_sync_confirmed_state(self):
        self.plan();target=self.first()
        data=self.turn('Ngày 1 bỏ '+target['name'],{'modification_day':1,'remove_text':target['name']})
        self.unchanged_except(data,1)
        self.assertNotIn(target['place_id'],[a['place_id'] for a in data['trip']['days'][0]['activities']])
        self.assertEqual({k:v for k,v in self.snapshot()['request'].items() if k!='user_id'},
                         {k:v for k,v in self.state()['draft'].items() if k!='user_id'})

    def test_calendar_date_reference_maps_to_day_index(self):
        self.plan();target=self.first(2)
        data=self.turn('Ngày 27/12/2099 bỏ '+target['name'],{'modification_day':2,'remove_text':target['name']})
        self.unchanged_except(data,2)

    def test_last_day_reference(self):
        self.plan();target=self.first(3)
        data=self.turn('Ngày cuối bỏ '+target['name'],{'remove_text':target['name']})
        self.unchanged_except(data,3)

    def test_second_stop_reference(self):
        self.plan();target=self.old['result']['days'][0]['activities'][1]
        data=self.turn('Ngày 1 bỏ điểm thứ 2',{'modification_day':1,'remove_text':'điểm thứ 2'})
        self.unchanged_except(data,1);self.assertNotIn(target['place_id'],[a['place_id'] for a in data['trip']['days'][0]['activities']])

    def test_add_new_named_stop(self):
        self.plan();data=self.turn('Ngày 2 thêm Chùa Nam Hải',{'modification_day':2,'add_text':'Chùa Nam Hải'})
        self.unchanged_except(data,2);self.assertIn('9',[a['place_id'] for a in data['trip']['days'][1]['activities']])

    def test_replace_with_remove_and_add_is_atomic_not_add_only(self):
        self.plan();target=self.first()
        data=self.turn('Ngày 1 bỏ '+target['name']+' rồi thêm Chùa Nam Hải vào thay',
            {'modification_day':1,'remove_text':target['name'],'add_text':'Chùa Nam Hải'})
        self.unchanged_except(data,1)
        ids=[a['place_id'] for a in data['trip']['days'][0]['activities']]
        self.assertIn('9',ids);self.assertNotIn(target['place_id'],ids);self.assertEqual(len(ids),3)

    def test_replace_named_place(self):
        self.plan();target=self.first()
        data=self.turn('Ngày 1 thay '+target['name']+' bằng Chùa Nam Hải',
            {'modification_day':1,'remove_text':target['name'],'replacement_query':'Chùa Nam Hải'})
        self.unchanged_except(data,1);self.assertIn('9',[a['place_id'] for a in data['trip']['days'][0]['activities']])

    def test_add_followup_day_without_repeating_venue(self):
        self.plan();before=self.snapshot()
        first=self.turn('Thêm Chùa Nam Hải',{'add_text':'Chùa Nam Hải'})
        self.assertEqual(first['status'],'needs_clarification');self.assertEqual(self.snapshot(),before)
        second=self.turn('Ngày 2',{'modification_day':2},intent='provide_requirements')
        self.unchanged_except(second,2);self.assertIn('9',[a['place_id'] for a in second['trip']['days'][1]['activities']])

    def test_day_window_does_not_regenerate_other_days(self):
        self.plan();data=self.turn('Ngày 2 chỉ tham quan từ 10h đến 18h',
            {'modification_day':2,'daily_window':{'start':'10:00','end':'18:00'}},intent='trip_planning')
        self.unchanged_except(data,2)
        self.assertEqual(data['trip']['days'][1]['window'],{'start':'10:00','end':'18:00'})
        self.assertNotIn('optimize_trip',self.calls)

    def test_day_stop_cap_keeps_other_days(self):
        self.plan();data=self.turn('Ngày 2 chỉ đi 2 địa điểm',{'modification_day':2,'day_stop_limits':{2:2}})
        self.unchanged_except(data,2);self.assertEqual(len(data['trip']['days'][1]['activities']),2)

    def test_hypothetical_remove_does_not_write(self):
        self.plan();before=self.snapshot()
        data=self.turn('Nếu bỏ điểm đầu ngày 1 thì có nhẹ hơn không? Chỉ hỏi, chưa sửa.',
            {'modification_day':1,'remove_text':'điểm đầu'},intent='view_trip')
        self.assertEqual(self.snapshot(),before);self.assertEqual(self.calls,['get_current_plan'])

    def test_negated_remove_does_not_write(self):
        self.plan();before=self.snapshot()
        self.turn('Đừng bỏ điểm đầu ngày 1, tôi chỉ muốn xem lại lịch.',
            {'modification_day':1,'remove_text':'điểm đầu'},intent='view_trip')
        self.assertEqual(self.snapshot(),before);self.assertEqual(self.calls,['get_current_plan'])

    def test_two_day_edits_do_not_partially_apply(self):
        self.plan();before=self.snapshot();a=self.first();b=self.first(2)
        data=self.turn('Ngày 1 bỏ '+a['name']+', ngày 2 bỏ '+b['name'],{'modification_day':1,'remove_text':a['name']})
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before);self.assertFalse(self.calls)

    def test_global_transport_plus_local_remove_not_partially_applied(self):
        self.plan();before=self.snapshot();state=copy.deepcopy(self.state()['draft']);a=self.first()
        data=self.turn('Đổi cả chuyến sang xe đạp và ngày 1 bỏ '+a['name'],
            {'transport':'cycling','modification_day':1,'remove_text':a['name']})
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before)
        self.assertEqual(self.state()['draft'],state)

    def test_duplicate_stop_from_other_day_preserves_plan(self):
        self.plan();before=self.snapshot();a=self.first()
        data=self.turn('Ngày 2 thêm '+a['name'],{'modification_day':2,'add_text':a['name']})
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before)

    def test_unknown_venue_does_not_write(self):
        self.plan();before=self.snapshot()
        data=self.turn('Ngày 1 thêm Chùa XYZ Không Tồn Tại',{'modification_day':1,'add_text':'Chùa XYZ Không Tồn Tại'})
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before)

    def test_impossible_window_and_timeout_keep_valid_plan(self):
        self.plan();before=self.snapshot()
        data=self.turn('Ngày 1 chỉ tham quan 9h-9h10',{'modification_day':1,'day_windows':{1:{'start':'09:00','end':'09:10'}}})
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before)
        data=self.turn('Ngày 1 bỏ '+self.first()['name'],{'modification_day':1,'remove_text':self.first()['name']},matrix=TimeoutError('routing timeout'))
        self.assertEqual(data['status'],'temporarily_unavailable');self.assertEqual(self.snapshot(),before)

    def test_shorter_window_can_omit_optional_stops_and_reports_them(self):
        self.plan(duration=180)
        data=self.turn('Ngày 2 tôi chỉ muốn tham quan từ 9h đến 18h.',
            {'modification_day':2,'day_windows':{2:{'start':'09:00','end':'18:00'}}})
        self.unchanged_except(data,2)
        activities=data['trip']['days'][1]['activities']
        self.assertGreater(len(activities),0);self.assertLess(len(activities),3)
        self.assertTrue(data['trip']['last_edit']['omitted_optional_places'])
        for name in data['trip']['last_edit']['omitted_optional_places']:self.assertIn(name,data['message'])
        for a in activities:self.assertLessEqual(a['end_time'][11:16],'18:00')

    def test_shorter_window_keep_all_does_not_drop_stops(self):
        self.plan();before=self.snapshot()
        data=self.turn('Ngày 2 từ 9h đến 10h30 nhưng giữ nguyên tất cả địa điểm',
            {'modification_day':2,'day_windows':{2:{'start':'09:00','end':'10:30'}}})
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before)

    def test_shorter_window_keeps_explicit_required_stop(self):
        self.plan(required=True)
        data=self.turn('Ngày 1 chỉ tham quan từ 9h đến 10h30',
            {'modification_day':1,'day_windows':{1:{'start':'09:00','end':'10:30'}}})
        self.unchanged_except(data,1)
        self.assertIn('0',[a['place_id'] for a in data['trip']['days'][0]['activities']])

    def test_proposed_replacement_is_readonly_until_confirmed(self):
        self.plan();before=self.snapshot();target=self.first(2)
        data=self.turn('Đề xuất thay '+target['name']+' bằng một điểm tâm linh, chưa áp dụng nhé.',
            {'modification_day':2,'remove_text':target['name'],'replacement_query':'tâm linh'})
        self.assertEqual(data['status'],'proposal_ready',data)
        self.assertEqual(self.snapshot(),before);self.assertNotIn('modify_itinerary',self.calls)
        proposal=self.state()['edit_proposal'];self.assertIn(proposal['new_name'],data['message'])
        self.assertEqual(proposal['new_name'],'Chùa Nam Hải')
        data=self.turn('Đồng ý áp dụng phương án đó.')
        self.unchanged_except(data,2);self.assertEqual(self.calls.count('modify_itinerary'),1)
        ids=[a['place_id'] for a in data['trip']['days'][1]['activities']]
        self.assertNotIn(target['place_id'],ids);self.assertIn(proposal['edit']['add_place_ids'][0],ids)
        self.assertNotIn('edit_proposal',self.state())

    def test_confirmation_of_stale_proposal_does_not_change_plan(self):
        self.plan();target=self.first(2)
        self.turn('Đề xuất thay '+target['name']+' bằng điểm tâm linh, chưa áp dụng.',
            {'modification_day':2,'remove_text':target['name'],'replacement_query':'tâm linh'})
        self.turn('Ngày 1 bỏ '+self.first()['name'],{'modification_day':1,'remove_text':self.first()['name']})
        before=self.snapshot();data=self.turn('Đồng ý áp dụng phương án đó.')
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before)
        self.assertNotIn('modify_itinerary',self.calls)

    def test_confirm_without_proposal_does_not_edit(self):
        self.plan();before=self.snapshot();data=self.turn('Đồng ý áp dụng phương án đó.')
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before)
        self.assertNotIn('modify_itinerary',self.calls)

    def test_proposal_without_eligible_candidate_keeps_plan(self):
        self.plan();before=self.snapshot();target=self.first(2)
        with patch('app.modules.trip_planner.itinerary_optimizer.PlanningEngine.candidates',return_value=[]):
            data=self.turn('Đề xuất thay '+target['name']+' bằng điểm tâm linh, chưa áp dụng.',
                {'modification_day':2,'remove_text':target['name'],'replacement_query':'tâm linh'})
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before)
        self.assertNotIn('edit_proposal',self.state());self.assertNotIn('modify_itinerary',self.calls)

    def test_saved_snapshot_unchanged_by_preview_edit(self):
        self.plan();repo=DemoTripRepository(self.app.state.recommendation.store)
        saved=repo.save('u',self.old['draft_id'],1,'Chuyến đi test');target=self.first()
        changed=self.turn('Ngày 1 bỏ '+target['name'],{'modification_day':1,'remove_text':target['name']})
        self.unchanged_except(changed,1);self.assertEqual(repo.get(saved['id'],'u'),saved)

    def test_stale_version_does_not_write(self):
        self.plan();before=self.snapshot()
        data=self.turn('Ngày 1 bỏ '+self.first()['name'],{'modification_day':1,'remove_text':self.first()['name']},expected_version=99)
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before);self.assertFalse(self.calls)

    def test_replacement_already_in_plan_is_not_silent_removal(self):
        self.plan();before=self.snapshot();a=self.first();b=self.old['result']['days'][0]['activities'][1]
        data=self.turn('Ngày 1 thay '+a['name']+' bằng '+b['name'],{'modification_day':1,'remove_text':a['name'],'replacement_query':b['name']})
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before)

    def test_semantic_replacement_without_eligible_new_stop_keeps_original(self):
        self.plan();self.seed(fixtures.place('9',name='Chùa Nam Hải',active=False),fixtures.place('10',name='Café An Nhiên',active=False))
        before=self.snapshot();a=self.first()
        data=self.turn('Ngày 1 thay '+a['name']+' bằng một điểm tham quan khác',{'modification_day':1,'remove_text':a['name'],'replacement_query':'một điểm tham quan khác'})
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before)

    def test_semantic_replacement_can_use_catalog_outside_original_selection(self):
        self.plan();a=self.first()
        data=self.turn('Ngày 1 thay '+a['name']+' bằng một điểm khác',{'modification_day':1,'remove_text':a['name'],'replacement_query':'một điểm khác'})
        self.unchanged_except(data,1)
        ids={p['place_id'] for p in data['trip']['days'][0]['activities']}
        self.assertEqual(len(ids),3);self.assertNotIn(a['place_id'],ids);self.assertTrue(ids & {'9','10'})

    def test_required_place_conflict_is_not_silently_relaxed(self):
        self.plan(required=True);before=self.snapshot()
        data=self.turn('Không đi chùa nữa nhưng giữ điểm bắt buộc',{'excluded_preferences':['chùa']},intent='trip_planning')
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before)

    def test_calendar_date_outside_trip_does_not_use_guessed_day(self):
        self.plan();before=self.snapshot();a=self.first()
        data=self.turn('Ngày 30/12/2099 bỏ '+a['name'],{'modification_day':1,'remove_text':a['name']})
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before);self.assertFalse(self.calls)

    def test_pending_edit_does_not_cross_external_preview_version(self):
        from app.modules.trip_planner.schemas import DayEdit
        self.plan();self.turn('Thêm Chùa Nam Hải',{'add_text':'Chùa Nam Hải'})
        with patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            DraftPlanningWorkflow(self.app.state.recommendation).edit(self.old['draft_id'],'u',1,
                DayEdit(user_id='u',expected_version=1,remove_place_ids=[self.first()['place_id']]))
        before=self.snapshot();data=self.turn('Ngày 2',{'modification_day':2},intent='provide_requirements')
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before);self.assertFalse(self.calls)

    def test_early_clarification_appends_turn_without_overwriting_previous_reply(self):
        self.plan();self.turn('Xem lại lịch',intent='view_trip')
        history=copy.deepcopy(self.state()['messages']);message='Ngày 30/12/2099 bỏ '+self.first()['name']
        data=self.turn(message,{'modification_day':1,'remove_text':self.first()['name']})
        after=self.state()['messages']
        self.assertEqual(after[:len(history)],history)
        self.assertEqual(after[-2],{'role':'user','text':message})
        self.assertEqual(after[-1]['text'],data['message'])

    def test_explicit_departure_change_is_not_misread_as_local_day_reference(self):
        self.plan();before=self.snapshot()
        data=self.turn('Đổi ngày khởi hành cả chuyến sang 30/12/2099',{'start_date':'2099-12-30'},intent='trip_planning')
        self.assertEqual(data['status'],'preview_created',data)
        self.assertEqual(data['trip']['start_date'],'2099-12-30');self.assertEqual(len(data['trip']['days']),3)
        self.assertEqual(self.snapshot(),before)

    def test_protected_days_are_constraints_not_extra_edit_targets(self):
        self.plan();target=self.first()
        data=self.turn('Ngày 1 bỏ '+target['name']+', giữ nguyên ngày 2 và không sửa ngày 3',
            {'modification_day':1,'remove_text':target['name']})
        self.unchanged_except(data,1)

    def test_pure_remove_ignores_unrelated_non_latin_names(self):
        self.plan();self.seed(fixtures.place('foreign-a',name='東京'),fixtures.place('foreign-b',name='海鮮'))
        target=self.first()
        data=self.turn('Hãy bỏ điểm đầu tiên ngày 1, giữ nguyên ngày 2 và không sửa ngày 3.',
            {'modification_day':1,'remove_text':'điểm đầu tiên'})
        self.unchanged_except(data,1)
        self.assertNotIn(target['place_id'],[a['place_id'] for a in data['trip']['days'][0]['activities']])

    def test_blank_replacement_is_removal_not_replacement(self):
        self.plan();target=self.first()
        data=self.turn('Ngày 1 bỏ '+target['name'],{'modification_day':1,'remove_text':target['name'],'replacement_query':'   '})
        self.unchanged_except(data,1)

    def test_explicit_add_survives_model_using_required_names_instead_of_add_text(self):
        self.plan();before=self.snapshot()
        first=self.turn('Thêm Chùa Nam Hải vào lịch.',{'required_place_names':['Chùa Nam Hải']})
        self.assertEqual(first['status'],'needs_clarification');self.assertEqual(self.snapshot(),before)
        self.assertEqual(self.state().get('pending_edit',{}).get('add_text'),'chua nam hai')
        changed=self.turn('Ngày 2',{'modification_day':2},intent='provide_requirements')
        self.unchanged_except(changed,2);self.assertIn('9',[a['place_id'] for a in changed['trip']['days'][1]['activities']])

    def test_infeasible_window_is_not_reported_as_version_conflict(self):
        self.plan();before=self.snapshot()
        data=self.turn('Ngày 2 chỉ tham quan từ 9h đến 9h10, giữ nguyên các điểm',
            {'modification_day':2,'day_windows':{2:{'start':'09:00','end':'09:10'}}})
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before)
        self.assertNotIn('Lịch đã có thay đổi',data['message']);self.assertNotIn('bản mới nhất',data['message'])

    def test_old_uncommitted_blocker_does_not_poison_next_edit(self):
        self.plan();store=ConversationStore(self.app.state.recommendation.store);conv=self.state()
        conv['draft']['unresolved_constraints']=['Ngày 2 chỉ tham quan 9h-9h10 và giữ tất cả địa điểm']
        store.save('u',conv);target=self.first()
        data=self.turn('Ngày 1 bỏ '+target['name'],{'modification_day':1,'remove_text':target['name']})
        self.unchanged_except(data,1);self.assertEqual(self.state()['draft']['unresolved_constraints'],[])

    def test_unsupported_failed_edit_keeps_canonical_requirements(self):
        self.plan();before=self.snapshot();message='Ngày 2 chỉ tham quan 9h-9h10 nhưng giữ nguyên mọi địa điểm'
        data=self.turn(message,{'modification_day':2,'day_windows':{2:{'start':'09:00','end':'09:10'}},'unresolved_constraints':[message]})
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.snapshot(),before)
        self.assertEqual({k:v for k,v in self.state()['draft'].items() if k!='user_id'},
                         {k:v for k,v in before['request'].items() if k!='user_id'})

    def test_llm_sees_active_plan_not_blocker_from_a_rejected_edit(self):
        from app.workflows.chat_workflow import ChatWorkflow,UnifiedChatRequest
        self.plan();store=ConversationStore(self.app.state.recommendation.store);conv=self.state()
        conv['draft']['unresolved_constraints']=['A rejected change, not part of the active itinerary'];store.save('u',conv)
        with patch('app.agents.chat_understanding.GeminiClient.generate',return_value=Understanding(intent='view_trip')) as llm:
            ChatWorkflow(self.app.state.recommendation)._run(UnifiedChatRequest(user_id='u',conversation_id=self.conv['conversation_id'],message='Xem lại lịch',preview_only=True,use_llm=True))
        payload=json.loads(llm.call_args.args[1]);self.assertEqual(payload['requirements']['unresolved_constraints'],[])

    def test_remove_does_not_execute_unrequested_replacement_from_model(self):
        self.plan();target=self.first()
        data=self.turn('Ngày 1 bỏ '+target['name'],{'modification_day':1,'remove_text':target['name'],'replacement_query':'Chùa Nam Hải'})
        self.unchanged_except(data,1)
        ids=[a['place_id'] for a in data['trip']['days'][0]['activities']]
        self.assertEqual(len(ids),2);self.assertNotIn('9',ids)
