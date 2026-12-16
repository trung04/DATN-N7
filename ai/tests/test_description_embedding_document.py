import os
import unittest
from unittest.mock import patch
from app.modules.recommendation.embedding_document import document_version, embedding_document
from app.modules.recommendation.place_document import place_document


class DescriptionDocumentTests(unittest.TestCase):
    def test_other_fields_do_not_change_description_embedding(self):
        with patch.dict(os.environ, {'AI_EMBEDDING_TEXT':'description'}):
            a={'name':'A','description':'A quiet beach.','tags':['beach'],'city':'A'}
            b={**a,'name':'B','tags':['hotel'],'city':'B','image_url':'https://example.org/photo.jpg'}
            self.assertEqual(embedding_document(a), 'A quiet beach.')
            self.assertEqual(embedding_document(a), embedding_document(b))
            self.assertEqual(document_version(),'description-v1')
            self.assertNotEqual(place_document(a), place_document(b))

    def test_empty_and_overlong_descriptions_are_rejected(self):
        with patch.dict(os.environ, {'AI_EMBEDDING_TEXT':'description'}):
            for place in ({'name':'A'},{'description':'x'*8001}):
                with self.assertRaises(ValueError):embedding_document(place)

    def test_facts_default_preserves_existing_indexing(self):
        with patch.dict(os.environ, {'AI_EMBEDDING_TEXT':'facts'}):
            p={'name':'A','description':'Description'}
            self.assertEqual(embedding_document(p),place_document(p))
            self.assertEqual(document_version(),'facts-v2')

    def test_unknown_mode_is_rejected(self):
        with patch.dict(os.environ, {'AI_EMBEDDING_TEXT':'typo'}):
            with self.assertRaises(ValueError):document_version()
