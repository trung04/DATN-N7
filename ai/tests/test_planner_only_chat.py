import unittest
from unittest.mock import patch
from tests import test_recommendation as fixtures
from app.agents.chat_understanding import Understanding,ORCHESTRATION_SYSTEM
from app.workflows.chat_workflow import ChatWorkflow,UnifiedChatRequest
from app.memory.conversation_store import ConversationStore

class PlannerOnlyChatTests(unittest.TestCase):
    setUp=fixtures.APITests.setUp
    tearDown=fixtures.APITests.tearDown

    def test_schema_excludes_discovery_intents_and_fields(self):
        from pydantic import ValidationError
        for intent in ('place_search','recommendation','travel_qa'):
            with self.assertRaises(ValidationError):Understanding(intent=intent)
        self.assertNotIn('discovery_query',Understanding.model_fields)
        self.assertNotIn('Discovery needs no trip form',ORCHESTRATION_SYSTEM)

    def test_legacy_discovery_intents_never_execute_business_tools(self):
        for intent in ('place_search','recommendation','travel_qa'):
            with self.subTest(intent=intent),patch('app.tools.tool_registry.ToolRegistry.execute') as tool:
                result=ChatWorkflow(self.app.state.recommendation).run(UnifiedChatRequest(user_id='u',message='Find places',intent=intent,use_llm=False))
                self.assertEqual(result['intent'],'general_chat');tool.assert_not_called()
                self.assertNotIn('recommendations',result.get('result',{}))

    def test_outside_request_keeps_trip_and_drops_discovery_state(self):
        memory=ConversationStore(self.app.state.recommendation.store)
        conv=memory.get(None,'u');conv.update(draft={'city':'Đà Nẵng','days':3},active_task='recommendation',search_requirements={'query':'free meals'},recommendation_requirements={'preferences':['beach']})
        memory.save('u',conv)
        with patch('app.llm.client.GeminiClient.generate',return_value=Understanding(intent='out_of_scope',answer='I help plan itineraries.')),patch('app.tools.tool_registry.ToolRegistry.execute') as tool:
            result=ChatWorkflow(self.app.state.recommendation).run(UnifiedChatRequest(user_id='u',message='Recommend a hotel',conversation_id=conv['conversation_id'],use_llm=True))
        tool.assert_not_called()
        updated=memory.get(conv['conversation_id'],'u')
        self.assertEqual(updated['draft'],{'city':'Đà Nẵng','days':3})
        self.assertNotIn('search_requirements',updated)
        self.assertNotIn('recommendation_requirements',updated)

    def test_preference_reply_collects_trip_inputs_not_recommendations(self):
        decision=Understanding(intent='provide_requirements',fields={'preferences':['biển','bình minh']})
        with patch('app.llm.client.GeminiClient.generate',return_value=decision),patch('app.tools.tool_registry.ToolRegistry.execute') as tool:
            response=self.client.post('/api/v1/chat',json={'user_id':'u','message':'Tôi thích biển và bình minh','use_llm':True,'preview_only':True})
        data=response.json();self.assertEqual(response.status_code,200)
        self.assertEqual(data['intent'],'trip_planning')
        self.assertEqual(data['status'],'needs_clarification')
        self.assertIn('bình minh',data['extraction']['draft']['preferences'])
        self.assertFalse(data['extraction']['draft'].get('unresolved_constraints'));tool.assert_not_called()

    def test_missing_fields_never_call_planner(self):
        with patch('app.llm.client.GeminiClient.generate',return_value=Understanding(intent='trip_planning',fields={'city':'Đà Nẵng'})),patch('app.tools.tool_registry.ToolRegistry.execute') as tool:
            data=self.client.post('/api/v1/chat',json={'user_id':'u','message':'Lập lịch Đà Nẵng','use_llm':True,'preview_only':True}).json()
        self.assertEqual(data['status'],'needs_clarification');tool.assert_not_called()

    def test_save_without_draft_does_not_report_success(self):
        data=self.client.post('/api/v1/chat',json={'user_id':'u','message':'Lưu lịch trình vừa tạo','preview_only':True}).json()
        self.assertEqual(data['status'],'needs_clarification')
        self.assertNotIn('saved_trip',data)

    def test_new_trip_clears_prior_requirements(self):
        memory=ConversationStore(self.app.state.recommendation.store)
        conv=memory.get(None,'u');conv['draft']={'city':'Đà Nẵng'};memory.save('u',conv)
        data=self.client.post('/api/v1/chat',json={'user_id':'u','conversation_id':conv['conversation_id'],'message':'Bắt đầu chuyến đi mới'}).json()
        self.assertEqual(data['status'],'new_trip')
        self.assertEqual(memory.get(data['conversation_id'],'u')['draft'],{})

    def test_general_math_never_calls_business_tools(self):
        with patch('app.tools.tool_registry.ToolRegistry.execute') as tool:
            data=self.client.post('/api/v1/chat',json={'user_id':'u','message':'1+1','use_llm':True}).json()
        self.assertEqual(data['guardrails']['decision'],'BLOCK');self.assertEqual(data['status'],'out_of_scope');tool.assert_not_called()
