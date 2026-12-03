"""Per-request proposal gate. A model proposal never grants execution rights."""
from contextvars import ContextVar
from contextlib import contextmanager
from app.core.exceptions import Conflict

_selection=ContextVar('llm_tool_selection',default=None)

@contextmanager
def selection_scope():
    token=_selection.set(None)
    try:yield
    finally:_selection.reset(token)

def bind_selection(name,mode):_selection.set((name,mode))

def check_selection(name):
    if name=='get_trip_details':return # Owner-checked reads also support consultation/edit validation.
    selected=_selection.get()
    if selected is None or name not in ('optimize_trip','update_trip','get_trip_details','save_trip'):return
    proposed,mode=selected
    if name!=proposed or (name in ('optimize_trip','update_trip','save_trip') and mode in ('consult','propose','cancel')):
        raise Conflict('Tool execution differs from validated model proposal')
