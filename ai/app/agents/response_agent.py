"""Bounded, read-only presentation of confirmed tool results. Never executes tools."""
import json
import logging
import re
from fastapi import HTTPException
from pydantic import Field
from app.llm.client import GeminiClient
from app.llm.prompts import RESPONSE_SYSTEM
from app.modules.recommendation.schemas import Contract

logger = logging.getLogger(__name__)


class GroundedResponse(Contract):
    answer: str = Field(min_length=1, max_length=5000)


def tool_evidence(output):
    """Allowlist public facts; no vectors, internal IDs, user data or raw provider errors."""
    if output.get('status') in ('needs_clarification', 'temporarily_unavailable'):
        return None
    result = output.get('result') or {}
    evidence = {'intent': output.get('intent'), 'status': output.get('status')}
    state = output.get('extraction', {}).get('draft', {})
    evidence['requirements'] = {k: state[k] for k in ('city', 'days', 'preferences', 'daily_window',
                                'duration_focus', 'excluded_preferences') if k in state}
    for key in ('results', 'recommendations', 'facts'):
        if key not in result:
            continue
        rows = result[key]
        evidence['total'] = result.get('total', len(rows))
        evidence['places'] = [
            {k: (v[:350] if isinstance(v, str) else [str(x)[:200] for x in v[:3]] if isinstance(v, list) else v)
             for k, v in row.items() if k in ('name', 'city', 'place_type', 'description',
                 'address', 'rating', 'review_count', 'opening_hours', 'reasons')}
            for row in rows[:5]
        ]
        evidence['shown'] = len(evidence['places'])
        evidence['warnings'] = [str(w)[:300] for w in result.get('warnings', [])[:4]]
        return evidence
    trip = output.get('trip')
    if trip:
        evidence.update(city=trip.get('city'), total_days=len(trip.get('days', [])),
                        total_places=sum(len(d.get('activities', [])) for d in trip.get('days', [])),
                        days=[{'day': index + 1, 'date': d.get('date'),
                               'total_places': len(d.get('activities', [])),
                               'activities': [{k: (a[k][:200] if isinstance(a[k],str) else a[k][:2] if isinstance(a[k],list) else a[k]) for k in (('name','start_time','end_time','address','description','notes') if output.get('intent')=='view_trip' else ('name', 'start_time', 'end_time')) if k in a}
                                              for a in d.get('activities', [])[:30]]}
                              for index, d in enumerate(trip.get('days', [])[:14])],
                        warnings=[str(w)[:300] for w in trip.get('warnings', [])[:6]])
        return evidence
    return None


def present(message, output, confirmed_state=None):
    evidence = tool_evidence(output)
    if evidence is None:
        return None
    if confirmed_state:
        context={k: ([str(x)[:100] for x in v[:10]] if isinstance(v,list) else v)
                 for k,v in confirmed_state.items() if k in ('city','days','preferences','daily_window',
                    'duration_focus','excluded_preferences','transport','party_size')}
        evidence['requirements']={**context,**evidence.get('requirements',{})}
    payload = json.dumps({'request': message[:2000], 'evidence': evidence}, ensure_ascii=False)
    try:
        answer = GeminiClient().generate(RESPONSE_SYSTEM, payload, GroundedResponse).answer.strip()
        # A prose-only pass must not reinterpret a nonempty tool result as empty.
        if evidence.get('places') and re.search(r'(?:không|chưa)\s+(?:tìm\s+)?(?:thấy|có)\s+(?:địa điểm|kết quả)|no\s+(?:matching\s+)?(?:results|places)',answer,re.I):
            return None
        # Refuse accidental internal output; preserve the already computed result on presentation failure.
        if not answer or any(s in answer for s in ('GEMINI_API_KEY', 'ORS_API_KEY', 'Traceback',
                                                  'systemInstruction', 'place_id', 'draft_id')):
            return None
        clocks=set(re.findall(r'\b\d{1,2}:\d{2}\b',answer))
        if not clocks <= set(re.findall(r'\b\d{1,2}:\d{2}\b',json.dumps(evidence))):
            return None
        names=[p['name'] for p in evidence.get('places',[]) if p.get('name')]
        if not names:
            names=[a['name'] for day in evidence.get('days',[]) for a in day['activities'] if a.get('name')]
        mentions=[(answer.casefold().find(name.casefold()),i) for i,name in enumerate(dict.fromkeys(names))
                  if name.casefold() in answer.casefold()]
        ranks=[i for _,i in sorted(mentions)]
        if ranks != sorted(ranks):return None
        return answer
    except (HTTPException, ValueError, TimeoutError, ConnectionError):
        logger.warning('Response generation unavailable; retaining confirmed tool result')
        return None
