"""Hand-calculated checks for the search report's metric definitions."""
import math
import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from audit_search_benchmark import reconcile, catalog_label, factual_description


class SearchMetricAuditTests(unittest.TestCase):
    def test_hand_calculated_graded_ranking(self):
        value = reconcile(['miss', 'b', 'a'], {'a': 3, 'b': 2, 'partial': 1, 'miss': 0}, 3)
        self.assertAlmostEqual(value['precision'], 2/3)
        self.assertEqual(value['recall'], 1)
        self.assertEqual(value['mrr'], .5)
        self.assertAlmostEqual(value['ndcg'], (3/math.log2(3)+7/2)/(7+3/math.log2(3)+1/2))

    def test_partial_label_is_not_binary_relevance(self):
        value = reconcile(['partial'], {'relevant': 2, 'partial': 1}, 1)
        self.assertEqual(value['precision'], 0)
        self.assertEqual(value['recall'], 0)
        self.assertEqual(value['mrr'], 0)
        self.assertAlmostEqual(value['ndcg'], 1/3)

    def test_short_return_is_not_divided_by_returned_count(self):
        value = reconcile(['a'], {'a': 3}, 10)
        self.assertEqual(value['precision'], .1)
        self.assertEqual(value['recall'], 1)
        self.assertEqual(value['ndcg'], 1)

    def test_no_relevant_is_undefined_not_perfect_recall(self):
        value = reconcile(['miss'], {'miss': 0}, 5)
        self.assertEqual(value['precision'], 0)
        self.assertIsNone(value['recall'])
        self.assertIsNone(value['mrr'])
        self.assertIsNone(value['ndcg'])

    def test_repeated_ids_cannot_inflate_hits(self):
        with self.assertRaises(ValueError):
            reconcile(['a', 'a'], {'a': 3}, 2)

    def test_address_bridge_does_not_turn_cafe_into_bridge(self):
        place = {'name': 'Quán A', 'description': 'Quán A là quán cà phê tại Cầu Đôi, Đà Nẵng. Có sân vườn.', 'categories': ['quán cà phê']}
        self.assertEqual(catalog_label({'criteria': ['bridge']}, place)[0], 0)
        self.assertEqual(catalog_label({'criteria': ['coffee', 'garden']}, place)[0], 2)

    def test_old_in_street_name_is_not_heritage(self):
        place = {'name': 'Điểm A', 'description': 'Điểm A là cầu tại Cổ Cò, Đà Nẵng.'}
        self.assertEqual(catalog_label({'criteria': ['heritage']}, place)[0], 0)

    def test_real_heritage_and_subsequent_evidence_preserved(self):
        place = {'name': 'Nhà cổ A', 'description': 'Nhà cổ A là di tích tại đường X. Có sân vườn.'}
        self.assertEqual(catalog_label({'criteria': ['heritage', 'garden']}, place)[0], 2)

    def test_ordinary_description_not_silently_stripped(self):
        place = {'name': 'A', 'description': 'Du khách có thể tham quan bảo tàng tại đây.'}
        self.assertEqual(factual_description(place), place['description'])


if __name__ == '__main__':
    unittest.main()
