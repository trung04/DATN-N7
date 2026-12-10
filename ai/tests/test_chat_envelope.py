import unittest
from app.api.chat_contract import complete_chat_envelope

class ChatEnvelopeTests(unittest.TestCase):
    def test_success_and_clarification_include_required_metadata_without_mutation(self):
        for status in ('preview_created','preview_updated','needs_clarification','answered','out_of_scope'):
            original={'status':status,'message':'Kết quả','trip':None}
            output=complete_chat_envelope(original)
            self.assertIs(output['degraded'],False);self.assertEqual(output['message_source'],'workflow')
            self.assertNotIn('degraded',original);self.assertEqual(output['message'],original['message'])
    def test_dependency_failure_is_degraded(self):
        self.assertIs(complete_chat_envelope({'status':'temporarily_unavailable'})['degraded'],True)
    def test_existing_verified_source_is_retained(self):
        output=complete_chat_envelope({'status':'answered','message_source':'gemini','degraded':False})
        self.assertEqual(output['message_source'],'gemini')
    def test_invalid_flags_are_rejected_not_silently_coerced(self):
        for changes in ({'degraded':'false'},{'degraded':0},{'message_source':'made_up'}):
            with self.assertRaises(ValueError):complete_chat_envelope({'status':'answered',**changes})
