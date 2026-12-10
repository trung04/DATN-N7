import unittest
from app.modules.trip_planner.input_gate import check_inputs


class InputGateTests(unittest.TestCase):
    def draft(self):
        return {'city':'Đà Nẵng','start_date':'2099-12-25','days':3,'preferences':['biển']}

    def test_optional_fields_do_not_block_planning(self):
        draft=self.draft();conv={}
        message=check_inputs('25/12/2099',draft,conv)
        self.assertIsNone(message)
        self.assertEqual(draft['transport'],'driving')
        self.assertEqual(draft['party_size'],1)

    def test_defaults_and_complete_changes_plan_without_confirmation(self):
        draft=self.draft();conv={}
        self.assertIsNone(check_inputs('dung mac dinh',draft,conv))
        self.assertEqual(draft['transport'],'driving')
        draft['party_size']=4
        self.assertIsNone(check_inputs('4 nguoi',draft,conv))

    def test_missing_preferences_allowed_but_explicit_past_date_rejected(self):
        draft=self.draft();draft.pop('preferences');conv={}
        self.assertIsNone(check_inputs('dùng mặc định',draft,conv))
        self.assertEqual(draft['preferences'],[])
        draft['preferences']=['biển'];draft['start_date']='2000-01-01'
        self.assertIn('đã qua',check_inputs('xác nhận',draft,conv))

    def test_city_and_days_only_create_valid_engine_request(self):
        from app.modules.trip_planner.schemas import TripRequest
        draft={'city':'Đà Nẵng','days':2};conv={}
        self.assertIsNone(check_inputs('Lập lịch Đà Nẵng 2 ngày',draft,conv))
        request=TripRequest.model_validate({**draft,'user_id':'u'})
        self.assertEqual(request.days,2)
        self.assertEqual(request.preferences,[])
        self.assertEqual(conv['planning_assumptions']['start_date'],draft['start_date'])
        self.assertEqual(conv['pending_fields'],[])

    def test_missing_city_or_days_still_asks_without_defaulting_them(self):
        for draft in ({'city':'Đà Nẵng'},{'days':2},{}):
            conv={};self.assertIsNotNone(check_inputs('Lập lịch',draft,conv))
            self.assertNotIn('start_date',draft)
            self.assertTrue(set(conv['pending_fields'])<= {'city','days'})

    def test_explicit_values_and_focus_are_not_overwritten(self):
        draft={**self.draft(),'party_size':4,'transport':'cycling',
               'daily_window':{'start':'08:00','end':'22:00'},
               'preferences':['biển','tâm linh'],'duration_focus':['biển']}
        conv={};self.assertIsNone(check_inputs('Lập lịch',draft,conv))
        self.assertEqual(draft['party_size'],4)
        self.assertEqual(draft['transport'],'cycling')
        self.assertEqual(draft['daily_window']['end'],'22:00')
        self.assertEqual(draft['duration_focus'],['biển'])
        self.assertEqual(conv['planning_assumptions'],{})

    def test_multiple_interests_no_longer_require_focus_question(self):
        draft={'city':'Đà Nẵng','days':2,'preferences':['biển','ẩm thực']};conv={}
        self.assertIsNone(check_inputs('Lập lịch',draft,conv))
        self.assertEqual(draft['duration_focus'],[])

    def test_invalid_explicit_days_or_window_are_not_replaced(self):
        from pydantic import ValidationError
        for extra in ({'days':15},{'daily_window':{'start':'22:00','end':'08:00'}}):
            draft={'city':'Đà Nẵng','days':2,**extra}
            with self.assertRaises(ValidationError):check_inputs('Lập lịch',draft,{})

    def test_assumptions_stable_and_confirmation_removes_only_supplied_field(self):
        from app.modules.trip_planner.input_gate import acknowledge_supplied_fields,planning_defaults_note
        draft={'city':'Đà Nẵng','days':2};conv={}
        check_inputs('Lập lịch',draft,conv);original=draft['start_date']
        check_inputs('xem lịch',draft,conv)
        self.assertEqual(draft['start_date'],original)
        self.assertIn('chưa chốt ngày khởi hành',planning_defaults_note(conv))
        acknowledge_supplied_fields(conv,{'start_date':'2099-12-25','preferences':['biển']})
        self.assertNotIn('start_date',conv['planning_assumptions'])
        self.assertNotIn('preferences',conv['planning_assumptions'])
        self.assertIn('party_size',conv['planning_assumptions'])
