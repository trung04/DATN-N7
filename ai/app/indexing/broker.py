import ssl
from urllib.parse import urlsplit
import pika

class Broker:
    def __init__(self,config):
        self.config=config
        params=pika.URLParameters(config.rabbit_url)
        params.heartbeat=600
        params.socket_timeout=10
        params.stack_timeout=20
        params.blocked_connection_timeout=30
        if urlsplit(config.rabbit_url).scheme=='amqps':
            params.ssl_options=pika.SSLOptions(ssl.create_default_context(),urlsplit(config.rabbit_url).hostname)
        self.connection=pika.BlockingConnection(params)
        self.channel=self.connection.channel()
        self.main=config.prefix;self.retry=self.main+'.retry';self.dead=self.main+'.dead'
        self.queue=self.main+'.text';self.retry_queue=self.queue+'.retry';self.dead_queue=self.queue+'.dead'
        c=self.channel
        for ex in (self.main,self.retry,self.dead):c.exchange_declare(ex,exchange_type='direct',durable=True)
        c.queue_declare(self.queue,durable=True,arguments={'x-dead-letter-exchange':self.dead,'x-dead-letter-routing-key':'text'})
        c.queue_declare(self.retry_queue,durable=True,arguments={'x-message-ttl':config.retry_ms,'x-dead-letter-exchange':self.main,'x-dead-letter-routing-key':'text'})
        c.queue_declare(self.dead_queue,durable=True)
        for q,ex in ((self.queue,self.main),(self.retry_queue,self.retry),(self.dead_queue,self.dead)):
            c.queue_bind(q,ex,'text')
        c.confirm_delivery();c.basic_qos(prefetch_count=1)
    def publish(self,body,event_id,exchange=None):
        self.channel.basic_publish(exchange or self.main,'text',body,mandatory=True,
            properties=pika.BasicProperties(content_type='application/json',delivery_mode=2,message_id=event_id))
    def close(self):
        if self.connection.is_open:self.connection.close()
