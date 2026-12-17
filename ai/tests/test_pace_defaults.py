import unittest
from app.modules.trip_planner.input_gate import apply_preview_defaults, acknowledge_supplied_fields


class PaceWindowDefaultsTests(unittest.TestCase):
    def test_each_pace_and_implicit_balanced_have_expected_window(self):
        for pace,start,end in [(None,'09:00','20:00'),('relaxed','09:00','18:00'),('balanced','09:00','20:00'),('explore','08:00','22:00')]:
            with self.subTest(pace=pace):
                draft={'city':'Hội An','days':2,'travel_pace':pace};conv={}
                apply_preview_defaults(draft,conv)
                self.assertEqual(draft['daily_window'],{'start':start,'end':end})
                self.assertEqual(conv['planning_assumptions']['daily_window'],draft['daily_window'])

    def test_changing_pace_updates_only_unconfirmed_default(self):
        draft={'city':'Hội An','days':2};conv={}
        apply_preview_defaults(draft,conv)
        draft['travel_pace']='explore';apply_preview_defaults(draft,conv)
        self.assertEqual(draft['daily_window'],{'start':'08:00','end':'22:00'})
        draft['travel_pace']='relaxed';apply_preview_defaults(draft,conv)
        self.assertEqual(draft['daily_window'],{'start':'09:00','end':'18:00'})

    def test_explicit_window_even_equal_to_old_default_is_preserved(self):
        window={'start':'09:00','end':'18:00'}
        draft={'city':'Hội An','days':2,'travel_pace':'explore','daily_window':dict(window),'day_windows':{2:{'start':'10:00','end':'16:00'}}}
        conv={'planning_assumptions':{'daily_window':dict(window)}}
        acknowledge_supplied_fields(conv,{'daily_window':dict(window)})
        apply_preview_defaults(draft,conv)
        self.assertEqual(draft['daily_window'],window)
        self.assertEqual(draft['day_windows'],{2:{'start':'10:00','end':'16:00'}})
        self.assertNotIn('daily_window',conv['planning_assumptions'])

    def test_legacy_window_without_default_provenance_is_preserved(self):
        draft={'city':'Hội An','days':2,'travel_pace':'explore','daily_window':{'start':'10:00','end':'17:00'}}
        apply_preview_defaults(draft,{})
        self.assertEqual(draft['daily_window'],{'start':'10:00','end':'17:00'})
