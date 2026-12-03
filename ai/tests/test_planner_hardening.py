import copy,json,sqlite3,threading,unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
from tests import test_recommendation as fixtures
from app.agents.chat_understanding import Understanding
from app.workflows.chat_workflow import ChatWorkflow,UnifiedChatRequest
from app.workflows.draft_planning_workflow import DraftPlanningWorkflow
from app.modules.trip_planner.schemas import TripRequest,DayEdit
from app.modules.trip_planner.edit_references import find_targets,resolve_fields
from app.modules.trip_planner.output_validation import assert_plan_valid
from app.memory.conversation_store import ConversationStore
from app.memory.chat_execution import ChatExecution
from app.core.exceptions import Conflict

class PlannerHardeningTests(unittest.TestCase):
    setUp=fixtures.APITests.setUp
    tearDown=fixtures.APITests.tearDown
    seed=fixtures.APITests.seed
    def plan(self):
        self.seed(*(fixtures.place(str(i),name=['Công viên biển Hà Khê','Công viên Bãi biển Mỹ Khê','Chùa Linh Ứng','Bãi biển Bắc','Cà phê Bình Minh','Cầu Sông Hàn'][i],duration_minutes=45,opening_hours='08:00-20:00') for i in range(6)))
        self.workflow=DraftPlanningWorkflow(self.app.state.recommendation)
        self.req=TripRequest(user_id='u',city='Đà Nẵng',start_date='2099-12-26',days=2,preferences=['biển'],selected_place_ids=[str(i) for i in range(6)],stops_per_day=3,allow_estimated_routes=True)
        old=self.workflow.create(self.req)
        memory=ConversationStore(self.app.state.recommendation.store);conv=memory.get(None,'u');conv.update(draft=old['request'],draft_plan_id=old['draft_id'],active_task='trip_planning');memory.save('u',conv)
        return old,conv
    def turn(self,conv,message,**kwargs):
        return self.client.post('/api/v1/chat',json={'user_id':'u','conversation_id':conv['conversation_id'],'preview_only':True,'intent':'replanning','message':message,**kwargs}).json()

    def test_edit_pending_reply_names_actual_place_without_repeating_verb(self):
        old,conv=self.plan();target=old['result']['days'][0]['activities'][0]
        first=self.turn(conv,'Ngày một bỏ địa điểm không tồn tại')
        self.assertEqual(first['status'],'needs_clarification')
        second=self.turn(conv,'Ngày 1 '+target['name'])
        self.assertEqual(second['status'],'preview_updated',second)
        self.assertNotIn(target['place_id'],[a['place_id'] for a in second['trip']['days'][0]['activities']])
        self.assertEqual(second['trip']['days'][1],old['result']['days'][1])

    def test_named_focus_replaces_pending_remove_without_deleting_place(self):
        old,conv=self.plan();target=old['result']['days'][0]['activities'][0]
        self.turn(conv,'Ngày 1 bỏ tên chưa rõ')
        updated=self.turn(conv,'Tôi muốn dành nhiều thời gian hơn cho '+target['name'])
        self.assertEqual(updated['status'],'preview_updated',updated)
        self.assertEqual({a['place_id'] for a in updated['trip']['days'][0]['activities']},{a['place_id'] for a in old['result']['days'][0]['activities']})
        self.assertEqual(updated['trip']['days'][1],old['result']['days'][1])
        self.assertNotIn('pending_edit',ConversationStore(self.app.state.recommendation.store).get(conv['conversation_id'],'u'))

    def test_last_place_reference_is_resolved_within_requested_day(self):
        old,conv=self.plan();target=old['result']['days'][1]['activities'][-1]
        updated=self.turn(conv,'Ngày 2 bỏ chỗ cuối cùng')
        self.assertEqual(updated['status'],'preview_updated',updated)
        self.assertNotIn(target['place_id'],[a['place_id'] for a in updated['trip']['days'][1]['activities']])
        self.assertEqual(updated['trip']['days'][0],old['result']['days'][0])

    def test_explicit_remove_last_is_not_misrouted_as_view_by_llm(self):
        old,conv=self.plan();target=old['result']['days'][1]['activities'][-1]
        with patch('app.llm.client.GeminiClient.generate',return_value=Understanding(intent='view_trip')):
            data=self.client.post('/api/v1/chat',json={'user_id':'u','conversation_id':conv['conversation_id'],'preview_only':True,'use_llm':True,'message':'Bỏ điểm cuối cùng của ngày thứ hai'}).json()
        self.assertEqual(data['status'],'preview_updated',data)
        self.assertNotIn(target['place_id'],[a['place_id'] for a in data['trip']['days'][1]['activities']])
        self.assertEqual(data['trip']['days'][0],old['result']['days'][0])

    def test_cancel_keeps_plan_and_clears_pending_edit(self):
        old,conv=self.plan();self.turn(conv,'Bỏ một điểm không có')
        data=self.turn(conv,'Thôi hủy thao tác',intent='cancel_action')
        self.assertEqual(data['status'],'cancelled')
        self.assertEqual(self.workflow.repo.get(old['draft_id'],'u')['result'],old['result'])
        self.assertNotIn('pending_edit',ConversationStore(self.app.state.recommendation.store).get(conv['conversation_id'],'u'))

    def test_view_does_not_mutate_version(self):
        old,conv=self.plan();data=self.turn(conv,'Xem lại lịch',intent='view_trip')
        self.assertEqual(data['status'],'preview_viewed')
        self.assertEqual(data['trip']['version'],old['version'])

    def test_restore_last_preview_edit_creates_new_version_with_prior_days(self):
        old,conv=self.plan();target=old['result']['days'][0]['activities'][0]
        edited=self.turn(conv,'Ngày 1 bỏ '+target['name'])
        self.assertEqual(edited['status'],'preview_updated',edited)
        restored=self.turn(conv,'Quay lại bản lịch trước',intent='restore_trip',expected_version=edited['trip']['version'])
        self.assertEqual(restored['status'],'preview_updated',restored)
        self.assertEqual(restored['trip']['days'],old['result']['days'])
        self.assertEqual(restored['trip']['version'],3)

    def test_failed_edit_keeps_last_valid_preview_and_history(self):
        old,conv=self.plan()
        with patch('app.modules.trip_planner.itinerary_optimizer.PlanningEngine.edit',side_effect=Conflict('infeasible')):
            data=self.turn(conv,'Ngày 1 bỏ '+old['result']['days'][0]['activities'][0]['name'])
        self.assertEqual(data['status'],'needs_clarification')
        self.assertEqual(self.workflow.repo.get(old['draft_id'],'u'),old)

    def test_other_owner_cannot_restore_or_read_preview(self):
        old,conv=self.plan()
        for intent in ('view_trip','restore_trip'):
            data=self.client.post('/api/v1/chat',json={'user_id':'attacker','draft_id':old['draft_id'],'message':'view','intent':intent}).json()
            self.assertNotIn('trip',data)
            self.assertEqual(data['status'],'needs_clarification')

    def test_conversation_compare_and_swap_rejects_lost_update(self):
        memory=ConversationStore(self.app.state.recommendation.store);conv=memory.get(None,'u');memory.save('u',conv)
        one=memory.get(conv['conversation_id'],'u');two=memory.get(conv['conversation_id'],'u')
        one['draft']={'days':2};memory.save('u',one)
        two['draft']={'days':9}
        with self.assertRaises(Conflict):memory.save('u',two)
        self.assertEqual(memory.get(conv['conversation_id'],'u')['draft'],{'days':2})

    def test_duplicate_request_replays_without_executing_again(self):
        body=UnifiedChatRequest(user_id='u',message='create',request_id='request-1')
        with patch.object(ChatWorkflow,'_execute',return_value={'status':'answered','message':'ok'}) as run:
            one=ChatWorkflow(self.app.state.recommendation).run(body);two=ChatWorkflow(self.app.state.recommendation).run(body)
        self.assertEqual(one,two);self.assertEqual(run.call_count,1)

    def test_request_id_cannot_be_reused_for_different_message(self):
        service=ChatWorkflow(self.app.state.recommendation)
        with patch.object(ChatWorkflow,'_execute',return_value={'status':'answered','message':'ok'}) as run:
            service.run(UnifiedChatRequest(user_id='u',message='first',request_id='same'))
            result=service.run(UnifiedChatRequest(user_id='u',message='different',request_id='same'))
        self.assertEqual(result['status'],'needs_clarification');self.assertEqual(run.call_count,1)

    def test_concurrent_turns_for_same_conversation_cannot_both_execute(self):
        body=UnifiedChatRequest(user_id='u',conversation_id='conv',message='edit')
        started=threading.Event();release=threading.Event();execution=ChatExecution(self.app.state.recommendation.store)
        def action():started.set();release.wait(5);return {'status':'answered'}
        with ThreadPoolExecutor(max_workers=1) as pool:
            job=pool.submit(execution.run,body,action);self.assertTrue(started.wait(3))
            try:
                with self.assertRaises(Conflict):execution.run(body,lambda:self.fail('Must not execute concurrently'))
            finally:release.set()
            self.assertEqual(job.result(3)['status'],'answered')

    def test_database_fault_is_sanitized(self):
        with patch.object(self.app.state.recommendation.store,'connection',side_effect=sqlite3.OperationalError('PRIVATE_SQL_SECRET')):
            result=ChatWorkflow(self.app.state.recommendation).run(UnifiedChatRequest(user_id='u',message='hello'))
        self.assertEqual(result['status'],'temporarily_unavailable');self.assertNotIn('PRIVATE_SQL_SECRET',json.dumps(result))

    def test_conversation_long_history_is_bounded_without_losing_requirements(self):
        memory=ConversationStore(self.app.state.recommendation.store);conv=memory.get(None,'u');conv['draft']={'city':'Đà Nẵng','days':3}
        conv['messages']=[{'role':'user','text':str(i)} for i in range(55)];memory.save('u',conv)
        saved=memory.get(conv['conversation_id'],'u');self.assertEqual(len(saved['messages']),40);self.assertEqual(saved['draft'],conv['draft'])

    def test_ambiguous_similar_venue_names_are_not_fuzzily_deleted(self):
        days=[{'day':1,'activities':[{'place_id':'a','name':'Công viên biển Hà Khê'},{'place_id':'b','name':'Công viên biển Mỹ Khê'}]}]
        self.assertEqual(len(find_targets('Công viên biển',days)),2)
        self.assertEqual(find_targets('Côn viên biển Hà Khê',days)[0][1],'a')

    def test_invalid_output_is_rejected_before_overwriting_valid_preview(self):
        old,conv=self.plan();bad=copy.deepcopy(old['result']);bad['days'][0]['activities'][0]['end_time']=bad['days'][0]['activities'][0]['start_time']
        with self.assertRaises(ValueError):self.workflow.repo.put(self.req,bad,old['draft_id'],old['version'])
        self.assertEqual(self.workflow.repo.get(old['draft_id'],'u'),old)

    def test_oversized_chat_is_rejected_by_api_schema(self):
        response=self.client.post('/api/v1/chat',json={'user_id':'u','message':'x'*4001})
        self.assertEqual(response.status_code,422)

    def test_output_gate_rejects_wrong_city_date_transport_and_duplicate_places(self):
        old,_=self.plan()
        mutations=[lambda p:p.update(city='Huế'),lambda p:p.update(start_date='2099-12-27'),lambda p:p['routing'].update(transport='walking'),lambda p:p['days'][1].update(date='2099-12-26'),lambda p:p['days'][1]['activities'].append(copy.deepcopy(p['days'][0]['activities'][0]))]
        for mutation in mutations:
            invalid=copy.deepcopy(old['result']);mutation(invalid)
            with self.subTest(mutation=mutations.index(mutation)),self.assertRaises(ValueError):assert_plan_valid(self.app.state.recommendation.store,self.req,invalid)

    def test_negative_days_and_invalid_calendar_date_do_not_execute_tools(self):
        for message in ('Lập lịch Đà Nẵng -3 ngày','Lập lịch Đà Nẵng ngày 31/02/2099'):
            with self.subTest(message=message),patch('app.tools.tool_registry.ToolRegistry.execute') as tool:
                data=self.client.post('/api/v1/chat',json={'user_id':'u','message':message,'preview_only':True}).json()
                self.assertEqual(data['status'],'needs_clarification');tool.assert_not_called()

    def test_tool_budget_stops_repeated_write_without_second_execution(self):
        from app.llm.telemetry import tool_budget,tool_call
        with tool_budget():
            tool_call('update_trip',{'day':1})
            with self.assertRaises(Conflict):tool_call('update_trip',{'day':1})

    def test_user_rate_limit_rejects_spam_before_tool_execution(self):
        import os
        with patch.dict(os.environ,{'CHAT_REQUESTS_PER_MINUTE':'2'}),patch('app.tools.tool_registry.ToolRegistry.execute') as tool:
            for _ in range(2):
                result=ChatWorkflow(self.app.state.recommendation).run(UnifiedChatRequest(user_id='u',message='1+1'))
                self.assertEqual(result['guardrails']['decision'],'BLOCK')
                self.assertEqual(result['status'],'out_of_scope')
            rejected=ChatWorkflow(self.app.state.recommendation).run(UnifiedChatRequest(user_id='u',message='1+1'))
        self.assertEqual(rejected['status'],'needs_clarification');tool.assert_not_called()

    def test_two_conversations_same_user_have_independent_requirement_state(self):
        memory=ConversationStore(self.app.state.recommendation.store)
        first=memory.get(None,'u');second=memory.get(None,'u')
        first['draft']={'city':'Đà Nẵng'};second['draft']={'city':'Hội An'}
        memory.save('u',first);memory.save('u',second)
        self.assertEqual(memory.get(first['conversation_id'],'u')['draft']['city'],'Đà Nẵng')
        self.assertEqual(memory.get(second['conversation_id'],'u')['draft']['city'],'Hội An')

    def test_randomized_schedule_properties_against_independent_validator(self):
        import random
        self.seed(*(fixtures.place(str(i),duration_minutes=30,opening_hours='08:00-20:00',latitude=16+i*.001,longitude=108+i*.001) for i in range(9)))
        rng=random.Random(20261203)
        for index in range(12):
            days=rng.choice([1,2,3]);start=rng.choice(['08:00','09:00','10:00']);transport=rng.choice(['walking','cycling','driving'])
            request=TripRequest(user_id='u',city='Đà Nẵng',start_date='2099-12-30',days=days,stops_per_day=2,transport=transport,daily_window={'start':start,'end':'18:00'},selected_place_ids=[str(i) for i in range(days*2)])
            result=DraftPlanningWorkflow(self.app.state.recommendation).create(request)['result']
            with self.subTest(index=index):
                assert_plan_valid(self.app.state.recommendation.store,request,result)
                self.assertEqual(len({a['place_id'] for d in result['days'] for a in d['activities']}),days*2)

    def test_lunch_pause_is_not_double_counted_by_output_gate(self):
        self.seed(fixtures.place('a',name='Morning',duration_minutes=180,opening_hours='09:00-20:00'),fixtures.place('b',name='Lunch',place_type='Restaurant',duration_minutes=60,opening_hours='09:00-20:00'),fixtures.place('c',name='Afternoon',duration_minutes=240,opening_hours='09:00-20:00'))
        req=TripRequest(user_id='u',city='Đà Nẵng',start_date='2099-12-26',days=1,fill_day=True,selected_place_ids=['a','b','c'],required_place_ids=['a','b','c'],stops_per_day=3,daily_window={'start':'09:00','end':'18:00'},max_daily_activity_minutes=480)
        def matrix(points,*args):
            n=len(points)
            return {'source':'fixture','estimated':False,'warnings':[],'minutes':[[0 if i==j else 5 for j in range(n)] for i in range(n)],'kilometers':[[0 if i==j else 1 for j in range(n)] for i in range(n)]}
        from app.modules.trip_planner.schedule_validator import schedule_route
        from app.modules.trip_planner.itinerary_formatter import format_plan
        candidates=[{'place':json.loads(self.app.state.recommendation.store.place(pid)['data']),'score':1,'required':True} for pid in ('a','b','c')]
        routes=matrix(candidates)
        day=schedule_route([0,1,2],1,req,candidates,routes,None)
        self.assertIsNotNone(day)
        result=format_plan(req,[day],routes)
        assert_plan_valid(self.app.state.recommendation.store,req,result)
        self.assertGreater(sum(a['duration_minutes']+a['travel_time_from_previous'] for a in day['activities']),480)
        self.assertLessEqual(day['total_activity_minutes'],480)
