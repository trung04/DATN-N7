import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from app.workflows.refinement_command import refinement_query
from app.llm.client import GeminiClient,GeminiUnavailable

class RefinementCommandTests(unittest.TestCase):
    def test_extracts_any_topic_from_the_readonly_ui_envelope(self):
        message='Đề xuất thêm quán ăn món chay vào lịch trình hiện tại, chưa áp dụng. Giữ các điểm đang có và kiểm tra khung giờ trước khi đề xuất.'
        self.assertEqual(refinement_query(message),'quán ăn món chay')
        self.assertIsNone(refinement_query(message+' Đồng thời đổi ngày 2 sang 8h–20h.'))

    def test_ordinary_and_ambiguous_requests_are_not_silently_shortcut(self):
        self.assertIsNone(refinement_query('Thêm quán ăn vào lịch'))
        self.assertIsNone(refinement_query('Nếu thêm điểm thì có hợp lý không?'))

    def test_provider_503_retains_specific_failure_category(self):
        with patch.dict('os.environ',{'GEMINI_API_KEY':'test-key','GEMINI_MODEL':'test-model'}), \
             patch('app.llm.client.urlopen',side_effect=HTTPError('https://example.invalid',503,'unavailable',None,None)), \
             patch('app.llm.client.time.sleep'):
            with self.assertRaises(GeminiUnavailable) as caught:
                GeminiClient()._invoke({},lambda response:response)
        self.assertEqual(caught.exception.failure_code,'LLM_UNAVAILABLE')

if __name__=='__main__':unittest.main()
