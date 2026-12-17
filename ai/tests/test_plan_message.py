import unittest
from app.modules.trip_planner.plan_message import plan_message

class PlanMessageTests(unittest.TestCase):
    def test_uses_actual_names_in_day_order_without_defaults_recap(self):
        result=plan_message({'days':[{'day':1,'activities':[{'name':'A'},{'name':'B'}]},{'day':2,'activities':[{'name':'C'}]}]})
        self.assertEqual(result,'**Ngày 1**\nBắt đầu hành trình tại A, sau đó tiếp tục ghé B.\n\n**Ngày 2**\nHành trình trong ngày dành cho C.')
    def test_empty_day_does_not_claim_scheduled_activity(self):
        self.assertIn('Chưa xếp được',plan_message({'days':[{'day':1,'activities':[]}]}))
