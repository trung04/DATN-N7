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


def format_day_narrative(answer,evidence):
    days=evidence.get('days',[])
    if not days:return answer
    headings=list(re.finditer(r'(?:\*\*|#{1,3}\s*)?Ngày\s+(\d{1,2})(?:\*\*)?\s*[:.\-–]?\s*',answer))
    if [int(m[1]) for m in headings]==[d['day'] for d in days]:
        sections=[]
        for index,match in enumerate(headings):
            end=headings[index+1].start() if index+1<len(headings) else len(answer)
            paragraph=' '.join(answer[match.end():end].strip().split())
            if not paragraph:break
            sections.append(f"**Ngày {match[1]}**\n{paragraph}")
        if len(sections)==len(days):return '\n\n'.join(sections)
    if evidence.get('status')=='preview_created':
        # A presentation fallback uses only confirmed venue names; no extra LLM
        # retry and no changes to the actual itinerary.
        return '\n\n'.join(f"**Ngày {d['day']}**\nLịch tham quan: "+' → '.join(a['name'] for a in d['activities'] if a.get('name'))+'.' for d in days)
    return answer


def valid_day_mentions(answer,evidence):
    days=evidence.get('days',[])
    headings=list(re.finditer(r'\*\*Ngày\s+(\d{1,2})\*\*',answer))
    if not days or not headings:return True
    if [int(m[1]) for m in headings]!=[d['day'] for d in days]:return False
    all_names={a['name'].casefold() for d in days for a in d['activities'] if a.get('name')}
    for i,(heading,day) in enumerate(zip(headings,days)):
        section=answer[heading.end():headings[i+1].start() if i+1<len(headings) else len(answer)].casefold()
        allowed={a['name'].casefold() for a in day['activities'] if a.get('name')}
        if any(name in section and not any(name in venue for venue in allowed) for name in all_names-allowed):return False
    return True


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
                 'address', 'rating', 'review_count', 'opening_hours', 'duration_minutes',
                 'amenities','tags','suitable_for','missing_fields','reasons')}
            for row in rows[:10 if output.get('discovery') else 5]
        ]
        evidence['shown'] = len(evidence['places'])
        evidence['warnings'] = [str(w)[:300] for w in result.get('warnings', [])[:4]]
        if result.get('comparison_criteria'):evidence['comparison_criteria']=result['comparison_criteria']
        return evidence
    trip = output.get('trip')
    if trip:
        evidence.update(city=trip.get('city'), total_days=len(trip.get('days', [])),
                        total_places=sum(len(d.get('activities', [])) for d in trip.get('days', [])),
                        days=[{'day': index + 1, 'date': d.get('date'),
                               'total_places': len(d.get('activities', [])),
                               'activities': [{k: (a[k][:(160 if k=='description' else 200)] if isinstance(a[k],str) else [str(item)[:160] for item in a[k][:1]] if isinstance(a[k],list) else a[k]) for k in ('name','place_type','start_time','end_time','duration_minutes')+(('description','notes') if position<4 else ()) if k in a}
                                              for position,a in enumerate(d.get('activities', [])[:30]) ]}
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
        # Prose is optional: don't spend another full 30 seconds after the plan
        # has already been computed when Gemini is overloaded.
        system=RESPONSE_SYSTEM
        if output.get('discovery'):
            system+='\nFor discovery, introduce only the supplied top places (up to 10) in their ranked order with brief descriptions. The list and map initially show these places. Mention Xem thêm địa điểm if the traveler wants more. Do not invent further names or claim the full catalog is displayed.'
        answer = GeminiClient().generate(system, payload, GroundedResponse,timeout_seconds=8).answer.strip()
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
        if (output.get('result') or {}).get('facts'):
            from app.modules.semantic_search.text_utils import folded
            if not all(name.casefold() in answer.casefold() for name in names):return None
            if re.search(r'\b(?:de (?:toi|minh)|(?:toi|minh) se)\s+(?:kiem tra|tra cuu|tim hieu)\b',folded(answer)):return None
        answer=format_day_narrative(answer,evidence)
        if not valid_day_mentions(answer,evidence):return None
        return answer
    except (HTTPException, ValueError, TimeoutError, ConnectionError):
        logger.warning('Response generation unavailable; retaining confirmed tool result')
        return None
