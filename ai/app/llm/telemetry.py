"""Opt-in in-memory telemetry; never records prompts, keys or user text."""
from contextlib import contextmanager
from contextvars import ContextVar
_events=ContextVar('ai_usage_events',default=None)
_budget=ContextVar('chat_tool_budget',default=None)

def record(event):
    sink=_events.get()
    if sink is not None:sink.append(event)

@contextmanager
def capture():
    parent=_events.get()
    events=[];token=_events.set(events)
    try:yield events
    finally:
        _events.reset(token)
        if parent is not None:parent.extend(events)

@contextmanager
def tool_budget():
    token=_budget.set({'count':0,'writes':set()})
    try:yield
    finally:_budget.reset(token)

def tool_call(name,args):
    import json
    from app.core.exceptions import Conflict
    budget=_budget.get()
    if budget is not None:
        budget['count']+=1
        if budget['count']>20:raise Conflict('Tool call budget exceeded')
        if name in ('optimize_trip','update_trip','save_trip'):
            key=(name,json.dumps(args,sort_keys=True,default=str))
            if key in budget['writes']:raise Conflict('Duplicate write tool call')
            budget['writes'].add(key)
    record({'kind':'tool','name':name})
