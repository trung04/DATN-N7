"""Reported V1 sequence, including contradictory structured LLM fields/prose."""
import unittest
from datetime import date,datetime
from unittest.mock import patch
from app.modules.trip_planner.temporal_requirements import temporal_evidence
from app.modules.trip_planner.requirement_extractor import RequirementExtractor
from app.agents.chat_understanding import Understanding
from app.agents.response_agent import GroundedResponse
from app.memory.conversation_store import ConversationStore
from tests import test_recommendation as fixtures


class TemporalConversationTests(unittest.TestCase):
    def setUp(self):
        fixtures.APITests.setUp(self)
        for module in ('app.modules.trip_planner.temporal_requirements','app.modules.trip_planner.input_gate'):
            clock=patch(module+'.datetime');fake=clock.start()
            fake.now.return_value=datetime.fromisoformat('2026-12-03T10:00:00+07:00');self.addCleanup(clock.stop)
    tearDown=fixtures.APITests.tearDown
    seed=fixtures.APITests.seed

    @staticmethod
    def matrix(points,*args):
        n=len(points);return {'source':'ors','estimated':False,'warnings':[],
            'minutes':[[0 if i==j else 5 for j in range(n)] for i in range(n)],
            'kilometers':[[0 if i==j else 1 for j in range(n)] for i in range(n)]}

    def speak(self,text,decision,cid=None):
        def generate(client,system,payload,schema):
            if schema is Understanding:return decision
            if schema is GroundedResponse:return GroundedResponse(answer='Lịch trình đã được kiểm tra, bạn xem bên cạnh nhé.')
            raise AssertionError('Unexpected LLM call')
        with patch('app.llm.client.GeminiClient.generate',autospec=True,side_effect=generate) as llm,patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',side_effect=self.matrix):
            response=self.client.post('/api/v1/chat',json={'user_id':'u','message':text,'conversation_id':cid,'use_llm':True,'preview_only':True})
        self.assertEqual(response.status_code,200,response.text);self.calls=llm.call_count;return response.json()

    def test_relative_departure_offset_is_not_trip_duration(self):
        for text,days,departure in [('khởi hành 3 ngày nữa',None,'2026-12-06'),
            ('khởi hành sau 5 ngày, đi 2 ngày',2,'2026-12-08'),
            ('Đi 4 ngày, khởi hành 2 ngày nữa',4,'2026-12-05')]:
            result=temporal_evidence(text,date(2026,12,3))
            self.assertEqual(result['days'],days);self.assertEqual(result['start_date'],departure)

    def test_wrong_model_duration_and_date_are_overridden_by_explicit_evidence(self):
        extractor=RequirementExtractor(self.app.state.recommendation.store)
        ctx={'days':2,'start_date':'2026-06-12'}
        data=extractor.extract('06/12/2026',ctx,fields_override={'days':3,'start_date':'2026-06-12'})['draft']
        self.assertEqual(data['days'],2);self.assertEqual(data['start_date'],'2026-12-06')
        data=extractor.extract('8h-22h',data,fields_override={'days':3,'start_date':'2026-06-12'})['draft']
        self.assertEqual(data['days'],2);self.assertEqual(data['start_date'],'2026-12-06')
        self.assertEqual(data['daily_window'],{'start':'08:00','end':'22:00'})

    def test_reported_four_turn_sequence_keeps_two_days_and_plans_after_no_focus(self):
        self.seed(*(fixtures.place(str(i),name='Bãi biển '+str(i),duration_minutes=60) for i in range(16)))
        first=self.speak('Lập lịch trình Đà Nẵng 2 ngày cho 2 người, ưu tiên biển và ẩm thực',
            Understanding(intent='trip_planning',fields={'city':'Đà Nẵng','days':2,'party_size':2,'preferences':['biển','ẩm thực']},
                answer='Tôi đã ghi nhận. Bạn có muốn điều chỉnh thời gian hay phương tiện không?'))
        cid=first['conversation_id'];self.assertNotIn('đã ghi nhận',first['message']);self.assertIsNone(first['trip'])
        second=self.speak('khởi hành 3 ngày nữa và di chuyển bằng ô tô',
            Understanding(intent='trip_planning',fields={'days':3,'start_date':'2026-12-06','transport':'driving'},
                answer='Tôi đã ghi nhận chuyến đi 3 ngày. Bạn muốn khung giờ nào?',ask_fields=['daily_window']),cid)
        self.assertEqual(second['extraction']['draft']['days'],2)
        self.assertEqual(second['extraction']['draft']['start_date'],'2026-12-06')
        self.assertNotIn('3 ngày',second['message']);self.assertNotIn('ngày khởi hành',second['message'])
        third=self.speak('8h-22h',Understanding(intent='trip_planning',fields={'days':3},clarification_required=True,
            ask_fields=['start_date'],answer='Tôi đang tạo chuyến đi 3 ngày. Bạn bổ sung ngày khởi hành nhé?'),cid)
        self.assertEqual(third['extraction']['draft']['days'],2)
        self.assertEqual(third['extraction']['draft']['start_date'],'2026-12-06')
        self.assertIn('nhiều thời gian',third['message']);self.assertNotIn('đang tạo',third['message'])
        self.assertNotIn('ngày khởi hành',third['message']);self.assertIsNone(third['trip'])
        last=self.speak('không',Understanding(intent='general_chat',answer='Không tạo lịch.'),cid)
        self.assertEqual(last['status'],'preview_created',last)
        self.assertEqual(len(last['trip']['days']),2);self.assertEqual(last['trip']['start_date'],'2026-12-06')
        self.assertTrue(all(d['window']=={'start':'08:00','end':'22:00'} for d in last['trip']['days']))
        self.assertEqual(last['extraction']['draft']['duration_focus'],[])
        self.assertEqual(self.calls,1)  # presentation only; short option never re-extracted by LLM

    def test_past_date_is_rejected_then_corrected_even_when_model_repeats_wrong_date(self):
        store=ConversationStore(self.app.state.recommendation.store);conv=store.get(None,'u')
        conv['draft']={'city':'Đà Nẵng','days':2,'party_size':2,'preferences':['biển'],'transport':'driving',
            'daily_window':{'start':'08:00','end':'22:00'},'duration_focus':[]}
        store.save('u',conv)
        bad=self.speak('ngày khởi hành 12/06/2026',Understanding(intent='trip_planning',fields={'start_date':'2026-12-06'},
            answer='Tôi đang tạo lịch trình cho bạn!'),conv['conversation_id'])
        self.assertEqual(bad['status'],'needs_clarification');self.assertIn('đã qua',bad['message'])
        self.assertEqual(bad['extraction']['draft']['start_date'],'2026-06-12');self.assertNotIn('đang tạo',bad['message'])
        self.seed(*(fixtures.place(str(i)) for i in range(8)))
        fixed=self.speak('06/12/2026',Understanding(intent='trip_planning',fields={'days':3,'start_date':'2026-06-12'},
            answer='Tôi đang tạo chuyến đi 3 ngày từ 12/06/2026.',clarification_required=True,ask_fields=['start_date']),conv['conversation_id'])
        self.assertEqual(fixed['status'],'preview_created',fixed)
        self.assertEqual(fixed['trip']['start_date'],'2026-12-06');self.assertEqual(len(fixed['trip']['days']),2)
        self.assertNotIn('12/06/2026',fixed['message'])

    def test_explicit_duration_change_still_allowed(self):
        result=RequirementExtractor(self.app.state.recommendation.store).extract('Đổi thành 4 ngày',{'days':2},fields_override={'days':4})
        self.assertEqual(result['draft']['days'],4)
        extension=RequirementExtractor(self.app.state.recommendation.store).extract('Ở thêm 3 ngày nữa',{'days':2},fields_override={'days':5})
        self.assertEqual(extension['draft']['days'],5);self.assertNotIn('start_date',extension['draft'])

    def test_no_answer_is_contextual_only_for_focus_question(self):
        store=ConversationStore(self.app.state.recommendation.store);conv=store.get(None,'u');conv['draft']={'city':'Đà Nẵng'}
        conv['pending_fields']=['start_date'];store.save('u',conv)
        data=self.speak('không',Understanding(intent='trip_planning',clarification_required=True,ask_fields=['start_date'],answer='Bạn muốn đi ngày nào khác?'),conv['conversation_id'])
        self.assertEqual(data['status'],'needs_clarification');self.assertEqual(self.calls,1)
        self.assertIsNone(data['trip'])
