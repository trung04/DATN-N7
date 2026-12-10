import unittest
from unittest.mock import patch
from app.modules.trip_planner.time_parser import parse_daily_window
from app.agents.chat_understanding import Understanding
from tests import test_recommendation as fixtures


class TimeParserTests(unittest.TestCase):
    def test_explicit_clock_formats(self):
        for text,start,end in [('từ 9h đến 18h','09:00','18:00'),('9h–18h','09:00','18:00'),
            ('từ 9 giờ sáng đến 5 giờ chiều','09:00','17:00'),('9:30 - 18:15','09:30','18:15'),
            ('9h30 đến 18h15','09:30','18:15'),('từ 9 đến 18 giờ','09:00','18:00'),
            ('từ 9h tới 18h','09:00','18:00'),('từ 08:00 đến 22:00','08:00','22:00')]:
            with self.subTest(text=text):self.assertEqual(parse_daily_window(text),{'start':start,'end':end})
    def test_date_and_day_ranges_are_not_clock_ranges(self):
        for text in ['01/12/2026','2026-12-01','đi 3–5 ngày','từ ngày 1 đến ngày 3']:
            with self.subTest(text=text):self.assertIsNone(parse_daily_window(text))


class WindowEvidenceTests(unittest.TestCase):
    def setUp(self):
        from types import SimpleNamespace
        from app.modules.trip_planner.requirement_extractor import RequirementExtractor
        self.extractor=RequirementExtractor(SimpleNamespace(places=lambda:[]))

    def test_complete_user_prompt_accepts_colon_window(self):
        message='Lập lịch trình du lịch Đà Nẵng 3 ngày, khởi hành ngày 15/12/2026, cho 2 người lớn, di chuyển tại điểm đến bằng ô tô. Mỗi ngày tham quan từ 08:00 đến 22:00, tự phân bổ thời gian hoạt động trong khung giờ này.'
        result=self.extractor.extract(message,fields_override={'daily_window':{'start':'08:00','end':'22:00'}})
        self.assertEqual(result['draft']['daily_window'],{'start':'08:00','end':'22:00'})
        self.assertFalse(result['draft'].get('unresolved_constraints'))

    def test_valid_window_resolves_only_the_old_clock_blocker(self):
        from app.modules.trip_planner.time_parser import MISSING_WINDOW_CONSTRAINT
        context={'unresolved_constraints':[MISSING_WINDOW_CONSTRAINT,'Unverified accessibility']}
        result=self.extractor.extract('Mỗi ngày từ 08:00 đến 22:00',context,
            fields_override={'daily_window':{'start':'08:00','end':'22:00'},
                             'unresolved_constraints':context['unresolved_constraints']})
        self.assertEqual(result['draft']['unresolved_constraints'],['Unverified accessibility'])

    def test_local_parser_recovers_window_omitted_by_model(self):
        from app.modules.trip_planner.time_parser import MISSING_WINDOW_CONSTRAINT
        result=self.extractor.extract('Mỗi ngày từ 08:00 đến 22:00',
            {'unresolved_constraints':[MISSING_WINDOW_CONSTRAINT]},fields_override={})
        self.assertEqual(result['draft']['daily_window'],{'start':'08:00','end':'22:00'})
        self.assertFalse(result['draft'].get('unresolved_constraints'))

    def test_vague_change_still_rejects_invented_window(self):
        from app.modules.trip_planner.time_parser import MISSING_WINDOW_CONSTRAINT
        result=self.extractor.extract('Tôi muốn tham quan muộn hơn',
            fields_override={'daily_window':{'start':'10:00','end':'20:00'}})
        self.assertNotIn('daily_window',result['draft'])
        self.assertIn(MISSING_WINDOW_CONSTRAINT,result['draft']['unresolved_constraints'])

    def test_meal_range_does_not_resolve_daily_window_blocker(self):
        from app.modules.trip_planner.time_parser import MISSING_WINDOW_CONSTRAINT
        result=self.extractor.extract('Bữa trưa từ 12:00 đến 13:00',
            {'unresolved_constraints':[MISSING_WINDOW_CONSTRAINT]},fields_override={})
        self.assertIn(MISSING_WINDOW_CONSTRAINT,result['draft']['unresolved_constraints'])
        self.assertNotIn('daily_window',result['draft'])

    def test_model_echo_cannot_reintroduce_resolved_clock_blocker(self):
        from app.modules.trip_planner.time_parser import MISSING_WINDOW_CONSTRAINT
        result=self.extractor.extract('Không có địa điểm bắt buộc',
            {'daily_window':{'start':'08:00','end':'22:00'}},
            fields_override={'unresolved_constraints':[MISSING_WINDOW_CONSTRAINT]})
        self.assertFalse(result['draft'].get('unresolved_constraints'))


class ChatTimeRecoveryTests(unittest.TestCase):
    def setUp(self):
        from datetime import datetime
        fixtures.APITests.setUp(self)
        clock=patch('app.modules.trip_planner.input_gate.datetime')
        mocked=clock.start();mocked.now.return_value=datetime.fromisoformat('2026-11-30T12:00:00+07:00')
        self.addCleanup(clock.stop)
    tearDown=fixtures.APITests.tearDown

    def test_exact_reported_message_does_not_reask_known_window(self):
        message='Lập lịch Đà Nẵng 1 ngày vào 01/12/2026, 2 người, đi ô tô, từ 9h đến 18h. Tôi thích biển và ẩm thực.'
        decision=Understanding(intent='trip_planning',fields={'city':'Đà Nẵng','days':1,'start_date':'2026-12-01',
            'party_size':2,'transport':'driving','preferences':['biển','ẩm thực']},
            clarification_required=True,ask_fields=['daily_window'],answer='Bạn cho mình biết khung giờ nhé?')
        fixtures.APITests.seed(self,fixtures.place('beach',name='Bãi biển A'))
        matrix={'source':'test','estimated':False,'warnings':[], 'minutes':[[0]],'kilometers':[[0]]}
        with patch('app.llm.client.GeminiClient.generate',return_value=decision), \
             patch('app.agents.response_agent.present',return_value=None), \
             patch('app.modules.trip_planner.ors_matrix.OrsMatrix.build',return_value=matrix):
            data=self.client.post('/api/v1/chat',json={'user_id':'u','message':message,'use_llm':True,'preview_only':True}).json()
        self.assertEqual(data['extraction']['draft']['daily_window'],{'start':'09:00','end':'18:00'})
        self.assertEqual(data['status'],'preview_created')
        self.assertEqual(data['extraction']['draft']['duration_focus'],[])
        self.assertEqual(data['trip']['days'][0]['window'],{'start':'09:00','end':'18:00'})
