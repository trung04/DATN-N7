import json,os,unittest
from types import SimpleNamespace
from unittest.mock import Mock,patch
from pydantic import ValidationError
from app.core.exceptions import Conflict
from app.tools.tool_registry import ToolRegistry
from app.tools.function_proposals import interpret_proposal
from app.tools.llm_selection import selection_scope,check_selection
from app.agents.chat_understanding import Understanding,understand


class ConsultationToolsTests(unittest.TestCase):
    def setUp(self):
        self.places=[{'place_id':'a','name':'Bãi biển Mỹ Khê','city':'Đà Nẵng','active':True,'rating':4.5,
                      'duration_minutes':90,'amenities':['parking'],'price':200,'embedding':[1,2]},
                     {'place_id':'b','name':'Chùa Linh Ứng','city':'Đà Nẵng','active':True,'rating':4.7}]
        self.store=SimpleNamespace(places=lambda:[{'data':json.dumps(p)} for p in self.places],
                                  place=lambda pid:{'data':json.dumps(next(p for p in self.places if p['place_id']==pid))})
        self.rec=SimpleNamespace(store=self.store)
        self.registry=ToolRegistry(self.rec,'owner')

    def test_details_return_catalog_facts_without_private_or_cost_fields(self):
        result=self.registry.execute('get_place_details',{'place_name':'bai bien my khe','city':'Da Nang'})
        self.assertEqual(result['status'],'answered')
        fact=result['result']['facts'][0]
        self.assertEqual(fact['rating'],4.5)
        self.assertNotIn('price',fact);self.assertNotIn('embedding',fact);self.assertNotIn('place_id',fact)
        self.assertIsNone(fact['opening_hours'])
        self.assertIn('opening_hours',fact['missing_fields'])

    def test_compare_retains_requested_order_and_marks_unknown_values(self):
        result=self.registry.execute('compare_places',{'place_names':['Chùa Linh Ứng','Bãi biển Mỹ Khê'],
            'criteria':['rating','duration_minutes']})
        self.assertEqual(result['result']['comparison_criteria'],['rating','duration_minutes'])
        self.assertEqual([p['name'] for p in result['result']['facts']],['Chùa Linh Ứng','Bãi biển Mỹ Khê'])
        self.assertIsNone(result['result']['facts'][0]['duration_minutes'])

    def test_unknown_and_duplicate_names_require_clarification(self):
        for args in [{'place_name':'Unknown venue'}, {'place_name':'Bãi biển Mỹ Khê'}]:
            if args['place_name']!='Unknown venue':self.places.append({**self.places[0],'place_id':'c'})
            result=self.registry.execute('get_place_details',args)
            self.assertEqual(result['status'],'needs_clarification')
            self.assertNotIn('facts',result.get('result',{}))

    def test_cannot_compare_the_same_venue_or_use_cost_criteria(self):
        result=self.registry.execute('compare_places',{'place_names':['Bãi biển Mỹ Khê','bai bien my khe']})
        self.assertEqual(result['status'],'needs_clarification')
        with self.assertRaises(ValidationError):
            self.registry.execute('compare_places',{'place_names':['Bãi biển Mỹ Khê','Chùa Linh Ứng'],'criteria':['price']})

    def test_read_requires_authenticated_owner_and_plan_lookup(self):
        with self.assertRaises(Conflict):ToolRegistry(self.rec).execute('get_place_details',{'place_name':'Bãi biển Mỹ Khê'})
        with patch('app.database.repositories.trip_draft_repository.TripDraftRepository') as repo:
            repo.return_value.get.side_effect=Conflict('Other owner')
            with self.assertRaises(Conflict):
                self.registry.execute('get_place_details',{'place_name':'Bãi biển Mỹ Khê','draft_id':'private'})
            repo.return_value.get.assert_called_once_with('private','owner')

    def test_ordinal_reference_uses_owned_plan_without_writing(self):
        with patch('app.database.repositories.trip_draft_repository.TripDraftRepository') as repo:
            repo.return_value.get.return_value={'request':{'city':'Đà Nẵng'},'result':{'days':[
                {'day':1,'date':'2026-12-15','activities':[{'place_id':'a','name':'Bãi biển Mỹ Khê'}]}]}}
            result=self.registry.execute('get_place_details',{'place_name':'điểm đầu tiên ngày 1','draft_id':'d'})
            self.assertEqual(result['result']['facts'][0]['name'],'Bãi biển Mỹ Khê')
            repo.return_value.put.assert_not_called();repo.return_value.restore.assert_not_called()

    def test_structured_and_numeric_ordinals_resolve_position_inside_day(self):
        with patch('app.database.repositories.trip_draft_repository.TripDraftRepository') as repo:
            repo.return_value.get.return_value={'request':{'city':'Đà Nẵng'},'result':{'days':[
                {'day':1,'date':'2026-12-15','activities':[{'place_id':'a','name':'Bãi biển Mỹ Khê'}]},
                {'day':2,'date':'2026-12-16','activities':[{'place_id':'b','name':'Chùa Linh Ứng'}]}]}}
            for args in ({'day':2,'position':1},{'day':2,'place_name':'1'}):
                result=self.registry.execute('get_place_details',{'draft_id':'d',**args})
                self.assertEqual(result['result']['facts'][0]['name'],'Chùa Linh Ứng')
            result=self.registry.execute('get_place_details',{'draft_id':'d','day':2,'position':2})
            self.assertEqual(result['status'],'needs_clarification')
            conflicting=self.registry.execute('get_place_details',{'draft_id':'d','day':2,'position':1,'place_name':'Bãi biển Mỹ Khê'})
            self.assertEqual(conflicting['status'],'needs_clarification')
            repo.return_value.put.assert_not_called()

    def test_native_proposal_is_read_only_and_preserves_arguments(self):
        call={'name':'compare_places','args':{'place_names':['Bãi biển Mỹ Khê','Chùa Linh Ứng'],'criteria':['rating']}}
        with selection_scope(),patch.dict(os.environ,{'GEMINI_TOOL_CALLING':'true'}),patch('app.llm.client.GeminiClient.propose_tool',return_value=call):
            decision=understand('So sánh hai điểm',{'messages':[],'draft':{}},False)
            self.assertEqual(decision._tool_arguments['place_names'],call['args']['place_names'])
            check_selection('compare_places')
            with self.assertRaises(Conflict):check_selection('modify_itinerary')
        with selection_scope(),self.assertRaises(ValueError):
            interpret_proposal({'name':'get_place_details','args':{'place_name':'Beach','draft_id':'injected'}},Understanding,True)

    def test_chat_routes_consultation_without_planner(self):
        from app.workflows.chat_workflow import ChatWorkflow,UnifiedChatRequest
        conversation={'conversation_id':'c','messages':[],'draft':{'city':'Đà Nẵng'},'trip_id':None}
        call={'name':'get_place_details','args':{'place_name':'Bãi biển Mỹ Khê'}}
        with selection_scope(),patch.dict(os.environ,{'GEMINI_TOOL_CALLING':'true'}),patch('app.workflows.chat_workflow.ConversationStore') as memory,patch('app.llm.client.GeminiClient.propose_tool',return_value=call),patch('app.workflows.draft_planning_workflow.DraftPlanningWorkflow') as planner:
            memory.return_value.get.return_value=conversation
            result=ChatWorkflow(self.rec)._run(UnifiedChatRequest(user_id='owner',message='Cho xem thông tin Mỹ Khê để lên lịch',use_llm=True,preview_only=True))
            self.assertEqual(result['status'],'answered')
            self.assertEqual(result['result']['facts'][0]['name'],'Bãi biển Mỹ Khê')
            planner.assert_not_called()

    def test_details_have_a_factual_fallback_not_a_lookup_promise(self):
        result=self.registry.execute('get_place_details',{'place_name':'Bãi biển Mỹ Khê'})
        self.assertIn('Đánh giá: 4.5',result['message'])
        self.assertIn('Thời gian tham quan (phút): 90',result['message'])
        self.assertIn('Giờ mở cửa: Chưa có dữ liệu',result['message'])

    def test_current_plan_tool_cannot_bypass_read_with_model_answer(self):
        with selection_scope(),self.assertRaises(ValueError):
            interpret_proposal({'name':'get_current_plan','args':{'answer':'I will look it up'}},Understanding,True)


if __name__=='__main__':unittest.main()
