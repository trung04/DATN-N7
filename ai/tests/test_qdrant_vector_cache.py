import json
import unittest
from types import SimpleNamespace
from unittest.mock import Mock
from app.database.qdrant_vectors import QdrantVectors


class VectorCacheTests(unittest.TestCase):
    def repository(self):
        client=Mock()
        client.retrieve.return_value=[SimpleNamespace(id='point-a',payload={'place_id':'a','model':'m','active':True,'content_hash':'h'},vector={'dense':[1.,0.]})]
        return SimpleNamespace(qdrant=client,collection='catalog',vector_name='dense',point_id=lambda pid:'point-'+pid)

    def test_repeated_catalog_reads_reuse_vectors_but_changed_hash_refetches(self):
        repo=self.repository();cache=QdrantVectors(repo,'m')
        row={'id':'a','model':'m','indexed':1,'content_hash':'h'}
        self.assertEqual(json.loads(cache.hydrate([row])[0]['vector']),[1.,0.])
        cache.hydrate([row]);self.assertEqual(repo.qdrant.retrieve.call_count,1)
        changed={**row,'content_hash':'new'}
        self.assertIsNone(cache.hydrate([changed])[0]['vector'])
        self.assertEqual(repo.qdrant.retrieve.call_count,2)

    def test_unindexed_or_wrong_model_rows_do_not_use_cached_vectors(self):
        repo=self.repository();cache=QdrantVectors(repo,'m')
        row={'id':'a','model':'m','indexed':1,'content_hash':'h'}
        cache.hydrate([row])
        self.assertIsNone(cache.hydrate([{**row,'indexed':0}])[0]['vector'])
        self.assertIsNone(cache.hydrate([{**row,'model':'other'}])[0]['vector'])

    def test_inactive_cloud_points_are_not_cached(self):
        repo=self.repository();cache=QdrantVectors(repo,'m')
        repo.qdrant.retrieve.return_value[0].payload['active']=False
        row={'id':'a','model':'m','indexed':1,'content_hash':'h'}
        self.assertIsNone(cache.hydrate([row])[0]['vector'])
        self.assertEqual(cache._cache,{})
