import os
from dataclasses import dataclass,field
from urllib.parse import urlsplit

@dataclass(frozen=True)
class Config:
    database_url:str=field(repr=False)
    rabbit_url:str=field(repr=False)
    api_url:str
    api_key:str=field(repr=False)
    prefix:str='place.indexing.v1'
    max_attempts:int=5
    retry_ms:int=10000
    timeout:int=120
    @classmethod
    def load(cls,broker=True,require_api_key=None):
        db=os.getenv('INDEXING_DATABASE_URL') or os.getenv('AI_DATABASE_URL','')
        rabbit=os.getenv('RABBITMQ_URL','')
        url=os.getenv('INDEXING_AI_URL','http://ai:9000').rstrip('/')
        key=os.getenv('AI_SERVICE_API_KEY') or os.getenv('RECOMMENDATION_API_KEY','')
        need_key=broker if require_api_key is None else require_api_key
        if not db:raise ValueError('INDEXING_DATABASE_URL or AI_DATABASE_URL is required')
        if broker and urlsplit(rabbit).scheme not in ('amqp','amqps'):raise ValueError('RABBITMQ_URL is required')
        parsed=urlsplit(url)
        if parsed.scheme not in ('http','https') or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path:
            raise ValueError('INDEXING_AI_URL must be a trusted HTTP(S) origin')
        if need_key and not key:raise ValueError('AI_SERVICE_API_KEY is required')
        prefix=os.getenv('INDEXING_QUEUE_PREFIX','place.indexing.v1')
        import re
        if not re.fullmatch(r'[a-zA-Z0-9._-]{1,100}',prefix):raise ValueError('Invalid queue prefix')
        attempts=int(os.getenv('INDEXING_MAX_ATTEMPTS','5'));retry=int(os.getenv('INDEXING_RETRY_MS','10000'));timeout=int(os.getenv('INDEXING_API_TIMEOUT','120'))
        if not 1<=attempts<=20 or not 1000<=retry<=3600000 or not 1<=timeout<=240:raise ValueError('Indexing retry/timeout settings out of range')
        return cls(db,rabbit,url,key,prefix,attempts,retry,timeout)
