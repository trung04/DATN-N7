"""Pace presets; window defaults are applied only while unconfirmed by the traveler."""
PACE_MINUTES={'relaxed':240,'balanced':360,'explore':480}
PACE_STOPS={'relaxed':(2,3),'balanced':(4,5),'explore':(5,7)}
PACE_WINDOWS={'relaxed':{'start':'09:00','end':'18:00'},
              'balanced':{'start':'09:00','end':'20:00'},
              'explore':{'start':'08:00','end':'22:00'}}


def stop_range(request):
    # Explicit numeric stop requests use fill_day=False and take precedence.
    return PACE_STOPS.get(request.travel_pace) if request.fill_day else None


def activity_begin(request,activities,begin):
    """An unused morning before the first visit is not a pace activity."""
    if not stop_range(request) or not activities:return begin
    from .schemas import minutes
    first=activities[0]
    return minutes(first['departure_time'][11:16] if first['travel_time_from_previous']>0 else first['start_time'][11:16])


def pace_change(message):
    """Recognize a complete, single-purpose pace control; never hypothetical edits."""
    import re
    from app.modules.semantic_search.text_utils import folded
    text=folded(message)
    match=re.fullmatch(r'(?:(?:toi|minh)\s+)?(?:(?:muon|hay|giup toi)\s+)?(?:doi|chuyen|dieu chinh)\s+nhip do(?:\s+(?:du lich|chuyen di))?(?:\s+(?:thanh|sang|la))?\s+(thu tha|can bang|kham pha toi da)',text)
    return {'thu tha':'relaxed','can bang':'balanced','kham pha toi da':'explore'}[match[1]] if match else None


def apply_pace(fields,context=None):
    pace=fields.get('travel_pace')
    if pace in PACE_MINUTES and 'max_daily_activity_minutes' not in fields:
        fields['max_daily_activity_minutes']=PACE_MINUTES[pace]
        fields['activity_budget_mode']='explicit'
    return fields
