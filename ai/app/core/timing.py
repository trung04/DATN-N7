"""Monotonic wall-clock timings; nested stages must not be summed as independent work."""
from contextlib import contextmanager
from time import perf_counter

@contextmanager
def measure(timings, stage):
    start = perf_counter()
    try:
        yield
    finally:
        if timings is not None:
            timings[stage] = timings.get(stage, 0.0) + max(0.0, (perf_counter() - start) * 1000)

@contextmanager
def trace_stage(name):
    start=perf_counter()
    try:yield
    finally:
        from app.llm.telemetry import record
        record({'kind':'stage','name':name,'latency_ms':(perf_counter()-start)*1000})
