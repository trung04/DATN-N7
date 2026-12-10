"""Bounded process-local cache for deterministic text embeddings, no disk state."""
from collections import OrderedDict
import hashlib
import threading
import time

class EmbeddingCache:
    def __init__(self,capacity=128,ttl_seconds=300):
        self.capacity=capacity;self.ttl=ttl_seconds;self.values=OrderedDict();self.lock=threading.RLock()
    def get_or_compute(self,text,compute):
        # The cache belongs to one loaded model instance. No raw user text is kept.
        key=hashlib.sha256(text.encode('utf-8')).digest()
        with self.lock:
            entry=self.values.get(key)
            if entry and entry[0]>time.monotonic():
                self.values.move_to_end(key)
                return list(entry[1])
            value=list(compute())
            self.values[key]=(time.monotonic()+self.ttl,tuple(value))
            self.values.move_to_end(key)
            while len(self.values)>self.capacity:self.values.popitem(last=False)
            return list(value)
