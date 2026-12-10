import argparse
import json
import logging
import time
from pathlib import Path
from dotenv import load_dotenv
from .config import Config
from .repository import Repository

log=logging.getLogger('indexing')
def main():
    p=argparse.ArgumentParser();p.add_argument('mode',choices=['install','publisher','worker','poll','status','enqueue']);p.add_argument('--sql');p.add_argument('--place-id');p.add_argument('--once',action='store_true');args=p.parse_args()
    load_dotenv(override=False)
    logging.basicConfig(level=logging.INFO,format='%(asctime)s %(levelname)s %(name)s %(message)s')
    # Pika library exceptions may contain connection coordinates; never log raw exceptions/URLs.
    logging.getLogger('pika').setLevel(logging.CRITICAL)
    config=Config.load(broker=args.mode in ('publisher','worker'),require_api_key=args.mode in ('publisher','worker','poll'));repo=Repository(config)
    if args.mode=='poll':
        from .worker import handle_poll
        log.info('Starting direct PostgreSQL outbox indexing poller -> %s',config.api_url)
        while True:
            try:
                recovered=repo.recover_poll()
                if recovered:log.warning('Recovered %s expired indexing leases',recovered)
                claimed=repo.claim_poll()
                for attempt,row in claimed:
                    handle_poll(repo,config,attempt,row)
                if args.once:return
                time.sleep(1)
            except KeyboardInterrupt:return
            except Exception as exc:
                log.error('Indexing poll loop error; category=%s',type(exc).__name__)
                if args.once:raise SystemExit(1) from None
                time.sleep(5)
    if args.mode=='install':
        import os
        if os.getenv('AI_DATABASE_MODE')=='standalone':
            raise ValueError('AI-only database uses ai/migrations/standalone/001_ai_only.sql; do not install web-table triggers here')
        file=Path(args.sql) if args.sql else Path(__file__).resolve().parents[3]/'be/indexing/001_place_text_outbox.sql'
        with repo.connection() as db:db.execute(file.read_text(encoding='utf-8'))
        print('Indexing schema and triggers installed; no historical catalog enqueued.');return
    if args.mode=='enqueue':
        if not args.place_id:p.error('--place-id must be a backend UUID; bulk enqueue is intentionally not automatic')
        import uuid
        pid=str(uuid.UUID(args.place_id))
        with repo.connection() as db:
            import os
            if os.getenv('AI_DATABASE_MODE')=='standalone':
                found=db.execute('SELECT 1 FROM ai_service.place_catalog WHERE backend_place_id=%s OR id=%s',(pid,pid)).fetchone()
            else:found=db.execute('SELECT 1 FROM public.places WHERE id=%s',(pid,)).fetchone()
            if not found:raise ValueError('Place not found')
            db.execute('SELECT ai_indexing.enqueue_place(%s)',(pid,))
        print('Enqueued one place.');return
    if args.mode=='status':
        with repo.connection() as db:
            rows=db.execute('SELECT publish_status,index_status,count(*) AS count FROM ai_indexing.outbox GROUP BY 1,2 ORDER BY 1,2').fetchall()
        print(json.dumps(rows,default=str));return
    from .broker import Broker
    from .worker import handle
    while True:
        broker=None
        try:
            broker=Broker(config)
            log.info('%s connected; queue=%s',args.mode,broker.queue)
            if args.mode=='publisher':
                while True:
                    recovered=repo.recover()
                    if recovered:log.warning('Recovered %s nonterminal indexing events',recovered)
                    rows,token=repo.claim()
                    for row in rows:
                        try:
                            event=repo.envelope(row)
                            broker.publish(json.dumps(event).encode(),event['eventId'])
                            repo.published(row['event_id'],token)
                            log.info('Published event %s revision=%s',event['eventId'],event['revision'])
                        except Exception:
                            repo.publish_failed(row['event_id'],token)
                            raise
                    if args.once:return
                    broker.connection.sleep(1)
            else:
                for method,properties,body in broker.channel.consume(broker.queue,inactivity_timeout=1,auto_ack=False):
                    if method is not None:handle(broker,repo,config,method,body)
                    if args.once:return
        except KeyboardInterrupt:return
        except Exception as exc:
            log.error('%s reconnecting; category=%s',args.mode,type(exc).__name__)
            if args.once:raise SystemExit(1) from None
            time.sleep(5)
        finally:
            if broker:
                try:broker.close()
                except Exception:pass

if __name__=='__main__':main()
