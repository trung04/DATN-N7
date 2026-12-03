import unittest
from unittest.mock import patch
from tests import test_recommendation as fixtures
from app.agents.chat_understanding import Understanding
from app.agents.response_agent import GroundedResponse
from app.memory.conversation_store import ConversationStore
from app.modules.trip_planner.requirement_extractor import RequirementExtractor

class AssistantTasksTests(unittest.TestCase):
    setUp=fixtures.APITests.setUp
    tearDown=fixtures.APITests.tearDown

    def test_provider_schema_is_compact_but_local_bounds_are_enforced(self):
        from app.llm.client import generation_schema
        from pydantic import ValidationError
        schema=generation_schema(Understanding.model_json_schema())
        self.assertIn('enum',str(schema))
        self.assertNotIn('maxItems',str(schema))
        with self.assertRaises(ValidationError):Understanding(preference_values=['x']*31,intent='recommendation')

    def test_new_search_topic_replaces_old_and_hard_amenities_are_forwarded(self):
        memory=ConversationStore(self.app.state.recommendation.store)
        conv=memory.get(None,'u');conv.update(active_task='place_search',search_requirements={'query':'temples','city':'Da Nang'})
        memory.save('u',conv)
        decision=Understanding(intent='recommendation',discovery_query='hotels with pool and free meals',discovery_filters={'city':'Da Nang','place_type':'Hotel','amenities':['Bể bơi','bữa ăn miễn phí']})
        with patch('app.llm.client.GeminiClient.generate',side_effect=[decision,GroundedResponse(answer='No matching places.')]),patch('app.agents.place_search_agent.PlaceSearchAgent.search',return_value={'results':[],'total':0}) as search:
            data=self.client.post('/api/v1/chat',json={'user_id':'u','conversation_id':conv['conversation_id'],'message':'hotels with pool and free meals','use_llm':True}).json()
        self.assertEqual(data['intent'],'place_search')
        request=search.call_args.args[0]
        self.assertNotIn('temples',request.query)
        self.assertEqual(request.filters.amenities,['Bể bơi','bữa ăn miễn phí'])
        self.assertEqual(data['result']['results'],[])

    def test_current_declared_tastes_override_stale_recommendation_tastes(self):
        memory=ConversationStore(self.app.state.recommendation.store)
        conv=memory.get(None,'u');conv.update(active_task='place_search',discovery_preferences=['temples'],recommendation_requirements={'preferences':['beach']})
        memory.save('u',conv)
        def execute(registry,name,args):
            self.assertEqual(args['request']['preferences'],['temples'])
            return {'total':0,'recommendations':[]}
        with patch('app.llm.client.GeminiClient.generate',side_effect=[Understanding(intent='recommendation'),GroundedResponse(answer='No matches.')]),patch('app.tools.tool_registry.ToolRegistry.execute',autospec=True,side_effect=execute):
            data=self.client.post('/api/v1/chat',json={'user_id':'u','conversation_id':conv['conversation_id'],'message':'recommend places for me','use_llm':True}).json()
        self.assertEqual(data['intent'],'recommendation')

    def test_bare_start_planning_does_not_import_search_only_constraint(self):
        memory=ConversationStore(self.app.state.recommendation.store)
        conv=memory.get(None,'u');conv.update(active_task='place_search',search_requirements={'city':'Đà Nẵng','query':'free meals'})
        memory.save('u',conv)
        decision=Understanding(intent='trip_planning',fields={'unresolved_constraints':['free meals']})
        with patch('app.llm.client.GeminiClient.generate',return_value=decision):
            data=self.client.post('/api/v1/chat',json={'user_id':'u','conversation_id':conv['conversation_id'],'message':'Lập lịch trình','use_llm':True,'preview_only':True}).json()
        self.assertEqual(data['status'],'needs_clarification')
        self.assertFalse(data['extraction']['draft'].get('unresolved_constraints'))
        self.assertNotIn('free meals',data['message'])

    def test_sunrise_interest_does_not_block_and_repairs_only_legacy_blocker(self):
        legacy='Cần xác minh địa điểm và thời điểm ngắm bình minh; hiện chưa hỗ trợ bảo đảm hoạt động này.'
        result=RequirementExtractor(self.app.state.recommendation.store).extract(
            'Tôi thích biển, ngắm bình minh', {'unresolved_constraints':[legacy,'Verified wheelchair access']}, fields_override={})
        self.assertIn('bình minh',result['draft']['preferences'])
        self.assertEqual(result['draft']['unresolved_constraints'],['Verified wheelchair access'])

    def test_mandatory_verification_remains_blocking(self):
        result=RequirementExtractor(self.app.state.recommendation.store).extract(
            'Bắt buộc bảo đảm ngắm đúng giờ bình minh',fields_override={'unresolved_constraints':['Guaranteed sunrise time']})
        self.assertEqual(result['draft']['unresolved_constraints'],['Guaranteed sunrise time'])

    def test_search_followup_retains_query_without_requesting_trip_fields(self):
        memory=ConversationStore(self.app.state.recommendation.store)
        conversation=memory.get(None,'u')
        conversation.update(active_task='place_search', search_requirements={'query':'quiet beach','city':'Da Nang'})
        memory.save('u',conversation)
        with patch('app.llm.client.GeminiClient.generate',side_effect=[Understanding(intent='provide_requirements',fields={'preferences':['coffee']}), GroundedResponse(answer='No matches.')]), patch('app.agents.place_search_agent.PlaceSearchAgent.search',return_value={'results':[],'total':0}) as search:
            response=self.client.post('/api/v1/chat',json={'user_id':'u','conversation_id':conversation['conversation_id'],'message':'also coffee','use_llm':True,'preview_only':True})
        self.assertEqual(response.status_code,200,response.text)
        request=search.call_args.args[0]
        self.assertIn('quiet beach',request.query)
        self.assertEqual(request.filters.city,'Da Nang')
        self.assertNotEqual(response.json().get('status'),'needs_clarification')

    def test_greeting_uses_no_business_tools_and_keeps_trip_context(self):
        memory=ConversationStore(self.app.state.recommendation.store)
        conversation=memory.get(None,'u'); conversation['draft']={'city':'Da Nang','days':3}
        memory.save('u',conversation)
        with patch('app.llm.client.GeminiClient.generate',return_value=Understanding(intent='general_chat',answer='Hello')), patch('app.tools.tool_registry.ToolRegistry.execute') as tool:
            response=self.client.post('/api/v1/chat',json={'user_id':'u','conversation_id':conversation['conversation_id'],'message':'hello','use_llm':True})
        self.assertEqual(response.status_code,200)
        tool.assert_not_called()
        self.assertEqual(memory.get(conversation['conversation_id'],'u')['draft'],{'city':'Da Nang','days':3})
