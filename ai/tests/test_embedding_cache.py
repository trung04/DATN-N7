import unittest
from unittest.mock import Mock,patch
from concurrent.futures import ThreadPoolExecutor
from app.core.embedding_cache import EmbeddingCache
from app.llm.telemetry import capture,record

class EmbeddingCacheTests(unittest.TestCase):
    def test_repeat_and_mutated_return_do_not_recompute_or_corrupt(self):
        cache=EmbeddingCache();compute=Mock(return_value=[1.,2.])
        first=cache.get_or_compute('same',compute);first[0]=99
        self.assertEqual(cache.get_or_compute('same',compute),[1.,2.]);compute.assert_called_once()
    def test_distinct_text_is_never_reused(self):
        cache=EmbeddingCache();a=Mock(return_value=[1.]);b=Mock(return_value=[2.])
        self.assertEqual(cache.get_or_compute('a',a),[1.]);self.assertEqual(cache.get_or_compute('b',b),[2.])
    def test_lru_capacity_and_ttl(self):
        cache=EmbeddingCache(capacity=1,ttl_seconds=10);compute=Mock(return_value=[1.])
        with patch('app.core.embedding_cache.time.monotonic',return_value=0):cache.get_or_compute('a',compute)
        with patch('app.core.embedding_cache.time.monotonic',return_value=11):cache.get_or_compute('a',compute)
        cache.get_or_compute('b',compute);cache.get_or_compute('a',compute)
        self.assertEqual(compute.call_count,4);self.assertEqual(len(cache.values),1)
    def test_failure_not_cached_and_concurrent_repeat_computed_once(self):
        cache=EmbeddingCache();bad=Mock(side_effect=ValueError('test'))
        with self.assertRaises(ValueError):cache.get_or_compute('x',bad)
        good=Mock(return_value=[1.])
        with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(lambda _:cache.get_or_compute('x',good),range(8)))
        good.assert_called_once()
    def test_nested_timing_preserves_benchmark_telemetry(self):
        with capture() as outer:
            record({'kind':'before'})
            with capture() as inner:record({'kind':'llm_attempt'})
        self.assertEqual([e['kind'] for e in outer],['before','llm_attempt']);self.assertEqual(len(inner),1)
