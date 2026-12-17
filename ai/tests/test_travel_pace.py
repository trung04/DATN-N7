import unittest
from types import SimpleNamespace
from app.modules.trip_planner.travel_pace import apply_pace
from app.modules.trip_planner.requirement_extractor import RequirementExtractor
from app.modules.trip_planner.input_gate import check_inputs


class TravelPaceTests(unittest.TestCase):
    def test_presets_cap_activity_without_changing_clock_window(self):
        for pace,minutes in [('relaxed',240),('balanced',360),('explore',480)]:
            fields={'travel_pace':pace,'daily_window':{'start':'08:00','end':'21:00'}}
            apply_pace(fields)
            self.assertEqual(fields['max_daily_activity_minutes'],minutes)
            self.assertEqual(fields['daily_window'],{'start':'08:00','end':'21:00'})
            self.assertNotIn('stops_per_day',fields)

    def test_explicit_custom_time_beats_preset(self):
        fields={'travel_pace':'relaxed','max_daily_activity_minutes':180}
        apply_pace(fields)
        self.assertEqual(fields['max_daily_activity_minutes'],180)

    def test_custom_pace_requires_a_number_instead_of_inventing_it(self):
        draft={'city':'Đà Nẵng','days':2,'travel_pace':'custom'}
        apply_pace(draft)
        answer=check_inputs('Nhịp độ tùy chỉnh',draft,{})
        self.assertIn('bao nhiêu giờ',answer)
        self.assertNotIn('max_daily_activity_minutes',draft)

    def test_default_chat_pace_is_balanced_without_forcing_place_count(self):
        draft={'city':'Đà Nẵng','days':2,'start_date':'2099-12-01'}
        self.assertIsNone(check_inputs('Lập lịch',draft,{}))
        self.assertEqual(draft['travel_pace'],'balanced')
        self.assertEqual(draft['max_daily_activity_minutes'],360)

    def test_explicit_budget_is_not_replaced_by_default_pace(self):
        draft={'city':'Đà Nẵng','days':2,'start_date':'2099-12-01','max_daily_activity_minutes':180}
        check_inputs('Lập lịch',draft,{})
        self.assertEqual(draft['max_daily_activity_minutes'],180)

    def test_ui_pace_is_extracted_without_llm_and_survives_new_window(self):
        extracted=RequirementExtractor(SimpleNamespace(places=lambda:[])).extract('Điểm đến: Đà Nẵng, Số ngày đi: 2 ngày, Nhịp độ du lịch: Thư thả',{},False)
        self.assertEqual(extracted['draft']['travel_pace'],'relaxed')
        self.assertEqual(extracted['draft']['max_daily_activity_minutes'],240)
        changed=RequirementExtractor(SimpleNamespace(places=lambda:[])).extract('Mỗi ngày từ 8h đến 21h',extracted['draft'],False)
        self.assertEqual(changed['draft']['max_daily_activity_minutes'],240)

    def test_structured_pace_with_custom_minutes_preserves_both(self):
        result=RequirementExtractor(SimpleNamespace(places=lambda:[])).extract('Nhịp độ cân bằng nhưng tối đa 5 giờ hoạt động',{},False,
             fields_override={'travel_pace':'balanced','max_daily_activity_minutes':300},strict_fields_override=True)
        self.assertEqual(result['draft']['max_daily_activity_minutes'],300)
