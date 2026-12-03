import unittest
from unittest.mock import patch
from app.agents.response_agent import present,GroundedResponse


class ConsultationPresentationTests(unittest.TestCase):
    def test_deferred_lookup_prose_is_rejected(self):
        output={'status':'answered','result':{'facts':[{'name':'Bãi biển Kim Liên','rating':4.5}],'total':1}}
        with patch('app.llm.client.GeminiClient.generate',return_value=GroundedResponse(answer='Bãi biển Kim Liên. Để tôi kiểm tra thông tin chi tiết cho bạn nhé.')):
            self.assertIsNone(present('Thông tin điểm đầu ngày 1',output))

    def test_actual_catalog_facts_are_presented(self):
        output={'status':'answered','result':{'facts':[{'name':'Bãi biển Kim Liên','rating':4.5}],'total':1}}
        answer='Bãi biển Kim Liên có đánh giá 4.5. Chưa có dữ liệu giờ mở cửa.'
        with patch('app.llm.client.GeminiClient.generate',return_value=GroundedResponse(answer=answer)):
            self.assertEqual(present('Thông tin điểm đầu ngày 1',output),answer)

    def test_known_place_cannot_be_moved_between_day_narratives(self):
        output={'status':'preview_viewed','trip':{'city':'Đà Nẵng','days':[
            {'activities':[{'name':'Bãi biển Kim Liên'}]},
            {'activities':[{'name':'Công viên Biển Đông'}]}]}}
        answer='**Ngày 1**\nGhé Bãi biển Kim Liên.\n\n**Ngày 2**\nTiếp tục tại Bãi biển Kim Liên.'
        with patch('app.llm.client.GeminiClient.generate',return_value=GroundedResponse(answer=answer)):
            self.assertIsNone(present('Xem lịch',output))

    def test_correct_day_narrative_stays_valid(self):
        output={'status':'preview_viewed','trip':{'city':'Đà Nẵng','days':[
            {'activities':[{'name':'Bãi biển Kim Liên'}]},
            {'activities':[{'name':'Công viên Biển Đông'}]}]}}
        answer='**Ngày 1**\nGhé Bãi biển Kim Liên.\n\n**Ngày 2**\nGhé Công viên Biển Đông.'
        with patch('app.llm.client.GeminiClient.generate',return_value=GroundedResponse(answer=answer)):
            self.assertEqual(present('Xem lịch',output),answer)


if __name__=='__main__':unittest.main()
