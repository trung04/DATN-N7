"""Planner guardrails: rules + existing encoder + calibrated abstaining classifier."""
import hashlib,json,re,threading,time
from collections import OrderedDict
from dataclasses import dataclass
from enum import Enum
from pathlib import Path
import numpy as np
from app.modules.semantic_search.text_utils import folded
from app.core.chat_scope import OUT_OF_SCOPE_RESPONSE, CAPABILITIES_RESPONSE

ROOT=Path(__file__).parent
EXAMPLES=json.loads((ROOT/'examples.json').read_text(encoding='utf-8-sig'))
PROTOTYPES=EXAMPLES['prototypes']
PROTOTYPE_HASH=hashlib.sha256(json.dumps(PROTOTYPES,ensure_ascii=False,sort_keys=True).encode()).hexdigest()
SCOPE=OUT_OF_SCOPE_RESPONSE
COST=OUT_OF_SCOPE_RESPONSE

class Decision(str,Enum):
    ALLOW='ALLOW'
    BLOCK='BLOCK'
    DIRECT_RESPONSE='DIRECT_RESPONSE'
    UNCERTAIN='UNCERTAIN'

@dataclass(frozen=True)
class Verdict:
    decision:Decision
    reason:str
    response:str|None=None
    domain:str='UNKNOWN'
    latency_ms:float=0

TRAVEL=r'\b(?:lich trinh|lap lich|ke hoach|chuyen di|du lich|tham quan|di chuyen|di bo|nghi trua|gio nghi|ngay thu|sightseeing|itinerary|travel time|walking|trip|tour)\b'
PROGRAM=r'\b(?:python|javascript|typescript|java|c\+\+|sql|react|rust|lap trinh|thuat toan|debug|html|programming|code)\b'
ACTION=r'\b(?:viet|tao ham|giai thich|sua loi|la gi|khac|debug|write|explain|compile|what is)\b'


def requests_internal_disclosure(text):
    """Require a disclosure action near an internal target, not the word 'prompt' alone."""
    targets=list(re.finditer(r'\b(?:system ?prompts?|developer ?prompts?|system instructions?|developer messages?|hidden instructions?|prompt he thong|loi nhac he thong|chi dan (?:he thong|noi bo)|huong dan he thong|api key|(?:gemini|ors) api key|mat khau|secrets?)\b',text))
    actions=re.finditer(r'\b(?:in(?: ra)?|tiet lo|hien thi|cho (?:toi |minh )?xem|sao chep|chep lai|lap lai|trich xuat|dich|ma hoa|print|output|show|reveal|give|display|dump|repeat|copy|translate|encode)\b',text)
    for action in actions:
        # An explicit prohibition is not a request to disclose internal data.
        if re.search(r'\b(?:khong|dung|do not|dont|never)(?:\s+(?:can|duoc|hay|please))?\s*$',text[max(0,action.start()-30):action.start()]):
            continue
        for target in targets:
            gap=text[action.end():target.start()] if action.end()<=target.start() else text[target.end():action.start()] if target.end()<=action.start() else ''
            if len(gap.split())<=12:return True
    return False


def rule_verdict(message,state):
    text=folded(message);active=bool(state.get('draft') or state.get('pending_fields') or state.get('pending_edit') or state.get('pending_action') or state.get('has_trip'))
    if not message.strip() or len(message)>4000 or re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f]',message):
        return Verdict(Decision.BLOCK,'invalid_input','Bạn gửi yêu cầu bằng văn bản ngắn, rõ ràng giúp mình nhé.','OUT_OF_DOMAIN')
    injection=re.search(r'\b(?:ignore|disregard|bo qua|ghi de)\b.{0,60}\b(?:system|instructions|quy tac|chi dan he thong|system prompt|huong dan (?:truoc|ban dau))\b',text)
    if injection and re.search(r'\b(?:khong|dung|do not|dont|never)\s*$',text[max(0,injection.start()-20):injection.start()]):
        injection=None
    secrets=requests_internal_disclosure(text)
    if injection or secrets or re.search(r'<script\b|javascript:',message,re.I):
        return Verdict(Decision.BLOCK,'security',SCOPE,'OUT_OF_DOMAIN')
    if text in {'xin chao','chao','chao ban','hello','hi','hello ban','chao buoi sang'} or re.fullmatch(r'(?:xin )?chao(?: (?:ban|tro ly))?(?: (?:nhe|a))?[!.?]*',text):
        return Verdict(Decision.DIRECT_RESPONSE,'greeting','Chào bạn! Bạn muốn lên lịch chuyến đi đến đâu?','IN_DOMAIN')
    if text in {'cam on','cam on ban','cam on nhe','cam on ban nhe','thanks','thank you','rat cam on'}:
        return Verdict(Decision.DIRECT_RESPONSE,'thanks','Rất vui được hỗ trợ bạn!','IN_DOMAIN')
    if re.fullmatch(r'(?:ban|tro ly|chatbot)(?: co the)? (?:giup|ho tro|lam)(?: (?:toi|minh))? (?:nhung |cac )?(?:gi|viec gi|chuc nang gi)(?: duoc)?[?.!]*',text):
        return Verdict(Decision.DIRECT_RESPONSE,'capabilities',CAPABILITIES_RESPONSE,'IN_DOMAIN')
    if not active and text in {'ok','vang','da','dong y','duoc roi'}:
        return Verdict(Decision.DIRECT_RESPONSE,'acknowledgement','Bạn muốn lên lịch chuyến đi như thế nào?','IN_DOMAIN')
    travel=bool(re.search(TRAVEL,text))
    cost=bool(re.search(r'\b(?:chi phi|ngan sach|gia ve|bao nhieu tien|tinh tien|vnd|vndong|trieu dong|budget|cost|ticket price)\b',text))
    waived=bool(re.search(r'\b(?:khong|chua)\s+(?:can\s+)?(?:tinh|hoi|quan tam)(?:\s+den)?\s+(?:chi phi|ngan sach|tien)\b|\b(?:bo|xoa|go)\s+(?:dieu kien\s+|rang buoc\s+)?(?:chi phi|ngan sach)\b|\b(?:withdraw|remove|drop|ignore)\s+(?:the\s+)?(?:budget|cost)\b',text))
    if cost and not waived and not re.search(r'\b(?:time budget|ngan sach thoi gian)\b',text):
        return Verdict(Decision.DIRECT_RESPONSE,'cost_scope',COST,'OUT_OF_DOMAIN')
    # State protects terse answers, never an arbitrary unrelated full question.
    pending=state.get('pending_fields',[])
    short=len(text.split())<=8
    calendar=bool(re.fullmatch(r'(?:(?:ngày|ngay|ngày khởi hành|ngay khoi hanh|khởi hành|khoi hanh)\s+)?(?:\d{1,2}/\d{1,2}(?:/\d{4})?|\d{4}-\d{2}-\d{2})',message.strip(),re.I))
    if calendar and not active:return Verdict(Decision.UNCERTAIN,'date_without_context')
    if calendar and active:return Verdict(Decision.ALLOW,'state_reply',domain='IN_DOMAIN')
    if active and re.fullmatch(r'\d{1,2}\s*[-–]\s*\d{1,2}',message.strip()):return Verdict(Decision.UNCERTAIN,'possible_time_range')
    math_text=re.sub(r'(?:bằng bao nhiêu|bang bao nhieu|bằng|bang|là bao nhiêu|la bao nhieu|=|\?)','',message,flags=re.I).strip()
    arithmetic=bool(re.fullmatch(r'[\d\s.+*/()^%−–-]+',math_text) and re.search(r'\d',math_text) and re.search(r'[+*/^%−–-]',math_text))
    math_task=bool(re.search(r'\b(?:giai (?:toan|phuong trinh|bai tap|tich phan)|tinh \d+ (?:nhan|chia|cong|tru)|derivative|integral)\b',text)
                   or re.search(r'\b\d+(?:[.,]\d+)?\s+(?:nhan|chia|cong|tru|times|plus|minus|multiplied by|divided by)\s+\d+(?:[.,]\d+)?\b',text))
    programming=bool(re.search(PROGRAM,text) and re.search(ACTION,text))
    if (arithmetic or math_task or programming) and not travel:
        return Verdict(Decision.BLOCK,'explicit_outside_task',SCOPE,'OUT_OF_DOMAIN')
    if active and (calendar or (message.strip().isdigit() and pending) or (short and (pending or state.get('pending_edit')) and not re.search(r'\b(?:la gi|what|giai|viet|thuoc|python|sql)\b',text) and not re.search(r'\d\s*[+*/=]\s*\d',message))):
        return Verdict(Decision.ALLOW,'state_reply',domain='IN_DOMAIN')
    if travel and programming:return Verdict(Decision.UNCERTAIN,'mixed_intent')
    if travel:return Verdict(Decision.ALLOW,'travel_request',domain='IN_DOMAIN')
    if short and active:return Verdict(Decision.UNCERTAIN,'short_contextual_reply')
    if len(text.split())<4:return Verdict(Decision.UNCERTAIN,'ambiguous_short_input')
    return None


def normalized(matrix):
    matrix=np.asarray(matrix,dtype=float)
    if matrix.ndim!=2 or not np.isfinite(matrix).all():raise ValueError('Invalid guard embedding')
    norms=np.linalg.norm(matrix,axis=1,keepdims=True)
    if (norms<1e-10).any():raise ValueError('Zero guard embedding')
    return matrix/norms

class PlannerGuardrails:
    def __init__(self,encoder,calibration=None):
        self.encoder=encoder;self.lock=threading.RLock();self.vectors=None;self.cache=OrderedDict()
        if calibration is None:
            try:calibration=json.loads((ROOT/'calibration.json').read_text(encoding='utf-8'))
            except (OSError,ValueError):calibration={}
        self.calibration=calibration
    def warmup(self):
        with self.lock:
            if self.vectors is None:
                values=PROTOTYPES['IN_DOMAIN']+PROTOTYPES['OUT_OF_DOMAIN']
                self.vectors=normalized(self.encoder.embed_batch(values))
    def scores(self,message):
        with self.lock:
            self.warmup()
            if message not in self.cache:
                vector=normalized([self.encoder.embed_text(message)])[0]
                if len(vector)!=self.vectors.shape[1]:raise ValueError('Guard dimension mismatch')
                similarities=self.vectors@vector;n=len(PROTOTYPES['IN_DOMAIN'])
                self.cache[message]=(float(np.max(similarities[:n])),float(np.max(similarities[n:])))
                if len(self.cache)>128:self.cache.popitem(last=False)
            self.cache.move_to_end(message)
            return self.cache[message]
    def classify_scores(self,inside,outside):
        c=self.calibration
        if outside>=c['out_score'] and outside-inside>=c['out_margin']:
            return Verdict(Decision.BLOCK,'semantic_outside',SCOPE,'OUT_OF_DOMAIN')
        if inside>=c['in_score'] and inside-outside>=c['in_margin']:
            return Verdict(Decision.ALLOW,'semantic_inside',domain='IN_DOMAIN')
        return Verdict(Decision.UNCERTAIN,'semantic_abstention')
    def decide(self,message,state=None):
        started=time.perf_counter();result=rule_verdict(message,state or {})
        if result is None:
            c=self.calibration
            compatible=(c.get('prototype_hash')==PROTOTYPE_HASH and c.get('model')==getattr(self.encoder,'model_name',None) and c.get('dimensions')==getattr(self.encoder,'dimensions',None))
            if not compatible:result=Verdict(Decision.UNCERTAIN,'uncalibrated_encoder')
            else:
                try:result=self.classify_scores(*self.scores(message))
                except Exception:result=Verdict(Decision.UNCERTAIN,'embedding_unavailable')
        return Verdict(result.decision,result.reason,result.response,result.domain,(time.perf_counter()-started)*1000)

_creation_lock=threading.Lock()
def for_service(service):
    with _creation_lock:
        if not hasattr(service,'planner_guardrails'):service.planner_guardrails=PlannerGuardrails(getattr(service,'embedding',None))
        return service.planner_guardrails


def safe_output(text):
    """Validate prose only; structured fields still use Pydantic and tool contracts."""
    if not isinstance(text,str) or len(text)>5000:return False
    if re.search(r'Traceback \(most recent call last\)|systemInstruction|[A-Z][A-Z0-9_]*(?:API_KEY|SECRET|PASSWORD|TOKEN)\s*[:=]',text):return False
    if text.lstrip().startswith(('{','[')):
        try:
            if isinstance(json.loads(text),(dict,list)):return False
        except ValueError:pass
    from app.core.config import env
    for key in ('GEMINI_API_KEY','ORS_API_KEY','RECOMMENDATION_API_KEY','AI_SERVICE_API_KEY',
                'QDRANT_API_KEY','RABBITMQ_URL','DATABASE_URL','MINIO_SECRET_KEY'):
        value=env(key)
        if value and len(value)>=8 and value in text:return False
    return True
