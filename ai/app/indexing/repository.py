import json
import uuid
from contextlib import contextmanager
import psycopg
from psycopg.rows import dict_row

class Repository:
    def __init__(self,config):self.config=config
    @contextmanager
    def connection(self):
        with psycopg.connect(self.config.database_url,row_factory=dict_row,connect_timeout=10,options='-c statement_timeout=15000') as db:yield db
    def recover(self):
        # Durable outbox reconciliation also covers broker/DLX message loss or
        # a consumer crash. A live processing lease is never reclaimed early.
        with self.connection() as db:
            return db.execute("""UPDATE ai_indexing.outbox o SET publish_status='PENDING',next_publish_at=clock_timestamp(),
              index_status='RETRY',processing_lease_until=NULL,lease_token=NULL,lease_until=NULL WHERE publish_status='PUBLISHED' AND
              ((index_status='PROCESSING' AND processing_lease_until<clock_timestamp()) OR
               (index_status IN ('PENDING','RETRY') AND greatest(
                  (SELECT max(a.finished_at) FROM ai_indexing.attempts a WHERE a.event_id=o.event_id),published_at)
                    <clock_timestamp()-make_interval(secs=>%s)))""",(self.config.timeout+60,)).rowcount
    def claim(self,limit=10):
        token=str(uuid.uuid4())
        with self.connection() as db:
            rows=db.execute("""WITH due AS (
              SELECT event_id FROM ai_indexing.outbox WHERE publish_status='PENDING'
                AND next_publish_at<=clock_timestamp() AND (lease_until IS NULL OR lease_until<clock_timestamp())
              ORDER BY created_at,event_id FOR UPDATE SKIP LOCKED LIMIT %s)
              UPDATE ai_indexing.outbox o SET lease_token=%s,lease_until=clock_timestamp()+interval '90 seconds',
                publish_attempts=publish_attempts+1 FROM due WHERE o.event_id=due.event_id RETURNING o.*""",(limit,token)).fetchall()
        return rows,token
    def published(self,eid,token):
        with self.connection() as db:db.execute("""UPDATE ai_indexing.outbox SET publish_status='PUBLISHED',published_at=clock_timestamp(),lease_token=NULL,lease_until=NULL
            WHERE event_id=%s AND lease_token=%s""",(eid,token))
    def publish_failed(self,eid,token):
        with self.connection() as db:db.execute("""UPDATE ai_indexing.outbox SET lease_token=NULL,lease_until=NULL,last_error_code='AMQP_PUBLISH_UNCONFIRMED',
          next_publish_at=clock_timestamp()+make_interval(secs=>least(300,power(2,least(publish_attempts,8)))::integer)
          WHERE event_id=%s AND lease_token=%s""",(eid,token))
    def begin(self,event):
        with self.connection() as db:
            row=db.execute('SELECT *,processing_lease_until>clock_timestamp() AS busy FROM ai_indexing.outbox WHERE event_id=%s FOR UPDATE',(event['eventId'],)).fetchone()
            if not row or str(row['place_id'])!=event['placeId'] or row['revision']!=event['revision'] or row['operation']!=event['operation']:
                raise ValueError('EVENT_NOT_REGISTERED')
            if row['index_status'] in ('SUCCEEDED','SUPERSEDED','DEAD'):return None,row
            if row['index_status']=='PROCESSING' and row['busy']:return None,row
            row=db.execute("""UPDATE ai_indexing.outbox SET index_status='PROCESSING',processing_attempts=processing_attempts+1,
              processing_lease_until=clock_timestamp()+make_interval(secs=>%s),
              first_received_at=coalesce(first_received_at,clock_timestamp()) WHERE event_id=%s RETURNING *""",(self.config.timeout+60,event['eventId'])).fetchone()
            attempt=db.execute("""INSERT INTO ai_indexing.attempts(event_id,queue_wait_ms)
              VALUES(%s,greatest(0,extract(epoch FROM clock_timestamp()-%s)*1000)) RETURNING id""",(event['eventId'],row['created_at'])).fetchone()['id']
            db.execute('UPDATE ai_indexing.outbox SET processing_attempt_id=%s WHERE event_id=%s',(attempt,event['eventId']))
            return attempt,row
    def finish(self,eid,attempt,status,api_ms,result=None,error=None):
        timing=(result or {}).get('timings_ms',{})
        with self.connection() as db:
            db.execute("""UPDATE ai_indexing.attempts SET status=%s,finished_at=clock_timestamp(),api_ms=%s,error_code=%s,
              preprocess_ms=%s,embedding_ms=%s,qdrant_write_ms=%s,replayed=%s,
              end_to_end_ms=extract(epoch FROM clock_timestamp()-(SELECT created_at FROM ai_indexing.outbox WHERE event_id=%s))*1000 WHERE id=%s""",
              (status,api_ms,error,timing.get('PREPROCESS'),timing.get('EMBEDDING'),timing.get('QDRANT_WRITE'),bool((result or {}).get('replayed')),eid,attempt))
            db.execute("""UPDATE ai_indexing.outbox SET index_status=%s,last_error_code=%s,processing_lease_until=NULL,
              completed_at=CASE WHEN %s IN ('SUCCEEDED','SUPERSEDED','DEAD') THEN clock_timestamp() ELSE NULL END
              WHERE event_id=%s AND processing_attempt_id=%s AND index_status NOT IN ('SUCCEEDED','SUPERSEDED','DEAD')""",(status,error,status,eid,attempt))

    def recover_poll(self):
        """Reclaim expired PROCESSING leases back to RETRY for direct Postgres polling."""
        with self.connection() as db:
            return db.execute("""UPDATE ai_indexing.outbox
              SET index_status='RETRY',processing_lease_until=NULL,next_publish_at=clock_timestamp()
              WHERE index_status='PROCESSING' AND processing_lease_until<clock_timestamp()""").rowcount

    def claim_poll(self,limit=10):
        """Atomically claim due outbox events for direct Postgres polling without RabbitMQ."""
        claimed=[]
        with self.connection() as db:
            rows=db.execute("""WITH due AS (
              SELECT event_id FROM ai_indexing.outbox
              WHERE index_status IN ('PENDING','RETRY')
                AND next_publish_at<=clock_timestamp()
                AND (processing_lease_until IS NULL OR processing_lease_until<clock_timestamp())
              ORDER BY created_at,event_id FOR UPDATE SKIP LOCKED LIMIT %s)
              UPDATE ai_indexing.outbox o
              SET publish_status='PUBLISHED',
                  published_at=coalesce(published_at,clock_timestamp()),
                  index_status='PROCESSING',
                  processing_attempts=processing_attempts+1,
                  processing_lease_until=clock_timestamp()+make_interval(secs=>%s),
                  first_received_at=coalesce(first_received_at,clock_timestamp())
              FROM due WHERE o.event_id=due.event_id RETURNING o.*""",(limit,self.config.timeout+60)).fetchall()
            for row in rows:
                attempt=db.execute("""INSERT INTO ai_indexing.attempts(event_id,queue_wait_ms)
                  VALUES(%s,greatest(0,extract(epoch FROM clock_timestamp()-%s)*1000)) RETURNING id""",
                  (row['event_id'],row['created_at'])).fetchone()['id']
                db.execute('UPDATE ai_indexing.outbox SET processing_attempt_id=%s WHERE event_id=%s',(attempt,row['event_id']))
                claimed.append((attempt,row))
        return claimed

    def retry_poll(self,eid,attempt,delay_seconds,api_ms,error):
        with self.connection() as db:
            db.execute("""UPDATE ai_indexing.attempts SET status='RETRY',finished_at=clock_timestamp(),api_ms=%s,error_code=%s,
              end_to_end_ms=extract(epoch FROM clock_timestamp()-(SELECT created_at FROM ai_indexing.outbox WHERE event_id=%s))*1000 WHERE id=%s""",
              (api_ms,error,eid,attempt))
            db.execute("""UPDATE ai_indexing.outbox SET index_status='RETRY',last_error_code=%s,processing_lease_until=NULL,
              next_publish_at=clock_timestamp()+make_interval(secs=>%s)
              WHERE event_id=%s AND processing_attempt_id=%s AND index_status NOT IN ('SUCCEEDED','SUPERSEDED','DEAD')""",
              (error,max(1,int(delay_seconds)),eid,attempt))
    @staticmethod
    def envelope(row):
        return {'schemaVersion':1,'eventId':str(row['event_id']),'placeId':row['place_id'],
            'backendPlaceId':str(row['backend_place_id']),'revision':row['revision'],'operation':row['operation'],'occurredAt':row['created_at'].isoformat()}
