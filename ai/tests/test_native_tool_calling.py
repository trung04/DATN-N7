import json,os,unittest
from unittest.mock import patch
from fastapi import HTTPException
from pydantic import ValidationError
from app.llm.client import GeminiClient
from app.agents.chat_understanding import Understanding,understand
from app.tools.function_proposals import declarations,interpret_proposal
from app.tools.llm_selection import selection_scope,check_selection
from app.core.exceptions import Conflict

class Response:
    def __init__(self,value):self.value=value
    def __enter__(self):return self
    def __exit__(self,*args):pass
    def read(self,*args):return json.dumps(self.value).encode()

class NativeToolTests(unittest.TestCase):
    def test_existing_plan_exposes_edits_not_accidental_recreation(self):
        names={tool['name'] for tool in declarations(Understanding,True)}
        self.assertIn('modify_itinerary',names)
        self.assertNotIn('create_itinerary',names)
        with selection_scope(),self.assertRaises(ValueError):
            interpret_proposal({'name':'create_itinerary','args':{}},Understanding,True)

    def test_partial_requirements_survive_excess_followup_metadata(self):
        with selection_scope():
            result=interpret_proposal({'name':'create_itinerary','args':{'fields':{'city':'Đà Nẵng','days':3},
                'ask_fields':['start_date','preferences','party_size','transport','daily_window']}},Understanding,False)
        self.assertEqual(result.fields.city,'Đà Nẵng')
        self.assertEqual(result.fields.days,3)
        self.assertEqual(result.ask_fields,['start_date','preferences'])
        with selection_scope(),self.assertRaises(ValidationError):
            interpret_proposal({'name':'create_itinerary','args':{'ask_fields':['start_date','unknown_field']}},Understanding,False)

    def test_native_wire_payload_and_parse(self):
        response={'candidates':[{'content':{'parts':[{'functionCall':{'name':'create_itinerary','args':{'fields':{'city':'Da Nang'}}}}]}}]}
        with patch.dict(os.environ,{'GEMINI_API_KEY':'test','GEMINI_MODEL':'test-model'}),patch('app.llm.client.urlopen',return_value=Response(response)) as transport:
            call=GeminiClient().propose_tool('system','message',declarations(Understanding,False))
        body=json.loads(transport.call_args.args[0].data)
        self.assertEqual(body['toolConfig']['functionCallingConfig']['mode'],'ANY')
        self.assertNotIn('responseMimeType',body['generationConfig'])
        self.assertEqual(call['name'],'create_itinerary')

    def test_multiple_or_unknown_calls_never_parse(self):
        for parts in ([{'functionCall':{'name':'delete_database','args':{}}}],
                      [{'functionCall':{'name':'create_itinerary','args':{}}}]*2,[{'text':'pretend success'}]):
            with patch.dict(os.environ,{'GEMINI_API_KEY':'test','GEMINI_MODEL':'test-model'}),patch('app.llm.client.urlopen',return_value=Response({'candidates':[{'content':{'parts':parts}}]})),patch('app.llm.client.time.sleep'):
                with self.assertRaises(HTTPException):GeminiClient().propose_tool('system','message',declarations(Understanding,False))

    def test_no_identity_or_draft_ids_in_public_arguments(self):
        for fn in declarations(Understanding,True):
            for key in ('user_id','draft_id','expected_version'):
                self.assertNotIn(key,fn['parametersJsonSchema']['properties'])

    def test_invalid_fields_and_injected_routing_rejected(self):
        for args in ({'fields':{'days':0}},{'user_id':'attacker'},{'intent':'save_trip'}):
            with selection_scope(),self.assertRaises((ValueError,ValidationError)):
                interpret_proposal({'name':'create_itinerary','args':args},Understanding,True)

    def test_native_understanding_uses_proposed_function(self):
        with selection_scope(),patch.dict(os.environ,{'GEMINI_TOOL_CALLING':'true'}),patch.object(GeminiClient,'propose_tool',return_value={'name':'modify_itinerary','args':{'fields':{'modification_day':2,'remove_text':'first place'},'interaction_mode':'execute'}}) as proposal,patch.object(GeminiClient,'generate',side_effect=AssertionError('No duplicate classification call')):
            result=understand('remove first place day two',{'draft':{'days':3},'messages':[]},True)
            self.assertEqual(result.intent,'replanning')
            self.assertEqual(result.fields.modification_day,2)
            check_selection('modify_itinerary')
            with self.assertRaises(Conflict):check_selection('save_trip')
            self.assertEqual(proposal.call_count,1)

    def test_consult_and_propose_cannot_commit(self):
        for mode in ('consult','propose'):
            with selection_scope():
                interpret_proposal({'name':'modify_itinerary','args':{'interaction_mode':mode}},Understanding,True)
                with self.assertRaises(Conflict):check_selection('modify_itinerary')

    def test_missing_plan_and_unknown_control_rejected(self):
        with selection_scope(),self.assertRaises(ValueError):interpret_proposal({'name':'modify_itinerary','args':{}},Understanding,False)
        with selection_scope(),self.assertRaises(ValueError):interpret_proposal({'name':'continue_conversation','args':{'intent':'trip_planning'}},Understanding,False)

    def test_scope_does_not_leak_to_next_request(self):
        with selection_scope():
            interpret_proposal({'name':'get_current_plan','args':{}},Understanding,True)
            with self.assertRaises(Conflict):check_selection('modify_itinerary')
        check_selection('modify_itinerary')

    def test_short_requirement_reply_still_requests_native_proposal(self):
        from types import SimpleNamespace
        from app.workflows.chat_workflow import ChatWorkflow,UnifiedChatRequest
        conversation={'conversation_id':'c','draft':{'city':'Da Nang'},'messages':[],
                      'pending_fields':['days'],'trip_id':None}
        decision=Understanding(intent='trip_planning',fields={'days':3},interaction_mode='execute')
        with patch.dict(os.environ,{'GEMINI_TOOL_CALLING':'true'}),patch('app.workflows.chat_workflow.ConversationStore') as memory,patch('app.agents.chat_understanding.understand',return_value=decision) as propose,patch('app.workflows.draft_planning_workflow.DraftPlanningWorkflow') as planner:
            memory.return_value.get.return_value=conversation
            planner.return_value.chat.return_value={'status':'needs_clarification'}
            result=ChatWorkflow(SimpleNamespace(store=object()))._run(UnifiedChatRequest(user_id='user',message='3',use_llm=True,preview_only=True))
            self.assertEqual(propose.call_count,1)
            self.assertEqual(result['status'],'needs_clarification')

if __name__=='__main__':unittest.main()
