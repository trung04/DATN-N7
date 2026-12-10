import json
import logging
import math
import time
import uuid
from urllib.error import HTTPError,URLError
from urllib.request import Request,build_opener,HTTPRedirectHandler

log=logging.getLogger(__name__)
class IndexFailure(Exception):
    def __init__(self,code,retryable=True):self.code=code;self.retryable=retryable
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None

def parse_event(raw):
    if len(raw)>16384:raise ValueError('EVENT_TOO_LARGE')
    event=json.loads(raw)
    required={'schemaVersion','eventId','placeId','backendPlaceId','revision','operation','occurredAt'}
    if not isinstance(event,dict) or set(event)!=required:raise ValueError('INVALID_EVENT_SCHEMA')
    uuid.UUID(event['eventId']);uuid.UUID(event['backendPlaceId'])
    if type(event['schemaVersion']) is not int or event['schemaVersion']!=1 or isinstance(event['revision'],bool) or not isinstance(event['revision'],int) or event['revision']<1:raise ValueError('INVALID_EVENT_VERSION')
    if event['operation'] not in ('TEXT_UPSERT','TEXT_DELETE') or not isinstance(event['placeId'],str) or not 1<=len(event['placeId'])<=200:raise ValueError('INVALID_EVENT_RESOURCE')
    from datetime import datetime
    if datetime.fromisoformat(event['occurredAt']).tzinfo is None:raise ValueError('EVENT_TIME_REQUIRES_TIMEZONE')
    return event

def invoke(config,event):
    body={'event_id':event['eventId'],'place_id':event['placeId'],'revision':event['revision']}
    request=Request(config.api_url+'/api/v1/indexing/sync',data=json.dumps(body).encode(),
        headers={'Content-Type':'application/json','X-API-Key':config.api_key},method='POST')
    try:
        with build_opener(NoRedirect).open(request,timeout=config.timeout) as response:
            raw=response.read(1_000_001)
        if len(raw)>1_000_000:raise IndexFailure('AI_RESPONSE_TOO_LARGE',False)
        result=json.loads(raw)
        if result.get('status') not in ('SUCCEEDED','SUPERSEDED'):raise IndexFailure('AI_INVALID_STATUS')
        revision=result.get('revision')
        if type(revision) is not int or revision<event['revision'] or (result['status']=='SUCCEEDED' and revision!=event['revision']):raise IndexFailure('AI_INVALID_REVISION',False)
        timing=result.get('timings_ms',{})
        if not isinstance(timing,dict) or any(type(x) not in (float,int) or not math.isfinite(x) or x<0 for x in timing.values()):raise IndexFailure('AI_INVALID_TIMINGS',False)
        return result
    except HTTPError as exc:
        status=exc.code;exc.close()
        raise IndexFailure('AI_HTTP_'+str(status),status in (408,409,425,429) or status>=500) from None
    except (URLError,TimeoutError,OSError):raise IndexFailure('AI_CONNECTION_UNAVAILABLE') from None
    except (ValueError,TypeError,AttributeError):raise IndexFailure('AI_INVALID_RESPONSE',False) from None

def handle(broker,repo,config,method,body,invoke_fn=invoke):
    try:event=parse_event(body)
    except (ValueError,TypeError,KeyError,AttributeError):
        broker.channel.basic_reject(method.delivery_tag,requeue=False);log.warning('Rejected malformed indexing message');return
    try:attempt,row=repo.begin(event)
    except ValueError:
        broker.channel.basic_reject(method.delivery_tag,requeue=False);log.warning('Rejected unregistered indexing event');return
    if attempt is None:
        if row['index_status']=='PROCESSING':
            # A duplicate may arrive while another worker owns the event lease.
            # Delay it without spending the retry budget or invoking AI twice.
            broker.publish(body,event['eventId'],broker.retry)
        broker.channel.basic_ack(method.delivery_tag);return
    started=time.perf_counter()
    try:
        result=invoke_fn(config,event)
    except IndexFailure as failure:
        dead=not failure.retryable or row['processing_attempts']>=config.max_attempts
        # Confirm retry/DLQ publication BEFORE acknowledging this delivery.
        broker.publish(body,event['eventId'],broker.dead if dead else broker.retry)
        repo.finish(event['eventId'],attempt,'DEAD' if dead else 'RETRY',(time.perf_counter()-started)*1000,error=failure.code)
        broker.channel.basic_ack(method.delivery_tag)
        log.warning('Index event %s %s code=%s',event['eventId'],'DEAD' if dead else 'RETRY',failure.code)
        return
    repo.finish(event['eventId'],attempt,result['status'],(time.perf_counter()-started)*1000,result=result)
    broker.channel.basic_ack(method.delivery_tag)
    log.info('Index event %s %s revision=%s',event['eventId'],result['status'],event['revision'])


def handle_poll(repo,config,attempt,row,invoke_fn=invoke):
    """Process one outbox event claimed directly from AI PostgreSQL without RabbitMQ."""
    event=repo.envelope(row)
    started=time.perf_counter()
    try:
        result=invoke_fn(config,event)
    except IndexFailure as failure:
        api_ms=(time.perf_counter()-started)*1000
        dead=not failure.retryable or row['processing_attempts']>=config.max_attempts
        if dead:
            repo.finish(event['eventId'],attempt,'DEAD',api_ms,error=failure.code)
        else:
            base_sec=max(1,config.retry_ms/1000)
            delay_sec=min(300,base_sec*(2**(min(row['processing_attempts'],6)-1)))
            repo.retry_poll(event['eventId'],attempt,delay_sec,api_ms,failure.code)
        log.warning('Index poll event %s %s code=%s',event['eventId'],'DEAD' if dead else 'RETRY',failure.code)
        return 'DEAD' if dead else 'RETRY'
    repo.finish(event['eventId'],attempt,result['status'],(time.perf_counter()-started)*1000,result=result)
    log.info('Index poll event %s %s revision=%s',event['eventId'],result['status'],event['revision'])
    return result['status']
