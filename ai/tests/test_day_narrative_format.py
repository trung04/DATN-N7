import unittest
from app.agents.response_agent import format_day_narrative


class DayNarrativeFormatTests(unittest.TestCase):
    def setUp(self):
        self.evidence={'status':'preview_created','days':[
            {'day':1,'activities':[{'name':'Mỹ Khê'}]},
            {'day':2,'activities':[{'name':'Chùa Linh Ứng'}]}]}

    def test_flat_days_are_always_split(self):
        answer='Ngày 1 khởi đầu tại Mỹ Khê. Ngày 2 ghé Chùa Linh Ứng.'
        self.assertEqual(format_day_narrative(answer,self.evidence),
            '**Ngày 1**\nkhởi đầu tại Mỹ Khê.\n\n**Ngày 2**\nghé Chùa Linh Ứng.')

    def test_already_formatted_answer_stays_formatted(self):
        answer='**Ngày 1**\nThăm Mỹ Khê.\n\n**Ngày 2**\nGhé Chùa Linh Ứng.'
        self.assertEqual(format_day_narrative(answer,self.evidence),answer)

    def test_missing_day_uses_only_confirmed_places(self):
        result=format_day_narrative('Chuyến đi đã sẵn sàng.',self.evidence)
        self.assertEqual(result,'**Ngày 1**\nLịch tham quan: Mỹ Khê.\n\n**Ngày 2**\nLịch tham quan: Chùa Linh Ứng.')

    def test_short_edit_reply_is_not_expanded_into_all_days(self):
        evidence={**self.evidence,'status':'preview_updated'}
        self.assertEqual(format_day_narrative('Đã bỏ điểm đầu ngày 2.',evidence),'Đã bỏ điểm đầu ngày 2.')


if __name__=='__main__':unittest.main()
