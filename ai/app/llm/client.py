import json
import re
import logging
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request,urlopen
from fastapi import HTTPException
from app.core.config import env
from .response_parser import parse_structured_response
from .prompts import REQUIREMENTS_SYSTEM

logger=logging.getLogger(__name__)
TRANSIENT_STATUSES={429,500,502,503,504}


class GeminiUnavailable(HTTPException):
    failure_code='LLM_UNAVAILABLE'

    def __init__(self,message):
        super().__init__(503,message)


def failure_message(status):
    if status in (401,403):return 'Gemini từ chối xác thực hoặc quyền truy cập. Kiểm tra GEMINI_API_KEY và quyền của project.'
    if status==404:return 'GEMINI_MODEL không tồn tại hoặc không khả dụng cho project hiện tại. Kiểm tra lại model.'
    if status==429:return 'Gemini đang giới hạn lượt gọi hoặc đã hết quota. Kiểm tra quota/billing trong Google AI Studio, rồi thử lại sau.'
    if status in (500,502,503,504):return 'Gemini đang quá tải hoặc tạm thời không khả dụng. Đã tự thử lại; bạn có thể gửi lại sau ít phút.'
    if status==400:return 'Gemini từ chối cấu trúc yêu cầu. Kiểm tra tính tương thích của model và structured output.'
    return 'Không kết nối được Gemini trong thời gian cho phép. Bạn có thể gửi lại hoặc tắt Gemini AI để dùng chế độ theo luật.'


class GeminiClient:
    def generate(self,system,message,schema,*,timeout_seconds=30):
        key,model=env("GEMINI_API_KEY"),env("GEMINI_MODEL")
        if not key or not model or not re.fullmatch(r"[A-Za-z0-9._-]+",model):
            raise HTTPException(503,"use_llm=true cần GEMINI_API_KEY và GEMINI_MODEL hợp lệ")
        payload={"systemInstruction":{"parts":[{"text":system}]},
            "contents":[{"role":"user","parts":[{"text":message}]}],
            "generationConfig":{"temperature":0,"responseMimeType":"application/json","responseJsonSchema":generation_schema(schema.model_json_schema())}}
        return self._invoke(payload, lambda decoded: parse_structured_response(decoded,schema),timeout_seconds=timeout_seconds)

    def propose_tool(self,system,message,declarations):
        names=[item['name'] for item in declarations]
        payload={'systemInstruction':{'parts':[{'text':system}]},
            'contents':[{'role':'user','parts':[{'text':message}]}],
            'tools':[{'functionDeclarations':declarations}],
            'toolConfig':{'functionCallingConfig':{'mode':'ANY','allowedFunctionNames':names}},
            'generationConfig':{'temperature':0}}
        def parse(decoded):
            candidates=decoded.get('candidates',[])
            if len(candidates)!=1:raise ValueError('Expected one candidate')
            calls=[part['functionCall'] for part in candidates[0].get('content',{}).get('parts',[]) if 'functionCall' in part]
            if len(calls)!=1:raise ValueError('Expected exactly one function call')
            call=calls[0]
            if call.get('name') not in names or not isinstance(call.get('args'),dict):raise ValueError('Invalid tool call')
            from .telemetry import record
            record({'kind':'llm_tool_proposal','name':call['name']})
            return call
        return self._invoke(payload,parse)

    def _invoke(self,payload,parse,*,timeout_seconds=30):
        key,model=env('GEMINI_API_KEY'),env('GEMINI_MODEL')
        if not key or not model or not re.fullmatch(r'[A-Za-z0-9._-]+',model):
            raise HTTPException(503,'Gemini configuration unavailable')
        request=Request(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
            data=json.dumps(payload).encode(),headers={"Content-Type":"application/json","x-goog-api-key":key})
        if not 0<timeout_seconds<=30:raise ValueError('LLM deadline must be in (0,30] seconds')
        deadline=time.monotonic()+timeout_seconds
        status=None
        invalid_output=False
        for attempt in range(3):
            remaining=deadline-time.monotonic()
            if remaining<=0:break
            try:
                from .telemetry import record
                started=time.perf_counter()
                record({'kind':'llm_attempt','attempt':attempt+1})
                with urlopen(request,timeout=remaining) as response:
                    raw=response.read(1_000_001)
                if len(raw)>1_000_000:
                    raise HTTPException(503,'Phản hồi Gemini vượt giới hạn xử lý. Hãy rút gọn yêu cầu và gửi lại.')
                decoded=json.loads(raw)
                usage=decoded.get('usageMetadata',{})
                record({'kind':'llm_response','latency_ms':(time.perf_counter()-started)*1000,'prompt_tokens':usage.get('promptTokenCount'),'output_tokens':usage.get('candidatesTokenCount'),'total_tokens':usage.get('totalTokenCount')})
                parsed=parse(decoded)
                from app.guardrails import safe_output
                if hasattr(parsed,'answer') and not safe_output(parsed.answer):raise HTTPException(503,'LLM output rejected by safety validation')
                return parsed
            except HTTPError as exc:
                status=exc.code;invalid_output=False
                exc.close()
                if status not in TRANSIENT_STATUSES:
                    raise HTTPException(503,failure_message(status)) from None
                logger.warning('Gemini temporary HTTP failure: status=%s attempt=%s',status,attempt+1)
            except (URLError,TimeoutError,OSError) as exc:
                status=None;invalid_output=False
                logger.warning('Gemini connection failure: type=%s reason_type=%s attempt=%s',type(exc).__name__,type(getattr(exc,'reason',None)).__name__,attempt+1)
            except (ValueError,UnicodeError) as exc:
                status=None;invalid_output=True
                logger.warning('Gemini structured output invalid: attempt=%s',attempt+1)
            if attempt<2:
                delay=min(.5*2**attempt,max(0,deadline-time.monotonic()))
                if delay<=0:break
                time.sleep(delay)
        message=('Gemini chưa trả dữ liệu đúng định dạng sau khi thử lại. Hãy diễn đạt ngắn gọn hơn và gửi lại.'
                 if invalid_output else failure_message(status))
        raise GeminiUnavailable(message) from None

    def extract(self,message,context,schema):
        from datetime import datetime
        from zoneinfo import ZoneInfo
        bounded={k:v for k,v in context.items() if k in schema.model_fields}
        result=self.generate(REQUIREMENTS_SYSTEM,json.dumps({"message":message,"context":bounded,
            "current_date":datetime.now(ZoneInfo('Asia/Ho_Chi_Minh')).date().isoformat(),
            "timezone":"Asia/Ho_Chi_Minh"},ensure_ascii=False),schema)
        return result.model_dump(mode="json",exclude_none=True)


def generation_schema(value):
    """Keep provider grammar small; full Pydantic validation remains authoritative.

    Numeric/string/array bounds multiply Gemini decoding states in this broad
    extraction contract. They are enforced locally by parse_structured_response.
    Types, enums, required keys and object structure are preserved.
    """
    local_only={'minLength','maxLength','minimum','maximum','exclusiveMinimum','exclusiveMaximum',
                'minItems','maxItems','pattern','format','title'}
    if isinstance(value,dict):
        return {key:generation_schema(item) for key,item in value.items() if key not in local_only}
    if isinstance(value,list):return [generation_schema(item) for item in value]
    return value
