"""Pace presets cap the existing activity budget; they never change daily windows."""
PACE_MINUTES={'relaxed':240,'balanced':360,'explore':480}


def apply_pace(fields,context=None):
    pace=fields.get('travel_pace')
    if pace in PACE_MINUTES and 'max_daily_activity_minutes' not in fields:
        fields['max_daily_activity_minutes']=PACE_MINUTES[pace]
        fields['activity_budget_mode']='explicit'
    return fields
