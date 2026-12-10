import unittest
from collections import Counter
from evaluation.search120_queries import make_queries,label


class Search120DatasetTests(unittest.TestCase):
    def catalog(self):
        return [{'place_id':str(i)+kind,'name':f'Example venue {i} {kind}',
                 'city':'Đà Nẵng','place_type':kind,'review_count':i}
                for kind in ('Attraction','Restaurant','Hotel') for i in range(5)]

    def test_count_groups_and_family_split(self):
        queries=make_queries(self.catalog())
        self.assertEqual(len(queries),120)
        self.assertEqual(Counter(q['category'] for q in queries),
            {'simple':25,'multi':25,'paraphrase':25,'entity':15,'noisy':15,'no_evidence':15})
        self.assertEqual(Counter(q['split'] for q in queries),{'validation':24,'test':96})
        self.assertEqual(len({q['query_id'] for q in queries}),120)
        for family in {q['family'] for q in queries}:
            self.assertEqual(len({q['split'] for q in queries if q['family']==family}),1)

    def test_conjunction_and_structured_vs_description_evidence(self):
        q={'target_name':None,'criteria':['pool','spa']}
        p={'name':'Khách sạn A','categories':[],'tags':[],'amenities':['Bể bơi'],'description':''}
        self.assertEqual(label(q,p)[0],1)
        p['description']='Dịch vụ spa thư giãn'
        self.assertEqual(label(q,p)[0],2)
        p['amenities'].append('Spa')
        self.assertEqual(label(q,p)[0],3)

    def test_paraphrase_labels_do_not_use_query_lexical_overlap(self):
        queries=make_queries(self.catalog())
        beach={'name':'Bãi biển A','categories':[],'tags':[],'amenities':[],'description':''}
        self.assertEqual(label(queries[0],beach)[0],3)
        paraphrase=next(q for q in queries if q['category']=='paraphrase' and q['criteria']==['beach'])
        self.assertNotIn('biển',paraphrase['query'])
        self.assertEqual(label(paraphrase,beach),label(queries[0],beach))

    def test_word_boundaries_not_substring_matching(self):
        q={'target_name':None,'criteria':['park']}
        p={'name':'Parking lot','categories':[],'tags':[],'amenities':[],'description':''}
        self.assertEqual(label(q,p)[0],0)

    def test_entity_targets_are_fixed_before_retrieval(self):
        q={'target_name':'Chùa Linh Ứng','criteria':[]}
        self.assertEqual(label(q,{'name':'chua linh ung'})[0],3)
        self.assertEqual(label(q,{'name':'Chùa khác'})[0],0)

    def test_accent_and_negation_evidence_do_not_create_false_labels(self):
        from evaluation.search120_queries import has
        self.assertFalse(has('Cửa hàng ở Biển Đông',['hang','động']))
        self.assertFalse(has('Chạy bộ trong công viên',['chay']))
        self.assertFalse(has('Khách sạn không có bể bơi',['bể bơi']))
        self.assertTrue(has('Khách sạn có bể bơi',['bể bơi']))
        q={'target_name':None,'criteria':['cave']}
        p={'name':'Động Huyền Không','categories':[],'tags':[],'amenities':[],'description':''}
        self.assertEqual(label(q,p)[0],3)
