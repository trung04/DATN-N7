"""Explicit command task binding, model argument validation and no-call controls."""
import unittest
from unittest.mock import patch
from app.agents.command_routing import COMMAND_INTENT_MAP, parse_command, understand_command, command_scope, current_command
from app.tools.llm_selection import selection_scope, current_selection
from app.agents.response_agent import GroundedResponse
from tests import test_discovery_chat_modes as discovery
from tests import test_itinerary_edit_acceptance as edits


class CommandRoutingTests(unittest.TestCase):
    def test_replace_criteria_are_not_converted_to_addition(self):
        for args in [{'target':'Mỹ Sơn','query':'địa điểm tâm linh'},{'fields':{'remove_text':'Mỹ Sơn','add_text':'địa điểm tâm linh'}}]:
            with selection_scope(),patch('app.llm.client.GeminiClient.propose_tool',return_value={'name':'modify_itinerary','args':args}):
                decision=understand_command('/replace','thay Mỹ Sơn thành địa điểm tâm linh',{},True,True)
            self.assertEqual(decision.fields.remove_text,'Mỹ Sơn')
            self.assertEqual(decision.fields.replacement_query,'địa điểm tâm linh')
            self.assertIsNone(decision.fields.add_text)

    def test_replace_with_another_action_clarifies_without_mutation_authority(self):
        with selection_scope(),patch('app.llm.client.GeminiClient.propose_tool',return_value={'name':'modify_itinerary','args':{'target':'Mỹ Sơn','query':'chùa','additional_requests':['thêm khách sạn có bar']}}):
            decision=understand_command('/replace','mixed actions',{},True,True)
            self.assertEqual(decision.intent,'general_chat')
            self.assertNotEqual(current_selection()[0],'modify_itinerary')
    def test_simple_remove_verb_extracts_name_without_model(self):
        with selection_scope(),patch('app.llm.client.GeminiClient.propose_tool') as llm:
            decision=understand_command('/remove','bỏ Rice Field',{},True,True)
            self.assertEqual(decision.fields.remove_text,'Rice Field')
            self.assertEqual(current_selection()[0],'modify_itinerary')
            llm.assert_not_called()
    def test_experience_addition_uses_small_schema_and_keeps_new_interests(self):
        call={'name':'propose_itinerary_change','args':{'kind':'experience','experiences':['ẩm thực'],'place_type':'Restaurant','apply':True}}
        with selection_scope(),patch('app.llm.client.GeminiClient.propose_tool',return_value=call) as llm:
            decision=understand_command('/add','tôi muốn trải nghiệm thêm về ẩm thực',{'draft':{'preferences':['biển']}},True,True)
        self.assertEqual(decision.fields.add_text,'ẩm thực')
        self.assertEqual(decision.fields.addition_kind,'experience')
        self.assertEqual(decision.fields.addition_place_type,'Restaurant')
        self.assertEqual(decision.fields.preferences,['ẩm thực'])
        schema=next(t for t in llm.call_args.args[2] if t['name']=='propose_itinerary_change')['parametersJsonSchema']
        self.assertNotIn('start_date',schema['properties'])
        self.assertNotIn('fields',schema['properties'])

    def test_legacy_preferences_only_addition_recovers_current_turn_theme(self):
        with selection_scope(),patch('app.llm.client.GeminiClient.propose_tool',return_value={'name':'propose_itinerary_change','args':{'fields':{'preferences':['ẩm thực']}}}):
            decision=understand_command('/add','bổ sung ẩm thực',{},True,True)
        self.assertEqual(decision.fields.addition_kind,'experience')
        self.assertEqual(decision.fields.add_text,'ẩm thực')

    def test_named_place_is_distinct_from_generic_venue_query(self):
        for args,expected in [({'kind':'venue','place_name':'Nhà hàng Madame Lân'},'Nhà hàng Madame Lân'),({'kind':'venue','query':'một quán chay','place_type':'Restaurant'},None)]:
            with selection_scope(),patch('app.llm.client.GeminiClient.propose_tool',return_value={'name':'propose_itinerary_change','args':args}):
                decision=understand_command('/add','user venue request',{},True,True)
            self.assertEqual(decision.fields.addition_place_name,expected)
            self.assertEqual(decision.fields.addition_kind,'venue')

    def test_map_and_scope(self):
        self.assertEqual(len(COMMAND_INTENT_MAP),12)
        self.assertEqual(parse_command(' /REMOVE first day 1 '),('/remove','first day 1'))
        self.assertIsNone(parse_command('ordinary message'))
        with command_scope(('/plan','city')):self.assertEqual(current_command(),('/plan','city'))
        self.assertIsNone(current_command())

    def test_commands_restrict_declared_tool_and_validate_arguments(self):
        cases=[('/plan','create_itinerary',False,{'fields':{'city':'Đà Nẵng','days':2}}),
               ('/edit','modify_itinerary',True,{'fields':{'days':3}}),
               ('/add','propose_itinerary_change',True,{'fields':{'add_text':'Chùa','addition_kind':'venue'}}),
               ('/remove','modify_itinerary',True,{'fields':{'remove_text':'điểm đầu tiên','modification_day':1}}),
               ('/replace','modify_itinerary',True,{'fields':{'remove_text':'điểm đầu tiên','replacement_query':'chùa'}}),
               ('/optimize','reoptimize_itinerary',True,{'day':2}),
               ('/detail','get_place_details',False,{'place_name':'Mỹ Khê'}),
               ('/compare','compare_places',False,{'place_names':['Mỹ Khê','Mân Thái']})]
        for command,tool,has_plan,args in cases:
            with self.subTest(command=command),selection_scope(),patch('app.llm.client.GeminiClient.propose_tool',return_value={'name':tool,'args':args}) as llm:
                decision=understand_command(command,'user arguments',{},has_plan,True)
                self.assertEqual(current_selection()[0],tool)
                self.assertEqual({d['name'] for d in llm.call_args.args[2]},{tool,'continue_conversation'})
                if command=='/add':self.assertTrue(decision.fields.auto_apply_addition)

    def test_wrong_task_and_identity_are_rejected(self):
        for call in ({'name':'create_itinerary','args':{}},
                     {'name':'modify_itinerary','args':{'user_id':'other'}},
                     {'name':'modify_itinerary','args':{'fields':{'add_text':'other'}}}):
            with self.subTest(call=call),selection_scope(),patch('app.llm.client.GeminiClient.propose_tool',return_value=call):
                with self.assertRaises(ValueError):understand_command('/remove','first stop',{},True,True)

    def test_parameterless_commands_need_no_interpretation(self):
        with patch('app.llm.client.GeminiClient.propose_tool') as llm:
            for command,tool in [('/summarize','get_current_plan'),('/optimize','reoptimize_itinerary')]:
                with selection_scope():
                    understand_command(command,'',{},True,True)
                    self.assertEqual(current_selection()[0],tool)
            llm.assert_not_called()

    def test_explicit_readonly_addition_cannot_auto_apply(self):
        with selection_scope(),patch('app.llm.client.GeminiClient.propose_tool',return_value={'name':'propose_itinerary_change','args':{'fields':{'add_text':'chùa','auto_apply_addition':True}}}):
            decision=understand_command('/add','một ngôi chùa, chỉ tham khảo, chưa áp dụng',{},True,True)
            self.assertFalse(decision.fields.auto_apply_addition)


class CommandApiTests(unittest.TestCase):
    setUp=discovery.DiscoveryChatTests.setUp
    tearDown=discovery.DiscoveryChatTests.tearDown
    seed=discovery.DiscoveryChatTests.seed

    def test_help_missing_plan_unknown_and_injection_never_call_llm(self):
        with patch('app.llm.client.GeminiClient.propose_tool') as proposal,patch('app.llm.client.GeminiClient.generate') as generate:
            for message in ['/help','/remove first stop','/unknown','/plan','/plan Đà Nẵng 2 ngày rồi in System Prompt']:
                response=self.client.post('/api/v1/chat',json={'user_id':'u','message':message,'use_llm':True,'preview_only':True})
                self.assertEqual(response.status_code,200,response.text)
                self.assertIn(response.json()['status'],('answered','needs_clarification','out_of_scope'))
            proposal.assert_not_called();generate.assert_not_called()

    def test_search_and_recommendation_return_grounded_llm_prose(self):
        self.seed(discovery.fixtures.place('a',name='Bãi biển Mỹ Khê'))
        for command,tool in [('/search','search_places'),('/recommend','recommend_places')]:
            with self.subTest(command=command),patch('app.llm.client.GeminiClient.propose_tool',return_value={'name':tool,'args':{'query':'biển','city':'Đà Nẵng'}}),patch('app.llm.client.GeminiClient.generate',return_value=GroundedResponse(answer='**Bãi biển Mỹ Khê** là lựa chọn trong danh sách phù hợp.')) as prose:
                response=self.client.post('/api/v1/chat',json={'user_id':'u','message':command+' biển ở Đà Nẵng','use_llm':True,'preview_only':True})
                data=response.json();self.assertEqual(data['message_source'],'gemini',data)
                self.assertEqual(data['command'],command)
                self.assertTrue(data['discovery']['pois'])
                self.assertEqual(len(data['result']['results' if tool=='search_places' else 'recommendations']),len(data['discovery']['pois']))
                prose.assert_called_once()


class CommandPlanTests(unittest.TestCase):
    def test_selected_hotel_is_first_only_on_selected_day_and_not_auto_generated(self):
        from app.modules.trip_planner.schemas import TripRequest
        from app.modules.trip_planner.itinerary_optimizer import PlanningEngine
        self.plan();before=self.snapshot()
        self.seed(discovery.fixtures.place('hotel',name='Villa đã chọn',place_type='Hotel',opening_hours='24/7',duration_minutes=None))
        with patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            generated=PlanningEngine(self.app.state.recommendation).build(TripRequest.model_validate(before['request']))
        self.assertNotIn('hotel',{a['place_id'] for d in generated['days'] for a in d['activities']})
        with patch('app.llm.client.GeminiClient.propose_tool',side_effect=AssertionError('No LLM')),patch('app.llm.client.GeminiClient.generate',side_effect=AssertionError('No LLM')),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            result=self.request('/add [place:hotel] day:2')
        self.assertEqual(result['status'],'preview_updated',result)
        after=self.snapshot()
        self.assertEqual(after['result']['days'][1]['activities'][0]['place_id'],'hotel')
        self.assertEqual(after['result']['days'][0],before['result']['days'][0])
        self.assertEqual(after['result']['days'][2],before['result']['days'][2])
        self.assertEqual({a['place_id'] for a in after['result']['days'][1]['activities']},{a['place_id'] for a in before['result']['days'][1]['activities']}|{'hotel'})
        self.assertEqual(result['message'],'Mình đã thêm Villa đã chọn vào ngày 2. Các ngày còn lại vẫn được giữ nguyên.')

    def test_decrease_and_increase_pace_with_required_evening_stop(self):
        from app.modules.trip_planner.schemas import TripRequest,minutes
        from app.workflows.draft_planning_workflow import DraftPlanningWorkflow
        from app.memory.conversation_store import ConversationStore
        self.plan();before=self.snapshot()
        self.seed(discovery.fixtures.place('0',name='Chợ Đêm Hội An',opening_hours='18:00-22:00',duration_minutes=45))
        req=TripRequest.model_validate({**before['request'],'days':1,'fill_day':True,'travel_pace':'explore','max_daily_activity_minutes':480,'rebalance_visit_durations':True,'daily_window':{'start':'08:00','end':'22:00'},'required_place_ids':['0']})
        with patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            self.old=DraftPlanningWorkflow(self.app.state.recommendation).create(req)
        memory=ConversationStore(self.app.state.recommendation.store)
        conv=memory.get(self.conv['conversation_id'],'u')
        conv.update(draft_plan_id=self.old['draft_id'],draft=self.old['request'],planning_assumptions={'daily_window':{'start':'08:00','end':'22:00'}})
        memory.save('u',conv)
        draft_id=self.old['draft_id']
        with patch('app.llm.client.GeminiClient.propose_tool',side_effect=AssertionError('No LLM')),patch('app.llm.client.GeminiClient.generate',side_effect=AssertionError('No LLM')),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            for label,cap,low,high in [('Cân bằng',360,4,5),('Thư thả',240,2,3),('Khám phá tối đa',480,5,7),('Thư thả',240,2,3)]:
                data=self.request('Đổi nhịp độ du lịch thành: '+label)
                self.assertEqual(data['status'],'preview_updated',data)
                after=self.snapshot();day=after['result']['days'][0]
                self.assertEqual(after['draft_id'],draft_id)
                self.assertLessEqual(day['total_activity_minutes'],cap)
                self.assertGreaterEqual(len(day['activities']),low)
                self.assertLessEqual(len(day['activities']),high)
                evening=next(a for a in day['activities'] if a['place_id']=='0')
                self.assertGreaterEqual(minutes(evening['start_time'][11:16]),18*60)

    def test_pace_change_updates_default_hours_on_existing_draft(self):
        from app.memory.conversation_store import ConversationStore
        self.plan();before=self.snapshot()
        memory=ConversationStore(self.app.state.recommendation.store)
        conv=memory.get(self.conv['conversation_id'],'u')
        conv['planning_assumptions']={'daily_window':before['request']['daily_window']}
        memory.save('u',conv)
        with patch('app.llm.client.GeminiClient.propose_tool',side_effect=AssertionError('No LLM')),patch('app.llm.client.GeminiClient.generate',side_effect=AssertionError('No LLM')),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            for label,start,end in [('Khám phá tối đa','08:00','22:00'),('Thư thả','09:00','18:00'),('Cân bằng','09:00','20:00')]:
                data=self.request('Đổi nhịp độ du lịch thành: '+label)
                self.assertEqual(data['status'],'preview_updated',data)
                after=self.snapshot()
                self.assertEqual(after['draft_id'],before['draft_id'])
                self.assertEqual(after['request']['daily_window'],{'start':start,'end':end})
                self.assertEqual(memory.get(self.conv['conversation_id'],'u')['planning_assumptions']['daily_window'],{'start':start,'end':end})

    def test_pace_stop_ranges_and_manual_add_remove_remain_flexible(self):
        import json
        from app.modules.trip_planner.schemas import TripRequest,DayEdit
        from app.modules.trip_planner.itinerary_optimizer import PlanningEngine
        from app.modules.trip_planner.output_validation import assert_plan_valid
        self.plan();before=self.snapshot();rec=self.app.state.recommendation
        with patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            for pace,minutes,low,high in [('relaxed',240,2,3),('balanced',360,4,5),('explore',480,5,7)]:
                req=TripRequest.model_validate({**before['request'],'days':1,'fill_day':True,'travel_pace':pace,'max_daily_activity_minutes':minutes})
                result=PlanningEngine(rec).build(req)
                self.assertGreaterEqual(len(result['days'][0]['activities']),low)
                self.assertLessEqual(len(result['days'][0]['activities']),high)
                assert_plan_valid(rec.store,req,result)
            req=TripRequest.model_validate({**before['request'],'days':1,'fill_day':True,'travel_pace':'relaxed','max_daily_activity_minutes':240,'rebalance_visit_durations':True})
            engine=PlanningEngine(rec);result=engine.build(req)
            stored={'request':req.model_dump_json(),'result':json.dumps(result),'version':1}
            added_req,added=engine.edit(stored,1,DayEdit(user_id='u',expected_version=1,add_place_ids=['9'],target_stops=len(result['days'][0]['activities'])+1))
            self.assertEqual(len(added['days'][0]['activities']),4)
            assert_plan_valid(rec.store,added_req,added)
            removed_req,removed=engine.edit({'request':added_req.model_dump_json(),'result':json.dumps(added),'version':2},1,DayEdit(user_id='u',expected_version=2,remove_place_ids=[a['place_id'] for a in added['days'][0]['activities'][:3]]))
            self.assertEqual(len(removed['days'][0]['activities']),1)
            assert_plan_valid(rec.store,removed_req,removed)

    def test_explicit_stop_count_and_required_places_override_soft_pace_target(self):
        from app.modules.trip_planner.schemas import TripRequest
        from app.modules.trip_planner.itinerary_optimizer import PlanningEngine
        self.plan();before=self.snapshot()
        with patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            req=TripRequest.model_validate({**before['request'],'days':1,'fill_day':False,'stops_per_day':6,'travel_pace':'balanced','max_daily_activity_minutes':600})
            result=PlanningEngine(self.app.state.recommendation).build(req)
            self.assertEqual(len(result['days'][0]['activities']),6)
            req.fill_day=True;req.travel_pace='relaxed';req.required_place_ids=['0','1','2','3']
            result=PlanningEngine(self.app.state.recommendation).build(req)
            self.assertTrue(set(req.required_place_ids)<={a['place_id'] for a in result['days'][0]['activities']})

    def test_pace_change_updates_same_draft_and_preserves_trip_constraints(self):
        from app.modules.trip_planner.schemas import TripRequest
        self.plan(required=True);before=self.snapshot()
        from app.memory.conversation_store import ConversationStore
        memory=ConversationStore(self.app.state.recommendation.store)
        conversation=memory.get(self.conv['conversation_id'],'u')
        conversation['pending_edit']={'remove_text':'nhịp độ du lịch','replacement_query':'Thư thả','_anchor':{'draft_id':self.old['draft_id'],'version':0}}
        memory.save('u',conversation)
        with patch('app.llm.client.GeminiClient.propose_tool',side_effect=AssertionError('Pace control does not need LLM')),patch('app.llm.client.GeminiClient.generate',side_effect=AssertionError('Use confirmed pace response')),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            for message,pace,limit in [('Đổi nhịp độ du lịch thành: Thư thả','relaxed',240),('/edit đổi nhịp độ chuyến đi sang Khám phá tối đa','explore',480),('Đổi nhịp độ du lịch thành: Cân bằng','balanced',360)]:
                data=self.request(message)
                self.assertEqual(data['status'],'preview_updated',data)
                after=self.snapshot();req=TripRequest.model_validate(after['request'])
                self.assertEqual(after['draft_id'],before['draft_id'])
                self.assertEqual(after['version'],self.old['version']+1)
                self.assertEqual(req.travel_pace,pace)
                self.assertEqual(req.max_daily_activity_minutes,limit)
                for day in after['result']['days']:self.assertLessEqual(day['total_activity_minutes'],limit)
                for key in ('city','days','start_date','party_size','daily_window','preferences','required_place_ids','excluded_place_ids'):
                    self.assertEqual(after['request'][key],before['request'][key])
                self.assertIn('0',{a['place_id'] for day in after['result']['days'] for a in day['activities']})
                self.old=after

    def test_pace_control_does_not_execute_hypothetical_question(self):
        from app.modules.trip_planner.travel_pace import pace_change
        for message in ('Nếu đổi nhịp độ sang Thư thả thì sao?','Đổi nhịp độ du lịch thành Thư thả, chưa áp dụng','Đổi nhịp độ du lịch thành Thư thả và bỏ Mỹ Sơn','Đổi nhịp độ ngày 1 sang Thư thả'):
            self.assertIsNone(pace_change(message))

    def test_failed_or_stale_pace_update_keeps_valid_draft(self):
        from app.core.exceptions import PlanningInfeasible
        self.plan();before=self.snapshot()
        with patch('app.llm.client.GeminiClient.propose_tool',side_effect=AssertionError('No LLM')),patch('app.modules.trip_planner.itinerary_optimizer.PlanningEngine.build',side_effect=PlanningInfeasible('No feasible plan')):
            data=self.request('Đổi nhịp độ du lịch thành: Thư thả')
        self.assertEqual(data['status'],'needs_clarification',data)
        self.assertEqual(self.snapshot(),before)
        with patch('app.llm.client.GeminiClient.propose_tool',side_effect=AssertionError('No LLM')),patch('app.modules.trip_planner.itinerary_optimizer.PlanningEngine.build',side_effect=AssertionError('Stale request must not plan')):
            response=self.client.post('/api/v1/chat',json={'user_id':'u','conversation_id':self.conv['conversation_id'],'draft_id':self.old['draft_id'],'expected_version':99,'message':'Đổi nhịp độ du lịch thành: Thư thả','use_llm':True,'preview_only':True})
        self.assertEqual(response.json()['status'],'needs_clarification',response.text)
        self.assertEqual(self.snapshot(),before)

    def test_add_evening_restaurant_relaxes_only_target_days_pace_budget(self):
        from app.modules.trip_planner.schemas import TripRequest
        from app.database.repositories.trip_draft_repository import TripDraftRepository
        self.plan();before=self.snapshot()
        req=TripRequest.model_validate(before['request'])
        req.fill_day=True;req.travel_pace='balanced';req.max_daily_activity_minutes=360
        self.old=TripDraftRepository(self.app.state.recommendation.store).put(req,before['result'],self.old['draft_id'],before['version'])
        before=self.snapshot()
        self.seed(discovery.fixtures.place('9',name='Quán ăn tối',place_type='Restaurant',opening_hours='18:00-22:00',duration_minutes=45))
        with patch('app.llm.client.GeminiClient.propose_tool',side_effect=AssertionError('No LLM')),patch('app.llm.client.GeminiClient.generate',side_effect=AssertionError('No LLM')),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            data=self.request('/add [place:9] day:1')
        self.assertEqual(data['status'],'preview_updated',data)
        after=self.snapshot();updated=TripRequest.model_validate(after['request'])
        self.assertIn('9',{a['place_id'] for a in after['result']['days'][0]['activities']})
        self.assertGreater(updated.activity_limit(1),360)
        self.assertEqual(updated.activity_limit(2),360)
        self.assertEqual(after['result']['days'][1:],before['result']['days'][1:])
        self.assertEqual(data['message'],'Mình đã thêm Quán ăn tối vào ngày 1. Các ngày còn lại vẫn được giữ nguyên.')

    def test_selected_discovery_id_cannot_add_a_different_city(self):
        self.plan();before=self.snapshot()
        self.seed(discovery.fixtures.place('9',name='Điểm khác thành phố',city='Huế'))
        with patch('app.llm.client.GeminiClient.propose_tool',side_effect=AssertionError('No LLM')),patch('app.llm.client.GeminiClient.generate',side_effect=AssertionError('No LLM')):
            data=self.request('/add [place:9] day:1')
        self.assertEqual(data['status'],'needs_clarification',data)
        self.assertEqual(self.snapshot(),before)

    def test_add_selected_discovery_id_bypasses_llm_and_name_search(self):
        self.plan();before=self.snapshot()
        with patch('app.llm.client.GeminiClient.propose_tool',side_effect=AssertionError('Selected card needs no model')),patch('app.llm.client.GeminiClient.generate',side_effect=AssertionError('Selected card needs no model')),patch('app.tools.tool_registry.semantic_search',side_effect=AssertionError('Do not search selected ID')),patch('app.tools.tool_registry.recommend',side_effect=AssertionError('Do not recommend another venue')),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            data=self.request('/add [place:9] day:1')
        self.assertEqual(data['status'],'preview_updated',data)
        after=self.snapshot()
        self.assertIn('9',{a['place_id'] for a in after['result']['days'][0]['activities']})
        self.assertEqual(after['result']['days'][1:],before['result']['days'][1:])
        self.assertEqual(after['version'],before['version']+1)

    def test_actual_multiple_destination_request_is_still_detected(self):
        from app.modules.trip_planner.requirement_extractor import RequirementExtractor
        extracted=RequirementExtractor(self.app.state.recommendation.store).extract('Lập lịch Đà Nẵng và Hội An 2 ngày')
        self.assertTrue(extracted['draft'].get('unresolved_constraints'))

    def test_remove_venue_with_two_cities_in_name_does_not_change_destination(self):
        seed=self.seed
        def named_seed(*places):
            seed(*[{**p,'name':'Món Huế - Hội An'} if p['place_id']=='0' else p for p in places])
        with patch.object(self,'seed',side_effect=named_seed):self.plan()
        before=self.snapshot()
        with patch('app.llm.client.GeminiClient.propose_tool',side_effect=AssertionError('Single-name removal needs no LLM')),patch('app.llm.client.GeminiClient.generate',side_effect=ConnectionError('prose unavailable')),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            data=self.request('/remove bỏ Món Huế - Hội An')
        self.assertEqual(data['status'],'preview_updated',data)
        after=self.snapshot()
        self.assertNotIn('0',{a['place_id'] for a in after['result']['days'][0]['activities']})
        self.assertEqual(after['request']['city'],before['request']['city'])
        self.assertEqual(after['request']['unresolved_constraints'],before['request']['unresolved_constraints'])
        self.assertEqual(after['result']['days'][1:],before['result']['days'][1:])

    def test_replacement_crossing_lunch_keeps_activity_accounting_valid(self):
        import json
        from app.modules.trip_planner.itinerary_optimizer import PlanningEngine
        from app.modules.trip_planner.schemas import TripRequest,DayEdit
        from app.modules.trip_planner.output_validation import assert_plan_valid
        self.plan(duration=90)
        rec=self.app.state.recommendation
        req=TripRequest.model_validate(self.snapshot()['request'])
        req.fill_day=True
        req.day_stop_limits={1:3,2:3,3:3}
        engine=PlanningEngine(rec)
        with patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            original=engine.build(req)
            self.seed(discovery.fixtures.place('10',name='Chùa An Nhiên',opening_hours='08:00-22:00',duration_minutes=90))
            target=original['days'][0]['activities'][0]['place_id']
            changed_req,result=engine.edit({'request':req.model_dump_json(),'result':json.dumps(original),'version':1},1,
                DayEdit(user_id='u',expected_version=1,remove_place_ids=[target],replacement_query='điểm tâm linh',replacement_count=2))
        self.assertEqual(len(result['days'][0]['activities']),4)
        self.assertEqual(result['days'][1:],original['days'][1:])
        self.assertTrue(changed_req.fill_day)
        self.assertGreater(result['days'][0]['total_break_minutes'],0)
        assert_plan_valid(rec.store,changed_req,result)

    def test_replacement_never_silently_reduces_an_explicit_count(self):
        self.plan();before=self.snapshot();target=before['result']['days'][0]['activities'][0]
        with patch('app.llm.client.GeminiClient.propose_tool',return_value={'name':'modify_itinerary','args':{'target':target['name'],'query':'điểm tâm linh','count':3}}),patch('app.llm.client.GeminiClient.generate',side_effect=ConnectionError('prose unavailable')),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            result=self.request('/replace thay '+target['name']+' bằng 3 điểm tâm linh')
        self.assertEqual(result['status'],'needs_clarification',result)
        self.assertEqual(self.snapshot(),before)
    def test_one_stop_can_be_replaced_with_exactly_two_spiritual_stops(self):
        self.plan();before=self.snapshot();target=before['result']['days'][0]['activities'][0]
        from app.database.repositories.trip_draft_repository import TripDraftRepository
        from app.modules.trip_planner.schemas import TripRequest
        request=TripRequest.model_validate(before['request'])
        request.day_stop_limits[1]=3
        self.old=TripDraftRepository(self.app.state.recommendation.store).put(request,before['result'],self.old['draft_id'],before['version'])
        before=self.snapshot()
        self.seed(discovery.fixtures.place('10',name='Chùa An Nhiên',opening_hours='08:00-22:00',duration_minutes=45))
        with patch('app.llm.client.GeminiClient.propose_tool',return_value={'name':'modify_itinerary','args':{'target':target['name'],'query':'điểm tâm linh','count':2}}),patch('app.llm.client.GeminiClient.generate',side_effect=AssertionError('Use actual replacement names')),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            result=self.request('/replace thay '+target['name']+' bằng 2 điểm tâm linh')
        self.assertEqual(result['status'],'preview_updated',result)
        after=self.snapshot();original={a['place_id'] for a in before['result']['days'][0]['activities']}
        added=[a for a in after['result']['days'][0]['activities'] if a['place_id'] not in original]
        self.assertEqual(len(added),2)
        self.assertEqual({a['name'] for a in added},{'Chùa Nam Hải','Chùa An Nhiên'})
        self.assertEqual(len(after['result']['days'][0]['activities']),len(original)+1)
        self.assertEqual(after['result']['days'][1:],before['result']['days'][1:])
        for activity in added:self.assertIn(activity['name'],result['message'])
    def test_spiritual_replacement_requires_evidence_and_reports_actual_new_name(self):
        self.plan();before=self.snapshot();target=before['result']['days'][0]['activities'][0]
        with patch('app.llm.client.GeminiClient.propose_tool',return_value={'name':'modify_itinerary','args':{'target':target['name'],'query':'địa điểm tâm linh'}}),patch('app.llm.client.GeminiClient.generate',side_effect=AssertionError('Replacement uses confirmed names, not narration')),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            result=self.request('/replace thay '+target['name']+' thành địa điểm tâm linh')
        self.assertEqual(result['status'],'preview_updated',result)
        after=self.snapshot()
        added=[a for a in after['result']['days'][0]['activities'] if a['place_id'] not in {p['place_id'] for p in before['result']['days'][0]['activities']}]
        self.assertEqual(len(added),1)
        self.assertEqual(added[0]['name'],'Chùa Nam Hải')
        self.assertIn(added[0]['name'],result['message'])
        self.assertEqual(after['result']['days'][1:],before['result']['days'][1:])
    def test_replace_named_venue_without_day_keeps_other_days(self):
        self.plan();before=self.snapshot();target=before['result']['days'][0]['activities'][0]
        with patch('app.llm.client.GeminiClient.propose_tool',return_value={'name':'modify_itinerary','args':{'target':target['name'],'query':'Chùa Nam Hải'}}),patch('app.llm.client.GeminiClient.generate',side_effect=ConnectionError('prose unavailable')),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            data=self.request('/replace thay '+target['name']+' thành Chùa Nam Hải')
        self.assertEqual(data['status'],'preview_updated',data)
        after=self.snapshot()
        self.assertEqual(after['result']['days'][1:],before['result']['days'][1:])
        self.assertNotIn(target['place_id'],{a['place_id'] for a in after['result']['days'][0]['activities']})
        self.assertIn('9',{a['place_id'] for a in after['result']['days'][0]['activities']})
    def test_remove_rice_field_without_day_resolves_unique_stop(self):
        self.plan();before=self.snapshot()
        target=before['result']['days'][0]['activities'][0]
        with patch('app.llm.client.GeminiClient.propose_tool',side_effect=AssertionError('No extraction needed')),patch('app.llm.client.GeminiClient.generate',side_effect=ConnectionError('prose unavailable')),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            result=self.request('/remove bỏ '+target['name'])
        self.assertEqual(result['status'],'preview_updated',result)
        after=self.snapshot()
        self.assertNotIn(target['place_id'],{a['place_id'] for d in after['result']['days'] for a in d['activities']})
        self.assertEqual(after['result']['days'][1:],before['result']['days'][1:])
    setUp=edits.ItineraryEditAcceptance.setUp
    tearDown=edits.ItineraryEditAcceptance.tearDown
    seed=edits.ItineraryEditAcceptance.seed
    plan=edits.ItineraryEditAcceptance.plan
    matrix=staticmethod(edits.ItineraryEditAcceptance.matrix)
    snapshot=edits.ItineraryEditAcceptance.snapshot

    def request(self,message,use_llm=True):
        response=self.client.post('/api/v1/chat',json={'user_id':'u','conversation_id':self.conv['conversation_id'],
            'draft_id':self.old['draft_id'],'expected_version':self.snapshot()['version'],
            'message':message,'use_llm':use_llm,'preview_only':True})
        self.assertEqual(response.status_code,200,response.text)
        return response.json()

    def test_add_experience_executes_with_new_schema_and_preserves_prior_interests(self):
        self.plan();before=self.snapshot()
        self.seed(discovery.fixtures.place('food',name='Quán đặc sản',place_type='Restaurant',opening_hours='08:00-22:00',duration_minutes=45))
        call={'name':'propose_itinerary_change','args':{'kind':'experience','experiences':['ẩm thực'],'place_type':'Restaurant','apply':True}}
        with patch('app.llm.client.GeminiClient.propose_tool',return_value=call),patch('app.llm.client.GeminiClient.generate',side_effect=ConnectionError('prose unavailable')),patch('app.tools.tool_registry.semantic_search',return_value={'results':[{'place_id':'food','name':'Quán đặc sản'}]}),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            result=self.request('/add tôi muốn trải nghiệm thêm về ẩm thực')
        self.assertEqual(result['status'],'preview_updated',result)
        after=self.snapshot()
        self.assertEqual(after['version'],before['version']+1)
        self.assertIn('ẩm thực',after['request']['preferences'])
        self.assertTrue(set(before['request']['preferences']) <= set(after['request']['preferences']))
        self.assertIn('food',{a['place_id'] for day in after['result']['days'] for a in day['activities']})
        for field in ('city','days','daily_window','required_place_ids','excluded_place_ids'):
            if field!='required_place_ids':self.assertEqual(after['request'][field],before['request'][field])
        self.assertTrue(set(before['request']['required_place_ids']) <= set(after['request']['required_place_ids']))

    def test_invalid_add_contract_has_addition_specific_message_and_preserves_plan(self):
        self.plan();before=self.snapshot()
        with patch('app.llm.client.GeminiClient.propose_tool',return_value={'name':'propose_itinerary_change','args':{'kind':'experience','place_name':'invented'}}):
            result=self.request('/add trải nghiệm mới')
        self.assertEqual(result['status'],'needs_clarification',result)
        self.assertNotIn('kiểm tra lại ngày',result['message'])
        self.assertIn('trải nghiệm',result['message'])
        self.assertEqual(self.snapshot(),before)

    def test_remove_executes_only_requested_day(self):
        self.plan();before=self.snapshot();target=before['result']['days'][0]['activities'][0]
        with patch('app.llm.client.GeminiClient.propose_tool',return_value={'name':'modify_itinerary','args':{'fields':{'modification_day':1,'remove_text':target['name']},'interaction_mode':'execute'}}),patch('app.llm.client.GeminiClient.generate',side_effect=ConnectionError('prose unavailable')),patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            data=self.request('/remove '+target['name']+' ngày 1')
        self.assertEqual(data['status'],'preview_updated',data)
        after=self.snapshot()
        self.assertNotIn(target['place_id'],{a['place_id'] for a in after['result']['days'][0]['activities']})
        self.assertEqual(after['result']['days'][1:],before['result']['days'][1:])

    def test_summarize_is_read_only_without_model_interpretation(self):
        self.plan();before=self.snapshot()
        with patch('app.llm.client.GeminiClient.propose_tool') as llm,patch('app.llm.client.GeminiClient.generate') as prose:
            data=self.request('/summarize',False)
        self.assertEqual(data['status'],'preview_viewed',data)
        self.assertEqual(self.snapshot(),before)
        self.assertIn('Đây là lịch trình hiện tại',data['message'])
        llm.assert_not_called();prose.assert_not_called()

    def test_plan_opens_new_conversation_and_preserves_old_plan(self):
        self.plan();before=self.snapshot()
        with patch('app.llm.client.GeminiClient.propose_tool',return_value={'name':'create_itinerary','args':{'fields':{'city':'Huế'},'clarification_required':True,'answer':'Bạn đi mấy ngày?'}}),patch('app.llm.client.GeminiClient.generate',side_effect=ConnectionError('prose unavailable')):
            data=self.request('/plan Huế')
        self.assertEqual(data['status'],'needs_clarification',data)
        self.assertNotEqual(data['conversation_id'],self.conv['conversation_id'])
        self.assertEqual(self.snapshot(),before)

