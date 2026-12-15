"""Two-slot creation, optional refinement and preservation of validation boundaries."""
import unittest
from unittest.mock import patch
from tests import test_recommendation as fixtures
from app.agents.chat_understanding import Understanding
from app.modules.trip_planner.schemas import ChatRequest
from app.workflows.draft_planning_workflow import DraftPlanningWorkflow


class MinimalPlannerChatTests(unittest.TestCase):
    setUp=fixtures.APITests.setUp
    tearDown=fixtures.APITests.tearDown
    seed=fixtures.APITests.seed

    @staticmethod
    def matrix(points,*args):
        n=len(points)
        return {'source':'test','estimated':False,'warnings':[],
                'minutes':[[0 if i==j else 5 for j in range(n)] for i in range(n)],
                'kilometers':[[0 if i==j else 1 for j in range(n)] for i in range(n)]}

    def test_minimal_http_request_creates_preview_and_refines_date(self):
        self.seed(*(fixtures.place(str(i),name='Điểm '+str(i)) for i in range(6)))
        body={'user_id':'u','preview_only':True,'intent':'trip_planning',
              'message':'Lập lịch Đà Nẵng 2 ngày'}
        with patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix), \
             patch('app.modules.trip_planner.route_matrix.RouteMatrix.build',side_effect=self.matrix):
            response=self.client.post('/api/v1/chat',json=body)
            self.assertEqual(response.status_code,200,response.text)
            first=response.json()
            self.assertEqual(first['status'],'preview_created',first)
            self.assertEqual(len(first['trip']['days']),2)
            self.assertNotIn('Bản nháp đang dùng giả định',first['message'])
            self.assertNotIn('chưa chốt ngày khởi hành',first['message'])
            self.assertIn('**Ngày 1**',first['message'])
            self.assertIn('start_date',first['planning_assumptions'])
            actions=first.get('suggested_actions',[])
            self.assertFalse(any(a['label']=='Bổ sung ngày khởi hành' for a in actions))
            response=self.client.post('/api/v1/chat',json={**body,'conversation_id':first['conversation_id'],
                'message':'Khởi hành ngày 25/12/2099, đi 2 người bằng xe đạp, thích biển'})
            self.assertEqual(response.status_code,200,response.text)
            second=response.json()
            # Changing the whole-trip date creates a new preview by design;
            # it must keep the same conversation and preserve trip length.
            self.assertEqual(second['status'],'preview_created',second['status'])
            self.assertEqual(second['conversation_id'],first['conversation_id'])
            from app.memory.conversation_store import ConversationStore
            conv=ConversationStore(self.app.state.recommendation.store).get(first['conversation_id'],'u')
            self.assertEqual(conv['draft']['start_date'],'2099-12-25')
            self.assertEqual(conv['draft']['days'],2)
            self.assertEqual(conv['draft']['party_size'],2)
            for key in ('start_date','party_size','transport','preferences'):
                self.assertNotIn(key,second['planning_assumptions'])

    def test_llm_optional_question_does_not_prevent_creation(self):
        self.seed(*(fixtures.place(str(i)) for i in range(4)))
        body=ChatRequest(user_id='u',preview_only=True,message='Lập lịch Đà Nẵng 2 ngày')
        understanding=Understanding(intent='trip_planning',fields={'city':'Đà Nẵng','days':2},
            clarification_required=True,ask_fields=['start_date','preferences'],answer='Bạn muốn đi ngày nào?')
        with patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix), \
             patch('app.modules.trip_planner.route_matrix.RouteMatrix.build',side_effect=self.matrix):
            result=DraftPlanningWorkflow(self.app.state.recommendation).chat(body,understanding)
        self.assertEqual(result['status'],'preview_created',result)

    def test_explicit_partial_date_is_still_clarified(self):
        response=self.client.post('/api/v1/chat',json={'user_id':'u','preview_only':True,
            'intent':'trip_planning','message':'Lập lịch Đà Nẵng 2 ngày, khởi hành ngày 15'})
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.json()['status'],'needs_clarification')
        self.assertIn('tháng',response.json()['message'])

    def test_native_optional_questions_cannot_block_a_valid_two_slot_request(self):
        """The model may ask optional questions; validated workflow still creates."""
        self.seed(*(fixtures.place(str(i)) for i in range(6)))
        proposal={'name':'create_itinerary','args':{'fields':{'city':'Đà Nẵng','days':2,'party_size':2},
            'interaction_mode':'execute','clarification_required':True,'ask_fields':['start_date','preferences'],
            'answer':'Bạn cho mình biết thêm ngày khởi hành và trải nghiệm bạn thích nhé?'}}
        import os
        with patch.dict(os.environ,{'GEMINI_TOOL_CALLING':'true'}), \
             patch('app.llm.client.GeminiClient.propose_tool',return_value=proposal), \
             patch('app.agents.response_agent.present',return_value=None), \
             patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix), \
             patch('app.modules.trip_planner.route_matrix.RouteMatrix.build',side_effect=self.matrix):
            response=self.client.post('/api/v1/chat',json={'user_id':'u','preview_only':True,'use_llm':True,
                'message':'Lập lịch trình Đà Nẵng 2 ngày cho 2 người'})
        self.assertEqual(response.status_code,200,response.text)
        result=response.json()
        self.assertEqual(result['status'],'preview_created',result)
        self.assertEqual(len(result['trip']['days']),2)
        self.assertEqual(result['trip']['party_size'],2)
        self.assertNotIn('party_size',result['planning_assumptions'])
        self.assertIn('start_date',result['planning_assumptions'])
        self.assertNotIn('Bạn cho mình biết thêm ngày khởi hành',result['message'])
        self.assertLessEqual(len(result['suggested_actions']),4)
        from app.memory.conversation_store import ConversationStore
        conv=ConversationStore(self.app.state.recommendation.store).get(result['conversation_id'],'u')
        self.assertEqual(set(conv['suggested_actions']),{a['id'] for a in result['suggested_actions']})
