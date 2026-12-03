import copy
import json
import unittest
from unittest.mock import patch
from fastapi import HTTPException
from tests import test_recommendation as fixtures
from app.agents.response_agent import GroundedResponse, present, tool_evidence
from app.agents.chat_understanding import ORCHESTRATION_SYSTEM
from app.llm.prompts import INTENT_SYSTEM, REQUIREMENTS_SYSTEM, GENERAL_SYSTEM, TOOL_CALLING_SYSTEM, RESPONSE_SYSTEM
from app.workflows.chat_workflow import ChatWorkflow, UnifiedChatRequest


class ResponseTests(unittest.TestCase):
    def test_nonempty_tool_result_cannot_be_described_as_no_matches(self):
        with patch('app.llm.client.GeminiClient.generate',return_value=GroundedResponse(answer='Không tìm thấy địa điểm phù hợp.')):
            self.assertIsNone(present('find places',self.output()))
    def test_day_narrative_evidence_includes_evening_and_all_days(self):
        output = {'trip': {'city': 'Da Nang', 'days': [
            {'date': f'2026-12-{15 + index}', 'activities': [
                {'name': f'Place {index}-{hour}', 'start_time': f'{hour:02}:00', 'end_time': f'{hour+1:02}:00', 'vector': [1, 2]}
                for hour in (8, 10, 12, 15, 19, 21)]} for index in range(4)]}}
        evidence = tool_evidence(output)
        self.assertEqual(len(evidence['days']), 4)
        self.assertEqual(evidence['days'][3]['day'], 4)
        self.assertEqual(evidence['days'][0]['activities'][-1]['start_time'], '21:00')
        self.assertNotIn('vector', json.dumps(evidence))

    setUp=fixtures.APITests.setUp
    tearDown=fixtures.APITests.tearDown

    def output(self):
        return {'intent':'place_search','result':{'total':2,'results':[
            {'place_id':'private-a','name':'Beach A','score':0.9,'embedding':[1,2],'description':'Sea view'},
            {'place_id':'private-b','name':'Park B','score':0.8}], 'answer':'Two matches.'}}

    def test_prompt_roles_are_used_in_the_understanding_call(self):
        for prompt in (INTENT_SYSTEM,REQUIREMENTS_SYSTEM,GENERAL_SYSTEM,TOOL_CALLING_SYSTEM):
            self.assertIn(prompt,ORCHESTRATION_SYSTEM)
        self.assertNotIn(RESPONSE_SYSTEM,ORCHESTRATION_SYSTEM)

    def test_result_presentation_preserves_order_and_normalizes_answer(self):
        output=self.output();original=copy.deepcopy(output['result']['results'])
        rec=self.app.state.recommendation
        with patch('app.llm.client.GeminiClient.generate',return_value=GroundedResponse(answer='Beach A has a sea view.')) as generate:
            result=ChatWorkflow(rec)._present(UnifiedChatRequest(user_id='u',message='Find a beach',use_llm=True),output)
        self.assertEqual(generate.call_count,1)
        self.assertEqual(generate.call_args.args[0],RESPONSE_SYSTEM)
        self.assertEqual(result['result']['results'],original)
        self.assertEqual(result['message'],result['result']['answer'])

    def test_evidence_is_bounded_and_excludes_internal_data(self):
        output=self.output();output['result']['results']*=50
        evidence=tool_evidence(output);raw=json.dumps(evidence)
        self.assertEqual(len(evidence['places']),5)
        for forbidden in ('private-a','place_id','embedding','score'):
            self.assertNotIn(forbidden,raw)

    def test_presentation_failure_retains_successful_tool_result(self):
        output=self.output();original=copy.deepcopy(output['result']['results'])
        with patch('app.llm.client.GeminiClient.generate',side_effect=HTTPException(503,'secret internal detail')):
            result=ChatWorkflow(self.app.state.recommendation)._present(
                UnifiedChatRequest(user_id='u',message='Find places',use_llm=True),output)
        self.assertEqual(result['result']['results'],original)
        self.assertEqual(result['message'],'Two matches.')
        self.assertNotIn('secret',json.dumps(result))

    def test_no_presentation_call_for_general_or_missing_requirements(self):
        with patch('app.llm.client.GeminiClient.generate') as generate:
            self.assertIsNone(present('hello',{'result':{'answer':'Hello'}}))
            self.assertIsNone(present('plan',{'status':'needs_clarification','message':'Which date?'}))
        generate.assert_not_called()

    def test_itinerary_times_are_immutable_and_invented_clock_is_rejected(self):
        output={'status':'preview_created','trip':{'city':'Da Nang','days':[{'day':1,'date':'2026-12-15',
            'activities':[{'name':'Beach A','place_id':'a','start_time':'09:00','end_time':'10:00'}]}]}}
        original=copy.deepcopy(output)
        with patch('app.llm.client.GeminiClient.generate',return_value=GroundedResponse(answer='Visit Beach A at 18:45.')):
            self.assertIsNone(present('plan',output))
        self.assertEqual(output,original)

    def test_llm_disabled_keeps_tools_and_prose_available(self):
        with patch('app.llm.client.GeminiClient.generate') as generate:
            result=ChatWorkflow(self.app.state.recommendation)._present(
                UnifiedChatRequest(user_id='u',message='Find places',use_llm=False),self.output())
        generate.assert_not_called();self.assertEqual(result['message'],'Two matches.')

    def test_ambiguous_search_does_not_execute_tools(self):
        from app.agents.chat_understanding import Understanding
        with patch('app.llm.client.GeminiClient.generate',return_value=Understanding(
                intent='out_of_scope',answer='This chat plans itineraries.')) as generate, \
                patch('app.tools.tool_registry.ToolRegistry.execute') as tool:
            response=self.client.post('/api/v1/chat',json={'user_id':'u','message':'Find places there','use_llm':True})
        self.assertEqual(response.status_code,200)
        self.assertEqual(response.json()['intent'],'general_chat')
        tool.assert_not_called();self.assertEqual(generate.call_count,1)

    def test_out_of_scope_answers_without_travel_tools(self):
        from app.agents.chat_understanding import Understanding
        with patch('app.llm.client.GeminiClient.generate',return_value=Understanding(
                intent='out_of_scope',answer='I do not have enough expertise to advise on that.')) as generate, \
                patch('app.tools.tool_registry.ToolRegistry.execute') as tool:
            response=self.client.post('/api/v1/chat',json={'user_id':'u','message':'Explain a specialist repair','use_llm':True})
        self.assertEqual(response.status_code,200)
        self.assertEqual(response.json()['intent'],'general_chat')
        tool.assert_not_called();self.assertEqual(generate.call_count,1)

    def test_generated_prose_cannot_reverse_the_tool_ranking(self):
        with patch('app.llm.client.GeminiClient.generate',return_value=GroundedResponse(answer='Park B, then Beach A.')):
            self.assertIsNone(present('Suggest places',self.output()))
