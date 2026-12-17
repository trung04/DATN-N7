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

def current_selection():return _selection.get()

def check_selection(name):
    if name in ('get_trip_details','get_current_plan'):return # Owner checked reads.
    selected=_selection.get()
    guarded={'optimize_trip','update_trip','save_trip','create_itinerary','modify_itinerary',
             'propose_itinerary_change','confirm_pending_change','cancel_pending_change',
             'undo_last_change','reoptimize_itinerary','get_place_details','compare_places','search_places','recommend_places'}
    if selected is None or name not in guarded:return
    proposed,mode=selected
    aliases={'create_itinerary':{'create_itinerary','optimize_trip'},
             'modify_itinerary':{'modify_itinerary','update_trip','create_itinerary','optimize_trip'},
             'confirm_pending_change':{'confirm_pending_change','modify_itinerary','update_trip'},
             'propose_itinerary_change':{'propose_itinerary_change','search_places','recommend_places'}}
    allowed=aliases.get(proposed,{proposed})
    readonly=name in ('propose_itinerary_change','cancel_pending_change','get_place_details','compare_places','search_places','recommend_places')
    if name not in allowed or (not readonly and mode in ('consult','propose','cancel')):
        raise Conflict('Tool execution differs from validated model proposal')
