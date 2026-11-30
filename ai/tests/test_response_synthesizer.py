import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app.agents.response_synthesizer import Narration, synthesize


class ResponseSynthesizerTests(unittest.TestCase):
    def test_returns_bounded_gemini_message(self):
        with patch(
            "app.llm.client.GeminiClient.generate",
            return_value=Narration(message="Ba lựa chọn ẩm thực phù hợp với bạn."),
        ):
            message, source = synthesize(
                "recommendation",
                "Tìm món ngon",
                {"total": 0, "recommendations": []},
                "fallback",
            )
        self.assertEqual(source, "gemini")
        self.assertIn("ẩm thực", message)

    def test_provider_failure_uses_safe_fallback(self):
        with patch(
            "app.llm.client.GeminiClient.generate",
            side_effect=HTTPException(503, "secret provider detail"),
        ):
            message, source = synthesize(
                "trip_planning", "Lập lịch", {}, "Bản xem trước chưa được lưu."
            )
        self.assertEqual(source, "template_fallback")
        self.assertEqual(message, "Bản xem trước chưa được lưu.")


if __name__ == "__main__":
    unittest.main()
