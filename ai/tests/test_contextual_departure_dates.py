import unittest
from datetime import date
from app.modules.trip_planner.temporal_requirements import temporal_evidence
from app.guardrails import rule_verdict,Decision
from app.agents.chat_understanding import Understanding
from app.memory.conversation_store import ConversationStore
from tests import test_temporal_conversation_regression as temporal_tests


class DateEvidenceTests(unittest.TestCase):
    def test_day_only_fragments_never_guess_month_or_year(self):
        context={'pending_fields':['start_date']}
        for text in ('Khởi hành 15 đi ô tô','Ngày 15 8h-20h','15'):
            with self.subTest(text=text):
                result=temporal_evidence(text,date(2026,12,4),context)
                self.assertIsNone(result['start_date'])
                self.assertEqual(result['partial_date'],{'day':15})
        result=temporal_evidence('tháng 12',context={'pending_start_date':{'day':15}})
        self.assertEqual(result['partial_date'],{'day':15,'month':12})
        result=temporal_evidence('năm 2026',context={'pending_start_date':result['partial_date']})
        self.assertEqual(result['start_date'],'2026-12-15')
        self.assertIsNone(temporal_evidence('Ngày 2',context={'start_date':'2026-12-15'})['partial_date'])

    def test_spelled_offsets_do_not_change_trip_length(self):
        for text,expected in [('hai ngày nữa',2),('sau ba ngày',3),('mười hai ngày nữa',12),('hai mươi mốt ngày nữa',21)]:
            with self.subTest(text=text):
                result=temporal_evidence(text,date(2026,12,3))
                from datetime import timedelta
                self.assertEqual(result['start_date'],(date(2026,12,3)+timedelta(days=expected)).isoformat())
                self.assertIsNone(result['days'])

    def test_spelled_duration_and_departure_are_separate(self):
        result=temporal_evidence('Đi hai ngày, khởi hành ba ngày nữa',date(2026,12,3))
        self.assertEqual(result['days'],2)
        self.assertEqual(result['start_date'],'2026-12-06')

    def test_partial_date_uses_confirmed_year_only(self):
        result=temporal_evidence('Ngày khởi hành 16/12',date(2026,12,3),{'start_date':'2026-12-05'})
        self.assertEqual(result['start_date'],'2026-12-16')
        unknown=temporal_evidence('16/12',date(2026,12,3))
        self.assertIsNone(unknown['start_date'])
        self.assertEqual(unknown['partial_date'],{'day':16,'month':12})
        resolved=temporal_evidence('năm 2027',date(2026,12,3),{'pending_start_date':unknown['partial_date']})
        self.assertEqual(resolved['start_date'],'2027-12-16')

    def test_partial_dates_are_allowed_as_active_task_answers(self):
        state={'draft':{'city':'Đà Nẵng'},'pending_fields':['start_date']}
        for text in ('16/12','ngày 16/12','Ngày khởi hành 16/12','16/12/2026'):
            with self.subTest(text=text):self.assertEqual(rule_verdict(text,state).decision,Decision.ALLOW)
        self.assertEqual(rule_verdict('125 nhân 32 bằng bao nhiêu?',state).decision,Decision.BLOCK)


class CalendarConversationTests(unittest.TestCase):
    setUp=temporal_tests.TemporalConversationTests.setUp
    tearDown=temporal_tests.TemporalConversationTests.tearDown
    speak=temporal_tests.TemporalConversationTests.speak
    matrix=staticmethod(temporal_tests.TemporalConversationTests.matrix)

    def first(self):
        return self.speak('Lập lịch trình Đà Nẵng 2 ngày cho 2 người, ưu tiên biển và ẩm thực',
            Understanding(intent='trip_planning',fields={'city':'Đà Nẵng','days':2,'party_size':2,'preferences':['biển','ẩm thực']}))

    def test_reported_day_only_sequence_keeps_clock_transport_and_preferences(self):
        cid=self.first()['conversation_id']
        reply=self.speak('Khởi hành 15 đi ô tô',Understanding(intent='trip_planning',fields={'transport':'driving','start_date':'2026-12-15'}),cid)
        self.assertIn('ngày 15 tháng nào, năm nào',reply['message'])
        self.assertNotIn('start_date',reply['extraction']['draft'])
        reply=self.speak('Ngày 15 8h-20h',Understanding(intent='trip_planning'),cid)
        self.assertIn('tháng nào, năm nào',reply['message'])
        self.assertEqual(reply['extraction']['draft']['daily_window'],{'start':'08:00','end':'20:00'})
        reply=self.speak('15',Understanding(intent='trip_planning'),cid)
        self.assertIn('ngày 15 tháng nào, năm nào',reply['message'])
        reply=self.speak('15/12/2026',Understanding(intent='trip_planning'),cid)
        draft=reply['extraction']['draft']
        self.assertEqual(draft['start_date'],'2026-12-15')
        self.assertEqual(draft['days'],2)
        self.assertEqual(draft['transport'],'driving')
        self.assertEqual(draft['preferences'],['biển','ẩm thực'])
        self.assertEqual(draft['daily_window'],{'start':'08:00','end':'20:00'})
        conv=ConversationStore(self.app.state.recommendation.store).get(cid,'u')
        self.assertNotIn('pending_start_date',conv)

    def test_literal_full_date_survives_native_omitted_slot(self):
        from app.modules.trip_planner.requirement_extractor import RequirementExtractor
        result=RequirementExtractor(self.app.state.recommendation.store).extract('15/12/2026',
            {'city':'Đà Nẵng','days':2,'pending_start_date':{'day':15}},False,
            fields_override={},strict_fields_override=True)
        self.assertEqual(result['draft']['start_date'],'2026-12-15')

    def test_departure_reply_cannot_create_a_window_change_from_model_defaults(self):
        from app.modules.trip_planner.time_parser import MISSING_WINDOW_CONSTRAINT
        cid=self.first()['conversation_id']
        self.speak('Khởi hành ngày 15 đi ô tô',Understanding(intent='trip_planning',fields={'transport':'driving'}),cid)
        reply=self.speak('ngày 15/12/2026',Understanding(intent='trip_planning',fields={
            'daily_window':{'start':'09:00','end':'18:00'},'unresolved_constraints':[MISSING_WINDOW_CONSTRAINT]}),cid)
        self.assertEqual(reply['status'],'needs_clarification',reply)
        self.assertEqual(reply['extraction']['draft']['start_date'],'2026-12-15')
        self.assertNotIn('daily_window',reply['extraction']['draft'])
        self.assertFalse(reply['extraction']['draft'].get('unresolved_constraints'))
        self.assertIn('khung giờ',reply['message'])
        self.assertNotIn('còn chặn',reply['message'])
        self.assertNotIn('đổi khung giờ',reply['message'])
        conv=ConversationStore(self.app.state.recommendation.store).get(cid,'u')
        self.assertEqual(conv['pending_fields'],['daily_window'])

    def test_departure_reply_repairs_old_false_window_blocker_only(self):
        from app.modules.trip_planner.time_parser import MISSING_WINDOW_CONSTRAINT
        from app.modules.trip_planner.requirement_extractor import RequirementExtractor
        data=RequirementExtractor(self.app.state.recommendation.store).extract('ngày 15/12/2026',
            {'unresolved_constraints':[MISSING_WINDOW_CONSTRAINT,'Cần xác minh khả năng tiếp cận']},fields_override={})
        self.assertEqual(data['draft']['unresolved_constraints'],['Cần xác minh khả năng tiếp cận'])

    def test_missing_clock_question_has_no_internal_blocker_prose(self):
        from app.modules.trip_planner.input_gate import check_inputs
        from app.modules.trip_planner.time_parser import MISSING_WINDOW_CONSTRAINT
        state={}
        answer=check_inputs('',{'unresolved_constraints':[MISSING_WINDOW_CONSTRAINT]},state)
        self.assertEqual(state['pending_fields'],['daily_window'])
        self.assertIn('từ mấy giờ đến mấy giờ',answer)
        self.assertNotIn(MISSING_WINDOW_CONSTRAINT,answer)
        self.assertNotIn('còn chặn',answer)

    def test_reported_sequence_retains_departure_and_two_trip_days(self):
        first=self.first();cid=first['conversation_id']
        reply=self.speak('hai ngày nữa , 8h-21h',Understanding(intent='trip_planning',fields={'days':3}),cid)
        draft=reply['extraction']['draft']
        self.assertEqual(draft['start_date'],'2026-12-05')
        self.assertEqual(draft['days'],2)
        self.assertEqual(draft['daily_window'],{'start':'08:00','end':'21:00'})
        self.assertNotIn('biết thêm ngày khởi hành',reply['message'])
        for text in ['Ngày khởi hành 16/12','16/12','ngày 16/12']:
            reply=self.speak(text,Understanding(intent='trip_planning',fields={'start_date':'2026-06-12'}),cid)
            self.assertNotEqual(reply.get('status'),'out_of_scope')
            self.assertEqual(reply['extraction']['draft']['start_date'],'2026-12-16')
            self.assertEqual(reply['extraction']['draft']['days'],2)

    def test_missing_year_is_asked_once_and_completed_from_next_turn(self):
        first=self.first();cid=first['conversation_id']
        reply=self.speak('16/12',Understanding(intent='trip_planning',fields={'start_date':'2026-12-16'}),cid)
        self.assertIn('16/12 năm nào',reply['message'])
        self.assertNotIn('start_date',reply['extraction']['draft'])
        reply=self.speak('2027',Understanding(intent='trip_planning'),cid)
        self.assertEqual(reply['extraction']['draft']['start_date'],'2027-12-16')
        self.assertEqual(reply['extraction']['draft']['days'],2)
        conv=ConversationStore(self.app.state.recommendation.store).get(cid,'u')
        self.assertNotIn('pending_start_date',conv)


if __name__=='__main__':unittest.main()
